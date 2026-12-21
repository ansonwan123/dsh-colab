/**
 * Protocol helpers shared by the Host listener, the room join flow, and the
 * owner/participant pages.
 *
 * Everything here is pure: invite encoding, safe path resolution, the snapshot
 * manifest walk, and chunk reads. No Cordis context, no state.
 *
 * @module dsh-colab/protocol
 */

import { createHash, randomBytes } from 'node:crypto'
import { constants, realpathSync } from 'node:fs'
import { lstat, mkdir, open, readdir, unlink } from 'node:fs/promises'
import { join, dirname, resolve, sep } from 'node:path'

/** Wire protocol this plugin speaks; independent of the DSH version. */
export const ROOM_PROTOCOL = 'colab-room/1'

/** Chunk size used by snapshot downloads. */
export const ROOM_CHUNK_BYTES = 256 * 1024

/** Directory names never included in a snapshot. */
export const DEFAULT_IGNORES = new Set([
  '.git', 'node_modules', '.venv', 'venv', 'dist', 'build', '.next', '.nuxt',
  '__pycache__', '.pytest_cache', '.mypy_cache', '.turbo', '.cache', 'target',
])

/** Whether one directory entry is a snapshot candidate. */
function ignored(name) {
  return DEFAULT_IGNORES.has(name) || name.startsWith('.dsh-')
}

/**
 * Whether a manifest path is outside the snapshot rules.
 * Rejects traversal, ignored names, and characters that change meaning on Windows.
 * @param relative - manifest path using `/` separators.
 * @returns true when the path must not be read or written.
 */
export function ignoredRelative(relative) {
  if (typeof relative !== 'string' || relative === '' || relative.includes('\0') || relative.includes('\\')) return true
  if (/[:<>"|?*]/.test(relative)) return true
  const parts = relative.split('/')
  if (parts.some(part => part === '' || part === '.' || part === '..')) return true
  return parts.some(part => ignored(part))
}

/**
 * Decide whether a guest turn may be committed.
 * A dirty worktree belongs to the owner; committing it would record their
 * uncommitted files under the guest's name.
 * @param beforeLines - porcelain status lines from before the turn, or undefined when status failed.
 * @returns whether to commit, and the owner-facing reason when not.
 */
export function commitDecision(beforeLines) {
  if (beforeLines === undefined) {
    return { commit: false, reason: 'git status failed, so this request was not committed.' }
  }
  if (beforeLines.length > 0) {
    const sample = beforeLines.slice(0, 5).map(line => line.slice(3).trim()).filter(line => line !== '')
    const detail = sample.length > 0 ? ` (${sample.join(', ')})` : ''
    return {
      commit: false,
      reason: `This folder already had uncommitted changes${detail}, so this request was not committed.`,
    }
  }
  return { commit: true }
}

/** SHA-256 of one string, hex. */
export function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

/** A fresh opaque token. */
export function newToken(bytes = 24) {
  return randomBytes(bytes).toString('base64url')
}

/**
 * Encode one invite as a compact URL-safe string.
 * @param invite - host URL, room id, secret, optional label.
 * @returns the invite text a participant pastes.
 */
export function encodeInvite(invite) {
  return Buffer.from(JSON.stringify({ v: 1, ...invite }), 'utf8').toString('base64url')
}

/**
 * Decode one invite string.
 * @param text - invite text, or an `http(s)://…/join?i=…` URL that carries one.
 * @returns the parsed invite, or undefined when it is not one.
 */
export function decodeInvite(text) {
  const value = String(text ?? '').trim()
  if (value === '') return undefined
  const source = value.includes('?i=')
    ? decodeURIComponent(value.slice(value.indexOf('?i=') + 3).split('&')[0])
    : value
  try {
    const parsed = JSON.parse(Buffer.from(source, 'base64url').toString('utf8'))
    if (typeof parsed !== 'object' || parsed === null) return undefined
    if (parsed.v !== 1) return undefined
    if (typeof parsed.host !== 'string' || parsed.host.includes('\\') || parsed.host.includes('@')) return undefined
    let hostUrl
    try {
      hostUrl = new URL(parsed.host)
    } catch {
      return undefined
    }
    if (hostUrl.protocol !== 'http:' && hostUrl.protocol !== 'https:') return undefined
    if (hostUrl.username !== '' || hostUrl.password !== '') return undefined
    if (typeof parsed.room !== 'string' || parsed.room === '') return undefined
    if (typeof parsed.secret !== 'string' || parsed.secret === '') return undefined
    return {
      host: hostUrl.origin,
      room: parsed.room,
      secret: parsed.secret,
      label: typeof parsed.label === 'string' ? parsed.label : undefined,
    }
  } catch {
    return undefined
  }
}

/**
 * Resolve one manifest path inside a root directory.
 * @param root - absolute target directory.
 * @param relative - manifest path using `/` separators.
 * @returns the absolute path, or undefined when it escapes the root.
 */
export function safeJoin(root, relative) {
  if (typeof relative !== 'string' || relative === '') return undefined
  if (relative.includes('\0')) return undefined
  const absolute = resolve(root, relative.split('/').join(sep))
  const base = resolve(root)
  if (absolute !== base && !absolute.startsWith(base + sep)) return undefined
  return absolute
}

/**
 * Walk one directory into a snapshot manifest.
 * @param root - absolute directory to walk.
 * @param limits - file count, total bytes, and per-file byte bounds.
 * @returns manifest plus whether a bound stopped the walk.
 */
export async function buildManifest(root, limits) {
  const files = []
  let totalBytes = 0
  let skipped = 0
  let truncated = false
  const stack = ['']
  while (stack.length > 0) {
    const relativeDir = stack.pop()
    const absoluteDir = relativeDir === '' ? root : join(root, relativeDir)
    let entries
    try {
      entries = await readdir(absoluteDir, { withFileTypes: true })
    } catch {
      skipped += 1
      continue
    }
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        skipped += 1
        continue
      }
      if (entry.isDirectory()) {
        if (ignored(entry.name)) continue
        stack.push(relativeDir === '' ? entry.name : `${relativeDir}/${entry.name}`)
        continue
      }
      if (!entry.isFile()) {
        skipped += 1
        continue
      }
      if (ignored(entry.name)) continue
      const relative = relativeDir === '' ? entry.name : `${relativeDir}/${entry.name}`
      let info
      try {
        info = await lstat(join(absoluteDir, entry.name))
      } catch {
        skipped += 1
        continue
      }
      if (info.isSymbolicLink() || !info.isFile()) {
        skipped += 1
        continue
      }
      if (info.size > limits.maxFileBytes) {
        skipped += 1
        continue
      }
      if (files.length >= limits.maxFiles || totalBytes + info.size > limits.maxTotalBytes) {
        truncated = true
        return { files, totalBytes, skipped, truncated, protocol: ROOM_PROTOCOL }
      }
      totalBytes += info.size
      files.push({ path: relative.split(sep).join('/'), size: info.size, mtime: Math.round(info.mtimeMs) })
    }
  }
  files.sort((left, right) => left.path.localeCompare(right.path))
  return { files, totalBytes, skipped, truncated, protocol: ROOM_PROTOCOL }
}

/**
 * Walk one relative path and keep it only when every component is a real
 * directory and the final entry is a regular file inside the size bound.
 * Symlinks are rejected so a link inside the share cannot stand in for a file outside it.
 * @param root - absolute share directory.
 * @param relative - manifest path using `/` separators.
 * @param limits - per-file byte bound.
 * @returns the absolute file and its size, or undefined when it is not servable.
 */
export async function resolveShareFile(root, relative, limits) {
  if (ignoredRelative(relative)) return undefined
  if (safeJoin(root, relative) === undefined) return undefined
  const parts = relative.split('/')
  let current = resolve(root)
  let info
  for (let index = 0; index < parts.length; index += 1) {
    current = join(current, parts[index])
    try {
      info = await lstat(current)
    } catch {
      return undefined
    }
    if (info.isSymbolicLink()) return undefined
    const last = index === parts.length - 1
    if (!last && !info.isDirectory()) return undefined
    if (last && !info.isFile()) return undefined
  }
  if (info === undefined || (limits !== undefined && info.size > limits.maxFileBytes)) return undefined
  return { path: current, size: info.size }
}

/**
 * Write one snapshot file, creating parent directories and refusing to follow links.
 * @param root - absolute target directory.
 * @param relative - manifest path using `/` separators.
 * @param payload - file bytes.
 * @returns whether the file was written.
 */
export async function writeRegularFile(root, relative, payload) {
  if (ignoredRelative(relative)) return false
  const absolute = safeJoin(root, relative)
  if (absolute === undefined) return false
  const parts = relative.split('/')
  let current = resolve(root)
  for (const part of parts.slice(0, -1)) {
    current = join(current, part)
    let info
    try {
      info = await lstat(current)
    } catch (error) {
      if (error?.code !== 'ENOENT') return false
      try {
        await mkdir(current)
      } catch (mkdirError) {
        if (mkdirError?.code !== 'EEXIST') return false
      }
      try {
        info = await lstat(current)
      } catch {
        return false
      }
    }
    if (info.isSymbolicLink() || !info.isDirectory()) return false
  }
  try {
    const existing = await lstat(absolute)
    if (existing.isSymbolicLink() || !existing.isFile()) return false
  } catch (error) {
    if (error?.code !== 'ENOENT') return false
  }
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0)
  const handle = await open(absolute, flags, 0o644)
  try {
    await handle.writeFile(payload)
  } finally {
    await handle.close()
  }
  return true
}

/**
 * Delete one snapshot path. A symlink is removed without following it.
 * @param root - absolute target directory.
 * @param relative - manifest path using `/` separators.
 * @returns whether the path was removed.
 */
export async function removeRegularFile(root, relative) {
  if (ignoredRelative(relative)) return false
  if (safeJoin(root, relative) === undefined) return false
  const parts = relative.split('/')
  let current = resolve(root)
  for (let index = 0; index < parts.length - 1; index += 1) {
    current = join(current, parts[index])
    let parent
    try {
      parent = await lstat(current)
    } catch {
      return false
    }
    if (parent.isSymbolicLink() || !parent.isDirectory()) return false
  }
  const absolute = join(current, parts[parts.length - 1])
  let info
  try {
    info = await lstat(absolute)
  } catch {
    return false
  }
  if (info.isDirectory()) return false
  if (!info.isFile() && !info.isSymbolicLink()) return false
  await unlink(absolute)
  return true
}

/**
 * Make sure a snapshot target is a real directory.
 * @param target - absolute directory.
 * @param options - `empty` requires no entries, used when joining.
 */
export async function prepareTarget(target, options = {}) {
  const parent = dirname(resolve(target))
  let parentInfo
  try {
    parentInfo = await lstat(parent)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    await mkdir(parent, { recursive: true })
    parentInfo = await lstat(parent)
  }
  if (parentInfo.isSymbolicLink() || !parentInfo.isDirectory()) {
    throw new Error('Choose a real directory, not a link or a file.')
  }
  let info
  try {
    info = await lstat(target)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    await mkdir(target)
    return
  }
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error('Choose a real directory, not a link or a file.')
  }
  if (options.empty === true) {
    const entries = await readdir(target)
    if (entries.length > 0) throw new Error('Choose an empty directory. The snapshot writes into it.')
  }
}

export async function readChunk(path, offset, limit) {
  const info = await lstat(path)
  if (info.isSymbolicLink() || !info.isFile()) {
    const error = new Error('Not a regular file.')
    error.code = 'not-file'
    throw error
  }
  const start = Math.max(0, Math.trunc(offset) || 0)
  const length = Math.max(1, Math.min(Math.trunc(limit) || ROOM_CHUNK_BYTES, ROOM_CHUNK_BYTES))
  const size = Math.max(0, Math.min(length, info.size - start))
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)
  const handle = await open(path, flags)
  try {
    const buffer = Buffer.alloc(size)
    if (size > 0) await handle.read(buffer, 0, size, start)
    return {
      base64: buffer.toString('base64'),
      bytes: size,
      size: info.size,
      eof: start + size >= info.size,
    }
  } finally {
    await handle.close()
  }
}

/** Resolve the closest existing ancestor via realpath so symlink/junction escapes are caught. */
function realpathWithTail(target) {
  const abs = resolve(target)
  const tail = []
  let probe = abs
  for (;;) {
    try {
      const real = realpathSync(probe)
      return tail.length === 0 ? real : join(real, ...tail)
    } catch {
      const parent = dirname(probe)
      if (parent === probe) return abs
      tail.unshift(probe.slice(parent.length).replace(/^[\\/]+/, ''))
      probe = parent
    }
  }
}

/**
 * Whether `candidate` resolves inside `root` (and not into `.git` internals).
 * Relative paths resolve against `root`; symlinks and Windows case differences are handled.
 * @param root - absolute shared folder root.
 * @param candidate - path supplied by an agent tool call.
 * @returns true when the path stays strictly inside `root`.
 */
export function isPathInsideRoot(root, candidate) {
  if (typeof candidate !== 'string' || candidate.trim() === '' || candidate.includes('\0')) return false
  const rootReal = realpathWithTail(root)
  const targetAbs = resolve(rootReal, candidate)
  const targetReal = realpathWithTail(targetAbs)
  const cmpRoot = process.platform === 'win32' ? rootReal.toLowerCase() : rootReal
  const cmpTarget = process.platform === 'win32' ? targetReal.toLowerCase() : targetReal
  if (cmpTarget !== cmpRoot && !cmpTarget.startsWith(cmpRoot.endsWith(sep) ? cmpRoot : cmpRoot + sep)) {
    return false
  }
  const rel = targetReal.slice(rootReal.length).replace(/^[\\/]+/, '')
  if (rel === '') return true
  const segments = rel.split(/[\\/]+/)
  return !segments.some(seg => seg.toLowerCase() === '.git')
}

/** Extract every target file path named in an `apply_patch` input block. */
export function extractPatchPaths(patchText) {
  const paths = []
  const lines = String(patchText ?? '').split(/\r?\n/)
  for (const line of lines) {
    const match = /^\*\*\*\s+(?:Add File|Update File|Delete File|Move to):\s+(.+?)\s*$/.exec(line)
    if (match !== null) paths.push(match[1])
  }
  return paths
}

const FOLDER_SAFE_NO_PATH_TOOLS = new Set(['todo_write', 'ask_user_question', 'present'])

/**
 * Check whether an agent tool call is permitted inside a `folderOnly` Colab share.
 * Denies shell, network, cross-session, memory, MCP, and any path outside `shareDir`.
 * @param shareDir - absolute shared directory.
 * @param toolName - invoked tool name.
 * @param rawArgs - parsed tool arguments.
 * @returns undefined when allowed, or a denial reason string.
 */
export function checkColabToolCall(shareDir, toolName, rawArgs) {
  const name = String(toolName ?? '')
  const args = typeof rawArgs === 'object' && rawArgs !== null ? rawArgs : {}
  if (args.sandbox_permissions !== undefined && args.sandbox_permissions !== 'workspace-write') {
    return `Colab folder-only mode refuses sandbox escalation (${String(args.sandbox_permissions)}).`
  }
  if (FOLDER_SAFE_NO_PATH_TOOLS.has(name)) return undefined

  if (name === 'read' || name === 'read_image' || name === 'write' || name === 'edit' || name === 'docx_read' || name === 'docx_write') {
    if (!isPathInsideRoot(shareDir, args.file_path)) {
      return `Access denied: "${String(args.file_path ?? '')}" is outside the shared folder.`
    }
    return undefined
  }
  if (name === 'apply_patch') {
    const targets = extractPatchPaths(args.input)
    if (targets.length === 0) return 'Access denied: apply_patch named no target file.'
    for (const target of targets) {
      if (!isPathInsideRoot(shareDir, target)) {
        return `Access denied: patch target "${target}" is outside the shared folder.`
      }
    }
    return undefined
  }
  if (name === 'grep' || name === 'glob') {
    if (args.path !== undefined && !isPathInsideRoot(shareDir, args.path)) {
      return `Access denied: search path "${String(args.path)}" is outside the shared folder.`
    }
    return undefined
  }
  if (name === 'document_render' || name === 'document_convert' || name === 'document_recalculate') {
    if (!isPathInsideRoot(shareDir, args.input)) {
      return `Access denied: document path "${String(args.input ?? '')}" is outside the shared folder.`
    }
    return undefined
  }

  return `Colab folder-only mode disabled tool "${name}". Only tools scoped to "${shareDir}" are allowed.`
}

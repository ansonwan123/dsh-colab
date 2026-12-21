/**
 * dsh-colab host half: share one directory like a Google Doc.
 *
 * The owner creates a share for one absolute directory. Each guest gets a
 * private link; opening it needs no DSH login, only the link's token. A guest
 * types a request, the Host queues it, drives the agent in a Session bound to
 * that directory, and records the reply. When the directory is a git
 * worktree (the plugin initializes one when it is not), a request that started from a
 * clean worktree is committed under the guest's name, so the directory keeps a
 * reviewable, revertable history of who asked for what. Each guest gets their own Session.
 *
 * Routes (all under /colab):
 *
 *   GET  /colab/status              owner snapshot: shares, pending work, directories
 *   POST /colab/share               create a share { dir, label, guestName }
 *   POST /colab/guest               add a guest link { shareId, name }
 *   POST /colab/pause               pause or resume { shareId, paused }
 *   POST /colab/revoke              remove a share { shareId }
 *   GET  /colab/history?shareId=    git log of the shared directory
 *   POST /colab/revert              revert one commit { shareId, sha }
 *   GET  /colab/p/<shareId>?k=      guest page (anonymous, token)
 *   POST /colab/x/<shareId>?k=      guest API (anonymous, token)
 *
 * Owner routes use the WebServer's default authentication; guest routes are
 * anonymous and authorized by the share token alone.
 *
 * @module dsh-colab
 */

import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { networkInterfaces } from 'node:os'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { guestPage } from './page.js'
import { adminPage } from './admin.js'
import { joinPage } from './join.js'
import { buildDocx, readDocxText } from './docx.js'
import {
  ROOM_CHUNK_BYTES,
  ROOM_PROTOCOL,
  buildManifest,
  checkColabToolCall,
  commitDecision,
  decodeInvite,
  encodeInvite,
  ignoredRelative,
  newToken,
  prepareTarget,
  readChunk,
  removeRegularFile,
  resolveShareFile,
  sha256,
  writeRegularFile,
} from './protocol.js'

/** Route prefix owned by this plugin. */
const ROUTE_PREFIX = '/colab'

/** Host services this plugin needs before it activates. */
export const inject = ['webServer']

/** Request body cap for ordinary JSON routes. */
const BODY_LIMIT = 32 * 1024

/** Request body cap for file upload JSON routes (covers 20 MB base64). */
const UPLOAD_BODY_LIMIT = 28 * 1024 * 1024

const MIME_BY_EXT = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
  md: 'text/markdown; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  json: 'application/json; charset=utf-8',
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico'])
const OFFICE_EXTS = new Set(['docx', 'xlsx', 'pptx', 'doc', 'xls', 'ppt', 'odt', 'ods', 'odp'])
const CODE_EXTS = new Set([
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'go', 'rs', 'java', 'kt', 'swift',
  'c', 'cc', 'cpp', 'h', 'hpp', 'cs', 'php', 'rb', 'sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd',
  'sql', 'html', 'htm', 'css', 'scss', 'less', 'vue', 'svelte', 'json', 'yml', 'yaml',
  'toml', 'xml', 'ini', 'cfg', 'conf', 'lock', 'dockerfile', 'makefile',
])

/** Classify one file by extension and header bytes so PDFs/Office/images/code are handled properly. */
function classifyFile(relative, sample) {
  const name = String(relative ?? '').toLowerCase()
  const base = name.split('/').pop() ?? ''
  const dot = base.lastIndexOf('.')
  const ext = dot >= 0 ? base.slice(dot + 1) : base
  const header = Buffer.isBuffer(sample) ? sample.subarray(0, Math.min(sample.length, 4096)) : Buffer.alloc(0)
  const isPdfMagic = header.length >= 5 && header.subarray(0, 5).toString('ascii') === '%PDF-'
  const mime = MIME_BY_EXT[ext] ?? (isPdfMagic ? 'application/pdf' : 'application/octet-stream')

  if (ext === 'pdf' || isPdfMagic) {
    return { kind: 'pdf', ext: 'pdf', mime: 'application/pdf', binary: true, editable: false, uploadable: true }
  }
  if (IMAGE_EXTS.has(ext)) {
    return { kind: 'image', ext, mime, binary: true, editable: false, uploadable: true }
  }
  if (OFFICE_EXTS.has(ext)) {
    return { kind: 'office', ext, mime, binary: true, editable: false, uploadable: true }
  }
  const hasNull = header.includes(0)
  if (hasNull) {
    return { kind: 'binary', ext, mime, binary: true, editable: false, uploadable: true }
  }
  if (CODE_EXTS.has(ext)) {
    return { kind: 'code', ext, mime: 'text/plain; charset=utf-8', binary: false, editable: false, uploadable: false }
  }
  return { kind: 'text', ext, mime: MIME_BY_EXT[ext] ?? 'text/plain; charset=utf-8', binary: false, editable: true, uploadable: true }
}

/** Kept requests per share. */
const REQUEST_HISTORY = 200

/** Upper bound on one guest request's text. */
const MAX_REQUEST_CHARS = 4000

/** One prompt's turn budget; a long agent turn keeps waiting until the deadline. */
const DEFAULT_TURN_TIMEOUT_MS = 120000

/** Whole-request deadline; after it the guest sees a timeout. */
const DEFAULT_REQUEST_DEADLINE_MS = 30 * 60 * 1000

/** Local exclude rules written when this plugin initializes a repository. */
const DEFAULT_EXCLUDES = [
  '.DS_Store', 'Thumbs.db', 'node_modules/', '.venv/', 'venv/', 'dist/', 'build/', '.next/',
  '.dsh-*', '.env', '.env.*', '*.pem', '*.key', 'id_rsa', 'id_rsa.pub', 'credentials.json',
]

/** Default state file, under the DSH home. */
function defaultStateFile() {
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME !== ''
    ? process.env.DSH_HOME
    : join(homedir(), '.dsh')
  return join(home, 'colab', 'state.json')
}

/** Whether a value is a plain object. */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Read the loader row config into the shape the plugin uses. */
function normalizeConfig(config) {
  const raw = isRecord(config) ? config : {}
  const positive = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback)
  const listen = isRecord(raw.listen) ? raw.listen : {}
  return {
    stateFile: typeof raw.stateFile === 'string' && raw.stateFile !== '' ? resolve(raw.stateFile) : defaultStateFile(),
    git: raw.git !== false,
    turnTimeoutMs: positive(raw.turnTimeoutMs, DEFAULT_TURN_TIMEOUT_MS),
    requestDeadlineMs: positive(raw.requestDeadlineMs, DEFAULT_REQUEST_DEADLINE_MS),
    maxRequestChars: positive(raw.maxRequestChars, MAX_REQUEST_CHARS),
    publicUrl: typeof raw.publicUrl === 'string' && raw.publicUrl !== '' ? raw.publicUrl.replace(/\/+$/, '') : undefined,
    listen: {
      enabled: listen.enabled !== false,
      host: typeof listen.host === 'string' && listen.host !== '' ? listen.host : '0.0.0.0',
      port: positive(listen.port, 4311),
    },
    room: {
      maxFiles: positive(raw.room?.maxFiles, 5000),
      maxTotalBytes: positive(raw.room?.maxTotalBytes, 200 * 1024 * 1024),
      maxFileBytes: positive(raw.room?.maxFileBytes, 20 * 1024 * 1024),
    },
  }
}

/** Write one JSON response. */
function sendJson(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

/** Write one HTML response. */
function sendHtml(res, status, html) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(html)
}

/** Read and parse one JSON request body, or undefined when it is not JSON. */
async function readJsonBody(req, limit = BODY_LIMIT) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) {
      req.destroy()
      return undefined
    }
    chunks.push(chunk)
  }
  if (size === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return undefined
  }
}

/** A short random id with a readable prefix. */
function newId(prefix) {
  return `${prefix}_${randomBytes(9).toString('base64url')}`
}

/** One sentence from a value for a log line. */
function messageOf(error) {
  if (error instanceof Error) return error.message
  return String(error)
}

/** Store shares in one JSON file and rewrite it atomically. */
function createStore(stateFile) {
  const state = { version: 1, shares: {} }
  try {
    const parsed = JSON.parse(readFileSync(stateFile, 'utf8'))
    if (isRecord(parsed) && isRecord(parsed.shares)) {
      state.version = 1
      state.shares = parsed.shares
    }
  } catch {
    // A missing or unreadable state file starts empty.
  }
  let saveTimer
  const flush = () => {
    saveTimer = undefined
    try {
      mkdirSync(dirname(stateFile), { recursive: true })
      const temporary = `${stateFile}.tmp`
      writeFileSync(temporary, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 })
      renameSync(temporary, stateFile)
    } catch (error) {
      console.warn(`[colab] could not save state: ${messageOf(error)}`)
    }
  }
  return {
    state,
    /** Debounced save; queue and reply updates arrive in bursts. */
    save() {
      if (saveTimer !== undefined) return
      saveTimer = setTimeout(flush, 120)
    },
    flush,
  }
}

/** Run one git command in a directory. */
function git(cwd, args, extraEnv) {
  return new Promise((resolvePromise) => {
    execFile(
      'git',
      args,
      {
        cwd,
        windowsHide: true,
        timeout: 60000,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...extraEnv },
      },
      (error, stdout, stderr) => {
        resolvePromise({
          ok: error === null,
          stdout: typeof stdout === 'string' ? stdout : '',
          stderr: typeof stderr === 'string' ? stderr : '',
          error,
        })
      },
    )
  })
}

/** A safe git author identity for one guest. */
function guestIdentity(name, guestId) {
  const clean = String(name).replace(/[<>\n\r]/g, ' ').trim().slice(0, 60) || 'guest'
  return { name: clean, email: `colab+${guestId.replace(/[^A-Za-z0-9_.-]/g, '')}@dsh.local` }
}

/** The identity a guest request is committed under. */
function identityEnv(identity) {
  return {
    GIT_AUTHOR_NAME: identity.name,
    GIT_AUTHOR_EMAIL: identity.email,
    GIT_COMMITTER_NAME: identity.name,
    GIT_COMMITTER_EMAIL: identity.email,
  }
}

/** Errors a guest may read verbatim; everything else is summarised. */
const GUEST_ERRORS = new Set([
  'The turn did not finish before the deadline.',
  'The agent needs the owner to answer a question in the DSH window.',
  'Stopped by user.',
])

/** One guest-facing failure line, without internal details. */
function guestErrorLine(error) {
  if (typeof error !== 'string' || error === '') return undefined
  if (GUEST_ERRORS.has(error)) return error
  return 'The agent could not finish this request. The owner can see the details.'
}

/** Constant-time compare of two secrets, false for any length mismatch. */
function sameSecret(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false
  try {
    return timingSafeEqual(Buffer.from(left), Buffer.from(right))
  } catch {
    return false
  }
}

/** Human byte size. */
function bytesText(bytes) {
  const value = Number(bytes) || 0
  if (value < 1024) return `${String(value)} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`
  return `${(value / 1024 / 1024 / 1024).toFixed(1)} GB`
}

/**
 * Call one JSON endpoint on another DSH's colab listener.
 * @param url - absolute URL.
 * @param init - fetch init (`body` may be a value serialized here).
 * @param token - optional room bearer token.
 * @returns parsed JSON, or throws with the peer's message.
 */
/** Read a response body, stopping once it passes the byte cap. */
async function readLimited(response, maxBytes) {
  const reader = response.body?.getReader?.()
  if (reader === undefined) {
    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.length > maxBytes) throw new Error('The other DSH sent a response that is too large.')
    return buffer
  }
  const chunks = []
  let size = 0
  for (;;) {
    const step = await reader.read()
    if (step.done) break
    size += step.value.byteLength
    if (size > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new Error('The other DSH sent a response that is too large.')
    }
    chunks.push(Buffer.from(step.value))
  }
  return Buffer.concat(chunks)
}

async function peerJson(url, init = {}, token, maxBytes = 2 * 1024 * 1024) {
  const headers = { ...(init.headers ?? {}) }
  if (init.body !== undefined && typeof init.body !== 'string') {
    headers['content-type'] = 'application/json'
    init = { ...init, body: JSON.stringify(init.body) }
  }
  if (token !== undefined) headers.authorization = `Bearer ${token}`
  let response
  try {
    response = await fetch(url, { ...init, headers, redirect: 'error', signal: AbortSignal.timeout(30000) })
  } catch (error) {
    if (/redirect/i.test(messageOf(error))) throw new Error('The other DSH redirected the request, which this plugin refuses.')
    throw error
  }
  const raw = await readLimited(response, maxBytes)
  let body
  try {
    body = JSON.parse(raw.toString('utf8'))
  } catch {
    body = undefined
  }
  if (!response.ok || (isRecord(body) && body.ok === false)) {
    const message = isRecord(body) && typeof body.message === 'string'
      ? body.message
      : `The other DSH answered HTTP ${String(response.status)}.`
    const error = new Error(message)
    error.code = isRecord(body) && typeof body.code === 'string' ? body.code : undefined
    throw error
  }
  return body ?? {}
}

/**
 * Download one manifest into a local directory.
 * @param host - host origin.
 * @param token - room member token.
 * @param manifest - manifest returned by `/room/join`.
 * @param target - absolute local directory.
 * @returns counts and whether every file landed.
 */
async function downloadSnapshot(host, token, manifest, target, limits) {
  const listed = Array.isArray(manifest?.files) ? manifest.files : []
  const declared = listed.reduce((sum, entry) => sum + (Number(entry?.size) || 0), 0)
  if (listed.length > limits.maxFiles || declared > limits.maxTotalBytes) {
    return { files: 0, bytes: 0, written: [], failures: ['The snapshot is larger than this plugin allows.'] }
  }
  let files = 0
  let bytes = 0
  const written = []
  const failures = []
  const chunkCap = ROOM_CHUNK_BYTES * 2
  for (const entry of listed) {
    if (bytes >= limits.maxTotalBytes) {
      failures.push('The snapshot is larger than this plugin allows.')
      break
    }
    const relative = typeof entry?.path === 'string' ? entry.path : ''
    if (ignoredRelative(relative) || Number(entry?.size) > limits.maxFileBytes) {
      failures.push(relative === '' ? '(unnamed file)' : relative)
      continue
    }
    try {
      const chunks = []
      let offset = 0
      const maxChunks = Math.ceil(limits.maxFileBytes / ROOM_CHUNK_BYTES) + 1
      for (let index = 0; index < maxChunks; index += 1) {
        const url = `${host}/room/file?path=${encodeURIComponent(relative)}&offset=${String(offset)}`
        const chunk = await peerJson(url, { method: 'GET' }, token, chunkCap)
        const buffer = Buffer.from(String(chunk.base64 ?? ''), 'base64')
        if (buffer.length > ROOM_CHUNK_BYTES) throw new Error('a chunk was larger than the protocol allows')
        if (buffer.length > 0) chunks.push(buffer)
        offset += buffer.length
        if (offset > limits.maxFileBytes) throw new Error('the file is larger than this plugin allows')
        if (chunk.eof === true || buffer.length === 0) break
      }
      const payload = Buffer.concat(chunks)
      if (payload.length > limits.maxFileBytes || bytes + payload.length > limits.maxTotalBytes) {
        throw new Error('the file is larger than this plugin allows')
      }
      const saved = await writeRegularFile(target, relative, payload)
      if (saved !== true) throw new Error('the path is not a regular file inside the target directory')
      files += 1
      bytes += payload.length
      written.push(relative)
    } catch (error) {
      failures.push(`${relative} (${messageOf(error)})`)
    }
  }
  return { files, bytes, written, failures }
}

/**
 * Make sure one directory is a git worktree, initializing it when needed.
 * @param dir - absolute shared directory.
 * @returns the current HEAD sha, or undefined for an unborn branch.
 */
export async function ensureRepo(dir) {
  let created = false
  if (!existsSync(join(dir, '.git'))) {
    const init = await git(dir, ['init', '-q'])
    if (!init.ok) return { ok: false, reason: init.stderr.trim() || 'git init failed' }
    created = true
    // Local-only ignore rules: they never touch the owner's own .gitignore.
    let excluded = false
    try {
      const exclude = join(dir, '.git', 'info', 'exclude')
      mkdirSync(dirname(exclude), { recursive: true })
      writeFileSync(exclude, `# dsh-colab\n${DEFAULT_EXCLUDES.join('\n')}\n`, { flag: 'a' })
      excluded = true
    } catch {
      // Without the exclude list, an initial commit could record secrets. Skip it.
    }
    if (excluded) {
      const pending = await pendingChanges(dir)
      if (pending !== undefined && pending.length > 0) {
        const added = await git(dir, ['add', '-A'])
        if (added.ok) {
          await git(
            dir,
            ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'colab: initial snapshot'],
            identityEnv({ name: 'DSH Colab', email: 'colab@dsh.local' }),
          )
        }
      }
    }
  }
  const head = await git(dir, ['rev-parse', 'HEAD'])
  return { ok: true, head: head.ok ? head.stdout.trim() : undefined }
}

/** Read the porcelain status of one worktree. */
async function pendingChanges(dir) {
  const status = await git(dir, ['status', '--porcelain=v1', '--untracked-files=normal'])
  if (!status.ok) return undefined
  return status.stdout.split('\n').filter(line => line.trim() !== '')
}

/** Snapshot dirty/untracked paths and their file fingerprints before or after a turn. */
export async function snapshotWorktree(dir) {
  const status = await git(dir, ['status', '--porcelain=v1', '-z', '--untracked-files=normal'])
  if (!status.ok) return undefined
  const map = new Map()
  const tokens = status.stdout.split('\0')
  for (let i = 0; i < tokens.length; i += 1) {
    const entry = tokens[i]
    if (!entry || entry.length < 4) continue
    const code = entry.slice(0, 2)
    const rel = entry.slice(3)
    if (code.startsWith('R') || code.startsWith('C')) i += 1
    let fp = 'missing'
    try {
      const info = statSync(join(dir, rel))
      fp = `${String(info.size)}:${String(Math.round(info.mtimeMs))}`
    } catch {
      fp = 'missing'
    }
    map.set(rel, { code, fp })
  }
  return map
}

/**
 * Commit only the files created or changed during this turn under the guest's identity.
 * Existing uncommitted owner files stay untouched and uncommitted.
 * @returns the commit facts, or undefined when the turn changed nothing.
 */
export async function commitTurn(dir, identity, message, beforeSnap) {
  const afterSnap = await snapshotWorktree(dir)
  if (afterSnap === undefined) return { failed: 'git status failed' }
  const cleanPaths = []
  const overlapping = []
  for (const [rel, after] of afterSnap.entries()) {
    const before = beforeSnap?.get(rel)
    if (before === undefined) {
      cleanPaths.push(rel)
    } else if (before.code !== after.code || before.fp !== after.fp) {
      overlapping.push(rel)
    }
  }
  if (cleanPaths.length === 0 && overlapping.length === 0) return undefined
  if (cleanPaths.length === 0 && overlapping.length > 0) {
    return {
      failed: `This request edited file(s) that already had uncommitted owner changes (${overlapping.slice(0, 4).join(', ')}), so it was not auto-committed.`,
    }
  }

  const staged = await git(dir, ['add', '--', ...cleanPaths])
  if (!staged.ok) return { failed: staged.stderr.trim() || 'git add failed' }
  const diffCheck = await git(dir, ['diff', '--cached', '--name-only', '--', ...cleanPaths])
  if (!diffCheck.ok || diffCheck.stdout.trim() === '') return undefined

  const committed = await git(
    dir,
    ['-c', 'commit.gpgsign=false', 'commit', '--only', '-q', '-m', message, '--', ...cleanPaths],
    identityEnv(identity),
  )
  if (!committed.ok) return { failed: committed.stderr.trim() || committed.stdout.trim() || 'git commit failed' }
  const log = await git(dir, ['log', '-1', '--format=%H%x1f%h%x1f%s'])
  const [sha = '', short = '', subject = ''] = log.ok ? log.stdout.trim().split('\x1f') : []
  const stat = await git(dir, ['show', '--numstat', '--format=', 'HEAD'])
  let insertions = 0
  let deletions = 0
  let files = 0
  if (stat.ok) {
    for (const line of stat.stdout.split('\n')) {
      const parts = line.split('\t')
      if (parts.length < 3) continue
      files += 1
      insertions += Number.parseInt(parts[0], 10) || 0
      deletions += Number.parseInt(parts[1], 10) || 0
    }
  }
  const extra = overlapping.length > 0
    ? ` (skipped ${overlapping.slice(0, 3).join(', ')} which already had uncommitted edits)`
    : ''
  return { sha, short, subject: subject + extra, files, insertions, deletions }
}

/** Read one directory's recent commits, newest first. */
async function logCommits(dir, limit = 20) {
  const result = await git(dir, ['log', `-n${String(limit)}`, '--format=%H%x1f%h%x1f%an%x1f%at%x1f%s'])
  if (!result.ok) return []
  return result.stdout
    .split('\n')
    .filter(line => line.trim() !== '')
    .map((line) => {
      const [sha = '', short = '', author = '', at = '', subject = ''] = line.split('\x1f')
      return { sha, short, author, at: Number(at) * 1000, subject }
    })
}

/** Revert one commit with a new revert commit, keeping history intact. */
async function revertCommit(dir, sha, identity) {
  const result = await git(dir, ['revert', '--no-edit', sha], identityEnv(identity))
  if (!result.ok) {
    // A conflicted revert must not leave the worktree mid-revert.
    await git(dir, ['revert', '--abort'])
    return { ok: false, reason: result.stderr.trim() || result.stdout.trim() || 'git revert failed' }
  }
  const head = await git(dir, ['log', '-1', '--format=%H%x1f%h'])
  const [full = '', short = ''] = head.ok ? head.stdout.trim().split('\x1f') : []
  return { ok: true, sha: full, short }
}

/** All non-internal IPv4 addresses, best candidate for a LAN share first. */
function localAddresses() {
  const result = []
  const interfaces = networkInterfaces()
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) result.push(entry.address)
    }
  }
  return result
}

/**
 * The origin to advertise for guest links.
 *
 * `external` is false while the listener binds a loopback address: the links
 * still work on this machine, but nobody else can reach the port until DSH is
 * started with a reachable `--host`. `lanOrigin` is then the address the
 * owner would want to bind.
 */
function shareOrigin(ctx, base) {
  if (typeof base === 'string' && base !== '') {
    const external = !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(base)
    return { owner: base, guest: base, external, lanOrigin: base }
  }
  let origin = ''
  try {
    origin = ctx.webServer.getOrigin()
  } catch {
    origin = ''
  }
  if (origin === '') return { owner: '', guest: '', external: false, lanOrigin: undefined }
  const url = new URL(origin)
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '::1'
  if (!loopback) return { owner: origin, guest: origin, external: true, lanOrigin: origin }
  const [lan] = localAddresses()
  return {
    owner: origin,
    guest: origin,
    external: false,
    lanOrigin: lan === undefined ? undefined : `${url.protocol}//${lan}:${url.port}`,
  }
}

/** Build one guest link for a share and guest token. */
function guestLink(base, shareId, token) {
  return `${base}${ROUTE_PREFIX}/p/${shareId}?k=${encodeURIComponent(token)}`
}

/** Create the share runtime: storage, queue, agent driving, and git. */
function createRuntime(ctx, settings, store) {
  const running = new Set()
  const activeAborts = new Map()
  const listeners = new Map()
  const started = Date.now()
  const originState = { base: undefined }

  /** Subscribe to live chat/streaming events for one share. */
  const subscribe = (shareId, listener) => {
    let set = listeners.get(shareId)
    if (set === undefined) {
      set = new Set()
      listeners.set(shareId, set)
    }
    set.add(listener)
    return () => {
      set.delete(listener)
      if (set.size === 0) listeners.delete(shareId)
    }
  }

  /** Broadcast one event to every live subscriber of a share. */
  const emit = (shareId, event) => {
    const set = listeners.get(shareId)
    if (set === undefined) return
    for (const listener of set) {
      try {
        listener(event)
      } catch {
        // Ignore broken client streams; close handler cleans them up.
      }
    }
  }

  /** The session-controller service, or undefined when this profile has none. */
  const controller = () => ctx.get('sessionController')

  /** Find one share by id. */
  const shareOf = (id) => {
    const share = isRecord(store.state.shares) ? store.state.shares[id] : undefined
    return isRecord(share) ? share : undefined
  }

  /** The guest record of one share by token. */
  const guestByToken = (share, token) => {
    if (typeof token !== 'string' || token === '') return undefined
    for (const guest of Object.values(share.guests ?? {})) {
      if (isRecord(guest) && sameSecret(String(guest.token ?? ''), token)) return guest
    }
    return undefined
  }

  /** Count the requests still waiting for the agent. */
  const pendingCount = (share) => (share.requests ?? []).filter(
    request => request.status === 'queued' || request.status === 'running',
  ).length

  /** A guest-facing view of one request. */
  const guestRequest = (request) => ({
    id: request.id,
    guestName: request.guestName,
    text: request.text,
    status: request.status,
    createdAt: request.createdAt,
    startedAt: request.startedAt,
    finishedAt: request.finishedAt,
    reply: request.reply,
    error: request.error,
    commit: request.commit,
    commitError: request.commitError,
  })

  /** A public view of one share. */
  const shareView = (share) => {
    const origin = shareOrigin(ctx, originState.base)
    return {
      id: share.id,
      dir: share.dir,
      label: share.label,
      createdAt: share.createdAt,
      paused: share.paused === true,
      folderOnly: share.folderOnly !== false,
      sessionId: share.sessionId,
      pending: pendingCount(share),
      room: { enabled: isRecord(share.room) && share.room.enabled === true, members: Object.keys(share.room?.members ?? {}).length },
      guests: Object.values(share.guests ?? {}).map(guest => ({
        id: guest.id,
        name: guest.name,
        createdAt: guest.createdAt,
        url: guestLink(origin.guest, share.id, guest.token),
      })),
      requests: (share.requests ?? []).slice(-20).reverse().map(guestRequest),
    }
  }

  /** Read one Session. The controller requires a cancellation signal. */
  const readSessionState = async (service, sessionId) => {
    if (typeof service.state !== 'function') return undefined
    return service.state({ sessionId }, AbortSignal.timeout(8000)).catch(() => undefined)
  }

  /** Pin a Colab session to DSH's workspace-write preset when available. */
  const pinWorkspaceWrite = (sessionId) => {
    try {
      const presets = ctx.get('permissionPresets')
      if (presets !== undefined && typeof presets.setPreset === 'function') {
        presets.setPreset({ sessionId, preset: 'workspace-write' })
      }
    } catch {
      // Older DSH hosts or persisted-only sessions ignore preset pinning.
    }
  }

  /**
   * One Session for the whole room, so later messages see the earlier chat.
   * `created` is true when this call had to open a new Session.
   */
  const ensureSession = async (share) => {
    const service = controller()
    if (service === undefined) throw new Error('session-controller-unavailable')
    if (typeof service.create !== 'function' || typeof service.prompt !== 'function') {
      throw new Error('This DSH version cannot open the room chat Session.')
    }
    if (typeof share.sessionId === 'string' && share.sessionId !== '') {
      if (typeof service.state !== 'function') return { sessionId: share.sessionId, created: false }
      const state = await readSessionState(service, share.sessionId)
      if (state !== undefined) {
        if (share.folderOnly !== false) pinWorkspaceWrite(share.sessionId)
        return { sessionId: share.sessionId, created: false }
      }
      share.sessionId = undefined
    }
    const created = await service.create({ cwd: share.dir })
    share.sessionId = created.sessionId
    if (share.folderOnly !== false) pinWorkspaceWrite(created.sessionId)
    try {
      const title = `Colab · ${share.label}`.replace(/[\r\n]/g, ' ').slice(0, 80)
      await service.rename({ sessionId: created.sessionId, title })
    } catch {
      // A deployment without rename support keeps the generated title.
    }
    store.save()
    return { sessionId: created.sessionId, created: true }
  }

  /** Look up which share owns a live Session id (for tool confinement). */
  const shareForSession = (sessionId) => {
    if (typeof sessionId !== 'string' || sessionId === '') return undefined
    for (const share of Object.values(store.state.shares ?? {})) {
      if (!isRecord(share)) continue
      if (share.sessionId === sessionId) return share
      for (const guest of Object.values(share.guests ?? {})) {
        if (isRecord(guest) && guest.sessionId === sessionId) return share
      }
      for (const member of Object.values(share.room?.members ?? {})) {
        if (isRecord(member) && member.sessionId === sessionId) return share
      }
    }
    return undefined
  }

  /** Recent answered turns, used only when a new Session has no transcript yet. */
  const recentChat = (share, currentId) => (share.requests ?? [])
    .filter(request => request.id !== currentId && typeof request.reply === 'string' && request.reply !== '')
    .slice(-12)
    .map(request => `${request.guestName}: ${request.text}\nDSH: ${request.reply}`)
    .join('\n\n')

  /** The chat line one message becomes in the room Session. */
  const promptText = (share, request, includeHistory) => {
    const history = includeHistory ? recentChat(share, request.id) : ''
    const scopeLine = share.folderOnly !== false
      ? `You are strictly confined to "${share.dir}" (tools cannot read or write outside it, and shell/web/cross-session tools are disabled).`
      : `Work inside "${share.dir}".`
    const opening = includeHistory
      ? `You are the DSH agent in the chat room "${share.label}". People talk here in order, and you answer in the same chat. ${scopeLine} Answer in the speaker's language. File changes are committed under the speaker's name.\n\n${history === '' ? '' : `Recent chat:\n${history}\n\n`}`
      : ''
    return `${opening}${request.guestName}: ${request.text}`
  }

  /** One chat row for the guest page and the room page. */
  const chatMessage = (request) => ({
    id: request.id,
    guestName: request.guestName,
    text: request.text,
    status: request.status,
    activity: request.activity,
    createdAt: request.createdAt,
    reply: request.reply,
    error: guestErrorLine(request.error),
    commit: request.commit,
    commitError: request.commitError === undefined ? undefined : 'The change could not be committed; the owner can see why.',
  })

  /** Collect the plain text of one assistant message. */
  const assistantText = (record) => {
    const event = isRecord(record) && record.type === 'event' ? record.event : undefined
    if (!isRecord(event) || event.type !== 'assistant/message') return undefined
    const message = isRecord(event.data) ? event.data.message : undefined
    const content = isRecord(message) && Array.isArray(message.content) ? message.content : []
    const parts = []
    for (const part of content) {
      if (isRecord(part) && part.type === 'text' && typeof part.text === 'string') parts.push(part.text)
    }
    return parts.join('\n').trim()
  }

  /** Collect the newest assistant text committed after one cursor. */
  const assistantTextAfter = (records, sinceSeq) => {
    let text = ''
    for (const record of records) {
      const event = isRecord(record) && record.type === 'event' ? record.event : undefined
      if (!isRecord(event) || event.type !== 'assistant/message') continue
      if (typeof event.seq === 'number' && event.seq <= sinceSeq) continue
      const message = isRecord(event.data) ? event.data.message : undefined
      const content = isRecord(message) && Array.isArray(message.content) ? message.content : []
      const parts = []
      for (const part of content) {
        if (isRecord(part) && part.type === 'text' && typeof part.text === 'string') parts.push(part.text)
      }
      const candidate = parts.join('\n').trim()
      if (candidate !== '') text = candidate
    }
    return text
  }

  /** The session-controller methods this DSH version actually has. */
  const capabilities = (service) => ({
    create: typeof service?.create === 'function',
    prompt: typeof service?.prompt === 'function',
    wait: typeof service?.wait === 'function',
    state: typeof service?.state === 'function',
    events: typeof service?.events === 'function',
    rename: typeof service?.rename === 'function',
  })

  /**
   * Wait for the agent's turn to stop, then return the newest assistant text.
   * `session/wait` reports idle, input-required, or timeout; the timeout loop
   * keeps waiting until the request deadline.
   */
  const waitForTurn = async (service, sessionId, afterSeq, deadline) => {
    let cursor = afterSeq
    let lastText = ''
    for (;;) {
      if (Date.now() > deadline) return { ok: false, reason: 'timeout', text: lastText }
      const window = await service.wait(
        { sessionId, timeoutMs: settings.turnTimeoutMs, afterSeq: cursor, maxMessages: 40 },
        AbortSignal.timeout(settings.turnTimeoutMs + 15000),
      )
      for (const record of window.output?.records ?? []) {
        const text = assistantText(record)
        if (text !== undefined && text !== '') lastText = text
      }
      if (window.reason !== 'timeout') {
        return {
          ok: true,
          text: lastText,
          reason: window.reason,
          cursor: typeof window.state?.cursor === 'number' ? window.state.cursor : cursor,
        }
      }
      if (typeof window.state?.cursor === 'number') cursor = window.state.cursor
    }
  }

  /**
   * `session/wait` is the fast path; hosts without it are polled through
   * `session/state` plus one event page at the end of the turn.
   */
  const pollTurn = async (service, sessionId, afterSeq, deadline) => {
    for (;;) {
      if (Date.now() > deadline) return { ok: false, reason: 'timeout', text: '' }
      const state = await readSessionState(service, sessionId)
      if (state !== undefined && state.running !== true) {
        const page = typeof service.events === 'function'
          ? await service.events(
            { address: { kind: 'session', sessionId }, maxMessages: 40 },
            AbortSignal.timeout(15000),
          ).catch(() => undefined)
          : undefined
        const pendingInput = Array.isArray(state.pendingInput) && state.pendingInput.length > 0
        return {
          ok: true,
          text: assistantTextAfter(page?.records ?? [], afterSeq),
          reason: pendingInput ? 'input-required' : 'idle',
          cursor: typeof state.cursor === 'number' ? state.cursor : afterSeq,
        }
      }
      await new Promise(resolvePromise => setTimeout(resolvePromise, 2000))
    }
  }

  /** Answer one queued request end to end. */
  const answerRequest = async (share, request) => {
    const service = controller()
    if (service === undefined) {
      request.status = 'failed'
      request.error = 'This Host has no session controller, so it cannot drive an agent.'
      request.finishedAt = Date.now()
      store.save()
      return
    }
    request.status = 'running'
    request.startedAt = Date.now()
    request.error = undefined
    request.activity = 'thinking'
    store.save()
    emit(share.id, { type: 'state' })

    const identity = guestIdentity(request.guestName, request.guestId)
    let repo = settings.git ? await ensureRepo(share.dir) : undefined
    if (repo !== undefined && repo.ok === false) {
      request.error = `git is unavailable here: ${repo.reason}`
      repo = undefined
    }
    request.baseSha = repo?.head
    const beforeSnap = repo !== undefined ? await snapshotWorktree(share.dir) : undefined

    const followAbort = new AbortController()
    activeAborts.set(share.id, followAbort)
    let followTask = Promise.resolve()

    try {
      const opened = await ensureSession(share)
      const sessionId = opened.sessionId
      request.sessionId = sessionId
      const before = await readSessionState(service, sessionId)
      const afterSeq = typeof before?.cursor === 'number' ? before.cursor : 0

      if (typeof service.follow === 'function') {
        let stepText = ''
        let lastEmit = 0
        const pushDelta = (force = false) => {
          const now = Date.now()
          if (!force && now - lastEmit < 45) return
          lastEmit = now
          emit(share.id, {
            type: 'delta',
            id: request.id,
            reply: request.reply ?? '',
            activity: request.activity,
          })
        }
        followTask = (async () => {
          try {
            const stream = service.follow(
              { address: { kind: 'session', sessionId }, maxMessages: 1, assistantStream: true },
              followAbort.signal,
            )
            for await (const frame of stream) {
              if (followAbort.signal.aborted) break
              if (frame?.type === 'assistant-stream' && isRecord(frame.frame)) {
                const sub = frame.frame
                if (sub.type === 'start') {
                  stepText = ''
                  request.activity = 'thinking'
                  pushDelta(true)
                } else if (sub.type === 'chunk' && isRecord(sub.chunk)) {
                  const chunk = sub.chunk
                  if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
                    stepText += chunk.text
                    request.reply = stepText
                    request.activity = 'writing'
                    pushDelta(false)
                  } else if (chunk.type === 'reasoning-delta') {
                    if (request.activity !== 'thinking') {
                      request.activity = 'thinking'
                      pushDelta(true)
                    }
                  } else if (chunk.type === 'tool-call-delta' && typeof chunk.name === 'string' && chunk.name !== '') {
                    const label = `tool:${chunk.name}`
                    if (request.activity !== label) {
                      request.activity = label
                      pushDelta(true)
                    }
                  }
                } else if (sub.type === 'end') {
                  pushDelta(true)
                }
              } else if (frame?.type === 'event' && isRecord(frame.event) && frame.event.type === 'assistant/message') {
                if (typeof frame.event.seq === 'number' && frame.event.seq > afterSeq) {
                  const text = assistantText(frame)
                  if (text !== undefined && text !== '') {
                    request.reply = text
                    pushDelta(true)
                  }
                }
              }
            }
          } catch {
            // Stream closed or host aborted; waitForTurn owns completion.
          }
        })()
      }

      await service.prompt(
        {
          requestId: `colab_${request.id}`,
          sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: promptText(share, request, opened.created) }],
        },
        AbortSignal.timeout(30000),
      )
      const deadline = request.startedAt + settings.requestDeadlineMs
      if (typeof service.wait !== 'function' && typeof service.state !== 'function') {
        throw new Error('This DSH version cannot observe a Session turn.')
      }
      const turn = typeof service.wait === 'function'
        ? await waitForTurn(service, sessionId, afterSeq, deadline)
        : await pollTurn(service, sessionId, afterSeq, deadline)
      const finalText = turn.text !== '' ? turn.text : (typeof request.reply === 'string' ? request.reply : '')
      if (request.cancelled === true) {
        if (finalText !== '') request.reply = finalText
        request.status = 'failed'
        request.error = 'Stopped by user.'
      } else {
        request.reply = finalText !== '' ? finalText : '（The agent finished this step without a text answer.)'
        if (turn.ok !== true) {
          request.status = 'failed'
          request.error = 'The turn did not finish before the deadline.'
        } else if (turn.reason === 'input-required') {
          request.status = 'needs-owner'
          request.error = 'The agent needs the owner to answer a question in the DSH window.'
        } else {
          request.status = 'done'
        }
      }
    } catch (error) {
      request.status = 'failed'
      request.error = request.cancelled === true ? 'Stopped by user.' : messageOf(error)
    } finally {
      if (activeAborts.get(share.id) === followAbort) activeAborts.delete(share.id)
      followAbort.abort()
      await followTask.catch(() => {})
      request.activity = undefined
    }

    if (settings.git && repo !== undefined && request.cancelled !== true) {
      if (beforeSnap === undefined) {
        request.commitError = 'git status failed, so this request was not committed.'
      } else {
        const committed = await commitTurn(
          share.dir,
          identity,
          `colab(${identity.name}): ${request.text.replace(/\s+/g, ' ').slice(0, 60)}`,
          beforeSnap,
        )
        if (committed !== undefined && committed.failed !== undefined) {
          request.commitError = committed.failed
        } else if (committed !== undefined) {
          request.commit = committed
        }
      }
    }
    request.finishedAt = Date.now()
    store.save()
    emit(share.id, { type: 'state' })
  }

  /** Answer the queue of one share, one request at a time. */
  const pump = async (shareId) => {
    if (running.has(shareId)) return
    running.add(shareId)
    try {
      for (;;) {
        const share = shareOf(shareId)
        if (share === undefined || share.paused === true) return
        const next = (share.requests ?? []).find(request => request.status === 'queued')
        if (next === undefined) return
        await answerRequest(share, next)
      }
    } finally {
      running.delete(shareId)
    }
  }

  /** Create one share for a directory. */
  const createShare = (dirInput, labelInput, guestName) => {
    const requested = resolve(String(dirInput ?? ''))
    let dir = requested
    try {
      dir = realpathSync(requested)
    } catch {
      return { ok: false, code: 'directory-missing', message: `Not a directory: ${requested}` }
    }
    let info
    try {
      info = statSync(dir)
    } catch {
      return { ok: false, code: 'directory-missing', message: `Not a directory: ${requested}` }
    }
    if (!info.isDirectory()) {
      return { ok: false, code: 'directory-missing', message: `Not a directory: ${requested}` }
    }
    const label = String(labelInput ?? '').trim() || dir.split(/[\\/]/).filter(Boolean).pop() || 'shared'
    const id = newId('colab')
    const guest = {
      id: newId('guest'),
      name: String(guestName ?? '').trim() || 'guest',
      token: randomBytes(18).toString('base64url'),
      createdAt: Date.now(),
    }
    const share = {
      id,
      dir,
      label: label.slice(0, 80),
      createdAt: Date.now(),
      paused: false,
      folderOnly: true,
      guests: { [guest.id]: guest },
      requests: [],
    }
    store.state.shares[id] = share
    store.save()
    store.flush()
    return { ok: true, share, guest }
  }

  /** Queue one guest request. */
  const submit = (share, guest, textInput) => {
    const text = String(textInput ?? '').trim()
    if (text === '') return { ok: false, code: 'empty', message: 'Write a message first.' }
    if (text.length > settings.maxRequestChars) {
      return { ok: false, code: 'too-long', message: `Messages are limited to ${String(settings.maxRequestChars)} characters.` }
    }
    if (share.paused === true) return { ok: false, code: 'paused', message: 'The owner paused this share.' }
    const request = {
      id: newId('req'),
      guestId: guest.id,
      guestName: guest.name,
      text,
      status: 'queued',
      createdAt: Date.now(),
    }
    share.requests.push(request)
    if (share.requests.length > REQUEST_HISTORY) share.requests.splice(0, share.requests.length - REQUEST_HISTORY)
    store.save()
    emit(share.id, { type: 'state' })
    void pump(share.id).catch(error => console.warn(`[colab] queue failed: ${messageOf(error)}`))
    return { ok: true, request }
  }

  /** Stop the currently running agent turn and cancel queued requests in one share. */
  const cancelShare = (share) => {
    let stopped = 0
    const now = Date.now()
    for (const request of share.requests ?? []) {
      if (request.status === 'running' || request.status === 'queued') {
        request.cancelled = true
        request.status = 'failed'
        request.error = 'Stopped by user.'
        request.activity = undefined
        request.finishedAt = now
        stopped += 1
      }
    }
    const abort = activeAborts.get(share.id)
    if (abort !== undefined) abort.abort()
    const service = controller()
    if (service !== undefined && typeof service.cancel === 'function' && typeof share.sessionId === 'string' && share.sessionId !== '') {
      try {
        service.cancel({ sessionId: share.sessionId })
      } catch {
        // Session may already be idle.
      }
    }
    store.save()
    emit(share.id, { type: 'state' })
    return { ok: true, stopped }
  }

  /** Remove one share and its links. */
  const removeShare = (shareId) => {
    if (!isRecord(store.state.shares) || !isRecord(store.state.shares[shareId])) return false
    delete store.state.shares[shareId]
    store.save()
    return true
  }

  /** Owner snapshot with shares and the directories this Host knows. */
  const status = async () => {
    const service = controller()
    let directories = []
    if (service !== undefined) {
      try {
        const listed = await service.list({}, AbortSignal.timeout(4000))
        const seen = new Set()
        for (const item of listed.items ?? []) {
          const dir = typeof item.workingDirectory === 'string' && item.workingDirectory !== ''
            ? item.workingDirectory
            : typeof item.cwd === 'string' ? item.cwd : undefined
          if (dir === undefined || seen.has(dir) || !existsSync(dir)) continue
          seen.add(dir)
          directories.push({ dir, title: typeof item.title === 'string' ? item.title : '' })
          if (directories.length >= 12) break
        }
      } catch {
        directories = []
      }
    }
    const origin = shareOrigin(ctx, originState.base)
    return {
      ok: true,
      ready: true,
      since: started,
      git: settings.git,
      protocol: ROOM_PROTOCOL,
      surface: originState.base,
      capabilities: capabilities(service),
      origin,
      directories,
      shares: Object.values(store.state.shares ?? {}).map(shareView),
    }
  }

  /**
   * Recover after a Host restart: a request that was `running` when the
   * process died can never be observed again, so it is failed instead of
   * spinning forever; anything still queued is pumped again.
   */
  const resumeQueues = () => {
    for (const share of Object.values(isRecord(store.state.shares) ? store.state.shares : {})) {
      if (!isRecord(share)) continue
      for (const request of share.requests ?? []) {
        if (request.status === 'running') {
          request.status = 'failed'
          request.error = 'The Host restarted while this request was running.'
          request.finishedAt = Date.now()
        }
      }
      if ((share.requests ?? []).some(request => request.status === 'queued') && share.paused !== true) {
        void pump(share.id).catch(error => console.warn(`[colab] resume failed: ${messageOf(error)}`))
      }
    }
    store.save()
  }

  /** The origin guests and participants should use right now. */
  const currentOrigin = () => originState.base ?? shareOrigin(ctx).guest ?? ''

  /** One share's room record, created on demand. */
  const roomOf = (share) => {
    if (!isRecord(share.room)) share.room = {}
    return share.room
  }

  /** Enable room mode on one share and make sure it has a secret. */
  const ensureRoom = (share) => {
    const room = roomOf(share)
    if (typeof room.secret !== 'string' || room.secret === '') room.secret = newToken(18)
    if (!isRecord(room.members)) room.members = {}
    room.enabled = true
    return room
  }

  /** Mint one invite string for a share. */
  const createInvite = (share) => {
    const room = ensureRoom(share)
    const host = currentOrigin()
    if (host === '') throw new Error('This Host has no reachable share address yet.')
    store.save()
    const invite = encodeInvite({ host, room: share.id, secret: room.secret, label: share.label })
    return {
      invite,
      origin: host,
      hint: 'On the other computer, open http://127.0.0.1:4311/join and paste this invite.',
    }
  }

  /** Admit one participant by invite. */
  const roomJoin = async (shareId, secret, name) => {
    const share = shareOf(String(shareId ?? ''))
    if (share === undefined) return { ok: false, code: 'no-room', message: 'This room does not exist.' }
    const room = roomOf(share)
    if (room.enabled !== true || typeof room.secret !== 'string') {
      return { ok: false, code: 'room-closed', message: 'The owner has not enabled room joining.' }
    }
    if (!sameSecret(String(secret ?? ''), room.secret)) {
      return { ok: false, code: 'bad-secret', message: 'This invite is no longer valid.' }
    }
    const token = newToken(24)
    const member = {
      id: newId('m'),
      name: String(name ?? '').trim().slice(0, 60) || 'guest',
      tokenHash: sha256(token),
      joinedAt: Date.now(),
    }
    room.members[member.id] = member
    const manifest = await buildManifest(share.dir, settings.room)
    store.save()
    store.flush()
    return {
      ok: true,
      protocol: ROOM_PROTOCOL,
      roomId: share.id,
      label: share.label,
      memberId: member.id,
      token,
      manifest,
    }
  }

  /** Resolve a room bearer token to its member. */
  const memberOf = (share, token) => {
    if (typeof token !== 'string' || token === '') return undefined
    const digest = sha256(token)
    for (const member of Object.values(roomOf(share).members ?? {})) {
      if (isRecord(member) && sameSecret(String(member.tokenHash ?? ''), digest)) return member
    }
    return undefined
  }

  /** Member-facing room state. */
  const roomState = (share, member) => ({
    ok: true,
    protocol: ROOM_PROTOCOL,
    roomId: share.id,
    label: share.label,
    paused: share.paused === true,
    member: { id: member.id, name: member.name },
    requests: (share.requests ?? []).slice(-80).map(chatMessage),
  })

  // Participant side: memberships this installation pulled from other hosts.
  const joinedFile = join(dirname(settings.stateFile), 'joined.json')
  const joined = { rooms: {} }
  try {
    const parsed = JSON.parse(readFileSync(joinedFile, 'utf8'))
    if (isRecord(parsed) && isRecord(parsed.rooms)) joined.rooms = parsed.rooms
  } catch {
    // No memberships yet.
  }
  const saveJoined = () => {
    try {
      mkdirSync(dirname(joinedFile), { recursive: true })
      writeFileSync(joinedFile, JSON.stringify(joined, null, 2), { encoding: 'utf8', mode: 0o600 })
    } catch (error) {
      console.warn(`[colab] could not save memberships: ${messageOf(error)}`)
    }
  }

  /** Join one room: admit, then pull the snapshot into the local directory. */
  const joinRoom = async (input) => {
    const parsed = decodeInvite(input.invite)
    if (parsed === undefined) throw new Error('That does not look like a dsh-colab invite.')
    const target = resolve(String(input.dir ?? '').trim())
    if (String(input.dir ?? '').trim() === '') throw new Error('Choose a local directory.')
    if (!isAbsolute(target)) throw new Error('Choose an absolute local directory.')
    const name = String(input.name ?? '').trim() || 'guest'
    await prepareTarget(target, { empty: true })
    const admitted = await peerJson(`${parsed.host}/room/join`, {
      method: 'POST',
      body: { roomId: parsed.room, secret: parsed.secret, name },
    })
    if (admitted.protocol !== ROOM_PROTOCOL) {
      throw new Error(`The host speaks ${String(admitted.protocol)}; this plugin speaks ${ROOM_PROTOCOL}.`)
    }
    const pulled = await downloadSnapshot(parsed.host, admitted.token, admitted.manifest, target, settings.room)
    const membership = {
      roomId: String(admitted.roomId ?? parsed.room),
      host: parsed.host,
      token: admitted.token,
      dir: target,
      name,
      label: String(admitted.label ?? parsed.label ?? parsed.room),
      joinedAt: Date.now(),
      lastSync: Date.now(),
      files: pulled.files,
      bytes: pulled.bytes,
      paths: pulled.written,
    }
    joined.rooms[membership.roomId] = membership
    saveJoined()
    return {
      ok: true,
      roomId: membership.roomId,
      label: membership.label,
      files: pulled.files,
      bytes: pulled.bytes,
      bytesText: bytesText(pulled.bytes),
      skipped: admitted.manifest?.skipped ?? 0,
      failures: pulled.failures.slice(0, 10),
    }
  }

  /** List memberships with their current room state (best effort). */
  const listRooms = async () => {
    const rooms = Object.values(joined.rooms).map(room => ({
      roomId: room.roomId,
      host: room.host,
      dir: room.dir,
      name: room.name,
      label: room.label,
      files: room.files,
      bytes: room.bytes,
      bytesText: bytesText(room.bytes),
      lastSync: room.lastSync,
      reachable: false,
      requests: [],
    }))
    await Promise.all(rooms.map(async (room) => {
      const stored = joined.rooms[room.roomId]
      try {
        const state = await peerJson(`${stored.host}/room/state`, { method: 'GET' }, stored.token)
        room.reachable = true
        room.requests = state.requests ?? []
        room.label = state.label ?? room.label
      } catch {
        room.reachable = false
      }
    }))
    return { ok: true, rooms }
  }

  /** Re-pull one membership's snapshot. */
  const syncRoom = async (roomId) => {
    const room = joined.rooms[String(roomId ?? '')]
    if (room === undefined) throw new Error('That room is not joined here.')
    await prepareTarget(room.dir, { empty: false })
    const manifest = await peerJson(`${room.host}/room/manifest`, { method: 'GET' }, room.token)
    const pulled = await downloadSnapshot(room.host, room.token, manifest, room.dir, settings.room)
    const previous = Array.isArray(room.paths) ? room.paths : []
    const stillThere = new Set(
      (Array.isArray(manifest?.files) ? manifest.files : [])
        .map(entry => entry?.path)
        .filter(path => typeof path === 'string' && !ignoredRelative(path)),
    )
    if (manifest?.truncated !== true) {
      for (const oldPath of previous) {
        if (!stillThere.has(oldPath)) await removeRegularFile(room.dir, oldPath).catch(() => false)
      }
    }
    const kept = previous.filter(path => stillThere.has(path) && !pulled.written.includes(path))
    room.paths = [...pulled.written, ...kept]
    room.files = pulled.files
    room.bytes = pulled.bytes
    room.lastSync = Date.now()
    saveJoined()
    return { ok: true, files: pulled.files, bytes: pulled.bytes, bytesText: bytesText(pulled.bytes), failures: pulled.failures.slice(0, 10) }
  }

  /** Send one request through a joined room. */
  const requestRoom = async (roomId, text) => {
    const room = joined.rooms[String(roomId ?? '')]
    if (room === undefined) throw new Error('That room is not joined here.')
    return peerJson(`${room.host}/room/request`, { method: 'POST', body: { text } }, room.token)
  }

  /** Cancel the active agent turn in a joined room. */
  const cancelRoom = async (roomId) => {
    const room = joined.rooms[String(roomId ?? '')]
    if (room === undefined) throw new Error('That room is not joined here.')
    return peerJson(`${room.host}/room/cancel`, { method: 'POST', body: {} }, room.token)
  }

  /** Remove one joined room from local state without touching its files. */
  const leaveRoom = (roomId) => {
    const key = String(roomId ?? '')
    if (joined.rooms[key] === undefined) return { ok: false, message: 'That room is not joined here.' }
    delete joined.rooms[key]
    saveJoined()
    return { ok: true }
  }

  /** Read a bounded preview of one regular file inside a directory, with accurate PDF/Office/docx/code classification. */
  const previewFile = async (dir, relative) => {
    const rel = String(relative ?? '')
    const located = await resolveShareFile(dir, rel, settings.room)
    if (located === undefined) return { ok: false, message: 'No such file in this folder.' }
    if (rel.toLowerCase().endsWith('.docx') && located.size <= 4 * 1024 * 1024) {
      const full = await readFile(located.path)
      const parsed = readDocxText(full)
      if (parsed.ok) {
        return {
          ok: true,
          path: rel,
          size: located.size,
          bytesText: bytesText(located.size),
          kind: 'docx',
          mime: MIME_BY_EXT.docx,
          binary: false,
          editable: true,
          uploadable: true,
          truncated: false,
          text: parsed.text,
        }
      }
    }
    const limit = 128 * 1024
    const chunk = await readChunk(located.path, 0, limit)
    const buffer = Buffer.from(chunk.base64, 'base64')
    const info = classifyFile(rel, buffer)
    return {
      ok: true,
      path: rel,
      size: chunk.size,
      bytesText: bytesText(chunk.size),
      kind: info.kind,
      mime: info.mime,
      binary: info.binary,
      editable: info.editable,
      uploadable: info.uploadable,
      truncated: !chunk.eof,
      text: info.binary ? '' : buffer.toString('utf8'),
    }
  }

  /** Read the unified git diff (uncommitted or latest commit) and recent commits for one file. */
  const fileDiff = async (dir, relative) => {
    const rel = String(relative ?? '')
    if (ignoredRelative(rel)) return { ok: false, message: 'That path is outside the shared folder.' }
    const located = await resolveShareFile(dir, rel, settings.room)
    if (located === undefined) return { ok: false, message: 'No such file in this folder.' }
    const sample = await readChunk(located.path, 0, 4096)
    const info = classifyFile(rel, Buffer.from(sample.base64, 'base64'))

    const histResult = await git(dir, ['log', '-n', '10', '--format=%H%x1f%h%x1f%an%x1f%at%x1f%s', '--', rel])
    const history = histResult.ok
      ? histResult.stdout.split('\n').filter(line => line.trim() !== '').map((line) => {
        const [sha = '', short = '', author = '', at = '', subject = ''] = line.split('\x1f')
        return { sha, short, author, at: Number(at) * 1000, subject }
      })
      : []

    if (info.binary) {
      return { ok: true, path: rel, binary: true, kind: info.kind, diff: '', uncommitted: false, commit: history[0] ?? null, history }
    }

    const working = await git(dir, ['diff', '--unified=3', 'HEAD', '--', rel])
    if (working.ok && working.stdout.trim() !== '') {
      return { ok: true, path: rel, binary: false, kind: info.kind, diff: working.stdout, uncommitted: true, commit: history[0] ?? null, history }
    }

    if (history.length > 0) {
      const latest = await git(dir, ['show', '--format=', '--unified=3', history[0].sha, '--', rel])
      return {
        ok: true,
        path: rel,
        binary: false,
        kind: info.kind,
        diff: latest.ok ? latest.stdout : '',
        uncommitted: false,
        commit: history[0],
        history,
      }
    }

    return { ok: true, path: rel, binary: false, kind: info.kind, diff: '', uncommitted: false, commit: null, history: [] }
  }

  /** Save a manual text edit (including `.docx` paragraph text) or Office/PDF upload to one file and commit only that file under the speaker's name. */
  const saveShareFile = async (share, identity, relative, payload) => {
    const rel = String(relative ?? '').replace(/\\/g, '/').replace(/^\/+/, '')
    if (ignoredRelative(rel)) return { ok: false, code: 'bad-path', message: 'That path is not allowed.' }
    const isDocx = rel.toLowerCase().endsWith('.docx')
    let buffer
    if (typeof payload.base64 === 'string') {
      buffer = Buffer.from(payload.base64, 'base64')
    } else if (typeof payload.text === 'string') {
      buffer = isDocx ? buildDocx(payload.text) : Buffer.from(payload.text, 'utf8')
    } else {
      return { ok: false, code: 'empty', message: 'No file content was provided.' }
    }
    if (buffer.length > settings.room.maxFileBytes) {
      return { ok: false, code: 'too-large', message: `Files are limited to ${bytesText(settings.room.maxFileBytes)}.` }
    }
    const info = classifyFile(rel, buffer)
    if (info.kind === 'code') {
      return { ok: false, code: 'code-readonly', message: '代码文件仅支持通过 Git 或 DSH Agent 修改，不能直接手动覆盖。' }
    }
    const saved = await writeRegularFile(share.dir, rel, buffer)
    if (saved !== true) {
      return { ok: false, code: 'write-failed', message: 'Could not write that file safely.' }
    }

    let commit
    let commitError
    if (settings.git) {
      const repo = await ensureRepo(share.dir)
      if (repo.ok) {
        const added = await git(share.dir, ['add', '--', rel])
        if (added.ok) {
          const staged = await git(share.dir, ['diff', '--cached', '--name-only', '--', rel])
          if (staged.ok && staged.stdout.trim() !== '') {
            const who = guestIdentity(identity.name, identity.id)
            const note = String(payload.message ?? '').trim().replace(/\s+/g, ' ').slice(0, 60)
            const msg = note !== '' ? `colab(${who.name}): ${note}` : `colab(${who.name}): edit ${rel}`
            const committed = await git(
              share.dir,
              ['-c', 'commit.gpgsign=false', 'commit', '--only', '-q', '-m', msg, '--', rel],
              identityEnv(who),
            )
            if (committed.ok) {
              const log = await git(share.dir, ['log', '-1', '--format=%H%x1f%h%x1f%s'])
              const [sha = '', short = '', subject = ''] = log.ok ? log.stdout.trim().split('\x1f') : []
              commit = { sha, short, subject, files: 1, insertions: 0, deletions: 0 }
            } else {
              commitError = committed.stderr.trim() || committed.stdout.trim() || 'git commit failed'
            }
          }
        } else {
          commitError = added.stderr.trim() || 'git add failed'
        }
      }
    }
    emit(share.id, { type: 'state' })
    return { ok: true, path: rel, size: buffer.length, bytesText: bytesText(buffer.length), commit, commitError }
  }

  /** List files in one joined room (host manifest first, local directory fallback). */
  const roomFiles = async (roomId) => {
    const room = joined.rooms[String(roomId ?? '')]
    if (room === undefined) throw new Error('That room is not joined here.')
    try {
      const manifest = await peerJson(`${room.host}/room/manifest`, { method: 'GET' }, room.token)
      return { ok: true, source: 'host', files: manifest.files ?? [], totalBytes: manifest.totalBytes ?? 0, bytesText: bytesText(manifest.totalBytes ?? 0) }
    } catch {
      const local = await buildManifest(room.dir, settings.room)
      return { ok: true, source: 'local', files: local.files, totalBytes: local.totalBytes, bytesText: bytesText(local.totalBytes) }
    }
  }

  /** Preview one file in a joined room (from host, falling back to local copy). */
  const roomFilePreview = async (roomId, relative) => {
    const room = joined.rooms[String(roomId ?? '')]
    if (room === undefined) throw new Error('That room is not joined here.')
    const rel = String(relative ?? '')
    if (ignoredRelative(rel)) return { ok: false, message: 'That path is not previewable.' }
    try {
      if (rel.toLowerCase().endsWith('.docx')) {
        const raw = await fetch(`${room.host}/room/raw?path=${encodeURIComponent(rel)}`, {
          method: 'GET',
          headers: { authorization: `Bearer ${room.token}` },
          redirect: 'error',
          signal: AbortSignal.timeout(20000),
        })
        if (raw.ok) {
          const buf = await readLimited(raw, 4 * 1024 * 1024)
          const parsed = readDocxText(buf)
          if (parsed.ok) {
            return {
              ok: true,
              path: rel,
              size: buf.length,
              bytesText: bytesText(buf.length),
              kind: 'docx',
              mime: MIME_BY_EXT.docx,
              binary: false,
              editable: true,
              uploadable: true,
              truncated: false,
              text: parsed.text,
            }
          }
        }
      }
      const url = `${room.host}/room/file?path=${encodeURIComponent(rel)}&offset=0&limit=${String(128 * 1024)}`
      const chunk = await peerJson(url, { method: 'GET' }, room.token, 256 * 1024)
      const buffer = Buffer.from(String(chunk.base64 ?? ''), 'base64')
      const info = classifyFile(rel, buffer)
      return {
        ok: true,
        path: rel,
        size: chunk.size ?? buffer.length,
        bytesText: bytesText(chunk.size ?? buffer.length),
        kind: info.kind,
        mime: info.mime,
        binary: info.binary,
        editable: info.editable,
        uploadable: info.uploadable,
        truncated: chunk.eof !== true,
        text: info.binary ? '' : buffer.toString('utf8'),
      }
    } catch {
      return previewFile(room.dir, rel)
    }
  }

  /** Fetch git diff for one file from the host of a joined room. */
  const roomFileDiff = async (roomId, relative) => {
    const room = joined.rooms[String(roomId ?? '')]
    if (room === undefined) throw new Error('That room is not joined here.')
    const rel = String(relative ?? '')
    if (ignoredRelative(rel)) return { ok: false, message: 'That path is not allowed.' }
    return peerJson(`${room.host}/room/diff?path=${encodeURIComponent(rel)}`, { method: 'GET' }, room.token)
  }

  /** Save a manual text edit or uploaded binary file to the host and update the local snapshot copy. */
  const saveJoinedFile = async (roomId, payload) => {
    const room = joined.rooms[String(roomId ?? '')]
    if (room === undefined) throw new Error('That room is not joined here.')
    const result = await peerJson(`${room.host}/room/upload`, { method: 'POST', body: payload }, room.token)
    if (result.ok === true && typeof payload.path === 'string') {
      const isDocx = payload.path.toLowerCase().endsWith('.docx')
      const buffer = typeof payload.base64 === 'string'
        ? Buffer.from(payload.base64, 'base64')
        : isDocx
          ? buildDocx(String(payload.text ?? ''))
          : Buffer.from(String(payload.text ?? ''), 'utf8')
      await writeRegularFile(room.dir, payload.path, buffer).catch(() => false)
    }
    return result
  }

  /** Push one locally edited file (e.g. edited in Word/Excel/PowerPoint) from the participant's folder back to the host. */
  const pushLocalFile = async (roomId, relative, message) => {
    const room = joined.rooms[String(roomId ?? '')]
    if (room === undefined) throw new Error('That room is not joined here.')
    const rel = String(relative ?? '')
    const located = await resolveShareFile(room.dir, rel, settings.room)
    if (located === undefined) throw new Error('That file does not exist in your local folder.')
    const buffer = await readFile(located.path)
    return peerJson(
      `${room.host}/room/upload`,
      { method: 'POST', body: { path: rel, base64: buffer.toString('base64'), message } },
      room.token,
    )
  }

  /** Look up one joined room record by id. */
  const joinedRoomOf = (roomId) => joined.rooms[String(roomId ?? '')]

  /** Resolve one room bearer token to its share and member. */
  const findMember = (token) => {
    for (const share of Object.values(store.state.shares ?? {})) {
      if (!isRecord(share)) continue
      const member = memberOf(share, token)
      if (member !== undefined) return { share, member }
    }
    return undefined
  }

  return {
    shareOf,
    guestByToken,
    createShare,
    removeShare,
    submit,
    cancelShare,
    status,
    resumeQueues,
    originState,
    createInvite,
    roomJoin,
    memberOf,
    roomState,
    roomOf,
    joinRoom,
    listRooms,
    syncRoom,
    requestRoom,
    cancelRoom,
    leaveRoom,
    roomFiles,
    roomFilePreview,
    roomFileDiff,
    saveJoinedFile,
    pushLocalFile,
    joinedRoomOf,
    previewFile,
    fileDiff,
    saveShareFile,
    subscribe,
    emit,
    chatMessage,
    findMember,
    shareForSession,
    shareView,
    logCommits,
    revertCommit,
    controller,
    state: store.state,
    store,
    save: store.save,
    flush: store.flush,
  }
}

/** Register every route this plugin owns. */
function registerRoutes(ctx, runtime, settings) {
  /** Bodyless owner action wrapper: parse JSON, answer JSON. */
  const ownerAction = (handle) => async (req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST' })
      res.end()
      return
    }
    const body = await readJsonBody(req)
    if (body === undefined) {
      sendJson(res, 400, { ok: false, code: 'bad-json', message: 'The request body is not JSON.' })
      return
    }
    try {
      sendJson(res, 200, await handle(body))
    } catch (error) {
      sendJson(res, 500, { ok: false, code: 'internal', message: messageOf(error) })
    }
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/status`,
    resource: async () => Response.json(await runtime.status(), { headers: { 'cache-control': 'no-store' } }),
  }), 'dsh-colab: status route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/share`,
    handler: ownerAction(async (body) => {
      const created = runtime.createShare(body.dir, body.label, body.guestName)
      if (created.ok !== true) return { ok: false, code: created.code, message: created.message }
      const origin = (await runtime.status()).origin
      return {
        ok: true,
        share: runtime.shareView(created.share),
        url: guestLink(origin.guest, created.share.id, created.guest.token),
      }
    }),
  }), 'dsh-colab: share route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/guest`,
    handler: ownerAction(async (body) => {
      const share = runtime.shareOf(String(body.shareId ?? ''))
      if (share === undefined) return { ok: false, code: 'no-share', message: 'That share is gone.' }
      const guest = {
        id: newId('guest'),
        name: String(body.name ?? '').trim() || 'guest',
        token: randomBytes(18).toString('base64url'),
        createdAt: Date.now(),
      }
      share.guests[guest.id] = guest
      runtime.save()
      runtime.flush()
      const origin = (await runtime.status()).origin
      return { ok: true, guest: { id: guest.id, name: guest.name }, url: guestLink(origin.guest, share.id, guest.token) }
    }),
  }), 'dsh-colab: guest route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/pause`,
    handler: ownerAction(async (body) => {
      const share = runtime.shareOf(String(body.shareId ?? ''))
      if (share === undefined) return { ok: false, code: 'no-share', message: 'That share is gone.' }
      share.paused = body.paused === true
      runtime.save()
      return { ok: true, share: runtime.shareView(share) }
    }),
  }), 'dsh-colab: pause route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/revoke`,
    handler: ownerAction(async (body) => {
      const shareId = String(body.shareId ?? '')
      if (runtime.removeShare(shareId) !== true) {
        return { ok: false, code: 'no-share', message: 'That share is gone.' }
      }
      return { ok: true }
    }),
  }), 'dsh-colab: revoke route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/history`,
    resource: async (request) => {
      const shareId = new URL(request.url).searchParams.get('shareId') ?? ''
      const share = runtime.shareOf(shareId)
      if (share === undefined) return Response.json({ ok: false, code: 'no-share' }, { status: 404 })
      return Response.json({ ok: true, commits: await runtime.logCommits(share.dir) })
    },
  }), 'dsh-colab: history route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/invite`,
    handler: ownerAction(async (body) => {
      const share = runtime.shareOf(String(body.shareId ?? ''))
      if (share === undefined) return { ok: false, code: 'no-share', message: 'That share is gone.' }
      const invite = runtime.createInvite(share)
      return { ok: true, invite: invite.invite, hint: invite.hint, origin: invite.origin }
    }),
  }), 'dsh-colab: invite route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/revert`,
    handler: ownerAction(async (body) => {
      const share = runtime.shareOf(String(body.shareId ?? ''))
      if (share === undefined) return { ok: false, code: 'no-share', message: 'That share is gone.' }
      const sha = String(body.sha ?? '')
      if (!/^[0-9a-f]{7,40}$/i.test(sha)) return { ok: false, code: 'bad-sha', message: 'Pick a commit from the history.' }
      const reverted = await runtime.revertCommit(share.dir, sha, { name: 'DSH Colab', email: 'colab@dsh.local' })
      if (reverted.ok !== true) return { ok: false, code: 'revert-failed', message: reverted.reason }
      return { ok: true, commit: reverted }
    }),
  }), 'dsh-colab: revert route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: `${ROUTE_PREFIX}/p`,
    auth: 'anonymous',
    handler: (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET' })
        res.end()
        return
      }
      const url = new URL(req.url ?? '/', 'http://placeholder')
      const shareId = url.pathname.slice(`${ROUTE_PREFIX}/p/`.length)
      const share = runtime.shareOf(shareId)
      if (share === undefined) {
        sendHtml(res, 404, guestPage({ missing: true }))
        return
      }
      const guest = runtime.guestByToken(share, url.searchParams.get('k') ?? '')
      if (guest === undefined) {
        sendHtml(res, 403, guestPage({ forbidden: true }))
        return
      }
      sendHtml(res, 200, guestPage({
        share: { id: share.id, label: share.label, paused: share.paused === true },
        guest: { name: guest.name },
        apiPath: `${ROUTE_PREFIX}/x/${share.id}`,
        token: guest.token,
      }))
    },
  }), 'dsh-colab: guest page route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: `${ROUTE_PREFIX}/x`,
    auth: 'anonymous',
    handler: async (req, res) => {
      if (req.method !== 'POST') {
        res.writeHead(405, { allow: 'POST' })
        res.end()
        return
      }
      const url = new URL(req.url ?? '/', 'http://placeholder')
      const shareId = url.pathname.slice(`${ROUTE_PREFIX}/x/`.length)
      const share = runtime.shareOf(shareId)
      if (share === undefined) {
        sendJson(res, 404, { ok: false, code: 'no-share', message: 'This share ended.' })
        return
      }
      const guest = runtime.guestByToken(share, url.searchParams.get('k') ?? '')
      if (guest === undefined) {
        sendJson(res, 403, { ok: false, code: 'forbidden', message: 'This link is no longer valid.' })
        return
      }
      const body = await readJsonBody(req, UPLOAD_BODY_LIMIT)
      if (body === undefined) {
        sendJson(res, 400, { ok: false, code: 'bad-json', message: 'Read the page again.' })
        return
      }
      const op = String(body.op ?? 'state')
      if (op === 'state') {
        sendJson(res, 200, {
          ok: true,
          share: { label: share.label, paused: share.paused === true },
          guest: { name: guest.name },
          requests: (share.requests ?? []).slice(-80).map(runtime.chatMessage),
        })
        return
      }
      if (op === 'submit') {
        const result = runtime.submit(share, guest, body.text)
        sendJson(res, result.ok === true ? 200 : 409, result)
        return
      }
      if (op === 'cancel') {
        sendJson(res, 200, runtime.cancelShare(share))
        return
      }
      if (op === 'files') {
        const manifest = await buildManifest(share.dir, settings.room)
        sendJson(res, 200, { ok: true, files: manifest.files, totalBytes: manifest.totalBytes, bytesText: bytesText(manifest.totalBytes) })
        return
      }
      if (op === 'file') {
        sendJson(res, 200, await runtime.previewFile(share.dir, body.path))
        return
      }
      if (op === 'diff') {
        sendJson(res, 200, await runtime.fileDiff(share.dir, body.path))
        return
      }
      if (op === 'save') {
        const result = await runtime.saveShareFile(share, guest, body.path, body)
        sendJson(res, result.ok === true ? 200 : 400, result)
        return
      }
      sendJson(res, 400, { ok: false, code: 'bad-op', message: 'Unknown request.' })
    },
  }), 'dsh-colab: guest api route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: `${ROUTE_PREFIX}/raw`,
    auth: 'anonymous',
    handler: async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET' })
        res.end()
        return
      }
      const url = new URL(req.url ?? '/', 'http://placeholder')
      const shareId = url.pathname.slice(`${ROUTE_PREFIX}/raw/`.length)
      const share = runtime.shareOf(shareId)
      if (share === undefined) { sendJson(res, 404, { ok: false, message: 'This share ended.' }); return }
      const guest = runtime.guestByToken(share, url.searchParams.get('k') ?? '')
      if (guest === undefined) { sendJson(res, 403, { ok: false, message: 'This link is no longer valid.' }); return }
      await sendRawFile(res, share.dir, url.searchParams.get('path') ?? '', settings.room, url.searchParams.get('download') === '1')
    },
  }), 'dsh-colab: guest raw route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: `${ROUTE_PREFIX}/s`,
    auth: 'anonymous',
    handler: (req, res) => {
      if (req.method !== 'GET') {
        res.writeHead(405, { allow: 'GET' })
        res.end()
        return
      }
      const url = new URL(req.url ?? '/', 'http://placeholder')
      const shareId = url.pathname.slice(`${ROUTE_PREFIX}/s/`.length)
      const share = runtime.shareOf(shareId)
      if (share === undefined) {
        sendJson(res, 404, { ok: false, code: 'no-share', message: 'This share ended.' })
        return
      }
      const guest = runtime.guestByToken(share, url.searchParams.get('k') ?? '')
      if (guest === undefined) {
        sendJson(res, 403, { ok: false, code: 'forbidden', message: 'This link is no longer valid.' })
        return
      }
      openSse(req, res, runtime, share.id, () => ({
        ok: true,
        share: { label: share.label, paused: share.paused === true },
        guest: { name: guest.name },
        requests: (share.requests ?? []).slice(-80).map(runtime.chatMessage),
      }))
    },
  }), 'dsh-colab: guest sse route')
}

/** Send raw bytes of one regular file with its proper Content-Type (for PDF iframe, images, downloads). */
async function sendRawFile(res, dir, relative, limits, download) {
  const rel = String(relative ?? '')
  const located = await resolveShareFile(dir, rel, limits)
  if (located === undefined) {
    sendJson(res, 404, { ok: false, message: 'No such file in this share.' })
    return
  }
  const bytes = await readFile(located.path)
  const info = classifyFile(rel, bytes)
  const filename = (rel.split('/').pop() || 'file').replace(/["\r\n]/g, '_')
  res.writeHead(200, {
    'content-type': info.mime,
    'content-length': bytes.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-disposition': `${download ? 'attachment' : 'inline'}; filename="${encodeURIComponent(filename)}"`,
  })
  res.end(bytes)
}

/** Proxy raw bytes from a remote host's /room/raw endpoint (falls back to local copy). */
async function proxyRoomRaw(res, room, relative, limits, download) {
  const rel = String(relative ?? '')
  if (ignoredRelative(rel)) {
    sendJson(res, 404, { ok: false, message: 'No such file in this share.' })
    return
  }
  try {
    const url = `${room.host}/room/raw?path=${encodeURIComponent(rel)}${download ? '&download=1' : ''}`
    const upstream = await fetch(url, {
      method: 'GET',
      headers: { authorization: `Bearer ${room.token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    })
    if (upstream.ok) {
      const bytes = await readLimited(upstream, limits.maxFileBytes)
      const info = classifyFile(rel, bytes)
      const filename = (rel.split('/').pop() || 'file').replace(/["\r\n]/g, '_')
      res.writeHead(200, {
        'content-type': upstream.headers.get('content-type') || info.mime,
        'content-length': bytes.length,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'content-disposition': `${download ? 'attachment' : 'inline'}; filename="${encodeURIComponent(filename)}"`,
      })
      res.end(bytes)
      return
    }
  } catch {
    // Fall through to local snapshot copy.
  }
  await sendRawFile(res, room.dir, rel, limits, download)
}

/** Local page plus either the x-colab-local header or ?s= query secret (for GET iframe/img/download). */
function isLocalRaw(req, url, secret) {
  if (!isLocalPage(req)) return false
  const header = req.headers['x-colab-local']
  if (typeof header === 'string' && sameSecret(header, secret)) return true
  const query = url.searchParams.get('s') ?? ''
  return query !== '' && sameSecret(query, secret)
}

/** Stream live chat state and token deltas over Server-Sent Events. */
function openSse(req, res, runtime, shareId, buildState) {
  req.socket?.setNoDelay?.(true)
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'content-encoding': 'identity',
    'cache-control': 'no-cache, no-transform',
    'x-accel-buffering': 'no',
  })
  res.flushHeaders?.()
  const writeEvent = (name, payload) => {
    if (res.writableEnded || res.destroyed) return
    res.write(`event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`)
  }
  res.write(': ok\n\n')
  writeEvent('state', buildState())
  const unsubscribe = runtime.subscribe(shareId, (event) => {
    if (event.type === 'delta') {
      writeEvent('delta', event)
    } else {
      writeEvent('state', buildState())
    }
  })
  const heartbeat = setInterval(() => {
    if (res.writableEnded || res.destroyed) return
    res.write(': ping\n\n')
  }, 15000)
  const close = () => {
    clearInterval(heartbeat)
    unsubscribe()
  }
  req.on('close', close)
  res.on('close', close)
}

/** Proxy a remote host's /room/events SSE stream to the local participant browser. */
async function proxyRoomEvents(req, res, room) {
  const abort = new AbortController()
  req.on('close', () => abort.abort())
  let upstream
  try {
    upstream = await fetch(`${room.host}/room/events`, {
      method: 'GET',
      headers: { authorization: `Bearer ${room.token}`, accept: 'text/event-stream' },
      redirect: 'error',
      signal: abort.signal,
    })
  } catch (error) {
    if (!res.headersSent) sendJson(res, 502, { ok: false, message: messageOf(error) })
    return
  }
  if (!upstream.ok || !upstream.body) {
    if (!res.headersSent) sendJson(res, upstream.status || 502, { ok: false, message: `Host stream answered HTTP ${String(upstream.status)}.` })
    return
  }
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'content-encoding': 'identity',
    'cache-control': 'no-cache, no-transform',
    'x-accel-buffering': 'no',
  })
  res.flushHeaders?.()
  const reader = upstream.body.getReader()
  try {
    for (;;) {
      const step = await reader.read()
      if (step.done) break
      if (res.writableEnded || res.destroyed) break
      res.write(Buffer.from(step.value))
    }
  } catch {
    // Client disconnected or upstream closed.
  } finally {
    await reader.cancel().catch(() => {})
    if (!res.writableEnded) res.end()
  }
}

/** Whether a socket address is this machine's loopback. */
function isLoopbackAddress(address) {
  const value = String(address ?? '')
  return value === '::1' || value === '::ffff:127.0.0.1' || value.startsWith('127.')
}

/** Whether the Host header names this machine's loopback. */
function isLoopbackHost(hostHeader) {
  const host = String(hostHeader ?? '').trim().toLowerCase()
  if (host === '') return false
  const name = host.startsWith('[')
    ? host.slice(1, host.indexOf(']'))
    : host.replace(/:\d+$/, '')
  return name === '127.0.0.1' || name === 'localhost' || name === '::1'
}

/** Loopback peer and a loopback Host header. DNS rebinding fails the Host check. */
function isLocalPage(req) {
  return isLoopbackAddress(req.socket.remoteAddress) && isLoopbackHost(req.headers.host)
}

/** Local page plus the per-process header the owner and join pages embed. */
function isLocalApi(req, secret) {
  const header = req.headers['x-colab-local']
  return isLocalPage(req) && typeof header === 'string' && sameSecret(header, secret)
}
function bearerToken(req) {
  const header = req.headers.authorization
  if (typeof header !== 'string') return undefined
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match === null ? undefined : match[1]
}

/** The address this machine should advertise to peers. */
function preferredAddress() {
  const score = (ip) => (ip.startsWith('100.') ? 0 : ip.startsWith('192.168.') ? 1 : ip.startsWith('10.') ? 2 : ip.startsWith('172.') ? 3 : 4)
  return [...localAddresses()].sort((left, right) => score(left) - score(right))[0]
}

/**
 * Start the plugin's own HTTP listener.
 *
 * This surface exists so links and rooms work without rebinding the DSH
 * WebServer (`--host`) or restarting it: it serves the guest pages, the room
 * protocol, and the loopback-only owner/participant pages.
 * @param runtime - share runtime.
 * @param settings - normalized config.
 * @returns disposer that closes the listener.
 */
function startSurface(runtime, settings, localSecret) {
  if (!settings.listen.enabled) {
    if (settings.publicUrl !== undefined) runtime.originState.base = settings.publicUrl
    return () => {}
  }

  const defaultsDir = join(dirname(settings.stateFile), 'rooms')

  const baseOrigin = () => {
    if (settings.publicUrl !== undefined) return settings.publicUrl
    const address = server.address()
    if (address === null || typeof address === 'string') return ''
    const host = settings.listen.host === '0.0.0.0' || settings.listen.host === '::'
      ? preferredAddress() ?? '127.0.0.1'
      : settings.listen.host
    return `http://${host.includes(':') ? `[${host}]` : host}:${String(address.port)}`
  }

  /** One JSON body, or undefined. */
  const bodyOf = async (req) => readJsonBody(req)

  const handle = async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://placeholder')
    const path = url.pathname
    const method = req.method ?? 'GET'

    if (path === '/health' && method === 'GET') {
      sendJson(res, 200, { ok: true, protocol: ROOM_PROTOCOL, plugin: 'dsh-colab' })
      return
    }

    if (path === '/admin' && method === 'GET') {
      if (!isLocalPage(req)) {
        sendHtml(res, 403, '<!doctype html><meta charset="utf-8"><p>The owner page is local-only.</p>')
        return
      }
      sendHtml(res, 200, adminPage(runtime.originState.base ?? baseOrigin(), localSecret))
      return
    }

    if (path === '/admin/api/raw' && method === 'GET') {
      if (!isLocalRaw(req, url, localSecret)) {
        sendJson(res, 403, { ok: false, message: 'The owner API is local-only.' })
        return
      }
      const share = runtime.shareOf(url.searchParams.get('shareId') ?? '')
      if (share === undefined) { sendJson(res, 404, { ok: false, message: 'That share is gone.' }); return }
      await sendRawFile(res, share.dir, url.searchParams.get('path') ?? '', settings.room, url.searchParams.get('download') === '1')
      return
    }

    if (path.startsWith('/admin/api/')) {
      if (!isLocalApi(req, localSecret)) {
        sendJson(res, 403, { ok: false, message: 'The owner API is local-only.' })
        return
      }
      const op = path.slice('/admin/api/'.length)
      if (op === 'events' && method === 'GET') {
        const share = runtime.shareOf(url.searchParams.get('shareId') ?? '')
        if (share === undefined) {
          sendJson(res, 404, { ok: false, message: 'That share is gone.' })
          return
        }
        openSse(req, res, runtime, share.id, () => ({
          ok: true,
          share: { id: share.id, label: share.label, paused: share.paused === true },
          requests: (share.requests ?? []).slice(-80).map(runtime.chatMessage),
        }))
        return
      }
      try {
        sendJson(res, 200, await adminOp(runtime, settings, op, url, req))
      } catch (error) {
        sendJson(res, 400, { ok: false, message: messageOf(error) })
      }
      return
    }

    if (path === '/join' && method === 'GET') {
      if (!isLocalPage(req)) {
        sendHtml(res, 403, '<!doctype html><meta charset="utf-8"><p>The join page is local-only.</p>')
        return
      }
      sendHtml(res, 200, joinPage({ dir: join(defaultsDir, 'room'), name: '', localSecret }))
      return
    }

    if (path === '/joined/api/raw' && method === 'GET') {
      if (!isLocalRaw(req, url, localSecret)) {
        sendJson(res, 403, { ok: false, message: 'The participant API is local-only.' })
        return
      }
      const room = runtime.joinedRoomOf(url.searchParams.get('roomId') ?? '')
      if (room === undefined) { sendJson(res, 404, { ok: false, message: 'That room is not joined here.' }); return }
      await proxyRoomRaw(res, room, url.searchParams.get('path') ?? '', settings.room, url.searchParams.get('download') === '1')
      return
    }

    if (path.startsWith('/joined/api/')) {
      if (!isLocalApi(req, localSecret)) {
        sendJson(res, 403, { ok: false, message: 'The participant API is local-only.' })
        return
      }
      const op = path.slice('/joined/api/'.length)
      if (op === 'events' && method === 'GET') {
        const room = runtime.joinedRoomOf(url.searchParams.get('roomId') ?? '')
        if (room === undefined) {
          sendJson(res, 404, { ok: false, message: 'That room is not joined here.' })
          return
        }
        await proxyRoomEvents(req, res, room)
        return
      }
      try {
        sendJson(res, 200, await joinedOp(runtime, op, url, req))
      } catch (error) {
        sendJson(res, 400, { ok: false, message: messageOf(error) })
      }
      return
    }

    if (path.startsWith(`${ROUTE_PREFIX}/p/`) && (method === 'GET' || method === 'HEAD')) {
      const shareId = path.slice(`${ROUTE_PREFIX}/p/`.length)
      const share = runtime.shareOf(shareId)
      if (share === undefined) {
        sendHtml(res, 404, guestPage({ missing: true }))
        return
      }
      const guest = runtime.guestByToken(share, url.searchParams.get('k') ?? '')
      const memberToken = url.searchParams.get('k') ?? ''
      const roomMember = guest === undefined ? runtime.memberOf(share, memberToken) : undefined
      if (guest === undefined && roomMember === undefined) {
        sendHtml(res, 403, guestPage({ forbidden: true }))
        return
      }
      sendHtml(res, 200, guestPage({
        share: { id: share.id, label: share.label, paused: share.paused === true },
        guest: { name: guest !== undefined ? guest.name : roomMember.name },
        apiPath: `${ROUTE_PREFIX}/x/${share.id}`,
        token: guest !== undefined ? guest.token : memberToken,
      }))
      return
    }

    if (path.startsWith(`${ROUTE_PREFIX}/x/`) && method === 'POST') {
      const shareId = path.slice(`${ROUTE_PREFIX}/x/`.length)
      const share = runtime.shareOf(shareId)
      if (share === undefined) {
        sendJson(res, 404, { ok: false, code: 'no-share', message: 'This share ended.' })
        return
      }
      const token = url.searchParams.get('k') ?? ''
      const guest = runtime.guestByToken(share, token)
      const member = guest === undefined ? runtime.memberOf(share, token) : undefined
      if (guest === undefined && member === undefined) {
        sendJson(res, 403, { ok: false, code: 'forbidden', message: 'This link is no longer valid.' })
        return
      }
      const body = await readJsonBody(req, UPLOAD_BODY_LIMIT)
      if (body === undefined) {
        sendJson(res, 400, { ok: false, code: 'bad-json', message: 'Read the page again.' })
        return
      }
      const identity = guest !== undefined ? guest : { id: member.id, name: member.name }
      const op = String(body.op ?? 'state')
      if (op === 'state') {
        sendJson(res, 200, {
          ok: true,
          share: { label: share.label, paused: share.paused === true },
          guest: { name: identity.name },
          requests: (share.requests ?? []).slice(-80).map(runtime.chatMessage),
        })
        return
      }
      if (op === 'submit') {
        const result = runtime.submit(share, identity, body.text)
        sendJson(res, result.ok === true ? 200 : 409, result)
        return
      }
      if (op === 'cancel') {
        sendJson(res, 200, runtime.cancelShare(share))
        return
      }
      if (op === 'files') {
        const manifest = await buildManifest(share.dir, settings.room)
        sendJson(res, 200, { ok: true, files: manifest.files, totalBytes: manifest.totalBytes, bytesText: bytesText(manifest.totalBytes) })
        return
      }
      if (op === 'file') {
        sendJson(res, 200, await runtime.previewFile(share.dir, body.path))
        return
      }
      if (op === 'diff') {
        sendJson(res, 200, await runtime.fileDiff(share.dir, body.path))
        return
      }
      if (op === 'save') {
        const result = await runtime.saveShareFile(share, identity, body.path, body)
        sendJson(res, result.ok === true ? 200 : 400, result)
        return
      }
      sendJson(res, 400, { ok: false, code: 'bad-op', message: 'Unknown request.' })
      return
    }

    if (path.startsWith(`${ROUTE_PREFIX}/raw/`) && (method === 'GET' || method === 'HEAD')) {
      const shareId = path.slice(`${ROUTE_PREFIX}/raw/`.length)
      const share = runtime.shareOf(shareId)
      if (share === undefined) { sendJson(res, 404, { ok: false, message: 'This share ended.' }); return }
      const token = url.searchParams.get('k') ?? ''
      const guest = runtime.guestByToken(share, token)
      const member = guest === undefined ? runtime.memberOf(share, token) : undefined
      if (guest === undefined && member === undefined) { sendJson(res, 403, { ok: false, message: 'This link is no longer valid.' }); return }
      await sendRawFile(res, share.dir, url.searchParams.get('path') ?? '', settings.room, url.searchParams.get('download') === '1')
      return
    }

    if (path.startsWith(`${ROUTE_PREFIX}/s/`) && method === 'GET') {
      const shareId = path.slice(`${ROUTE_PREFIX}/s/`.length)
      const share = runtime.shareOf(shareId)
      if (share === undefined) {
        sendJson(res, 404, { ok: false, code: 'no-share', message: 'This share ended.' })
        return
      }
      const token = url.searchParams.get('k') ?? ''
      const guest = runtime.guestByToken(share, token)
      const member = guest === undefined ? runtime.memberOf(share, token) : undefined
      if (guest === undefined && member === undefined) {
        sendJson(res, 403, { ok: false, code: 'forbidden', message: 'This link is no longer valid.' })
        return
      }
      const identity = guest !== undefined ? guest : { id: member.id, name: member.name }
      openSse(req, res, runtime, share.id, () => ({
        ok: true,
        share: { label: share.label, paused: share.paused === true },
        guest: { name: identity.name },
        requests: (share.requests ?? []).slice(-80).map(runtime.chatMessage),
      }))
      return
    }

    if (path === '/room/join' && method === 'POST') {
      const body = await bodyOf(req)
      if (body === undefined) {
        sendJson(res, 400, { ok: false, message: 'The join body is not JSON.' })
        return
      }
      const result = await runtime.roomJoin(body.roomId, body.secret, body.name)
      sendJson(res, result.ok === true ? 200 : 403, result)
      return
    }

    if (path === '/room/manifest' && method === 'GET') {
      const found = runtime.findMember(bearerToken(req))
      if (found === undefined) {
        sendJson(res, 403, { ok: false, message: 'This member token is not valid any more.' })
        return
      }
      sendJson(res, 200, { ok: true, protocol: ROOM_PROTOCOL, ...(await buildManifest(found.share.dir, settings.room)) })
      return
    }

    if (path === '/room/file' && method === 'GET') {
      const found = runtime.findMember(bearerToken(req))
      if (found === undefined) {
        sendJson(res, 403, { ok: false, message: 'This member token is not valid any more.' })
        return
      }
      const relative = url.searchParams.get('path') ?? ''
      const located = await resolveShareFile(found.share.dir, relative, settings.room)
      if (located === undefined) {
        sendJson(res, 404, { ok: false, message: 'No such file in this share.' })
        return
      }
      const offset = Number.parseInt(url.searchParams.get('offset') ?? '0', 10)
      const chunk = await readChunk(located.path, offset, Number.parseInt(url.searchParams.get('limit') ?? '', 10) || undefined)
      sendJson(res, 200, { ok: true, ...chunk })
      return
    }

    if (path === '/room/raw' && method === 'GET') {
      const found = runtime.findMember(bearerToken(req))
      if (found === undefined) { sendJson(res, 403, { ok: false, message: 'This member token is not valid any more.' }); return }
      await sendRawFile(res, found.share.dir, url.searchParams.get('path') ?? '', settings.room, url.searchParams.get('download') === '1')
      return
    }

    if (path === '/room/diff' && method === 'GET') {
      const found = runtime.findMember(bearerToken(req))
      if (found === undefined) { sendJson(res, 403, { ok: false, message: 'This member token is not valid any more.' }); return }
      sendJson(res, 200, await runtime.fileDiff(found.share.dir, url.searchParams.get('path') ?? ''))
      return
    }

    if (path === '/room/upload' && method === 'POST') {
      const found = runtime.findMember(bearerToken(req))
      if (found === undefined) { sendJson(res, 403, { ok: false, message: 'This member token is not valid any more.' }); return }
      const body = await readJsonBody(req, UPLOAD_BODY_LIMIT)
      if (body === undefined) { sendJson(res, 400, { ok: false, message: 'The upload body is not valid JSON.' }); return }
      const result = await runtime.saveShareFile(found.share, { id: found.member.id, name: found.member.name }, body.path, body)
      sendJson(res, result.ok === true ? 200 : 400, result)
      return
    }

    if (path === '/room/state' && method === 'GET') {
      const found = runtime.findMember(bearerToken(req))
      if (found === undefined) {
        sendJson(res, 403, { ok: false, message: 'This member token is not valid any more.' })
        return
      }
      sendJson(res, 200, runtime.roomState(found.share, found.member))
      return
    }

    if (path === '/room/events' && method === 'GET') {
      const found = runtime.findMember(bearerToken(req))
      if (found === undefined) {
        sendJson(res, 403, { ok: false, message: 'This member token is not valid any more.' })
        return
      }
      openSse(req, res, runtime, found.share.id, () => runtime.roomState(found.share, found.member))
      return
    }

    if (path === '/room/request' && method === 'POST') {
      const found = runtime.findMember(bearerToken(req))
      if (found === undefined) {
        sendJson(res, 403, { ok: false, message: 'This member token is not valid any more.' })
        return
      }
      const body = await bodyOf(req)
      if (body === undefined) {
        sendJson(res, 400, { ok: false, message: 'The request body is not JSON.' })
        return
      }
      const result = runtime.submit(found.share, { id: found.member.id, name: found.member.name }, body.text)
      sendJson(res, result.ok === true ? 200 : 409, result)
      return
    }

    if (path === '/room/cancel' && method === 'POST') {
      const found = runtime.findMember(bearerToken(req))
      if (found === undefined) {
        sendJson(res, 403, { ok: false, message: 'This member token is not valid any more.' })
        return
      }
      sendJson(res, 200, runtime.cancelShare(found.share))
      return
    }

    sendJson(res, 404, { ok: false, code: 'not-found', message: 'No such route.' })
  }

  const server = createServer((req, res) => {
    void handle(req, res).catch((error) => {
      if (res.headersSent) {
        res.destroy()
        return
      }
      sendJson(res, 500, { ok: false, message: isLoopbackAddress(req.socket.remoteAddress) ? messageOf(error) : 'The request failed.' })
    })
  })

  server.on('error', (error) => {
    console.warn(`[colab] listener ${settings.listen.host}:${String(settings.listen.port)} unavailable: ${messageOf(error)}`)
  })
  server.listen(settings.listen.port, settings.listen.host, () => {
    const origin = baseOrigin()
    if (origin !== '') runtime.originState.base = origin
    console.log(`[colab] sharing surface: ${origin} (guest pages, room protocol, /admin, /join)`)
  })

  return () => {
    try {
      server.close()
    } catch {
      // Already closed.
    }
  }
}

/** Owner operations shared by the admin page and the DSH routes. */
async function adminOp(runtime, settings, op, url, req) {
  if (op === 'status') return runtime.status()
  const body = op === 'history' || op === 'files' || op === 'file' || op === 'diff'
    ? {}
    : await readJsonBody(req, op === 'save' ? UPLOAD_BODY_LIMIT : BODY_LIMIT)
  if (body === undefined) return { ok: false, message: 'The request body is not JSON.' }

  if (op === 'files') {
    const share = runtime.shareOf(url.searchParams.get('shareId') ?? '')
    if (share === undefined) return { ok: false, message: 'That share is gone.' }
    const manifest = await buildManifest(share.dir, settings.room)
    return { ok: true, files: manifest.files, totalBytes: manifest.totalBytes, bytesText: bytesText(manifest.totalBytes) }
  }
  if (op === 'file') {
    const share = runtime.shareOf(url.searchParams.get('shareId') ?? '')
    if (share === undefined) return { ok: false, message: 'That share is gone.' }
    return runtime.previewFile(share.dir, url.searchParams.get('path') ?? '')
  }
  if (op === 'diff') {
    const share = runtime.shareOf(url.searchParams.get('shareId') ?? '')
    if (share === undefined) return { ok: false, message: 'That share is gone.' }
    return runtime.fileDiff(share.dir, url.searchParams.get('path') ?? '')
  }
  if (op === 'save') {
    const share = runtime.shareOf(String(body.shareId ?? ''))
    if (share === undefined) return { ok: false, message: 'That share is gone.' }
    return runtime.saveShareFile(share, { id: 'owner', name: String(body.name ?? '').trim() || 'Owner' }, body.path, body)
  }
  if (op === 'chat') {
    const share = runtime.shareOf(String(body.shareId ?? ''))
    if (share === undefined) return { ok: false, message: 'That share is gone.' }
    const ownerName = String(body.name ?? '').trim().slice(0, 60) || 'Owner'
    return runtime.submit(share, { id: 'owner', name: ownerName }, body.text)
  }
  if (op === 'cancel') {
    const share = runtime.shareOf(String(body.shareId ?? ''))
    if (share === undefined) return { ok: false, message: 'That share is gone.' }
    return runtime.cancelShare(share)
  }

  if (op === 'share') {
    const created = runtime.createShare(body.dir, body.label, body.guestName)
    if (created.ok !== true) return { ok: false, message: created.message }
    const base = runtime.originState.base ?? ''
    return { ok: true, share: runtime.shareView(created.share), url: guestLink(base, created.share.id, created.guest.token) }
  }
  if (op === 'guest') {
    const share = runtime.shareOf(String(body.shareId ?? ''))
    if (share === undefined) return { ok: false, message: 'That share is gone.' }
    const guest = { id: newId('guest'), name: String(body.name ?? '').trim() || 'guest', token: newToken(18), createdAt: Date.now() }
    share.guests[guest.id] = guest
    runtime.save()
    runtime.flush()
    return { ok: true, url: guestLink(runtime.originState.base ?? '', share.id, guest.token) }
  }
  if (op === 'pause') {
    const share = runtime.shareOf(String(body.shareId ?? ''))
    if (share === undefined) return { ok: false, message: 'That share is gone.' }
    share.paused = body.paused === true
    runtime.save()
    return { ok: true, share: runtime.shareView(share) }
  }
  if (op === 'restrict') {
    const share = runtime.shareOf(String(body.shareId ?? ''))
    if (share === undefined) return { ok: false, message: 'That share is gone.' }
    share.folderOnly = body.folderOnly !== false
    runtime.save()
    return { ok: true, share: runtime.shareView(share) }
  }
  if (op === 'revoke') {
    if (runtime.removeShare(String(body.shareId ?? '')) !== true) return { ok: false, message: 'That share is gone.' }
    return { ok: true }
  }
  if (op === 'history') {
    const share = runtime.shareOf(url.searchParams.get('shareId') ?? '')
    if (share === undefined) return { ok: false, message: 'That share is gone.' }
    return { ok: true, commits: await runtime.logCommits(share.dir) }
  }
  if (op === 'revert') {
    const share = runtime.shareOf(String(body.shareId ?? ''))
    if (share === undefined) return { ok: false, message: 'That share is gone.' }
    const sha = String(body.sha ?? '')
    if (!/^[0-9a-f]{7,40}$/i.test(sha)) return { ok: false, message: 'Pick a commit from the history.' }
    const reverted = await runtime.revertCommit(share.dir, sha, { name: 'DSH Colab', email: 'colab@dsh.local' })
    return reverted.ok === true ? { ok: true, commit: reverted } : { ok: false, message: reverted.reason }
  }
  if (op === 'invite') {
    const share = runtime.shareOf(String(body.shareId ?? ''))
    if (share === undefined) return { ok: false, message: 'That share is gone.' }
    const invite = runtime.createInvite(share)
    return { ok: true, invite: invite.invite, hint: invite.hint, origin: invite.origin }
  }
  return { ok: false, message: `Unknown admin operation: ${op}` }
}

/** Participant operations behind the join page. */
async function joinedOp(runtime, op, url, req) {
  if (op === 'list') return runtime.listRooms()
  if (op === 'files') return runtime.roomFiles(url.searchParams.get('roomId') ?? '')
  if (op === 'file') return runtime.roomFilePreview(url.searchParams.get('roomId') ?? '', url.searchParams.get('path') ?? '')
  if (op === 'diff') return runtime.roomFileDiff(url.searchParams.get('roomId') ?? '', url.searchParams.get('path') ?? '')
  const body = await readJsonBody(req, op === 'save' ? UPLOAD_BODY_LIMIT : BODY_LIMIT)
  if (body === undefined) return { ok: false, message: 'The request body is not JSON.' }
  if (op === 'join') return runtime.joinRoom(body)
  if (op === 'sync') return runtime.syncRoom(body.roomId)
  if (op === 'request') return runtime.requestRoom(body.roomId, body.text)
  if (op === 'cancel') return runtime.cancelRoom(body.roomId)
  if (op === 'save') return runtime.saveJoinedFile(body.roomId, body)
  if (op === 'push-local') return runtime.pushLocalFile(body.roomId, body.path, body.message)
  if (op === 'leave') return runtime.leaveRoom(body.roomId)
  return { ok: false, message: `Unknown participant operation: ${op}` }
}

/**
 * Activate the plugin.
 * @param ctx - Cordis context with the WebServer injected.
 * @param config - loader row config.
 */
export function apply(ctx, config = {}) {
  const settings = normalizeConfig(config)
  const localSecret = newToken(32)
  const store = createStore(settings.stateFile)
  const runtime = createRuntime(ctx, settings, store)
  registerRoutes(ctx, runtime, settings)
  if (typeof ctx.inject === 'function') {
    ctx.inject(['tools'], (toolCtx) => {
      if (typeof toolCtx.tools?.guard !== 'function') return
      toolCtx.effect(() => toolCtx.tools.guard((exec) => {
        const sid = exec.agent?.session?.id ?? exec.agent?.id
        const share = runtime.shareForSession(sid)
        if (share === undefined || share.folderOnly === false) return undefined
        return checkColabToolCall(share.dir, exec.name, exec.arguments)
      }), 'dsh-colab: folder-only tool guard')

      if (typeof toolCtx.tools?.register === 'function') {
        const safeResolve = (exec, filePath) => {
          const sid = exec.agent?.session?.id ?? exec.agent?.id
          const share = runtime.shareForSession(sid)
          const base = share?.dir ?? exec.environment?.cwd ?? process.cwd()
          const target = resolve(base, String(filePath ?? ''))
          if (share !== undefined && share.folderOnly !== false) {
            const denied = checkColabToolCall(share.dir, 'docx_read', { file_path: target })
            if (denied !== undefined) throw new Error(denied)
          }
          return { base, target }
        }
        try {
          toolCtx.effect(() => toolCtx.tools.register({
            name: 'docx_read',
            description: 'Read paragraph text from a .docx Word document inside the workspace.',
            parameters: {
              type: 'object',
              additionalProperties: false,
              properties: {
                file_path: { type: 'string', description: 'Relative or absolute path to the .docx file.' },
              },
              required: ['file_path'],
            },
            environment: 'bound',
            output: {
              schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  path: { type: 'string' },
                  text: { type: 'string' },
                },
                required: ['path', 'text'],
              },
              render: (_args, value) => [{ type: 'text', text: value.text === '' ? '(empty .docx document)' : value.text }],
            },
            async execute(args, exec) {
              const { target } = safeResolve(exec, args?.file_path)
              const raw = await readFile(target)
              const parsed = readDocxText(raw)
              if (!parsed.ok) throw new Error('Could not parse that .docx file.')
              return { path: target, text: parsed.text }
            },
          }), 'dsh-colab: docx_read tool')

          toolCtx.effect(() => toolCtx.tools.register({
            name: 'docx_write',
            description: 'Create or update a .docx Word document with plain paragraph text (one paragraph per line).',
            parameters: {
              type: 'object',
              additionalProperties: false,
              properties: {
                file_path: { type: 'string', description: 'Relative or absolute path to the .docx file.' },
                text: { type: 'string', description: 'Document text; newlines separate paragraphs.' },
              },
              required: ['file_path', 'text'],
            },
            environment: 'bound',
            output: {
              schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  path: { type: 'string' },
                  bytes: { type: 'integer' },
                },
                required: ['path', 'bytes'],
              },
              render: (_args, value) => [{ type: 'text', text: `Wrote ${String(value.bytes)} bytes to ${value.path}` }],
            },
            async execute(args, exec) {
              const { base, target } = safeResolve(exec, args?.file_path)
              const rel = target.slice(resolve(base).length).replace(/^[\\/]+/, '').replace(/\\/g, '/')
              const buf = buildDocx(String(args?.text ?? ''))
              const ok = await writeRegularFile(base, rel, buf)
              if (!ok) throw new Error('Could not write .docx file safely.')
              return { path: target, bytes: buf.length }
            },
          }), 'dsh-colab: docx_write tool')
        } catch {
          // Older DSH hosts with different tool schema rules still load the plugin cleanly.
        }
      }
    })
  }
  ctx.effect(() => startSurface(runtime, settings, localSecret), 'dsh-colab: sharing surface')
  // One delayed sweep: state is on disk, but any turn the previous process was
  // driving is gone, and a queued request may have arrived just before shutdown.
  ctx.effect(() => {
    const timer = setTimeout(() => { runtime.resumeQueues() }, 1500)
    return () => { clearTimeout(timer) }
  }, 'dsh-colab: resume queues')
  ctx.effect(() => () => { store.flush() }, 'dsh-colab: flush state')
}

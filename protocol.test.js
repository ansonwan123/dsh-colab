import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'
import assert from 'node:assert/strict'
import { ensureRepo } from './index.js'
import {
  commitDecision,
  decodeInvite,
  encodeInvite,
  ignoredRelative,
  prepareTarget,
  readChunk,
  removeRegularFile,
  resolveShareFile,
  safeJoin,
  writeRegularFile,
} from './protocol.js'

const git = promisify(execFile)

async function tempDir() {
  return mkdtemp(join(tmpdir(), 'dsh-colab-'))
}

test('safeJoin stays inside the root', () => {
  const root = join(tmpdir(), 'share')
  assert.equal(safeJoin(root, 'notes/hello.md')?.endsWith(join('notes', 'hello.md')), true)
  assert.equal(safeJoin(root, '../outside.txt'), undefined)
  assert.equal(safeJoin(root, 'notes/../../outside.txt'), undefined)
  assert.equal(safeJoin(root, ''), undefined)
})

test('ignored paths and commit decisions', () => {
  assert.equal(ignoredRelative('.git/config'), true)
  assert.equal(ignoredRelative('src/.dsh-cache/state'), true)
  assert.equal(ignoredRelative('notes/hello.md'), false)
  assert.equal(ignoredRelative('a\\b'), true)
  assert.deepEqual(commitDecision([]), { commit: true })
  assert.equal(commitDecision(undefined).commit, false)
  assert.match(commitDecision(['?? .env']).reason, /\.env/)
})

test('invites reject credentials and keep a normal host', () => {
  const invite = encodeInvite({ host: 'http://100.96.204.88:4311/', room: 'colab_abc', secret: 's3cret', label: 'Demo' })
  const parsed = decodeInvite(invite)
  assert.equal(parsed.host, 'http://100.96.204.88:4311')
  assert.equal(parsed.room, 'colab_abc')
  assert.equal(decodeInvite(encodeInvite({ host: 'http://user:pass@127.0.0.1:4311', room: 'r', secret: 's' })), undefined)
  assert.equal(decodeInvite(encodeInvite({ host: 'file:///tmp', room: 'r', secret: 's' })), undefined)
})

test('snapshot IO refuses links, ignored names, and a non-empty join directory', async () => {
  const root = await tempDir()
  const outside = await tempDir()
  try {
    await writeFile(join(root, 'hello.txt'), 'hello')
    await mkdir(join(root, '.git'))
    await writeFile(join(root, '.git', 'config'), 'secret')
    await writeFile(join(outside, 'secret.txt'), 'outside')

    const hello = await resolveShareFile(root, 'hello.txt', { maxFileBytes: 1000 })
    assert.equal(hello?.size, 5)
    assert.equal(await resolveShareFile(root, '.git/config'), undefined)

    const chunk = await readChunk(hello.path, 0, 100)
    assert.equal(Buffer.from(chunk.base64, 'base64').toString('utf8'), 'hello')

    const target = join(root, 'out')
    await prepareTarget(target, { empty: true })
    assert.equal(await writeRegularFile(target, 'notes/a.txt', Buffer.from('a')), true)
    assert.equal(await writeRegularFile(target, '.git/config', Buffer.from('no')), false)
    assert.equal(await readFile(join(target, 'notes', 'a.txt'), 'utf8'), 'a')
    await writeFile(join(target, 'notes', 'b.txt'), 'keep')
    await assert.rejects(() => prepareTarget(target, { empty: true }), /empty directory/)

    let linked = false
    try {
      await symlink(join(outside, 'secret.txt'), join(root, 'leak.txt'), 'file')
      linked = true
    } catch (error) {
      if (error?.code !== 'EPERM' && error?.code !== 'ENOTSUP') throw error
    }
    if (linked) {
      assert.equal(await resolveShareFile(root, 'leak.txt'), undefined)
      await assert.rejects(() => readChunk(join(root, 'leak.txt'), 0), /regular file/)
      assert.equal(await writeRegularFile(root, 'leak.txt', Buffer.from('overwrite')), false)
      assert.equal(await readFile(join(outside, 'secret.txt'), 'utf8'), 'outside')
      assert.equal(await removeRegularFile(root, 'leak.txt'), true)
    }

    assert.equal(await removeRegularFile(target, 'notes/a.txt'), true)
    await assert.rejects(() => readFile(join(target, 'notes', 'a.txt')))
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  }
})

test('a new share commits the folder and leaves .env out of git', async () => {
  let version = ''
  try {
    version = (await git('git', ['--version'])).stdout
  } catch {
    version = ''
  }
  if (version === '') return

  const dir = await tempDir()
  try {
    await writeFile(join(dir, 'README.md'), 'hello\n')
    await writeFile(join(dir, '.env'), 'SECRET=1\n')
    const repo = await ensureRepo(dir)
    assert.equal(repo.ok, true)
    assert.equal(typeof repo.head, 'string')
    const names = await git('git', ['ls-tree', '-r', '--name-only', 'HEAD'], { cwd: dir })
    assert.match(names.stdout, /README\.md/)
    assert.doesNotMatch(names.stdout, /\.env/)
    const status = await git('git', ['status', '--porcelain'], { cwd: dir })
    assert.equal(status.stdout.trim(), '')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

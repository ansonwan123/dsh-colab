/**
 * The guest workspace of dsh-colab.
 *
 * Self-contained Google Drive–style page: shared folder file list on the left,
 * live streaming AI chat on the right. Talks only to `/colab/x/<id>` and
 * `/colab/s/<id>` using the link's token.
 *
 * @module dsh-colab/page
 */

import { NEW_FILE_MODAL_HTML, PANE_CSS, PANE_HTML, PANE_SCRIPT } from './pane.js'

/** Escape one value for HTML text or an attribute. */
function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

/** The page shown when the link is unknown, wrong, or revoked. */
function noticePage(title, detail) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center;
    font: 15px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    background: Canvas; color: CanvasText; }
  .box { max-width: 420px; padding: 32px; text-align: center; }
  h1 { font-size: 18px; margin: 0 0 8px; }
  p { margin: 0; opacity: .65; }
</style></head>
<body><div class="box"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(detail)}</p></div></body></html>`
}

/**
 * Render the guest workspace.
 * @param input - share, guest, API path, and token, or one of the failure flags.
 * @returns one complete HTML document.
 */
export function guestPage(input) {
  if (input?.missing === true) {
    return noticePage('This share ended', 'The owner stopped sharing this folder, or the link is incomplete.')
  }
  if (input?.forbidden === true) {
    return noticePage('This link is not valid', 'Ask the owner for a fresh link. Each link belongs to one guest.')
  }
  const share = input.share
  const guest = input.guest
  const ssePath = input.apiPath.replace('/x/', '/s/')
  const rawPath = input.apiPath.replace('/x/', '/raw/')
  const boot = JSON.stringify({
    api: input.apiPath,
    sse: ssePath,
    raw: rawPath,
    token: input.token,
    label: share.label,
    paused: share.paused === true,
    guest: guest.name,
  }).replaceAll('<', '\\u003c')

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(share.label)} · DSH Colab</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #f8f9fa;
    --side: #f1f3f4;
    --card: #ffffff;
    --text: #1f1f1f;
    --muted: #5f6368;
    --line: rgba(0,0,0,.10);
    --hover: rgba(0,0,0,.045);
    --accent: #1a73e8;
    --accent-text: #ffffff;
    --mine: #1a73e8;
    --mine-text: #ffffff;
    --code: rgba(0,0,0,.055);
    --ok: #137333;
    --ok-bg: rgba(19,115,51,.10);
    --warn: #8a5a00;
    --warn-bg: rgba(138,90,0,.10);
    --bad: #c5221f;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #131314;
      --side: #1b1c1d;
      --card: #1e1f20;
      --text: #e3e3e3;
      --muted: #9aa0a6;
      --line: rgba(255,255,255,.10);
      --hover: rgba(255,255,255,.06);
      --accent: #8ab4f8;
      --accent-text: #0b1929;
      --mine: #2a56c6;
      --mine-text: #f8faff;
      --code: rgba(255,255,255,.08);
      --ok: #81c995;
      --ok-bg: rgba(129,201,149,.14);
      --warn: #f2c14e;
      --warn-bg: rgba(242,193,78,.12);
      --bad: #f28b82;
    }
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; overflow: hidden; }
  body {
    background: var(--bg); color: var(--text);
    font: 14px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .app { display: flex; height: 100vh; width: 100vw; }
  .side {
    width: 264px; flex: 0 0 264px; background: var(--side); border-right: 1px solid var(--line);
    display: flex; flex-direction: column; min-height: 0;
  }
  .brand { padding: 16px 16px 8px; font-weight: 600; font-size: 15px; display: flex; align-items: center; gap: 8px; }
  .brand-dot { width: 10px; height: 10px; border-radius: 3px; background: var(--accent); }
  .sec-title {
    font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase;
    color: var(--muted); padding: 10px 16px 6px; display: flex; align-items: center; justify-content: space-between;
  }
  .file-search { padding: 0 12px 6px; }
  .file-search input {
    width: 100%; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--line);
    background: var(--card); color: var(--text); font: 12px/1.3 inherit; outline: none;
  }
  .file-list { flex: 1 1 auto; overflow-y: auto; padding: 0 8px 12px; }
  .file-item { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 8px; cursor: pointer; font-size: 12.5px; }
  .file-item:hover { background: var(--hover); }
  .ftype { font: 600 9.5px/1 ui-monospace, Menlo, Consolas, monospace; padding: 3px 5px; border-radius: 5px; background: var(--code); color: var(--muted); text-transform: uppercase; }
  .ftype.doc { background: rgba(26,115,232,.14); color: var(--accent); }
  .ftype.xls { background: var(--ok-bg); color: var(--ok); }
  .ftype.ppt { background: rgba(234,134,0,.15); color: #d97706; }
  .fname { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fsize { font-size: 11px; color: var(--muted); }

  .main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; position: relative; }
  .topbar {
    flex: 0 0 auto; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
    padding: 12px 20px; border-bottom: 1px solid var(--line); background: var(--card);
  }
  h1 { font-size: 16px; margin: 0; }
  .pill { font-size: 11.5px; padding: 3px 9px; border-radius: 999px; background: var(--code); color: var(--muted); display: inline-flex; align-items: center; gap: 6px; }
  .pill.live { background: var(--ok-bg); color: var(--ok); }
  .pill.warn { background: var(--warn-bg); color: var(--warn); }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--muted); }
  .dot.on { background: var(--ok); }
  .banner { margin: 10px 20px 0; padding: 9px 13px; border-radius: 10px; background: var(--warn-bg); color: var(--warn); font-size: 12.5px; display: none; }
  .banner.show { display: block; }

  .stream { flex: 1 1 auto; overflow-y: auto; padding: 20px 20px 24px; }
  .stream-inner { max-width: 800px; width: 100%; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
  .empty { text-align: center; color: var(--muted); padding: 48px 16px; }
  .turn { display: flex; flex-direction: column; gap: 8px; }
  .msg { max-width: 84%; border-radius: 16px; padding: 10px 14px; word-break: break-word; }
  .msg.mine { align-self: flex-end; background: var(--mine); color: var(--mine-text); border-bottom-right-radius: 4px; }
  .msg.them, .msg.agent { align-self: flex-start; background: var(--card); border: 1px solid var(--line); border-bottom-left-radius: 4px; }
  .msg.agent { max-width: 92%; }
  .who { font-size: 11px; opacity: .72; margin-bottom: 4px; display: flex; align-items: center; gap: 8px; }
  .body { white-space: pre-wrap; }
  .md p { margin: 0 0 8px; }
  .md p:last-child { margin-bottom: 0; }
  .md ul { margin: 4px 0 8px; padding-left: 20px; }
  .md h3 { font-size: 14.5px; margin: 8px 0 4px; }
  .md code { font: 12px/1.35 ui-monospace, Menlo, Consolas, monospace; background: var(--code); padding: 2px 5px; border-radius: 5px; }
  .md pre { margin: 8px 0; padding: 10px 12px; border-radius: 10px; background: var(--code); overflow-x: auto; font: 12px/1.45 ui-monospace, Menlo, Consolas, monospace; }
  .md pre code { background: none; padding: 0; }
  .cursor { display: inline-block; width: 7px; height: 14px; background: var(--accent); margin-left: 2px; vertical-align: -2px; animation: blink 1s steps(2, start) infinite; }
  @keyframes blink { to { opacity: 0; } }
  .activity { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
  .pulse { width: 7px; height: 7px; border-radius: 50%; background: var(--accent); animation: pulse 1.2s ease-in-out infinite; }
  @keyframes pulse { 0%,100% { opacity: .35; } 50% { opacity: 1; } }
  .meta { margin-top: 8px; padding-top: 7px; border-top: 1px solid var(--line); display: flex; gap: 8px; flex-wrap: wrap; font-size: 11.5px; color: var(--muted); align-items: center; }
  .meta code { font: 11.5px/1 ui-monospace, Menlo, Consolas, monospace; background: var(--code); padding: 3px 6px; border-radius: 5px; }
  .error { color: var(--bad); }

  .jump-btn {
    position: absolute; right: 26px; bottom: 104px; z-index: 15;
    padding: 7px 13px; border-radius: 999px; border: 1px solid var(--line);
    background: var(--card); color: var(--text); font: 500 12px/1 inherit; cursor: pointer;
    box-shadow: 0 4px 14px rgba(0,0,0,.15); display: none;
  }
  .jump-btn.show { display: inline-flex; }

  .composer-wrap { flex: 0 0 auto; padding: 10px 20px 16px; border-top: 1px solid var(--line); background: var(--bg); }
  .composer {
    max-width: 800px; margin: 0 auto; background: var(--card); border: 1px solid var(--line);
    border-radius: 16px; padding: 8px 10px 8px 14px; display: flex; align-items: flex-end; gap: 10px;
  }
  .composer:focus-within { border-color: var(--accent); }
  textarea {
    flex: 1 1 auto; border: 0; outline: 0; resize: none; background: transparent; color: var(--text);
    font: 14px/1.5 inherit; min-height: 24px; max-height: 180px; padding: 4px 0;
  }
  button.btn {
    padding: 7px 14px; border-radius: 9px; border: 1px solid var(--line);
    background: var(--card); color: var(--text); font: 500 13px/1.1 inherit; cursor: pointer;
  }
  button.btn.primary { background: var(--accent); color: var(--accent-text); border-color: transparent; }
  button.btn:disabled { opacity: .45; cursor: default; }
  .hint { max-width: 800px; margin: 5px auto 0; font-size: 11px; color: var(--muted); display: flex; justify-content: space-between; }

  .backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.45); z-index: 40; display: none; align-items: center; justify-content: center; padding: 20px; }
  .backdrop.open { display: flex; }
  .modal { width: 100%; max-width: 740px; max-height: 82vh; background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 20px; display: flex; flex-direction: column; }
  .modal-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
  .modal-head h3 { margin: 0; font-size: 15px; }
  .preview-body { flex: 1 1 auto; overflow: auto; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; padding: 14px; font: 12.5px/1.55 ui-monospace, Menlo, Consolas, monospace; white-space: pre-wrap; word-break: break-word; margin: 0; }
  @media (max-width: 780px) { .side { display: none; } }
${PANE_CSS}
</style>
</head>
<body>
<div class="app">
  <aside class="side">
    <div class="brand"><span class="brand-dot"></span><span>DSH Colab</span><button class="theme-btn" id="themeBtn" type="button">☀️ Light</button></div>
    <div class="new-wrap" style="padding:4px 14px 10px">
      <button class="new-btn" id="newMenuBtn" type="button" style="width:100%;display:flex;align-items:center;justify-content:center;gap:8px;padding:9px 12px;border-radius:11px;border:1px solid var(--line);background:var(--card);color:var(--text);font:600 13px/1 inherit;cursor:pointer">＋ New / Upload</button>
      <div class="new-menu" id="newMenu">
        <button id="menuNewText" type="button">📄 New document (Markdown / Text)</button>
        <button id="menuUploadFile" type="button">⬆️ Upload file (Word / Excel / PPT / PDF)</button>
      </div>
    </div>
    <div class="sec-title"><span>Shared files</span><button class="btn" id="refreshFiles" type="button" style="padding:2px 7px;font-size:11px">Refresh</button></div>
    <div class="file-search"><input id="fileFilter" placeholder="Filter files…"></div>
    <div class="file-list" id="fileList"><div style="padding:8px;font-size:12px;color:var(--muted)">Loading…</div></div>
  </aside>
  <div class="resizer" id="resizerLeft" title="Drag to resize sidebar"></div>

  <main class="main">
    <div class="topbar">
      <h1 id="title">${escapeHtml(share.label)}</h1>
      <span class="pill" id="mode">${share.paused === true ? 'paused' : 'shared folder'}</span>
      <span class="pill" id="livePill"><span class="dot" id="liveDot"></span><span id="liveText">Connecting…</span></span>
      <span class="pill" style="margin-left:auto">Signed in as <strong>${escapeHtml(guest.name)}</strong></span>
    </div>
    <div class="banner" id="banner"></div>
    <div class="stream" id="stream">
      <div class="stream-inner" id="thread"><div class="empty">No messages yet. Say hello below.</div></div>
    </div>
    <button class="jump-btn" id="jumpBtn" type="button">↓ Latest messages</button>
    <div class="composer-wrap">
      <div class="composer">
        <textarea id="input" placeholder="Message the room… (Enter to send, Shift+Enter for newline)" rows="1"></textarea>
        <button class="btn" id="stopBtn" type="button" style="display:none;color:var(--bad);border-color:var(--bad)">⏹ Stop</button>
        <button class="btn primary" id="send" type="button">Send</button>
      </div>
      <div class="hint">
        <span>Live streaming replies · file changes become git commits</span>
        <span><span id="count">0</span> / 4000</span>
      </div>
    </div>
  </main>
${PANE_HTML}
</div>

${NEW_FILE_MODAL_HTML}
<script>
(function () {
  'use strict'
  var boot = ${boot}
  var $ = function (id) { return document.getElementById(id) }
  var requests = []
  var optimistic = []
  var files = []
  var sending = false
  var es = null
  var pollTimer = null
  var lastSseAt = 0

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  }

  function api(op, extra) {
    var body = Object.assign({ op: op }, extra || {})
    return fetch(boot.api + '?k=' + encodeURIComponent(boot.token), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit'
    }).then(function (response) {
      return response.json().then(function (value) {
        if (!response.ok || value.ok === false) throw new Error(value && value.message ? value.message : 'HTTP ' + response.status)
        return value
      })
    })
  }

  function inlineMd(line) {
    var s = esc(line)
    s = s.replace(/\\[([^\\]]+)\\]\\(([^)]+)\\)/g, '$1')
    s = s.replace(/\`([^\`]+)\`/g, '<code>$1</code>')
    s = s.replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>')
    return s
  }

  function renderMd(raw) {
    var text = String(raw == null ? '' : raw).replace(/\\r\\n/g, '\\n')
    var blocks = text.split('\`\`\`')
    var out = ''
    for (var i = 0; i < blocks.length; i += 1) {
      if (i % 2 === 1) {
        out += '<pre><code>' + esc(blocks[i].replace(/^[a-zA-Z0-9_-]*\\n/, '')) + '</code></pre>'
        continue
      }
      var lines = blocks[i].split('\\n')
      var inList = false
      for (var j = 0; j < lines.length; j += 1) {
        var line = lines[j]
        var lm = /^\\s*[-*•]\\s+(.*)$/.exec(line)
        if (lm) {
          if (!inList) { out += '<ul>'; inList = true }
          out += '<li>' + inlineMd(lm[1]) + '</li>'
          continue
        }
        if (inList) { out += '</ul>'; inList = false }
        var hm = /^#{1,3}\\s+(.*)$/.exec(line)
        if (hm) out += '<h3>' + inlineMd(hm[1]) + '</h3>'
        else if (line.trim() !== '') out += '<p>' + inlineMd(line) + '</p>'
      }
      if (inList) out += '</ul>'
    }
    return out
  }

  function activityText(activity, status) {
    if (activity && activity.indexOf('tool:') === 0) return 'Using ' + activity.slice(5) + '…'
    if (activity === 'writing') return 'Writing…'
    if (activity === 'thinking') return 'Thinking…'
    if (status === 'queued') return 'Queued…'
    return 'Working…'
  }

  function bytesText(b) {
    b = Number(b) || 0
    if (b < 1024) return b + ' B'
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB'
    return (b / 1024 / 1024).toFixed(1) + ' MB'
  }

  function fileBadge(path) {
    var dot = path.lastIndexOf('.')
    var ext = dot >= 0 ? path.slice(dot + 1).toLowerCase() : ''
    if (ext === 'docx' || ext === 'doc') return { cls: 'doc', label: ext }
    if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') return { cls: 'xls', label: ext }
    if (ext === 'pptx' || ext === 'ppt') return { cls: 'ppt', label: ext }
    return { cls: '', label: (ext || 'file').slice(0, 4) }
  }

  function nearBottom() {
    var el = $('stream')
    return el.scrollHeight - el.scrollTop - el.clientHeight < 110
  }

  function scrollBottom(force) {
    var el = $('stream')
    if (force || nearBottom()) {
      el.scrollTop = el.scrollHeight
      $('jumpBtn').classList.remove('show')
    }
  }

  $('stream').addEventListener('scroll', function () {
    $('jumpBtn').classList.toggle('show', !nearBottom())
  })
  $('jumpBtn').onclick = function () { scrollBottom(true) }

  function setBanner(text) {
    $('banner').textContent = text || ''
    $('banner').classList.toggle('show', !!text)
  }

  function renderFiles() {
    var q = $('fileFilter').value.trim().toLowerCase()
    var list = files.filter(function (f) { return !q || f.path.toLowerCase().indexOf(q) >= 0 })
    var box = $('fileList')
    if (!list.length) {
      box.innerHTML = '<div style="padding:8px;font-size:12px;color:var(--muted)">' + (files.length ? 'No matching files' : 'Folder is empty') + '</div>'
      return
    }
    box.innerHTML = list.map(function (f) {
      var b = fileBadge(f.path)
      return '<div class="file-item" data-file="' + esc(f.path) + '" title="' + esc(f.path) + '">'
        + '<span class="ftype ' + b.cls + '">' + esc(b.label) + '</span>'
        + '<span class="fname">' + esc(f.path) + '</span>'
        + '<span class="fsize">' + esc(bytesText(f.size)) + '</span></div>'
    }).join('')
    box.querySelectorAll('[data-file]').forEach(function (el) {
      el.onclick = function () { openPreview(el.getAttribute('data-file')) }
    })
  }

  function loadFiles() {
    api('files').then(function (v) { files = v.files || []; renderFiles() }).catch(function () {})
  }

  function openPreview(path) {
    filePane.open(path, 'preview')
  }

${PANE_SCRIPT}
  var filePane = createFilePane({
    toast: function (kind, text) { setBanner(text) },
    rawUrl: function (path, dl) {
      return boot.raw + '?k=' + encodeURIComponent(boot.token) + '&path=' + encodeURIComponent(path) + (dl ? '&download=1' : '')
    },
    loadFile: function (path) { return api('file', { path: path }) },
    loadDiff: function (path) { return api('diff', { path: path }) },
    saveFile: function (path, payload) { return api('save', Object.assign({ path: path }, payload)) },
    onChanged: function () { loadFiles() }
  })

  function updateAgentBubble(node, item) {
    var agent = node.querySelector('.msg.agent')
    var active = item.status === 'queued' || item.status === 'running'
    var show = !!(item.reply || item.error || active)
    agent.style.display = show ? '' : 'none'
    if (!show) return

    agent.querySelector('.activity').innerHTML = active
      ? '<span class="pulse"></span><span>' + esc(activityText(item.activity, item.status)) + '</span>'
      : ''

    var replyEl = agent.querySelector('.reply-body')
    var text = item.reply || ''
    var sig = text + '|' + (active ? '1' : '0')
    if (replyEl.getAttribute('data-sig') !== sig) {
      replyEl.setAttribute('data-sig', sig)
      replyEl.innerHTML = (text ? renderMd(text) : '') + (active && text ? '<span class="cursor"></span>' : '')
    }

    var metaEl = agent.querySelector('.meta')
    var meta = ''
    if (item.commit && item.commit.short) {
      meta += '<code>' + esc(item.commit.short) + '</code><span>' + esc(String(item.commit.files || 0)) + ' file(s), +' + esc(String(item.commit.insertions || 0)) + ' −' + esc(String(item.commit.deletions || 0)) + '</span>'
    }
    if (item.error) meta += '<span class="error">' + esc(item.error) + '</span>'
    if (item.commitError) meta += '<span class="error">commit failed: ' + esc(item.commitError) + '</span>'
    if (metaEl.getAttribute('data-sig') !== meta) {
      metaEl.setAttribute('data-sig', meta)
      metaEl.innerHTML = meta
      metaEl.style.display = meta ? 'flex' : 'none'
    }
  }

  function reconcile(forceScroll) {
    var thread = $('thread')
    var shouldStick = forceScroll || nearBottom()
    optimistic = optimistic.filter(function (opt) {
      return !requests.some(function (m) { return m.text === opt.text && m.createdAt >= opt.createdAt - 15000 })
    })
    var combined = requests.concat(optimistic)
    var isBusy = combined.some(function (m) { return m.status === 'queued' || m.status === 'running' })
    var sb = $('stopBtn'); if (sb) sb.style.display = isBusy ? 'inline-flex' : 'none'
    if (!combined.length) {
      if (!thread.querySelector('.empty')) thread.innerHTML = '<div class="empty">No messages yet. Say hello below.</div>'
      return
    }
    var empty = thread.querySelector('.empty')
    if (empty) empty.remove()

    var keep = {}
    for (var i = 0; i < combined.length; i += 1) {
      var item = combined[i]
      keep[item.id] = true
      var node = thread.querySelector('.turn[data-key="' + item.id + '"]')
      if (!node) {
        node = document.createElement('div')
        node.className = 'turn'
        node.setAttribute('data-key', item.id)
        var mine = item.guestName === boot.guest
        node.innerHTML = '<div class="msg ' + (mine ? 'mine' : 'them') + '"><div class="who"><strong>' + esc(item.guestName || 'guest') + '</strong></div><div class="body"></div></div>'
          + '<div class="msg agent" style="display:none"><div class="who"><strong>DSH</strong><span class="activity"></span></div><div class="md reply-body"></div><div class="meta" style="display:none"></div></div>'
        node.querySelector('.body').textContent = item.text || ''
        thread.appendChild(node)
      }
      updateAgentBubble(node, item)
    }
    thread.querySelectorAll('.turn').forEach(function (n) {
      if (!keep[n.getAttribute('data-key')]) n.remove()
    })
    if (shouldStick) scrollBottom(true)
  }

  function applyDelta(delta) {
    if (!delta || !delta.id) return
    var shouldStick = nearBottom()
    for (var i = 0; i < requests.length; i += 1) {
      if (requests[i].id === delta.id) {
        if (typeof delta.reply === 'string') requests[i].reply = delta.reply
        if (delta.activity !== undefined) requests[i].activity = delta.activity
        requests[i].status = 'running'
        var node = $('thread').querySelector('.turn[data-key="' + delta.id + '"]')
        if (node) updateAgentBubble(node, requests[i])
        if (shouldStick) scrollBottom(true)
        return
      }
    }
  }

  function setLive(ok, label) {
    $('livePill').className = 'pill' + (ok ? ' live' : '')
    $('liveDot').className = 'dot' + (ok ? ' on' : '')
    $('liveText').textContent = label
  }

  function loadState(forceScroll) {
    return api('state').then(function (value) {
      var prevCommits = requests.filter(function (m) { return m.commit && m.commit.short }).length
      requests = value.requests || []
      if (value.share) {
        boot.paused = value.share.paused === true
        $('mode').textContent = boot.paused ? 'paused' : 'shared folder'
        $('mode').className = 'pill' + (boot.paused ? ' warn' : '')
      }
      setBanner('')
      reconcile(forceScroll)
      var nextCommits = requests.filter(function (m) { return m.commit && m.commit.short }).length
      if (nextCommits > prevCommits) { loadFiles(); filePane.refresh() }
      scheduleStatePoll()
    }).catch(function (e) {
      setBanner(e.message)
      scheduleStatePoll()
    })
  }

  function scheduleStatePoll() {
    clearTimeout(pollTimer)
    var hasActive = requests.some(function (r) { return r.status === 'queued' || r.status === 'running' }) || optimistic.length > 0
    var sseFresh = Date.now() - lastSseAt < 4000
    if (hasActive && !sseFresh) {
      pollTimer = setTimeout(function () { loadState(false) }, 1200)
    } else if (!sseFresh) {
      pollTimer = setTimeout(function () { loadState(false) }, 5000)
    }
  }

  function connectSse() {
    if (es) es.close()
    var first = true
    es = new EventSource(boot.sse + '?k=' + encodeURIComponent(boot.token))
    es.onopen = function () { setLive(true, 'Live'); setBanner('') }
    es.addEventListener('state', function (ev) {
      try {
        lastSseAt = Date.now()
        var value = JSON.parse(ev.data)
        var prevCommits = requests.filter(function (m) { return m.commit && m.commit.short }).length
        requests = value.requests || []
        if (value.share) {
          boot.paused = value.share.paused === true
          $('mode').textContent = boot.paused ? 'paused' : 'shared folder'
          $('mode').className = 'pill' + (boot.paused ? ' warn' : '')
        }
        reconcile(first && !document.querySelectorAll('.turn').length)
        first = false
        var nextCommits = requests.filter(function (m) { return m.commit && m.commit.short }).length
        if (nextCommits > prevCommits) { loadFiles(); filePane.refresh() }
        scheduleStatePoll()
      } catch (e) {}
    })
    es.addEventListener('delta', function (ev) {
      try { lastSseAt = Date.now(); applyDelta(JSON.parse(ev.data)) } catch (e) {}
    })
    es.onerror = function () {
      setLive(false, 'Polling')
      loadState(false)
    }
  }

  function submit() {
    var input = $('input')
    var text = input.value.trim()
    if (!text || sending) return
    if (boot.paused) { setBanner('The owner paused this share.'); return }
    sending = true
    $('send').disabled = true
    var localId = 'opt_' + Date.now()
    optimistic.push({ id: localId, guestName: boot.guest, text: text, status: 'queued', activity: 'thinking', createdAt: Date.now() })
    input.value = ''
    input.style.height = 'auto'
    $('count').textContent = '0'
    setBanner('')
    reconcile(true)

    api('submit', { text: text }).then(function () {
      loadState(true)
    }).catch(function (error) {
      optimistic = optimistic.filter(function (o) { return o.id !== localId })
      reconcile(false)
      setBanner(error.message)
      input.value = text
    }).then(function () {
      sending = false
      $('send').disabled = false
      input.focus()
    })
  }

  $('input').addEventListener('input', function () {
    var el = $('input')
    $('count').textContent = String(el.value.length)
    el.style.height = 'auto'
    el.style.height = Math.min(180, el.scrollHeight) + 'px'
  })
  $('input').addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      submit()
    }
  })
  $('send').onclick = submit
  $('stopBtn').onclick = function () {
    $('stopBtn').disabled = true
    api('cancel').then(function () {
      optimistic = []
      return loadState(false)
    }).catch(function (e) { setBanner(e.message) }).then(function () { $('stopBtn').disabled = false })
  }
  $('refreshFiles').onclick = loadFiles
  $('fileFilter').oninput = renderFiles

  initThemeAndSplitters()
  initNewMenuAndModal({
    toast: function (kind, text) { setBanner(text) },
    canCreate: function () { return true },
    saveFile: function (path, payload) { return api('save', Object.assign({ path: path }, payload)) },
    onCreated: function (path) { loadFiles(); filePane.open(path, 'preview') }
  })
  loadFiles()
  loadState(true)
  connectSse()
})()
</script>
</body>
</html>`
}

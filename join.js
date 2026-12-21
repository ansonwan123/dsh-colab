/**
 * Participant workspace served by the plugin's own listener (loopback only).
 *
 * Google Drive–style layout: left sidebar for shared folders and files,
 * modal dialog to join a new share, and a full-height streaming AI chat
 * that updates messages incrementally without resetting scroll.
 *
 * @module dsh-colab/join
 */

import { NEW_FILE_MODAL_HTML, PANE_CSS, PANE_HTML, PANE_SCRIPT } from './pane.js'

/** Escape HTML text. */
function esc(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

/**
 * Render the participant workspace.
 * @param defaults - suggested directory, display name, and local API secret.
 * @returns one complete HTML document.
 */
export function joinPage(defaults) {
  const localSecret = defaults.localSecret ?? ''
  return `<!doctype html>
<html lang="zh"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DSH Colab · 共享工作区</title>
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
    --active: rgba(26,115,232,.12);
    --accent: #1a73e8;
    --accent-text: #ffffff;
    --mine: #1a73e8;
    --mine-text: #ffffff;
    --agent: #ffffff;
    --code: rgba(0,0,0,.055);
    --ok: #137333;
    --ok-bg: rgba(19,115,51,.10);
    --bad: #c5221f;
    --bad-bg: rgba(197,34,31,.10);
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
      --active: rgba(138,180,248,.16);
      --accent: #8ab4f8;
      --accent-text: #0b1929;
      --mine: #2a56c6;
      --mine-text: #f8faff;
      --agent: #1e1f20;
      --code: rgba(255,255,255,.08);
      --ok: #81c995;
      --ok-bg: rgba(129,201,149,.14);
      --bad: #f28b82;
      --bad-bg: rgba(242,139,130,.14);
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

  /* Sidebar */
  .side {
    width: 280px; flex: 0 0 280px; background: var(--side); border-right: 1px solid var(--line);
    display: flex; flex-direction: column; min-height: 0;
  }
  .brand { display: flex; align-items: center; gap: 10px; padding: 16px 16px 10px; font-weight: 600; font-size: 15px; }
  .brand-dot { width: 10px; height: 10px; border-radius: 3px; background: var(--accent); display: inline-block; }
  .new-wrap { padding: 4px 14px 12px; }
  .new-btn {
    width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px;
    padding: 10px 14px; border-radius: 12px; border: 1px solid var(--line);
    background: var(--card); color: var(--text); font: 600 13px/1 inherit; cursor: pointer;
    box-shadow: 0 1px 2px rgba(0,0,0,.06);
  }
  .new-btn:hover { background: var(--hover); }
  .sec-title {
    font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase;
    color: var(--muted); padding: 10px 16px 6px; display: flex; align-items: center; justify-content: space-between;
  }
  .room-list { padding: 0 8px; overflow-y: auto; max-height: 32%; }
  .room-item {
    display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 10px;
    cursor: pointer; user-select: none; margin-bottom: 2px;
  }
  .room-item:hover { background: var(--hover); }
  .room-item.active { background: var(--active); font-weight: 600; }
  .room-item .rname { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .room-item .rcnt { font-size: 11px; color: var(--muted); }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--muted); flex: 0 0 7px; }
  .dot.on { background: var(--ok); }

  .files-wrap { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; border-top: 1px solid var(--line); margin-top: 8px; }
  .file-search { padding: 0 12px 6px; }
  .file-search input {
    width: 100%; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--line);
    background: var(--card); color: var(--text); font: 12px/1.3 inherit; outline: none;
  }
  .file-list { flex: 1 1 auto; overflow-y: auto; padding: 0 8px 12px; }
  .file-item {
    display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 8px;
    cursor: pointer; font-size: 12.5px;
  }
  .file-item:hover { background: var(--hover); }
  .ftype {
    font: 600 9.5px/1 ui-monospace, Menlo, Consolas, monospace; padding: 3px 5px; border-radius: 5px;
    background: var(--code); color: var(--muted); flex: 0 0 auto; text-transform: uppercase;
  }
  .ftype.doc { background: rgba(26,115,232,.14); color: var(--accent); }
  .ftype.xls { background: var(--ok-bg); color: var(--ok); }
  .ftype.ppt { background: rgba(234,134,0,.15); color: #d97706; }
  .fname { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fsize { font-size: 11px; color: var(--muted); flex: 0 0 auto; }

  /* Main area */
  .main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; background: var(--bg); position: relative; }
  .topbar {
    flex: 0 0 auto; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
    padding: 12px 20px; border-bottom: 1px solid var(--line); background: var(--card);
  }
  .top-title { font-weight: 600; font-size: 16px; }
  .pill {
    font-size: 11.5px; padding: 3px 9px; border-radius: 999px; background: var(--code); color: var(--muted);
    display: inline-flex; align-items: center; gap: 6px;
  }
  .pill.live { background: var(--ok-bg); color: var(--ok); }
  .pill.path { cursor: pointer; max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, Menlo, Consolas, monospace; }
  .pill.path:hover { filter: brightness(0.95); }
  .top-actions { margin-left: auto; display: flex; align-items: center; gap: 8px; }
  button.btn {
    padding: 7px 12px; border-radius: 9px; border: 1px solid var(--line);
    background: var(--card); color: var(--text); font: 500 12.5px/1.1 inherit; cursor: pointer;
  }
  button.btn:hover { background: var(--hover); }
  button.btn.primary { background: var(--accent); color: var(--accent-text); border-color: transparent; }
  button.btn.danger { color: var(--bad); }
  button.btn:disabled { opacity: .45; cursor: default; }

  .toast {
    position: absolute; top: 62px; right: 20px; z-index: 20; max-width: 420px;
    padding: 9px 13px; border-radius: 10px; font-size: 12.5px; box-shadow: 0 6px 20px rgba(0,0,0,.14);
    display: none;
  }
  .toast.ok { display: block; background: var(--card); border: 1px solid var(--ok); color: var(--ok); }
  .toast.err { display: block; background: var(--card); border: 1px solid var(--bad); color: var(--bad); }

  /* Chat stream */
  .stream {
    flex: 1 1 auto; overflow-y: auto; padding: 20px 20px 24px;
    display: flex; flex-direction: column; gap: 14px;
  }
  .stream-inner { max-width: 820px; width: 100%; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
  .empty-state {
    margin: auto; text-align: center; max-width: 420px; padding: 40px 20px; color: var(--muted);
  }
  .empty-state h2 { margin: 0 0 8px; font-size: 17px; color: var(--text); }
  .turn { display: flex; flex-direction: column; gap: 8px; }
  .msg {
    max-width: 84%; border-radius: 16px; padding: 10px 14px;
    word-break: break-word; position: relative;
  }
  .msg.mine { align-self: flex-end; background: var(--mine); color: var(--mine-text); border-bottom-right-radius: 4px; }
  .msg.them { align-self: flex-start; background: var(--card); border: 1px solid var(--line); border-bottom-left-radius: 4px; }
  .msg.agent { align-self: flex-start; background: var(--agent); border: 1px solid var(--line); border-bottom-left-radius: 4px; max-width: 92%; }
  .who { font-size: 11px; opacity: .72; margin-bottom: 4px; display: flex; align-items: center; gap: 8px; }
  .body { white-space: pre-wrap; }
  .md p { margin: 0 0 8px; }
  .md p:last-child { margin-bottom: 0; }
  .md ul { margin: 4px 0 8px; padding-left: 20px; }
  .md li { margin: 2px 0; }
  .md h3 { font-size: 14.5px; margin: 8px 0 4px; }
  .md code { font: 12px/1.35 ui-monospace, Menlo, Consolas, monospace; background: var(--code); padding: 2px 5px; border-radius: 5px; }
  .md pre { margin: 8px 0; padding: 10px 12px; border-radius: 10px; background: var(--code); overflow-x: auto; font: 12px/1.45 ui-monospace, Menlo, Consolas, monospace; }
  .md pre code { background: none; padding: 0; }
  .cursor { display: inline-block; width: 7px; height: 14px; background: var(--accent); margin-left: 2px; vertical-align: -2px; animation: blink 1s steps(2, start) infinite; }
  @keyframes blink { to { opacity: 0; } }
  .activity { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
  .pulse { width: 7px; height: 7px; border-radius: 50%; background: var(--accent); animation: pulse 1.2s ease-in-out infinite; }
  @keyframes pulse { 0%,100% { opacity: .35; transform: scale(.85); } 50% { opacity: 1; transform: scale(1.1); } }
  .meta {
    margin-top: 8px; padding-top: 7px; border-top: 1px solid var(--line);
    display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 11.5px; color: var(--muted);
  }
  .meta code { font: 11.5px/1 ui-monospace, Menlo, Consolas, monospace; background: var(--code); padding: 3px 6px; border-radius: 5px; }
  .meta .err { color: var(--bad); }
  .sync-inline {
    margin-left: auto; padding: 3px 8px; border-radius: 6px; border: 1px solid var(--line);
    background: transparent; color: var(--accent); font: 500 11.5px/1 inherit; cursor: pointer;
  }
  .sync-inline:hover { background: var(--hover); }

  .jump-btn {
    position: absolute; right: 26px; bottom: 108px; z-index: 15;
    padding: 7px 13px; border-radius: 999px; border: 1px solid var(--line);
    background: var(--card); color: var(--text); font: 500 12px/1 inherit; cursor: pointer;
    box-shadow: 0 4px 14px rgba(0,0,0,.15); display: none;
  }
  .jump-btn.show { display: inline-flex; align-items: center; gap: 5px; }

  /* Composer */
  .composer-wrap {
    flex: 0 0 auto; padding: 10px 20px 16px; background: var(--bg); border-top: 1px solid var(--line);
  }
  .composer {
    max-width: 820px; margin: 0 auto; background: var(--card); border: 1px solid var(--line);
    border-radius: 16px; padding: 8px 10px 8px 14px; display: flex; align-items: flex-end; gap: 10px;
    box-shadow: 0 2px 10px rgba(0,0,0,.05);
  }
  .composer:focus-within { border-color: var(--accent); }
  .composer textarea {
    flex: 1 1 auto; border: 0; outline: 0; resize: none; background: transparent; color: var(--text);
    font: 14px/1.5 inherit; min-height: 24px; max-height: 180px; padding: 4px 0;
  }
  .composer-hint { max-width: 820px; margin: 5px auto 0; font-size: 11px; color: var(--muted); display: flex; justify-content: space-between; }

  /* Modal & Preview */
  .backdrop {
    position: fixed; inset: 0; background: rgba(0,0,0,.45); z-index: 40;
    display: none; align-items: center; justify-content: center; padding: 20px;
  }
  .backdrop.open { display: flex; }
  .modal {
    width: 100%; max-width: 520px; background: var(--card); border: 1px solid var(--line);
    border-radius: 16px; padding: 20px; box-shadow: 0 18px 48px rgba(0,0,0,.28);
  }
  .modal.wide { max-width: 760px; max-height: 82vh; display: flex; flex-direction: column; }
  .modal-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
  .modal-head h3 { margin: 0; font-size: 16px; }
  .field { margin-bottom: 12px; }
  .field label { display: block; font-size: 11.5px; color: var(--muted); margin-bottom: 4px; }
  .field input, .field textarea {
    width: 100%; padding: 9px 11px; border-radius: 10px; border: 1px solid var(--line);
    background: var(--bg); color: var(--text); font: inherit;
  }
  .field textarea { min-height: 76px; resize: vertical; }
  .preview-body {
    flex: 1 1 auto; overflow: auto; background: var(--bg); border: 1px solid var(--line);
    border-radius: 10px; padding: 14px; font: 12.5px/1.55 ui-monospace, Menlo, Consolas, monospace;
    white-space: pre-wrap; word-break: break-word; margin: 0;
  }
  @media (max-width: 820px) {
    .side { width: 220px; flex-basis: 220px; }
  }
${PANE_CSS}
</style></head>
<body>
<div class="app">
  <aside class="side">
    <div class="brand"><span class="brand-dot"></span><span>DSH Colab</span><button class="theme-btn" id="themeBtn" type="button">☀️ 浅色</button></div>
    <div class="new-wrap">
      <button class="new-btn" id="newMenuBtn" type="button">＋ 新建 / 上传</button>
      <div class="new-menu" id="newMenu">
        <button id="menuNewText" type="button">📄 新建文档（Markdown / 文本）</button>
        <button id="menuUploadFile" type="button">⬆️ 上传新文件（Word / Excel / PPT / PDF）</button>
        <div class="sep"></div>
        <button id="openJoin" type="button">📁 加入新的共享文件夹</button>
      </div>
    </div>
    <div class="sec-title"><span>已加入的共享</span><span id="roomCount">0</span></div>
    <div class="room-list" id="roomList"></div>
    <div class="files-wrap">
      <div class="sec-title"><span>文件夹内容</span><button class="btn" id="refreshFiles" type="button" style="padding:2px 7px;font-size:11px">刷新</button></div>
      <div class="file-search"><input id="fileFilter" placeholder="搜索文件名…"></div>
      <div class="file-list" id="fileList"><div class="muted" style="padding:8px">选择一个共享文件夹查看文件</div></div>
    </div>
  </aside>
  <div class="resizer" id="resizerLeft" title="拖动调整侧边栏宽度"></div>

  <main class="main">
    <div class="topbar" id="topbar">
      <span class="top-title" id="topTitle">尚未选择共享</span>
      <span class="pill" id="livePill" style="display:none"><span class="dot" id="liveDot"></span><span id="liveText">连接中</span></span>
      <span class="pill path" id="pathPill" style="display:none" title="点击复制本地路径"></span>
      <div class="top-actions" id="topActions" style="display:none">
        <button class="btn" id="syncBtn" type="button">重新同步</button>
        <button class="btn danger" id="leaveBtn" type="button">移除</button>
      </div>
    </div>
    <div class="toast" id="toast"></div>
    <div class="stream" id="stream">
      <div class="stream-inner" id="streamInner">
        <div class="empty-state">
          <h2>像 Google Drive 一样共享文件夹</h2>
          <p>点击左侧「加入共享文件夹」粘贴邀请字符串，就能看到共享目录的文件，并在同一个聊天室里和主人的 DSH 对话。</p>
          <button class="btn primary" id="emptyJoin" type="button">加入共享文件夹</button>
        </div>
      </div>
    </div>
    <button class="jump-btn" id="jumpBtn" type="button">↓ 回到最新消息</button>
    <div class="composer-wrap" id="composerWrap" style="display:none">
      <div class="composer">
        <textarea id="input" rows="1" placeholder="在聊天室里发消息…（Enter 发送，Shift+Enter 换行）"></textarea>
        <button class="btn danger" id="stopAgentBtn" type="button" style="display:none;border-color:var(--bad)">⏹ 停止</button>
        <button class="btn primary" id="sendBtn" type="button">发送</button>
      </div>
      <div class="composer-hint">
        <span>消息实时流式回复 · 文件改动自动记录为 Git 提交</span>
        <span id="charCount">0 / 4000</span>
      </div>
    </div>
  </main>
${PANE_HTML}
</div>

<div class="backdrop" id="joinModal">
  <div class="modal">
    <div class="modal-head"><h3>加入共享文件夹</h3><button class="btn" id="closeJoin" type="button">关闭</button></div>
    <div class="field"><label>邀请字符串（向主机索取）</label><textarea id="invite" placeholder="粘贴邀请字符串（colab-room/1）"></textarea></div>
    <div class="field"><label>保存到本机的空文件夹</label><input id="dir" value="${esc(defaults.dir)}" placeholder="C:\\Users\\you\\colab-room"></div>
    <div class="field"><label>你的名字（将显示在聊天和 Git 提交记录中）</label><input id="name" value="${esc(defaults.name)}" placeholder="例如 Alice"></div>
    <div id="joinErr" style="color:var(--bad);font-size:12px;margin-bottom:8px;white-space:pre-wrap"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;align-items:center">
      <span id="joinState" style="font-size:12px;color:var(--muted)"></span>
      <button class="btn primary" id="joinSubmit" type="button">加入并拉取文件</button>
    </div>
  </div>
</div>

${NEW_FILE_MODAL_HTML}
<script>
(function () {
  'use strict'
  var localSecret = ${JSON.stringify(String(localSecret)).replaceAll('<', '\\u003c')}
  var $ = function (id) { return document.getElementById(id) }

  var rooms = []
  var activeId = null
  var messages = []
  var optimistic = []
  var files = []
  var streamAbort = null
  var pollTimer = null
  var toastTimer = null
  var sending = false

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  }

  function showToast(kind, text) {
    var box = $('toast')
    box.className = 'toast ' + kind
    box.textContent = text
    clearTimeout(toastTimer)
    toastTimer = setTimeout(function () { box.className = 'toast' }, 4200)
  }

  function api(path, body) {
    return fetch('/joined/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', 'x-colab-local': localSecret },
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (r) {
      return r.json().then(function (v) {
        if (!r.ok || v.ok === false) throw new Error(v.message || ('HTTP ' + r.status))
        return v
      })
    })
  }

  /** Safe, lightweight markdown renderer for AI replies. */
  function renderMd(raw) {
    var text = String(raw == null ? '' : raw).replace(/\\r\\n/g, '\\n')
    var blocks = text.split('\`\`\`')
    var out = ''
    for (var i = 0; i < blocks.length; i += 1) {
      if (i % 2 === 1) {
        var code = blocks[i].replace(/^[a-zA-Z0-9_-]*\\n/, '')
        out += '<pre><code>' + esc(code) + '</code></pre>'
        continue
      }
      var lines = blocks[i].split('\\n')
      var inList = false
      for (var j = 0; j < lines.length; j += 1) {
        var line = lines[j]
        var listMatch = /^\\s*[-*•]\\s+(.*)$/.exec(line)
        if (listMatch) {
          if (!inList) { out += '<ul>'; inList = true }
          out += '<li>' + inlineMd(listMatch[1]) + '</li>'
          continue
        }
        if (inList) { out += '</ul>'; inList = false }
        var headMatch = /^#{1,3}\\s+(.*)$/.exec(line)
        if (headMatch) {
          out += '<h3>' + inlineMd(headMatch[1]) + '</h3>'
        } else if (line.trim() !== '') {
          out += '<p>' + inlineMd(line) + '</p>'
        }
      }
      if (inList) out += '</ul>'
    }
    return out
  }

  function inlineMd(line) {
    var s = esc(line)
    s = s.replace(/\\[([^\\]]+)\\]\\(([^)]+)\\)/g, '$1')
    s = s.replace(/\`([^\`]+)\`/g, '<code>$1</code>')
    s = s.replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>')
    return s
  }

  function activityText(activity, status) {
    if (activity && activity.indexOf('tool:') === 0) return '正在使用工具 ' + activity.slice(5) + '…'
    if (activity === 'writing') return '正在回复…'
    if (activity === 'thinking') return '思考中…'
    if (status === 'queued') return '排队中…'
    return 'agent 正在处理…'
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

  function activeRoom() {
    for (var i = 0; i < rooms.length; i += 1) {
      if (rooms[i].roomId === activeId) return rooms[i]
    }
    return null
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

  function renderSidebar() {
    $('roomCount').textContent = String(rooms.length)
    var box = $('roomList')
    if (!rooms.length) {
      box.innerHTML = '<div style="padding:8px 10px;font-size:12px;color:var(--muted)">还没有加入共享</div>'
      return
    }
    box.innerHTML = rooms.map(function (r) {
      return '<div class="room-item' + (r.roomId === activeId ? ' active' : '') + '" data-room="' + esc(r.roomId) + '">'
        + '<span class="dot' + (r.reachable ? ' on' : '') + '"></span>'
        + '<span class="rname">' + esc(r.label || r.roomId) + '</span>'
        + '<span class="rcnt">' + esc(r.files) + '</span></div>'
    }).join('')
    box.querySelectorAll('[data-room]').forEach(function (el) {
      el.onclick = function () { selectRoom(el.getAttribute('data-room')) }
    })
  }

  function renderFiles() {
    var q = $('fileFilter').value.trim().toLowerCase()
    var box = $('fileList')
    if (!activeId) {
      box.innerHTML = '<div style="padding:8px;font-size:12px;color:var(--muted)">选择一个共享文件夹查看文件</div>'
      return
    }
    var list = files.filter(function (f) { return !q || f.path.toLowerCase().indexOf(q) >= 0 })
    if (!list.length) {
      box.innerHTML = '<div style="padding:8px;font-size:12px;color:var(--muted)">' + (files.length ? '没有匹配的文件' : '文件夹为空') + '</div>'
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
    if (!activeId) return
    api('files?roomId=' + encodeURIComponent(activeId)).then(function (v) {
      files = v.files || []
      renderFiles()
    }).catch(function () {})
  }

  function openPreview(path) {
    if (!activeId) return
    filePane.open(path, 'preview')
  }

${PANE_SCRIPT}
  var filePane = createFilePane({
    toast: showToast,
    rawUrl: function (path, dl) {
      return '/joined/api/raw?roomId=' + encodeURIComponent(activeId) + '&path=' + encodeURIComponent(path) + '&s=' + encodeURIComponent(localSecret) + (dl ? '&download=1' : '')
    },
    loadFile: function (path) { return api('file?roomId=' + encodeURIComponent(activeId) + '&path=' + encodeURIComponent(path)) },
    loadDiff: function (path) { return api('diff?roomId=' + encodeURIComponent(activeId) + '&path=' + encodeURIComponent(path)) },
    saveFile: function (path, payload) { return api('save', Object.assign({ roomId: activeId, path: path }, payload)) },
    pushLocal: function (path, message) { return api('push-local', { roomId: activeId, path: path, message: message }) },
    onChanged: function () { loadFiles() }
  })

  /** Build or update one turn node in place so scroll position never resets. */
  function syncTurnNode(container, item, myName) {
    var key = item.id
    var node = container.querySelector('.turn[data-key="' + key + '"]')
    var created = false
    if (!node) {
      node = document.createElement('div')
      node.className = 'turn'
      node.setAttribute('data-key', key)
      var mine = item.guestName === myName
      node.innerHTML = '<div class="msg ' + (mine ? 'mine' : 'them') + '"><div class="who"><strong>' + esc(item.guestName || 'guest') + '</strong></div><div class="body"></div></div>'
        + '<div class="msg agent" style="display:none"><div class="who"><strong>DSH</strong><span class="activity"></span></div><div class="md reply-body"></div><div class="meta" style="display:none"></div></div>'
      node.querySelector('.body').textContent = item.text || ''
      container.appendChild(node)
      created = true
    }
    updateAgentBubble(node, item)
    return created
  }

  function updateAgentBubble(node, item) {
    var agent = node.querySelector('.msg.agent')
    var active = item.status === 'queued' || item.status === 'running'
    var showAgent = !!(item.reply || item.error || active)
    agent.style.display = showAgent ? '' : 'none'
    if (!showAgent) return

    var actEl = agent.querySelector('.activity')
    actEl.innerHTML = active
      ? '<span class="pulse"></span><span>' + esc(activityText(item.activity, item.status)) + '</span>'
      : ''

    var replyEl = agent.querySelector('.reply-body')
    var replyText = item.reply || ''
    var sig = replyText + '|' + (active ? '1' : '0')
    if (replyEl.getAttribute('data-sig') !== sig) {
      replyEl.setAttribute('data-sig', sig)
      replyEl.innerHTML = (replyText ? renderMd(replyText) : '') + (active && replyText ? '<span class="cursor"></span>' : '')
    }

    var metaEl = agent.querySelector('.meta')
    var metaHtml = ''
    if (item.commit && item.commit.short) {
      metaHtml += '<code>' + esc(item.commit.short) + '</code><span>' + esc(String(item.commit.files || 0)) + ' 个文件 · +' + esc(String(item.commit.insertions || 0)) + ' −' + esc(String(item.commit.deletions || 0)) + '</span>'
        + '<button class="sync-inline" type="button">同步到本地</button>'
    }
    if (item.error) metaHtml += '<span class="err">' + esc(item.error) + '</span>'
    if (item.commitError) metaHtml += '<span class="err">' + esc(item.commitError) + '</span>'
    if (metaEl.getAttribute('data-sig') !== metaHtml) {
      metaEl.setAttribute('data-sig', metaHtml)
      metaEl.innerHTML = metaHtml
      metaEl.style.display = metaHtml ? 'flex' : 'none'
      var sb = metaEl.querySelector('.sync-inline')
      if (sb) sb.onclick = function () { doSync() }
    }
  }

  function reconcileChat(forceScroll) {
    var room = activeRoom()
    var inner = $('streamInner')
    if (!room) return
    var shouldStick = forceScroll || nearBottom()

    // Drop optimistic entries that have appeared on the server
    optimistic = optimistic.filter(function (opt) {
      return !messages.some(function (m) { return m.text === opt.text && m.createdAt >= opt.createdAt - 15000 })
    })
    var combined = messages.concat(optimistic)
    var isBusy = combined.some(function (m) { return m.status === 'queued' || m.status === 'running' })
    var sab = $('stopAgentBtn'); if (sab) sab.style.display = isBusy ? 'inline-flex' : 'none'

    if (!combined.length) {
      if (!inner.querySelector('.empty-state')) {
        inner.innerHTML = '<div class="empty-state"><h2>' + esc(room.label || room.roomId) + '</h2><p>还没有消息。在下面说一句，主人的 DSH 会在这份共享文件夹里帮你处理。</p></div>'
      }
      return
    }
    var empty = inner.querySelector('.empty-state')
    if (empty) empty.remove()

    var keep = {}
    for (var i = 0; i < combined.length; i += 1) {
      keep[combined[i].id] = true
      syncTurnNode(inner, combined[i], room.name)
    }
    inner.querySelectorAll('.turn').forEach(function (n) {
      if (!keep[n.getAttribute('data-key')]) n.remove()
    })
    if (shouldStick) scrollBottom(true)
  }

  function applyDelta(delta) {
    if (!delta || !delta.id) return
    var shouldStick = nearBottom()
    var found = null
    for (var i = 0; i < messages.length; i += 1) {
      if (messages[i].id === delta.id) {
        if (typeof delta.reply === 'string') messages[i].reply = delta.reply
        if (delta.activity !== undefined) messages[i].activity = delta.activity
        messages[i].status = 'running'
        found = messages[i]
        break
      }
    }
    if (!found) return
    var node = $('streamInner').querySelector('.turn[data-key="' + found.id + '"]')
    if (node) updateAgentBubble(node, found)
    if (shouldStick) scrollBottom(true)
  }

  function setLive(connected, text) {
    $('livePill').style.display = activeId ? 'inline-flex' : 'none'
    $('livePill').className = 'pill' + (connected ? ' live' : '')
    $('liveDot').className = 'dot' + (connected ? ' on' : '')
    $('liveText').textContent = text
  }

  /** Open a streaming SSE connection using fetch so x-colab-local header is sent. */
  function connectStream(roomId) {
    if (streamAbort) streamAbort.abort()
    clearTimeout(pollTimer)
    streamAbort = new AbortController()
    var signal = streamAbort.signal
    setLive(false, '连接中…')

    fetch('/joined/api/events?roomId=' + encodeURIComponent(roomId), {
      method: 'GET',
      headers: { 'x-colab-local': localSecret, 'accept': 'text/event-stream' },
      signal: signal
    }).then(function (response) {
      if (!response.ok || !response.body) throw new Error('HTTP ' + response.status)
      setLive(true, '实时连接')
      var reader = response.body.getReader()
      var decoder = new TextDecoder()
      var buffer = ''
      var eventName = 'message'
      var first = true

      function pump() {
        return reader.read().then(function (step) {
          if (step.done) throw new Error('closed')
          buffer += decoder.decode(step.value, { stream: true })
          var parts = buffer.split('\\n\\n')
          buffer = parts.pop()
          for (var i = 0; i < parts.length; i += 1) {
            var block = parts[i]
            eventName = 'message'
            var dataLines = []
            block.split('\\n').forEach(function (line) {
              if (line.indexOf('event:') === 0) eventName = line.slice(6).trim()
              else if (line.indexOf('data:') === 0) dataLines.push(line.slice(5).trim())
            })
            if (!dataLines.length) continue
            try {
              var payload = JSON.parse(dataLines.join('\\n'))
              if (eventName === 'delta') {
                applyDelta(payload)
              } else if (eventName === 'state' && Array.isArray(payload.requests)) {
                var prevCommits = messages.filter(function (m) { return m.commit && m.commit.short }).length
                messages = payload.requests
                reconcileChat(first)
                first = false
                var nextCommits = messages.filter(function (m) { return m.commit && m.commit.short }).length
                if (nextCommits > prevCommits) { loadFiles(); filePane.refresh() }
              }
            } catch (e) {}
          }
          return pump()
        })
      }
      return pump()
    }).catch(function () {
      if (signal.aborted) return
      setLive(false, '重连中…')
      fallbackPoll(roomId)
      pollTimer = setTimeout(function () {
        if (activeId === roomId) connectStream(roomId)
      }, 3000)
    })
  }

  function fallbackPoll(roomId) {
    api('list').then(function (v) {
      rooms = v.rooms || []
      renderSidebar()
      var r = activeRoom()
      if (r && r.roomId === roomId) {
        messages = r.requests || []
        reconcileChat(false)
      }
    }).catch(function () {})
  }

  function selectRoom(roomId) {
    if (activeId === roomId) return
    activeId = roomId
    filePane.close()
    messages = []
    optimistic = []
    files = []
    $('streamInner').innerHTML = ''
    renderSidebar()
    var room = activeRoom()
    if (!room) {
      $('topTitle').textContent = '尚未选择共享'
      $('pathPill').style.display = 'none'
      $('topActions').style.display = 'none'
      $('composerWrap').style.display = 'none'
      setLive(false, '')
      return
    }
    $('topTitle').textContent = room.label || room.roomId
    $('pathPill').textContent = room.dir
    $('pathPill').style.display = 'inline-flex'
    $('topActions').style.display = 'flex'
    $('composerWrap').style.display = 'block'
    messages = room.requests || []
    reconcileChat(true)
    loadFiles()
    connectStream(roomId)
  }

  function loadRooms(pickId) {
    return api('list').then(function (v) {
      rooms = v.rooms || []
      renderSidebar()
      if (pickId) {
        activeId = null
        selectRoom(pickId)
      } else if (!activeId && rooms.length) {
        selectRoom(rooms[0].roomId)
      } else if (activeId && !activeRoom()) {
        activeId = null
        if (rooms.length) selectRoom(rooms[0].roomId)
        else {
          $('topTitle').textContent = '尚未选择共享'
          $('pathPill').style.display = 'none'
          $('topActions').style.display = 'none'
          $('composerWrap').style.display = 'none'
          $('streamInner').innerHTML = '<div class="empty-state"><h2>像 Google Drive 一样共享文件夹</h2><p>点击左侧「加入共享文件夹」粘贴邀请字符串，就能看到共享目录的文件并开始对话。</p><button class="btn primary" id="emptyJoin2" type="button">加入共享文件夹</button></div>'
          var b = $('emptyJoin2'); if (b) b.onclick = openJoinModal
        }
      }
    }).catch(function (e) { showToast('err', e.message) })
  }

  function doSync() {
    if (!activeId) return
    $('syncBtn').disabled = true
    $('syncBtn').textContent = '同步中…'
    api('sync', { roomId: activeId }).then(function (v) {
      showToast('ok', '已同步：' + v.files + ' 个文件（' + v.bytesText + '）')
      loadFiles()
      return api('list').then(function (l) { rooms = l.rooms || []; renderSidebar() })
    }).catch(function (e) {
      showToast('err', '同步失败：' + e.message)
    }).then(function () {
      $('syncBtn').disabled = false
      $('syncBtn').textContent = '重新同步'
    })
  }

  function sendMessage() {
    var room = activeRoom()
    var input = $('input')
    var text = input.value.trim()
    if (!room || !text || sending) return
    sending = true
    $('sendBtn').disabled = true
    var localId = 'opt_' + Date.now()
    optimistic.push({ id: localId, guestName: room.name, text: text, status: 'queued', activity: 'thinking', createdAt: Date.now() })
    input.value = ''
    input.style.height = 'auto'
    $('charCount').textContent = '0 / 4000'
    reconcileChat(true)

    api('request', { roomId: room.roomId, text: text }).then(function () {
      // SSE will replace the optimistic item and stream the reply live.
    }).catch(function (e) {
      optimistic = optimistic.filter(function (o) { return o.id !== localId })
      reconcileChat(false)
      showToast('err', e.message)
      input.value = text
    }).then(function () {
      sending = false
      $('sendBtn').disabled = false
      input.focus()
    })
  }

  function openJoinModal() { $('newMenu').classList.remove('open'); $('joinErr').textContent = ''; $('joinModal').classList.add('open'); $('invite').focus() }
  function closeJoinModal() { $('joinModal').classList.remove('open') }

  $('openJoin').onclick = openJoinModal
  $('emptyJoin').onclick = openJoinModal
  $('closeJoin').onclick = closeJoinModal
  $('joinModal').onclick = function (e) { if (e.target === $('joinModal')) closeJoinModal() }

  $('joinSubmit').onclick = function () {
    var body = { invite: $('invite').value.trim(), dir: $('dir').value.trim(), name: $('name').value.trim() }
    $('joinErr').textContent = ''
    $('joinSubmit').disabled = true
    $('joinState').textContent = '正在拉取文件快照…'
    api('join', body).then(function (v) {
      $('invite').value = ''
      closeJoinModal()
      showToast('ok', '已加入 ' + (v.label || v.roomId) + '：' + v.files + ' 个文件（' + v.bytesText + '）')
      return loadRooms(v.roomId)
    }).catch(function (e) {
      $('joinErr').textContent = e.message
    }).then(function () {
      $('joinSubmit').disabled = false
      $('joinState').textContent = ''
    })
  }

  $('syncBtn').onclick = doSync
  $('leaveBtn').onclick = function () {
    var room = activeRoom()
    if (!room) return
    if (!confirm('从列表移除「' + (room.label || room.roomId) + '」？本机已下载的文件不会被删除。')) return
    api('leave', { roomId: room.roomId }).then(function () {
      if (streamAbort) streamAbort.abort()
      showToast('ok', '已移除该共享')
      return loadRooms()
    }).catch(function (e) { showToast('err', e.message) })
  }
  $('pathPill').onclick = function () {
    var room = activeRoom()
    if (!room) return
    if (navigator.clipboard) navigator.clipboard.writeText(room.dir).then(function () { showToast('ok', '已复制本地路径') }, function () {})
  }
  $('refreshFiles').onclick = loadFiles
  $('fileFilter').oninput = renderFiles
  $('sendBtn').onclick = sendMessage
  $('stopAgentBtn').onclick = function () {
    if (!activeId) return
    $('stopAgentBtn').disabled = true
    api('cancel', { roomId: activeId }).then(function () {
      optimistic = []
      showToast('ok', '已停止 Agent')
      fallbackPoll(activeId)
    }).catch(function (e) { showToast('err', e.message) }).then(function () { $('stopAgentBtn').disabled = false })
  }

  $('input').addEventListener('input', function () {
    var el = $('input')
    $('charCount').textContent = el.value.length + ' / 4000'
    el.style.height = 'auto'
    el.style.height = Math.min(180, el.scrollHeight) + 'px'
  })
  $('input').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      sendMessage()
    }
  })

  initThemeAndSplitters()
  initNewMenuAndModal({
    toast: showToast,
    canCreate: function () { return !!activeId },
    saveFile: function (path, payload) { return api('save', Object.assign({ roomId: activeId, path: path }, payload)) },
    onCreated: function (path) { loadFiles(); filePane.open(path, 'preview') }
  })
  loadRooms()
})()
</script>
</body></html>`
}

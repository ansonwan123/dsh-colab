/**
 * Owner workspace served by the plugin's own listener (loopback only).
 *
 * Google Drive–style layout: left sidebar for shared folders and files,
 * Share dialog for guest links and room invites, Git version history modal
 * with one-click revert, and a live streaming room chat where the owner can
 * follow along and speak too.
 *
 * @module dsh-colab/admin
 */

import { NEW_FILE_MODAL_HTML, PANE_CSS, PANE_HTML, PANE_SCRIPT } from './pane.js'

/** Escape HTML text. */
function esc(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function listenerPort(origin) {
  try {
    const port = new URL(origin).port
    return port === '' ? '4311' : port
  } catch {
    return '4311'
  }
}

/**
 * Render the owner workspace.
 * @param origin - the listener origin this page was served from.
 * @param localSecret - per-process header the page sends to its API.
 * @returns one complete HTML document.
 */
export function adminPage(origin, localSecret = '') {
  const port = listenerPort(origin)
  return `<!doctype html>
<html lang="zh"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DSH Colab · 我的共享</title>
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
    --code: rgba(0,0,0,.055);
    --ok: #137333;
    --ok-bg: rgba(19,115,51,.10);
    --warn: #b45309;
    --warn-bg: rgba(180,83,9,.14);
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
      --active: rgba(138,180,248,.16);
      --accent: #8ab4f8;
      --accent-text: #0b1929;
      --mine: #2a56c6;
      --mine-text: #f8faff;
      --code: rgba(255,255,255,.08);
      --ok: #81c995;
      --ok-bg: rgba(129,201,149,.14);
      --warn: #f2c14e;
      --warn-bg: rgba(242,193,78,.14);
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
    width: 280px; flex: 0 0 280px; background: var(--side); border-right: 1px solid var(--line);
    display: flex; flex-direction: column; min-height: 0;
  }
  .brand { display: flex; align-items: center; gap: 10px; padding: 16px 16px 10px; font-weight: 600; font-size: 15px; }
  .brand-dot { width: 10px; height: 10px; border-radius: 3px; background: var(--accent); }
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
  .share-list { padding: 0 8px; overflow-y: auto; max-height: 32%; }
  .share-item {
    display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 10px;
    cursor: pointer; user-select: none; margin-bottom: 2px;
  }
  .share-item:hover { background: var(--hover); }
  .share-item.active { background: var(--active); font-weight: 600; }
  .share-item .sname { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--ok); flex: 0 0 7px; }
  .dot.paused { background: var(--warn); }

  .files-wrap { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; border-top: 1px solid var(--line); margin-top: 8px; }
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
    flex: 0 0 auto; display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
    padding: 12px 20px; border-bottom: 1px solid var(--line); background: var(--card);
  }
  .top-title { font-weight: 600; font-size: 16px; }
  .pill { font-size: 11.5px; padding: 3px 9px; border-radius: 999px; background: var(--code); color: var(--muted); display: inline-flex; align-items: center; gap: 6px; }
  .pill.warn { background: var(--warn-bg); color: var(--warn); }
  .pill.path { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, Menlo, Consolas, monospace; }
  .top-actions { margin-left: auto; display: flex; gap: 7px; flex-wrap: wrap; }
  button.btn {
    padding: 7px 12px; border-radius: 9px; border: 1px solid var(--line);
    background: var(--card); color: var(--text); font: 500 12.5px/1.1 inherit; cursor: pointer;
  }
  button.btn:hover { background: var(--hover); }
  button.btn.primary { background: var(--accent); color: var(--accent-text); border-color: transparent; }
  button.btn.danger { color: var(--bad); }
  button.btn:disabled { opacity: .45; cursor: default; }

  .toast {
    position: absolute; top: 62px; right: 20px; z-index: 30; max-width: 420px;
    padding: 9px 13px; border-radius: 10px; font-size: 12.5px; box-shadow: 0 6px 20px rgba(0,0,0,.14);
    display: none;
  }
  .toast.ok { display: block; background: var(--card); border: 1px solid var(--ok); color: var(--ok); }
  .toast.err { display: block; background: var(--card); border: 1px solid var(--bad); color: var(--bad); }

  .stream { flex: 1 1 auto; overflow-y: auto; padding: 20px 20px 24px; }
  .stream-inner { max-width: 820px; width: 100%; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
  .empty-state { margin: auto; text-align: center; max-width: 420px; padding: 44px 20px; color: var(--muted); }
  .empty-state h2 { margin: 0 0 8px; font-size: 17px; color: var(--text); }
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
  .meta .err { color: var(--bad); }

  .jump-btn {
    position: absolute; right: 26px; bottom: 104px; z-index: 15;
    padding: 7px 13px; border-radius: 999px; border: 1px solid var(--line);
    background: var(--card); color: var(--text); font: 500 12px/1 inherit; cursor: pointer;
    box-shadow: 0 4px 14px rgba(0,0,0,.15); display: none;
  }
  .jump-btn.show { display: inline-flex; }

  .composer-wrap { flex: 0 0 auto; padding: 10px 20px 16px; border-top: 1px solid var(--line); background: var(--bg); }
  .composer {
    max-width: 820px; margin: 0 auto; background: var(--card); border: 1px solid var(--line);
    border-radius: 16px; padding: 8px 10px 8px 14px; display: flex; align-items: flex-end; gap: 10px;
  }
  .composer:focus-within { border-color: var(--accent); }
  .composer textarea {
    flex: 1 1 auto; border: 0; outline: 0; resize: none; background: transparent; color: var(--text);
    font: 14px/1.5 inherit; min-height: 24px; max-height: 180px; padding: 4px 0;
  }

  .backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.45); z-index: 40; display: none; align-items: center; justify-content: center; padding: 20px; }
  .backdrop.open { display: flex; }
  .modal { width: 100%; max-width: 580px; max-height: 84vh; overflow: auto; background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 20px; }
  .modal.wide { max-width: 760px; display: flex; flex-direction: column; }
  .modal-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
  .modal-head h3 { margin: 0; font-size: 16px; }
  .field { margin-bottom: 12px; }
  .field label { display: block; font-size: 11.5px; color: var(--muted); margin-bottom: 4px; }
  .field input, .field select { width: 100%; padding: 9px 11px; border-radius: 10px; border: 1px solid var(--line); background: var(--bg); color: var(--text); font: inherit; }
  .guest-row { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-bottom: 1px dashed var(--line); font-size: 12.5px; }
  .guest-row:last-child { border-bottom: 0; }
  .link-box { flex: 1 1 auto; font: 11.5px/1.35 ui-monospace, Menlo, Consolas, monospace; word-break: break-all; color: var(--muted); }
  pre.box { background: var(--bg); border: 1px solid var(--line); padding: 10px 12px; border-radius: 10px; overflow: auto; font: 12px/1.45 ui-monospace, Menlo, Consolas, monospace; white-space: pre-wrap; word-break: break-all; }
  .hist-row { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-bottom: 1px dashed var(--line); font-size: 12.5px; }
  .hist-row:last-child { border-bottom: 0; }
${PANE_CSS}
</style></head>
<body>
<div class="app">
  <aside class="side">
    <div class="brand"><span class="brand-dot"></span><span>DSH Colab · 主机</span><button class="theme-btn" id="themeBtn" type="button">☀️ 浅色</button></div>
    <div class="new-wrap">
      <button class="new-btn" id="newMenuBtn" type="button">＋ 新建 / 上传</button>
      <div class="new-menu" id="newMenu">
        <button id="menuNewText" type="button">📄 新建文档（Markdown / 文本）</button>
        <button id="menuUploadFile" type="button">⬆️ 上传新文件（Word / Excel / PPT / PDF）</button>
        <div class="sep"></div>
        <button id="openCreate" type="button">📁 共享新的文件夹</button>
      </div>
    </div>
    <div class="sec-title"><span>我的共享</span><span id="shareCount">0</span></div>
    <div class="share-list" id="shareList"></div>
    <div class="files-wrap">
      <div class="sec-title"><span>文件夹内容</span><button class="btn" id="refreshFiles" type="button" style="padding:2px 7px;font-size:11px">刷新</button></div>
      <div class="file-search"><input id="fileFilter" placeholder="搜索文件名…"></div>
      <div class="file-list" id="fileList"><div style="padding:8px;font-size:12px;color:var(--muted)">选择一个共享查看文件</div></div>
    </div>
  </aside>
  <div class="resizer" id="resizerLeft" title="拖动调整侧边栏宽度"></div>

  <main class="main">
    <div class="topbar">
      <span class="top-title" id="topTitle">尚未选择共享</span>
      <span class="pill warn" id="pausedPill" style="display:none">已暂停</span>
      <span class="pill" id="scopePill" style="display:none"></span>
      <span class="pill path" id="pathPill" style="display:none"></span>
      <div class="top-actions" id="topActions" style="display:none">
        <button class="btn primary" id="shareBtn" type="button">共享 / 邀请</button>
        <button class="btn" id="scopeBtn" type="button">权限限制</button>
        <button class="btn" id="historyBtn" type="button">版本历史</button>
        <button class="btn" id="pauseBtn" type="button">暂停</button>
        <button class="btn danger" id="stopBtn" type="button">停止共享</button>
      </div>
    </div>
    <div class="toast" id="toast"></div>
    <div class="stream" id="stream">
      <div class="stream-inner" id="streamInner">
        <div class="empty-state">
          <h2>共享一个项目文件夹</h2>
          <p>选择本机目录后，可以像 Google Drive 一样发链接或房间邀请给别人。大家在同一个聊天室里和你的 DSH 对话，每次改文件都会自动留下一条可回退的 Git 提交。</p>
          <button class="btn primary" id="emptyCreate" type="button">共享文件夹</button>
        </div>
      </div>
    </div>
    <button class="jump-btn" id="jumpBtn" type="button">↓ 回到最新消息</button>
    <div class="composer-wrap" id="composerWrap" style="display:none">
      <div class="composer">
        <textarea id="input" rows="1" placeholder="以主人身份在聊天室发言…（Enter 发送，Shift+Enter 换行）"></textarea>
        <button class="btn danger" id="stopAgentBtn" type="button" style="display:none;border-color:var(--bad)">⏹ 停止</button>
        <button class="btn primary" id="sendBtn" type="button">发送</button>
      </div>
    </div>
  </main>
${PANE_HTML}
</div>

<div class="backdrop" id="createModal">
  <div class="modal">
    <div class="modal-head"><h3>共享一个文件夹</h3><button class="btn" id="closeCreate" type="button">关闭</button></div>
    <div class="field" id="dirPickWrap" style="display:none"><label>从最近会话选择目录</label><select id="dirPick"></select></div>
    <div class="field"><label>文件夹绝对路径</label><input id="dir" placeholder="C:\\Users\\you\\my-project"></div>
    <div class="field"><label>共享名称</label><input id="label" placeholder="例如 项目演示"></div>
    <div class="field"><label>第一位访客名字</label><input id="guest" placeholder="例如 Alice"></div>
    <div id="createErr" style="color:var(--bad);font-size:12px;margin-bottom:8px"></div>
    <div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn primary" id="createSubmit" type="button">创建共享</button></div>
  </div>
</div>

<div class="backdrop" id="shareModal">
  <div class="modal">
    <div class="modal-head"><h3>共享与邀请</h3><button class="btn" id="closeShare" type="button">关闭</button></div>
    <div style="font-weight:600;margin-bottom:6px">方式 1：访客链接（对方只需浏览器）</div>
    <div id="guestList"></div>
    <div style="display:flex;gap:8px;margin:10px 0 18px">
      <input id="newGuestName" placeholder="新增访客名" style="flex:1;padding:8px 10px;border-radius:9px;border:1px solid var(--line);background:var(--bg);color:var(--text)">
      <button class="btn" id="addGuestBtn" type="button">添加访客</button>
    </div>
    <div style="font-weight:600;margin-bottom:6px">方式 2：房间邀请（对方电脑装有 DSH + dsh-colab，可拉取本地文件）</div>
    <p style="font-size:12px;color:var(--muted);margin:0 0 8px">对方在自己的电脑打开 <code>http://127.0.0.1:${esc(port)}/join</code>，粘贴下面生成的邀请即可。</p>
    <div style="display:flex;gap:8px;margin-bottom:8px">
      <button class="btn primary" id="mintInviteBtn" type="button">生成 / 复制邀请</button>
    </div>
    <div id="inviteBox"></div>
  </div>
</div>

<div class="backdrop" id="historyModal">
  <div class="modal wide">
    <div class="modal-head"><h3>版本历史（Git）</h3><button class="btn" id="closeHistory" type="button">关闭</button></div>
    <p style="font-size:12px;color:var(--muted);margin:0 0 10px">每次干净工作区下的对话改文件，都会记在发言人名下。点「回退」会生成一条新的 revert 提交，不会删历史。</p>
    <div id="historyList" style="overflow:auto"></div>
  </div>
</div>

${NEW_FILE_MODAL_HTML}
<script>
(function () {
  'use strict'
  var localSecret = ${JSON.stringify(String(localSecret)).replaceAll('<', '\\u003c')}
  var $ = function (id) { return document.getElementById(id) }

  var shares = []
  var directories = []
  var activeId = null
  var messages = []
  var files = []
  var streamAbort = null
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

  function copy(text, label) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { showToast('ok', label || '已复制') }, function () {})
  }

  function api(path, body) {
    return fetch('/admin/api/' + path, {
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
      if (i % 2 === 1) { out += '<pre><code>' + esc(blocks[i].replace(/^[a-zA-Z0-9_-]*\\n/, '')) + '</code></pre>'; continue }
      var lines = blocks[i].split('\\n')
      var inList = false
      for (var j = 0; j < lines.length; j += 1) {
        var line = lines[j]
        var lm = /^\\s*[-*•]\\s+(.*)$/.exec(line)
        if (lm) { if (!inList) { out += '<ul>'; inList = true } out += '<li>' + inlineMd(lm[1]) + '</li>'; continue }
        if (inList) { out += '</ul>'; inList = false }
        var hm = /^#{1,3}\\s+(.*)$/.exec(line)
        if (hm) out += '<h3>' + inlineMd(hm[1]) + '</h3>'
        else if (line.trim() !== '') out += '<p>' + inlineMd(line) + '</p>'
      }
      if (inList) out += '</ul>'
    }
    return out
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

  function activeShare() {
    for (var i = 0; i < shares.length; i += 1) if (shares[i].id === activeId) return shares[i]
    return null
  }

  function nearBottom() {
    var el = $('stream')
    return el.scrollHeight - el.scrollTop - el.clientHeight < 110
  }

  function scrollBottom(force) {
    var el = $('stream')
    if (force || nearBottom()) { el.scrollTop = el.scrollHeight; $('jumpBtn').classList.remove('show') }
  }

  $('stream').addEventListener('scroll', function () { $('jumpBtn').classList.toggle('show', !nearBottom()) })
  $('jumpBtn').onclick = function () { scrollBottom(true) }

  function renderSidebar() {
    $('shareCount').textContent = String(shares.length)
    var box = $('shareList')
    if (!shares.length) {
      box.innerHTML = '<div style="padding:8px 10px;font-size:12px;color:var(--muted)">还没有共享</div>'
      return
    }
    box.innerHTML = shares.map(function (s) {
      return '<div class="share-item' + (s.id === activeId ? ' active' : '') + '" data-share="' + esc(s.id) + '">'
        + '<span class="dot' + (s.paused ? ' paused' : '') + '"></span>'
        + '<span class="sname">' + esc(s.label) + '</span></div>'
    }).join('')
    box.querySelectorAll('[data-share]').forEach(function (el) {
      el.onclick = function () { selectShare(el.getAttribute('data-share')) }
    })
  }

  function renderFiles() {
    var q = $('fileFilter').value.trim().toLowerCase()
    var box = $('fileList')
    if (!activeId) { box.innerHTML = '<div style="padding:8px;font-size:12px;color:var(--muted)">选择一个共享查看文件</div>'; return }
    var list = files.filter(function (f) { return !q || f.path.toLowerCase().indexOf(q) >= 0 })
    if (!list.length) { box.innerHTML = '<div style="padding:8px;font-size:12px;color:var(--muted)">' + (files.length ? '无匹配文件' : '文件夹为空') + '</div>'; return }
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
    api('files?shareId=' + encodeURIComponent(activeId)).then(function (v) { files = v.files || []; renderFiles() }).catch(function () {})
  }

  function openPreview(path) {
    if (!activeId) return
    filePane.open(path, 'preview')
  }

${PANE_SCRIPT}
  var filePane = createFilePane({
    toast: showToast,
    rawUrl: function (path, dl) {
      return '/admin/api/raw?shareId=' + encodeURIComponent(activeId) + '&path=' + encodeURIComponent(path) + '&s=' + encodeURIComponent(localSecret) + (dl ? '&download=1' : '')
    },
    loadFile: function (path) { return api('file?shareId=' + encodeURIComponent(activeId) + '&path=' + encodeURIComponent(path)) },
    loadDiff: function (path) { return api('diff?shareId=' + encodeURIComponent(activeId) + '&path=' + encodeURIComponent(path)) },
    saveFile: function (path, payload) { return api('save', Object.assign({ shareId: activeId, path: path, name: 'Owner' }, payload)) },
    onChanged: function () { loadFiles() }
  })

  function updateAgentBubble(node, item) {
    var agent = node.querySelector('.msg.agent')
    var active = item.status === 'queued' || item.status === 'running'
    var show = !!(item.reply || item.error || active)
    agent.style.display = show ? '' : 'none'
    if (!show) return
    agent.querySelector('.activity').innerHTML = active
      ? '<span class="pulse"></span><span>' + esc(item.activity === 'writing' ? '正在回复…' : '思考中…') + '</span>'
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
    if (item.commit && item.commit.short) meta += '<code>' + esc(item.commit.short) + '</code><span>' + esc(String(item.commit.files || 0)) + ' 个文件 · +' + esc(String(item.commit.insertions || 0)) + ' −' + esc(String(item.commit.deletions || 0)) + '</span>'
    if (item.error) meta += '<span class="err">' + esc(item.error) + '</span>'
    if (item.commitError) meta += '<span class="err">' + esc(item.commitError) + '</span>'
    if (metaEl.getAttribute('data-sig') !== meta) {
      metaEl.setAttribute('data-sig', meta)
      metaEl.innerHTML = meta
      metaEl.style.display = meta ? 'flex' : 'none'
    }
  }

  function reconcileChat(forceScroll) {
    var inner = $('streamInner')
    var share = activeShare()
    if (!share) return
    var shouldStick = forceScroll || nearBottom()
    var isBusy = messages.some(function (m) { return m.status === 'queued' || m.status === 'running' })
    var sab = $('stopAgentBtn'); if (sab) sab.style.display = isBusy ? 'inline-flex' : 'none'
    if (!messages.length) {
      if (!inner.querySelector('.empty-state')) inner.innerHTML = '<div class="empty-state"><h2>' + esc(share.label) + '</h2><p>还没有对话。点右上角「共享 / 邀请」发给别人，或在下面直接和 DSH 对话。</p></div>'
      return
    }
    var empty = inner.querySelector('.empty-state')
    if (empty) empty.remove()
    var keep = {}
    for (var i = 0; i < messages.length; i += 1) {
      var item = messages[i]
      keep[item.id] = true
      var node = inner.querySelector('.turn[data-key="' + item.id + '"]')
      if (!node) {
        node = document.createElement('div')
        node.className = 'turn'
        node.setAttribute('data-key', item.id)
        var mine = item.guestName === 'Owner'
        node.innerHTML = '<div class="msg ' + (mine ? 'mine' : 'them') + '"><div class="who"><strong>' + esc(item.guestName || 'guest') + '</strong></div><div class="body"></div></div>'
          + '<div class="msg agent" style="display:none"><div class="who"><strong>DSH</strong><span class="activity"></span></div><div class="md reply-body"></div><div class="meta" style="display:none"></div></div>'
        node.querySelector('.body').textContent = item.text || ''
        inner.appendChild(node)
      }
      updateAgentBubble(node, item)
    }
    inner.querySelectorAll('.turn').forEach(function (n) { if (!keep[n.getAttribute('data-key')]) n.remove() })
    if (shouldStick) scrollBottom(true)
  }

  function connectStream(shareId) {
    if (streamAbort) streamAbort.abort()
    streamAbort = new AbortController()
    var signal = streamAbort.signal
    var first = true
    fetch('/admin/api/events?shareId=' + encodeURIComponent(shareId), {
      method: 'GET',
      headers: { 'x-colab-local': localSecret, 'accept': 'text/event-stream' },
      signal: signal
    }).then(function (r) {
      if (!r.ok || !r.body) throw new Error('HTTP ' + r.status)
      var reader = r.body.getReader()
      var decoder = new TextDecoder()
      var buffer = ''
      function pump() {
        return reader.read().then(function (step) {
          if (step.done) throw new Error('closed')
          buffer += decoder.decode(step.value, { stream: true })
          var parts = buffer.split('\\n\\n')
          buffer = parts.pop()
          for (var i = 0; i < parts.length; i += 1) {
            var evName = 'message'
            var data = []
            parts[i].split('\\n').forEach(function (line) {
              if (line.indexOf('event:') === 0) evName = line.slice(6).trim()
              else if (line.indexOf('data:') === 0) data.push(line.slice(5).trim())
            })
            if (!data.length) continue
            try {
              var payload = JSON.parse(data.join('\\n'))
              if (evName === 'delta') {
                var stick = nearBottom()
                for (var k = 0; k < messages.length; k += 1) {
                  if (messages[k].id === payload.id) {
                    if (typeof payload.reply === 'string') messages[k].reply = payload.reply
                    if (payload.activity !== undefined) messages[k].activity = payload.activity
                    messages[k].status = 'running'
                    var node = $('streamInner').querySelector('.turn[data-key="' + payload.id + '"]')
                    if (node) updateAgentBubble(node, messages[k])
                    if (stick) scrollBottom(true)
                    break
                  }
                }
              } else if (evName === 'state' && Array.isArray(payload.requests)) {
                var prevC = messages.filter(function (m) { return m.commit && m.commit.short }).length
                messages = payload.requests
                reconcileChat(first)
                first = false
                if (messages.filter(function (m) { return m.commit && m.commit.short }).length > prevC) { loadFiles(); filePane.refresh() }
              }
            } catch (e) {}
          }
          return pump()
        })
      }
      return pump()
    }).catch(function () {
      if (signal.aborted) return
      setTimeout(function () { if (activeId === shareId) connectStream(shareId) }, 3000)
    })
  }

  function updateHeader() {
    var s = activeShare()
    if (!s) {
      $('topTitle').textContent = '尚未选择共享'
      $('pausedPill').style.display = 'none'
      $('scopePill').style.display = 'none'
      $('pathPill').style.display = 'none'
      $('topActions').style.display = 'none'
      $('composerWrap').style.display = 'none'
      return
    }
    var strict = s.folderOnly !== false
    $('topTitle').textContent = s.label
    $('pausedPill').style.display = s.paused ? 'inline-flex' : 'none'
    $('scopePill').style.display = 'inline-flex'
    $('scopePill').textContent = strict ? '🔒 仅限本文件夹' : '⚠️ 完整权限'
    $('scopePill').className = 'pill' + (strict ? '' : ' warn')
    $('scopePill').style.background = strict ? 'var(--ok-bg)' : ''
    $('scopePill').style.color = strict ? 'var(--ok)' : ''
    $('scopeBtn').textContent = strict ? '放开权限' : '锁定到本文件夹'
    $('pathPill').textContent = s.dir
    $('pathPill').style.display = 'inline-flex'
    $('topActions').style.display = 'flex'
    $('pauseBtn').textContent = s.paused ? '继续' : '暂停'
    $('composerWrap').style.display = 'block'
  }

  function selectShare(shareId) {
    if (activeId === shareId) return
    activeId = shareId
    messages = []
    files = []
    $('streamInner').innerHTML = ''
    renderSidebar()
    updateHeader()
    if (!activeShare()) return
    loadFiles()
    connectStream(shareId)
  }

  function loadStatus(pickId) {
    return api('status').then(function (st) {
      shares = st.shares || []
      directories = st.directories || []
      if (directories.length) {
        $('dirPickWrap').style.display = 'block'
        $('dirPick').innerHTML = '<option value="">— 选择一个最近目录 —</option>' + directories.map(function (d) {
          return '<option value="' + esc(d.dir) + '">' + esc((d.title || d.dir) + ' · ' + d.dir) + '</option>'
        }).join('')
      }
      renderSidebar()
      if (pickId) { activeId = null; selectShare(pickId) }
      else if (!activeId && shares.length) selectShare(shares[0].id)
      else if (activeId && !activeShare()) {
        activeId = null
        if (shares.length) selectShare(shares[0].id)
        else updateHeader()
      } else {
        updateHeader()
      }
    }).catch(function (e) { showToast('err', e.message) })
  }

  function renderShareModal() {
    var s = activeShare()
    if (!s) return
    $('guestList').innerHTML = (s.guests || []).map(function (g) {
      return '<div class="guest-row"><strong style="min-width:64px">' + esc(g.name) + '</strong><span class="link-box">' + esc(g.url) + '</span><button class="btn" data-copy="' + esc(g.url) + '" type="button">复制链接</button></div>'
    }).join('') || '<div style="font-size:12px;color:var(--muted)">暂无访客链接</div>'
    $('guestList').querySelectorAll('[data-copy]').forEach(function (b) {
      b.onclick = function () { copy(b.getAttribute('data-copy'), '已复制访客链接') }
    })
  }

  function openHistory() {
    var s = activeShare()
    if (!s) return
    $('historyList').innerHTML = '<div style="color:var(--muted);font-size:12px">加载中…</div>'
    $('historyModal').classList.add('open')
    api('history?shareId=' + encodeURIComponent(s.id)).then(function (v) {
      var list = v.commits || []
      $('historyList').innerHTML = list.length ? list.map(function (c) {
        return '<div class="hist-row"><code>' + esc(c.short) + '</code><span style="flex:1">' + esc(c.subject) + '</span><span style="color:var(--muted)">' + esc(c.author) + '</span><button class="btn" data-rev="' + esc(c.sha) + '" type="button">回退</button></div>'
      }).join('') : '<div style="color:var(--muted);font-size:12px">还没有提交记录。</div>'
      $('historyList').querySelectorAll('[data-rev]').forEach(function (b) {
        b.onclick = function () {
          var sha = b.getAttribute('data-rev')
          if (!confirm('回退提交 ' + sha.slice(0, 7) + '？会新增一条 revert 提交。')) return
          api('revert', { shareId: s.id, sha: sha }).then(function () { showToast('ok', '已回退 ' + sha.slice(0, 7)); openHistory(); loadFiles() })
            .catch(function (e) { showToast('err', e.message) })
        }
      })
    }).catch(function (e) { $('historyList').innerHTML = '<div style="color:var(--bad)">' + esc(e.message) + '</div>' })
  }

  function sendOwnerChat() {
    var s = activeShare()
    var input = $('input')
    var text = input.value.trim()
    if (!s || !text || sending) return
    sending = true
    $('sendBtn').disabled = true
    input.value = ''
    input.style.height = 'auto'
    api('chat', { shareId: s.id, text: text, name: 'Owner' }).catch(function (e) {
      showToast('err', e.message)
      input.value = text
    }).then(function () {
      sending = false
      $('sendBtn').disabled = false
      input.focus()
    })
  }

  $('openCreate').onclick = function () { $('newMenu').classList.remove('open'); $('createErr').textContent = ''; $('createModal').classList.add('open'); $('dir').focus() }
  $('emptyCreate').onclick = $('openCreate').onclick
  $('closeCreate').onclick = function () { $('createModal').classList.remove('open') }
  $('createModal').onclick = function (e) { if (e.target === $('createModal')) $('createModal').classList.remove('open') }
  $('dirPick').onchange = function () { if ($('dirPick').value) $('dir').value = $('dirPick').value }
  $('createSubmit').onclick = function () {
    api('share', { dir: $('dir').value.trim(), label: $('label').value.trim(), guestName: $('guest').value.trim() }).then(function (v) {
      $('createModal').classList.remove('open')
      $('dir').value = ''; $('label').value = ''; $('guest').value = ''
      showToast('ok', '已创建共享')
      return loadStatus(v.share && v.share.id)
    }).catch(function (e) { $('createErr').textContent = e.message })
  }

  $('shareBtn').onclick = function () { $('inviteBox').innerHTML = ''; renderShareModal(); $('shareModal').classList.add('open') }
  $('closeShare').onclick = function () { $('shareModal').classList.remove('open') }
  $('shareModal').onclick = function (e) { if (e.target === $('shareModal')) $('shareModal').classList.remove('open') }
  $('addGuestBtn').onclick = function () {
    var s = activeShare(); if (!s) return
    api('guest', { shareId: s.id, name: $('newGuestName').value.trim() }).then(function () {
      $('newGuestName').value = ''
      return loadStatus().then(renderShareModal)
    }).catch(function (e) { showToast('err', e.message) })
  }
  $('mintInviteBtn').onclick = function () {
    var s = activeShare(); if (!s) return
    api('invite', { shareId: s.id }).then(function (v) {
      copy(v.invite, '邀请字符串已复制')
      $('inviteBox').innerHTML = '<pre class="box">' + esc(v.invite) + '</pre>'
    }).catch(function (e) { showToast('err', e.message) })
  }

  $('historyBtn').onclick = openHistory
  $('closeHistory').onclick = function () { $('historyModal').classList.remove('open') }
  $('historyModal').onclick = function (e) { if (e.target === $('historyModal')) $('historyModal').classList.remove('open') }

  $('pauseBtn').onclick = function () {
    var s = activeShare(); if (!s) return
    api('pause', { shareId: s.id, paused: !s.paused }).then(function () { return loadStatus() }).catch(function (e) { showToast('err', e.message) })
  }
  $('scopeBtn').onclick = function () {
    var s = activeShare(); if (!s) return
    var next = s.folderOnly === false
    if (!next && !confirm('确定要关闭「仅限本文件夹」吗？关闭后访客可通过 Agent 使用终端、联网和读取本机其他目录。')) return
    api('restrict', { shareId: s.id, folderOnly: next }).then(function () {
      showToast('ok', next ? '已锁定：Agent 只能访问本共享文件夹' : '已放开：Agent 使用完整权限')
      return loadStatus()
    }).catch(function (e) { showToast('err', e.message) })
  }
  $('stopBtn').onclick = function () {
    var s = activeShare(); if (!s) return
    if (!confirm('停止共享「' + s.label + '」？所有访客链接和房间邀请都会失效。')) return
    api('revoke', { shareId: s.id }).then(function () { showToast('ok', '已停止共享'); return loadStatus() }).catch(function (e) { showToast('err', e.message) })
  }

  $('refreshFiles').onclick = loadFiles
  $('fileFilter').oninput = renderFiles
  $('sendBtn').onclick = sendOwnerChat
  $('stopAgentBtn').onclick = function () {
    var s = activeShare(); if (!s) return
    $('stopAgentBtn').disabled = true
    api('cancel', { shareId: s.id }).then(function () {
      showToast('ok', '已停止 Agent')
    }).catch(function (e) { showToast('err', e.message) }).then(function () { $('stopAgentBtn').disabled = false })
  }
  $('input').addEventListener('input', function () {
    var el = $('input')
    el.style.height = 'auto'
    el.style.height = Math.min(180, el.scrollHeight) + 'px'
  })
  $('input').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendOwnerChat() }
  })

  initThemeAndSplitters()
  initNewMenuAndModal({
    toast: showToast,
    canCreate: function () { return !!activeId },
    saveFile: function (path, payload) { return api('save', Object.assign({ shareId: activeId, path: path, name: 'Owner' }, payload)) },
    onCreated: function (path) { loadFiles(); filePane.open(path, 'preview') }
  })
  loadStatus()
})()
</script>
</body></html>`
}

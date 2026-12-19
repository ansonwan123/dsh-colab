/**
 * Participant page served by the plugin's own listener on the participant's
 * machine (loopback only).
 *
 * The participant pastes an invite, picks a local directory, and the plugin
 * downloads the shared snapshot there. Requests typed on this page are proxied
 * to the Host's agent; the local copy is the participant's own working tree.
 *
 * @module dsh-colab/join
 */

/** Escape HTML text. */
function esc(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

/**
 * Render the participant page.
 * @param defaults - suggested directory and display name.
 * @returns one complete HTML document.
 */
export function joinPage(defaults) {
  const localSecret = defaults.localSecret ?? ''
  return `<!doctype html>
<html lang="zh"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>dsh-colab · 加入共享</title>
<style>
  :root { color-scheme: light dark; --bg:#f6f7f9; --card:#fff; --text:#16181d; --muted:#6b7280; --line:rgba(0,0,0,.1); --code:rgba(0,0,0,.05); }
  @media (prefers-color-scheme: dark) { :root { --bg:#0e0f12; --card:#17191d; --text:#f2f3f5; --muted:#9aa0aa; --line:rgba(255,255,255,.1); --code:rgba(255,255,255,.06); } }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font:14px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif; }
  .shell { max-width: 820px; margin: 0 auto; padding: 28px 18px 80px; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  .sub { color: var(--muted); font-size: 13px; margin: 0 0 20px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 16px; margin-bottom: 14px; }
  .row { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
  input, textarea { padding: 8px 10px; border-radius: 9px; border: 1px solid var(--line); background: transparent; color: inherit; font: inherit; width: 100%; }
  textarea { min-height: 70px; resize: vertical; }
  .field { margin-bottom: 10px; }
  .label { font-size: 11px; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); margin-bottom: 4px; }
  button { padding: 8px 13px; border-radius: 9px; border: 1px solid var(--line); background: transparent; color: inherit; font: 500 13px/1.1 inherit; cursor: pointer; }
  button.primary { background: var(--text); color: var(--bg); border-color: transparent; }
  button:disabled { opacity: .5; cursor: default; }
  .muted { color: var(--muted); font-size: 12px; }
  .err { color: #b42318; font-size: 12px; margin-top: 8px; white-space: pre-wrap; }
  .ok { color: #0f7b46; font-size: 12px; margin-top: 8px; }
  .room { border-top: 1px solid var(--line); padding-top: 14px; margin-top: 14px; }
  .room:first-of-type { border-top: 0; margin-top: 0; padding-top: 0; }
  .name { font-weight: 600; }
  .path { font: 12px/1.4 ui-monospace,Menlo,Consolas,monospace; color: var(--muted); word-break: break-all; margin: 2px 0 10px; }
  .badge { font-size: 11px; padding: 2px 7px; border-radius: 999px; background: var(--code); color: var(--muted); }
  .chat { display: flex; flex-direction: column; gap: 8px; max-height: 420px; overflow: auto; padding: 8px 2px 4px; }
  .bubble { max-width: 86%; border-radius: 14px; padding: 8px 12px; white-space: pre-wrap; word-break: break-word; }
  .bubble.mine { align-self: flex-end; background: var(--text); color: var(--bg); }
  .bubble.them, .bubble.agent { align-self: flex-start; background: var(--code); }
  .who { font-size: 11px; opacity: .7; margin-bottom: 3px; }
  .meta { font-size: 11px; opacity: .7; margin-top: 4px; }
</style></head>
<body><div class="shell">
  <h1>dsh-colab · 加入共享</h1>
  <p class="sub">粘贴邀请并加入后，这里就是聊天室。大家看到同一段对话，主人的 DSH 会记住上下文。</p>

  <div class="card">
    <div class="field"><div class="label">邀请</div><textarea id="invite" placeholder="粘贴邀请字符串（colab-room/1）"></textarea></div>
    <div class="row">
      <div class="field" style="flex:1 1 300px"><div class="label">本地目录</div><input id="dir" value="${esc(defaults.dir)}" placeholder="C:\\\\Users\\\\you\\\\colab-room"></div>
      <div class="field" style="flex:0 1 180px"><div class="label">你的名字</div><input id="name" value="${esc(defaults.name)}" placeholder="Alice"></div>
    </div>
    <div class="row"><button class="primary" id="join">加入并拉取快照</button><span id="joinState" class="muted"></span></div>
    <div id="joinOut"></div>
  </div>

  <div class="card">
    <div class="row" style="margin-bottom:8px"><div style="font-weight:600">已加入的共享</div><button id="reload" style="margin-left:auto">刷新</button></div>
    <div id="rooms"><span class="muted">加载中…</span></div>
  </div>
</div>
<script>
(function () {
  'use strict'
  var localSecret = ${JSON.stringify(String(localSecret)).replaceAll('<', '\\u003c')}
  var $ = function (id) { return document.getElementById(id) }
  var out = $('joinOut'), roomsBox = $('rooms')

  function esc(v) { return String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;') }
  function api(path, body) {
    return fetch('/joined/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', 'x-colab-local': localSecret },
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (r) { return r.json().then(function (v) { if (!r.ok || v.ok === false) throw new Error(v.message || ('HTTP ' + r.status)); return v }) })
  }
  function show(kind, text) { out.innerHTML = '<div class="' + kind + '">' + esc(text) + '</div>' }
  var timer = null
  function busy(list) {
    return (list.rooms || []).some(function (room) {
      return (room.requests || []).some(function (request) {
        return request.status === 'queued' || request.status === 'running'
      })
    })
  }
  function schedule(ms) {
    clearTimeout(timer)
    timer = setTimeout(refresh, ms)
  }

  function typingRequest() {
    var active = document.activeElement
    return !!(active && roomsBox.contains(active) && active.hasAttribute('data-req'))
  }

  function readDrafts() {
    var drafts = {}
    var focusId = null
    var start = 0
    var end = 0
    roomsBox.querySelectorAll('.room').forEach(function (room) {
      var input = room.querySelector('[data-req]')
      if (!input) return
      var id = room.getAttribute('data-id')
      drafts[id] = input.value
      if (input === document.activeElement) {
        focusId = id
        start = input.selectionStart || 0
        end = input.selectionEnd || 0
      }
    })
    return { drafts: drafts, focusId: focusId, start: start, end: end }
  }

  function restoreDrafts(state) {
    Object.keys(state.drafts).forEach(function (id) {
      var room = roomsBox.querySelector('.room[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]')
      var input = room && room.querySelector('[data-req]')
      if (!input) return
      input.value = state.drafts[id]
      if (state.focusId === id) {
        input.focus()
        try { input.setSelectionRange(state.start, state.end) } catch (e) {}
      }
    })
  }

  function render(list, state) {
    if (!list.rooms.length) { roomsBox.innerHTML = '<span class="muted">还没有加入任何共享。</span>'; return }
    roomsBox.innerHTML = list.rooms.map(function (room) {
      var chat = (room.requests || []).map(function (r) {
        var mine = r.guestName === room.name
        var html = '<div class="bubble ' + (mine ? 'mine' : 'them') + '"><div class="who">' + esc(r.guestName || 'guest') + '</div>' + esc(r.text) + '</div>'
        if (r.reply || r.error || r.status === 'queued' || r.status === 'running') {
          html += '<div class="bubble agent"><div class="who">DSH</div>'
            + (r.reply ? esc(r.reply) : '')
            + (r.error ? '<div class="err">' + esc(r.error) + '</div>' : '')
            + (r.status === 'queued' || r.status === 'running' ? '<div class="meta">agent 正在回复…</div>' : '')
            + (r.commit && r.commit.short ? '<div class="meta">' + esc(r.commit.short) + '</div>' : '')
            + '</div>'
        }
        return html
      }).join('')
      var draft = state.drafts[room.roomId] || ''
      return '<div class="room" data-id="' + esc(room.roomId) + '">'
        + '<div class="row"><span class="name">' + esc(room.label || room.roomId) + '</span>'
        + '<span class="badge">' + esc(room.host) + '</span>'
        + '<span class="badge">' + esc(room.files) + ' 文件</span>'
        + '<span class="badge">' + esc(room.bytesText) + '</span>'
        + '<button data-act="sync" style="margin-left:auto">重新同步</button></div>'
        + '<div class="path">' + esc(room.dir) + '</div>'
        + '<div class="chat" data-chat>' + (chat || '<span class="muted">还没有消息。在下面说一句。</span>') + '</div>'
        + '<div class="row" style="margin-top:8px"><input data-req placeholder="给聊天室发消息…" style="flex:1 1 320px" value="' + esc(draft) + '"><button data-act="send">发送</button></div>'
        + '</div>'
    }).join('')
  }

  function refresh() {
    api('list').then(function (list) {
      if (typingRequest()) {
        schedule(busy(list) ? 1500 : 5000)
        return
      }
      var state = readDrafts()
      render(list, state)
      restoreDrafts(state)
      roomsBox.querySelectorAll('[data-act]').forEach(function (button) {
        button.onclick = function () {
          var room = button.closest('.room'); var id = room.getAttribute('data-id'); var act = button.getAttribute('data-act')
          if (act === 'sync') {
            button.disabled = true
            api('sync', { roomId: id }).then(function (v) { show('ok', '已同步：' + v.files + ' 个文件，' + v.bytesText); refresh() })
              .catch(function (e) { show('err', e.message) }).then(function () { button.disabled = false })
          } else {
            var input = room.querySelector('[data-req]'); var text = input.value.trim()
            if (!text) return
            button.disabled = true
            api('request', { roomId: id, text: text }).then(function () { input.value = ''; show('ok', '请求已发送，等待主人的 agent。'); refresh() })
              .catch(function (e) { show('err', e.message) }).then(function () { button.disabled = false })
          }
        }
      })
      schedule(busy(list) ? 1500 : 5000)
    }).catch(function (e) {
      show('err', e.message)
      schedule(8000)
    })
  }

  $('join').onclick = function () {
    var body = { invite: $('invite').value.trim(), dir: $('dir').value.trim(), name: $('name').value.trim() }
    $('join').disabled = true; $('joinState').textContent = '拉取快照…'
    api('join', body).then(function (v) {
      show('ok', '已加入 ' + (v.label || v.roomId) + '：' + v.files + ' 个文件，' + v.bytesText + (v.skipped ? '（跳过 ' + v.skipped + ' 项）' : '') + (v.failures && v.failures.length ? '。有 ' + v.failures.length + ' 个文件没拉下来' : ''))
      $('invite').value = ''
      refresh()
    }).catch(function (e) { show('err', e.message) })
      .then(function () { $('join').disabled = false; $('joinState').textContent = '' })
  }
  $('reload').onclick = refresh
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') refresh()
  })
  refresh()
})()
</script>
</body></html>`
}

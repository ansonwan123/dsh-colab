/**
 * The guest page of dsh-colab.
 *
 * One self-contained document: no external stylesheet, script, or font. The
 * page talks to its share's guest API only (a token-scoped `POST` under
 * `/colab/x/<shareId>`), so a guest needs no DSH account, cookie, or install.
 *
 * @module dsh-colab/page
 */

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
 * Render the guest page.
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
  const boot = JSON.stringify({
    api: input.apiPath,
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
<title>${escapeHtml(share.label)} · shared with DSH</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #f6f7f9;
    --card: #ffffff;
    --text: #16181d;
    --muted: #6b7280;
    --line: rgba(0,0,0,.09);
    --accent: #16181d;
    --accent-text: #ffffff;
    --ok: #0f7b46;
    --ok-bg: rgba(15,123,70,.10);
    --warn: #8a5a00;
    --warn-bg: rgba(138,90,0,.10);
    --bad: #b42318;
    --bad-bg: rgba(180,35,24,.10);
    --code: rgba(0,0,0,.05);
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #0e0f12;
      --card: #17191d;
      --text: #f2f3f5;
      --muted: #9aa0aa;
      --line: rgba(255,255,255,.10);
      --accent: #f9fafb;
      --accent-text: #111214;
      --ok: #6ee7a8;
      --ok-bg: rgba(110,231,168,.12);
      --warn: #f2c14e;
      --warn-bg: rgba(242,193,78,.12);
      --bad: #fca5a5;
      --bad-bg: rgba(252,165,165,.12);
      --code: rgba(255,255,255,.06);
    }
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    margin: 0; background: var(--bg); color: var(--text);
    font: 15px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .shell { max-width: 760px; margin: 0 auto; padding: 28px 20px 140px; }
  header { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; margin-bottom: 4px; }
  h1 { font-size: 19px; margin: 0; letter-spacing: -.01em; }
  .tag { font-size: 12px; padding: 2px 8px; border-radius: 999px; background: var(--code); color: var(--muted); }
  .sub { color: var(--muted); font-size: 13px; margin: 0 0 22px; }
  .thread { display: flex; flex-direction: column; gap: 10px; }
  .empty { color: var(--muted); font-size: 14px; padding: 28px 0; text-align: center; }
  .msg { max-width: 86%; background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 10px 14px; }
  .msg.mine { align-self: flex-end; background: var(--accent); color: var(--accent-text); border-color: transparent; }
  .msg.agent, .msg.them { align-self: flex-start; }
  .msg.mine .who, .msg.mine .meta, .msg.mine .chip { color: inherit; opacity: .8; }
  .who { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); margin-bottom: 6px; }
  .chip { font-size: 11px; line-height: 1; padding: 4px 7px; border-radius: 999px; border: 1px solid transparent; }
  .chip.queued, .chip.running { background: var(--warn-bg); color: var(--warn); }
  .chip.done { background: var(--ok-bg); color: var(--ok); }
  .chip.failed, .chip.needs-owner { background: var(--bad-bg); color: var(--bad); }
  .text { white-space: pre-wrap; word-break: break-word; }
  .reply { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line); white-space: pre-wrap; word-break: break-word; }
  .meta { margin-top: 10px; display: flex; gap: 10px; flex-wrap: wrap; font-size: 12px; color: var(--muted); align-items: center; }
  code { font: 12px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: var(--code); padding: 3px 6px; border-radius: 6px; }
  .error { color: var(--bad); }
  .composer {
    position: fixed; left: 0; right: 0; bottom: 0; padding: 12px 20px calc(12px + env(safe-area-inset-bottom));
    background: linear-gradient(to top, var(--bg) 70%, transparent);
  }
  .composer-inner { max-width: 760px; margin: 0 auto; background: var(--card); border: 1px solid var(--line);
    border-radius: 16px; padding: 10px; box-shadow: 0 10px 30px rgba(0,0,0,.08); }
  textarea {
    width: 100%; border: 0; outline: 0; resize: none; background: transparent; color: var(--text);
    font: inherit; min-height: 52px; max-height: 220px; padding: 4px 6px;
  }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 2px 4px 0; }
  .hint { font-size: 12px; color: var(--muted); }
  button {
    border: 0; border-radius: 10px; background: var(--accent); color: var(--accent-text);
    font: 600 14px/1 inherit; padding: 10px 18px; cursor: pointer;
  }
  button:disabled { opacity: .45; cursor: default; }
  .banner { margin: 0 0 16px; padding: 10px 14px; border-radius: 10px; background: var(--warn-bg); color: var(--warn); font-size: 13px; }
</style>
</head>
<body>
<div class="shell">
  <header>
    <h1 id="title">${escapeHtml(share.label)}</h1>
    <span class="tag" id="mode">${share.paused === true ? 'paused' : 'shared folder'}</span>
  </header>
  <p class="sub">Signed in as <strong>${escapeHtml(guest.name)}</strong>. This is the room chat. Everyone here sees the same conversation, and the DSH agent keeps the context.</p>
  <div id="banner"></div>
  <div class="thread" id="thread"><div class="empty">Nothing yet — describe what you need below.</div></div>
</div>
<div class="composer">
  <div class="composer-inner">
    <textarea id="input" placeholder="Message the room…" rows="2"></textarea>
    <div class="row">
      <span class="hint"><span id="count">0</span>/4000 · Ctrl + Enter to send</span>
      <button id="send" type="button">Send</button>
    </div>
  </div>
</div>
<script>
(function () {
  'use strict'
  var boot = ${boot}
  var thread = document.getElementById('thread')
  var input = document.getElementById('input')
  var send = document.getElementById('send')
  var count = document.getElementById('count')
  var banner = document.getElementById('banner')
  var mode = document.getElementById('mode')
  var requests = []
  var sending = false
  var timer = null
  var lastError = ''

  function api(op, extra) {
    var body = Object.assign({ op: op }, extra || {})
    return fetch(boot.api + '?k=' + encodeURIComponent(boot.token), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit'
    }).then(function (response) {
      return response.json().then(function (value) {
        if (!response.ok || value.ok === false) {
          var error = new Error(value && value.message ? value.message : 'HTTP ' + response.status)
          error.code = value && value.code
          throw error
        }
        return value
      })
    })
  }

  function when(ms) {
    if (!ms) return ''
    var delta = Math.max(0, Date.now() - ms)
    if (delta < 60000) return Math.round(delta / 1000) + 's ago'
    if (delta < 3600000) return Math.round(delta / 60000) + 'm ago'
    return Math.round(delta / 3600000) + 'h ago'
  }

  function chip(status) {
    var labels = { queued: 'queued', running: 'agent working…', done: 'answered', failed: 'failed', 'needs-owner': 'owner input needed' }
    var label = labels[status] || 'unknown'
    var cls = labels[status] ? status : 'failed'
    return '<span class="chip ' + cls + '">' + label + '</span>'
  }

  function render() {
    if (!requests.length) {
      thread.innerHTML = '<div class="empty">No messages yet. Say hello below.</div>'
      return
    }
    var stick = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80
    var html = ''
    for (var i = 0; i < requests.length; i += 1) {
      var item = requests[i]
      var mine = item.guestName === boot.guest
      html += '<div class="msg ' + (mine ? 'mine' : 'them') + '"><div class="who"><strong>' + escape(item.guestName || 'guest') + '</strong>' + chip(item.status) + '<span>' + when(item.createdAt) + '</span></div>'
      html += '<div class="text">' + escape(item.text) + '</div></div>'
      if (item.reply || item.error || item.status === 'queued' || item.status === 'running') {
        html += '<div class="msg agent"><div class="who"><strong>DSH</strong></div>'
        if (item.reply) html += '<div class="text">' + escape(plain(item.reply)) + '</div>'
        var meta = ''
        if (item.commit && item.commit.short) {
          meta += '<code>' + escape(item.commit.short) + '</code><span>' + escape(String(item.commit.files || 0)) + ' file(s), +' + escape(String(item.commit.insertions || 0)) + ' −' + escape(String(item.commit.deletions || 0)) + '</span>'
        }
        if (item.error) meta += '<span class="error">' + escape(item.error) + '</span>'
        if (item.commitError) meta += '<span class="error">commit failed: ' + escape(item.commitError) + '</span>'
        if (item.status === 'queued' || item.status === 'running') meta += '<span>agent working…</span>'
        if (meta) html += '<div class="meta">' + meta + '</div>'
        html += '</div>'
      }
    }
    thread.innerHTML = html
    if (stick) window.scrollTo(0, document.body.scrollHeight)
  }

  function escape(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  /** Guest replies are plain text: keep a markdown link's label only. */
  function plain(value) {
    var text = String(value == null ? '' : value)
    var out = ''
    for (var i = 0; i < text.length; i += 1) {
      if (text.charAt(i) === '[') {
        var close = text.indexOf(']', i + 1)
        if (close > i + 1 && text.charAt(close + 1) === '(') {
          var end = text.indexOf(')', close + 2)
          if (end > close) {
            out += text.slice(i + 1, close)
            i = end
            continue
          }
        }
      }
      out += text.charAt(i)
    }
    return out
  }

  function setBanner(text) {
    if (text === lastError) return
    lastError = text
    banner.innerHTML = text ? '<div class="banner">' + escape(text) + '</div>' : ''
  }

  function schedule(ms) {
    clearTimeout(timer)
    timer = setTimeout(refresh, ms)
  }

  function busy() {
    for (var i = 0; i < requests.length; i += 1) {
      if (requests[i].status === 'queued' || requests[i].status === 'running') return true
    }
    return false
  }

  function refresh() {
    api('state').then(function (value) {
      requests = value.requests || []
      if (value.share) {
        boot.paused = value.share.paused === true
        mode.textContent = boot.paused ? 'paused' : 'shared folder'
      }
      setBanner('')
      render()
    }).catch(function (error) {
      setBanner(error.message)
    }).then(function () {
      schedule(busy() ? 1500 : 5000)
    })
  }

  function submit() {
    var text = input.value.trim()
    if (text === '' || sending) return
    if (boot.paused) { setBanner('The owner paused this share.'); return }
    sending = true
    send.disabled = true
    api('submit', { text: text }).then(function () {
      input.value = ''
      count.textContent = '0'
      setBanner('')
      return refresh()
    }).catch(function (error) {
      setBanner(error.message)
    }).then(function () {
      sending = false
      send.disabled = false
      input.focus()
    })
  }

  input.addEventListener('input', function () {
    count.textContent = String(input.value.length)
    input.style.height = 'auto'
    input.style.height = Math.min(220, input.scrollHeight) + 'px'
  })
  input.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      submit()
    }
  })
  send.addEventListener('click', submit)
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') refresh()
  })
  refresh()
})()
</script>
</body>
</html>`
}

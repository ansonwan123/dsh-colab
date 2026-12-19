/**
 * Owner page served by the plugin's own listener (loopback only).
 *
 * It exists so the owner can create shares, hand out links, mint room invites,
 * and review git history even when the browser panel cannot mount on the
 * running DSH version.
 *
 * @module dsh-colab/admin
 */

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
 * Render the owner page.
 * @param origin - the listener origin this page was served from.
 * @param localSecret - per-process header the page sends to its API.
 * @returns one complete HTML document.
 */
export function adminPage(origin, localSecret = '') {
  return `<!doctype html>
<html lang="zh"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>dsh-colab · 共享管理</title>
<style>
  :root { color-scheme: light dark; --bg:#f6f7f9; --card:#fff; --text:#16181d; --muted:#6b7280; --line:rgba(0,0,0,.1); --code:rgba(0,0,0,.05); }
  @media (prefers-color-scheme: dark) { :root { --bg:#0e0f12; --card:#17191d; --text:#f2f3f5; --muted:#9aa0aa; --line:rgba(255,255,255,.1); --code:rgba(255,255,255,.06); } }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font:14px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif; }
  .shell { max-width: 900px; margin: 0 auto; padding: 28px 18px 80px; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  .sub { color: var(--muted); font-size: 13px; margin: 0 0 20px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 16px; margin-bottom: 14px; }
  .row { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
  input, select { padding: 8px 10px; border-radius: 9px; border: 1px solid var(--line); background: transparent; color: inherit; font: inherit; }
  input.grow { flex: 1 1 320px; }
  button { padding: 8px 13px; border-radius: 9px; border: 1px solid var(--line); background: transparent; color: inherit; font: 500 13px/1.1 inherit; cursor: pointer; }
  button.primary { background: var(--text); color: var(--bg); border-color: transparent; }
  button:disabled { opacity: .5; cursor: default; }
  .share { border-top: 1px solid var(--line); padding-top: 14px; margin-top: 14px; }
  .share:first-of-type { border-top: 0; margin-top: 0; padding-top: 0; }
  .name { font-weight: 600; }
  .path { font: 12px/1.4 ui-monospace,Menlo,Consolas,monospace; color: var(--muted); word-break: break-all; margin: 2px 0 10px; }
  .link { font: 12px/1.45 ui-monospace,Menlo,Consolas,monospace; word-break: break-all; }
  .badge { font-size: 11px; padding: 2px 7px; border-radius: 999px; background: var(--code); color: var(--muted); }
  .badge.warn { color: #b45309; background: rgba(180,83,9,.14); }
  .muted { color: var(--muted); font-size: 12px; }
  .err { color: #b42318; font-size: 12px; margin-top: 8px; white-space: pre-wrap; }
  .ok { color: #0f7b46; font-size: 12px; margin-top: 8px; }
  .guest { display:flex; gap:8px; align-items:center; margin-top:6px; flex-wrap:wrap; }
  .guest .link { flex: 1 1 300px; }
  details { margin-top: 8px; }
  summary { cursor: pointer; color: var(--muted); font-size: 12px; }
  pre { background: var(--code); padding: 10px; border-radius: 8px; overflow:auto; font-size: 12px; }
  .list { margin: 6px 0 0; padding: 0; list-style: none; }
  .list li { padding: 6px 0; border-bottom: 1px dashed var(--line); font-size: 12px; display:flex; gap:8px; align-items:center; }
  .list li:last-child { border-bottom: 0; }
  .list .grow { flex: 1 1 auto; }
</style></head>
<body><div class="shell">
  <h1>dsh-colab · 共享管理</h1>
  <p class="sub">这是插件自带端口的本地管理页（只允许本机访问）。origin: <code>${esc(origin)}</code></p>

  <div class="card">
    <div class="row">
      <div style="font-weight:600;width:100%;margin-bottom:8px">新建共享</div>
      <input id="dir" class="grow" placeholder="绝对路径，例如 C:\\\\Users\\\\chiwa\\\\dsh plugin\\\\colab-demo">
      <input id="label" style="width:150px" placeholder="名称">
      <input id="guest" style="width:130px" placeholder="第一个访客名">
      <button class="primary" id="create">创建链接</button>
    </div>
    <div id="created"></div>
  </div>

  <div class="card">
    <div class="row" style="margin-bottom:8px"><div style="font-weight:600">共享列表</div><button id="reload" style="margin-left:auto">刷新</button></div>
    <div id="shares"><span class="muted">加载中…</span></div>
  </div>

  <div class="card">
    <div style="font-weight:600;margin-bottom:6px">参与者（另一台装有本插件的 DSH）</div>
    <p class="muted" style="margin:0 0 8px">在共享上点「生成邀请」，把邀请字符串发给对方；对方在自己的 DSH 上打开
      <code>http://127.0.0.1:${esc(listenerPort(origin))}/join</code>（本插件端口），粘贴邀请即可拉取快照。</p>
    <div id="inviteOut"></div>
  </div>
</div>
<script>
(function () {
  'use strict'
  var localSecret = ${JSON.stringify(String(localSecret)).replaceAll('<', '\\u003c')}
  var $ = function (id) { return document.getElementById(id) }
  var created = $('created'), sharesBox = $('shares'), inviteOut = $('inviteOut')

  function esc(v) { return String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;') }
  function api(path, body) {
    return fetch('/admin/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', 'x-colab-local': localSecret },
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (r) { return r.json().then(function (v) { if (!r.ok || v.ok === false) { throw new Error(v.message || ('HTTP ' + r.status)) } return v }) })
  }
  function show(kind, text, box) {
    ;(box || created).innerHTML = '<div class="' + kind + '">' + esc(text) + '</div>'
  }
  function copy(text) { navigator.clipboard.writeText(text).then(function(){}, function(){}) }

  function renderShares(status) {
    if (!status.shares.length) { sharesBox.innerHTML = '<span class="muted">还没有共享。</span>'; return }
    sharesBox.innerHTML = status.shares.map(function (s) {
      var guests = s.guests.map(function (g) {
        return '<div class="guest"><span style="width:70px">' + esc(g.name) + '</span><span class="link">' + esc(g.url) + '</span>'
          + '<button data-copy="' + esc(g.url) + '">复制</button></div>'
      }).join('')
      var requests = (s.requests || []).slice(0, 5).map(function (r) {
        return '<li><span class="grow">' + esc(r.text.slice(0, 80)) + '</span><span class="badge">' + esc(r.status) + '</span>'
          + (r.commit && r.commit.short ? '<span class="badge">' + esc(r.commit.short) + '</span>' : '')
          + (r.commitError ? '<span class="err">' + esc(r.commitError) + '</span>' : '') + '</li>'
      }).join('')
      return '<div class="share" data-id="' + esc(s.id) + '" data-paused="' + (s.paused ? '1' : '0') + '">'
        + '<div class="row"><span class="name">' + esc(s.label) + '</span>'
        + (s.paused ? '<span class="badge warn">已暂停</span>' : '')
        + (s.room && s.room.enabled ? '<span class="badge">房间已开</span>' : '')
        + '<button data-act="invite" style="margin-left:auto">生成邀请</button>'
        + '<button data-act="pause">' + (s.paused ? '继续' : '暂停') + '</button>'
        + '<button data-act="stop">停止共享</button></div>'
        + '<div class="path">' + esc(s.dir) + '</div>'
        + guests
        + '<div class="row" style="margin-top:8px"><input class="grow" placeholder="新访客名" data-guest-name><button data-act="guest">加访客</button></div>'
        + (requests ? '<ul class="list">' + requests + '</ul>' : '<div class="muted" style="margin-top:6px">还没有请求。</div>')
        + '<details><summary>Git 历史</summary><div data-history>加载…</div></details>'
        + '</div>'
    }).join('')
  }

  function refresh() {
    api('status').then(function (status) {
      renderShares(status)
      sharesBox.querySelectorAll('[data-act]').forEach(function (button) {
        button.addEventListener('click', function () {
          var share = button.closest('.share'); var id = share.getAttribute('data-id'); var act = button.getAttribute('data-act')
          if (act === 'invite') {
            api('invite', { shareId: id }).then(function (value) {
              inviteOut.innerHTML = '<div class="ok">邀请已生成，发给对方：</div><pre>' + esc(value.invite) + '</pre>'
                + '<div class="row"><button id="copyInvite">复制邀请</button></div>'
              $('copyInvite').onclick = function () { copy(value.invite) }
            }).catch(function (e) { show('err', e.message, inviteOut) })
          } else if (act === 'pause') {
            api('pause', { shareId: id, paused: share.getAttribute('data-paused') !== '1' }).then(refresh).catch(function (e) { show('err', e.message) })
          } else if (act === 'stop') {
            if (confirm('停止共享？所有链接会失效。')) api('revoke', { shareId: id }).then(refresh).catch(function (e) { show('err', e.message) })
          } else if (act === 'guest') {
            var name = share.querySelector('[data-guest-name]').value
            api('guest', { shareId: id, name: name }).then(refresh).catch(function (e) { show('err', e.message) })
          }
        })
      })
      sharesBox.querySelectorAll('[data-copy]').forEach(function (b) { b.onclick = function () { copy(b.getAttribute('data-copy')) } })
      sharesBox.querySelectorAll('details').forEach(function (details) {
        details.addEventListener('toggle', function () {
          if (!details.open) return
          var id = details.closest('.share').getAttribute('data-id')
          api('history?shareId=' + encodeURIComponent(id)).then(function (value) {
            details.querySelector('[data-history]').innerHTML = value.commits.length
              ? '<ul class="list">' + value.commits.map(function (c) {
                return '<li><span class="badge">' + esc(c.short) + '</span><span class="grow">' + esc(c.subject) + '</span>'
                  + '<span class="muted">' + esc(c.author) + '</span><button data-revert="' + esc(c.sha) + '">回退</button></li>'
              }).join('') + '</ul>'
              : '<div class="muted">还没有提交。</div>'
            details.querySelectorAll('[data-revert]').forEach(function (b) {
              b.onclick = function () {
                if (!confirm('回退 ' + b.getAttribute('data-revert').slice(0, 7) + '？会生成一条 revert 提交。')) return
                api('revert', { shareId: id, sha: b.getAttribute('data-revert') }).then(function () { details.open = false; details.open = true; refresh() }).catch(function (e) { show('err', e.message) })
              }
            })
          }).catch(function (e) { details.querySelector('[data-history]').innerHTML = '<div class="err">' + esc(e.message) + '</div>' })
        })
      })
    }).catch(function (e) {
      sharesBox.innerHTML = '<div class="err">' + esc(e.message) + '</div>'
    })
  }

  $('create').onclick = function () {
    var body = { dir: $('dir').value.trim(), label: $('label').value.trim(), guestName: $('guest').value.trim() }
    api('share', body).then(function (value) {
      show('ok', '已创建：' + value.url)
      $('dir').value = ''; $('label').value = ''; $('guest').value = ''
      refresh()
    }).catch(function (e) { show('err', e.message) })
  }
  $('reload').onclick = refresh
  refresh()
})()
</script>
</body></html>`
}

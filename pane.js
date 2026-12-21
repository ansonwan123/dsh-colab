/**
 * Shared Cursor/DSH-style docked right-side File / Diff / Editor pane,
 * explicit Dark/Light theme, draggable pane resizers, and Google Drive–style
 * New File / Upload File modal.
 *
 * Embedded directly into `join.js`, `admin.js`, and `page.js` without external assets.
 *
 * @module dsh-colab/pane
 */

export const PANE_CSS = `
  /* Explicit Dark (default) and Light themes */
  :root, html[data-theme="dark"] {
    color-scheme: dark;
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
    --warn: #f2c14e;
    --warn-bg: rgba(242,193,78,.14);
    --bad: #f28b82;
    --bad-bg: rgba(242,139,130,.14);
    --diff-add-bg: rgba(46, 160, 67, 0.24);
    --diff-add-fg: #7ee787;
    --diff-del-bg: rgba(248, 81, 73, 0.24);
    --diff-del-fg: #ffa198;
  }
  html[data-theme="light"] {
    color-scheme: light;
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
    --warn: #b45309;
    --warn-bg: rgba(180,83,9,.14);
    --bad: #c5221f;
    --bad-bg: rgba(197,34,31,.10);
    --diff-add-bg: rgba(46, 160, 67, 0.16);
    --diff-add-fg: #1a7f37;
    --diff-del-bg: rgba(248, 81, 73, 0.16);
    --diff-del-fg: #cf222e;
  }

  /* Resizable 3-pane splitters (Cursor / IDE style) */
  .side { width: var(--side-w, 270px) !important; flex: 0 0 var(--side-w, 270px) !important; min-width: 180px; max-width: 520px; }
  .resizer {
    width: 5px; flex: 0 0 5px; cursor: col-resize; background: transparent;
    position: relative; z-index: 12; transition: background .12s;
  }
  .resizer:hover, .resizer.dragging { background: var(--accent); }
  .resizer-right { display: none; }
  .resizer-right.open { display: block; }
  body.resizing { cursor: col-resize; user-select: none; }
  body.resizing iframe { pointer-events: none; }

  /* Google Drive–style "+" dropdown menu */
  .new-wrap { position: relative; }
  .new-menu {
    position: absolute; left: 14px; right: 14px; top: calc(100% - 6px); z-index: 30;
    background: var(--card); border: 1px solid var(--line); border-radius: 12px;
    padding: 6px; box-shadow: 0 10px 30px rgba(0,0,0,.30); display: none; flex-direction: column; gap: 2px;
  }
  .new-menu.open { display: flex; }
  .new-menu button {
    width: 100%; text-align: left; padding: 9px 10px; border: 0; border-radius: 8px;
    background: transparent; color: var(--text); font: 500 13px/1.25 inherit; cursor: pointer;
    display: flex; align-items: center; gap: 8px;
  }
  .new-menu button:hover { background: var(--hover); }
  .new-menu .sep { height: 1px; background: var(--line); margin: 4px 6px; }

  .theme-btn {
    margin-left: auto; padding: 4px 8px; border-radius: 8px; border: 1px solid var(--line);
    background: transparent; color: var(--muted); font: 500 11.5px/1 inherit; cursor: pointer;
  }
  .theme-btn:hover { background: var(--hover); color: var(--text); }

  /* Docked right-side File / Diff / Editor pane */
  .fpane {
    width: var(--pane-w, 44vw); min-width: 280px; max-width: 75vw; flex: 0 0 auto;
    border-left: 1px solid var(--line); background: var(--card);
    display: none; flex-direction: column; min-height: 0;
  }
  .fpane.open { display: flex; }
  .fp-head {
    flex: 0 0 auto; display: flex; align-items: center; gap: 8px;
    padding: 10px 14px; border-bottom: 1px solid var(--line); background: var(--side);
  }
  .fp-title { flex: 1 1 auto; font: 600 13px/1.3 ui-monospace, Menlo, Consolas, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fp-tabs {
    flex: 0 0 auto; display: flex; align-items: center; gap: 4px;
    padding: 6px 12px; border-bottom: 1px solid var(--line); background: var(--card);
  }
  .fp-tab {
    padding: 5px 11px; border-radius: 7px; border: 1px solid transparent;
    background: transparent; color: var(--muted); font: 500 12.5px/1.1 inherit; cursor: pointer;
  }
  .fp-tab:hover { background: var(--hover); color: var(--text); }
  .fp-tab.active { background: var(--active); color: var(--accent); font-weight: 600; }
  .fp-meta { margin-left: auto; font-size: 11.5px; color: var(--muted); }
  .fp-body { flex: 1 1 auto; min-height: 0; overflow: auto; display: flex; flex-direction: column; }
  .fp-code {
    margin: 0; padding: 12px 0; font: 12.5px/1.55 ui-monospace, Menlo, Consolas, monospace;
    white-space: pre-wrap; word-break: break-word; flex: 1 1 auto;
  }
  .fp-line { display: flex; padding: 0 14px 0 0; }
  .fp-ln {
    width: 44px; flex: 0 0 44px; text-align: right; padding-right: 10px;
    color: var(--muted); opacity: .55; user-select: none;
  }
  .fp-lc { flex: 1 1 auto; min-width: 0; white-space: pre-wrap; word-break: break-word; }

  /* Cursor / Git red & green diff */
  .diff-head {
    padding: 9px 14px; border-bottom: 1px solid var(--line); font-size: 12px; color: var(--muted);
    display: flex; align-items: center; gap: 8px; flex-wrap: wrap; background: var(--bg);
  }
  .diff-wrap { font: 12.5px/1.55 ui-monospace, Menlo, Consolas, monospace; padding: 8px 0 16px; }
  .diff-line { padding: 1px 14px; white-space: pre-wrap; word-break: break-word; }
  .diff-add { background: var(--diff-add-bg); color: var(--diff-add-fg); }
  .diff-del { background: var(--diff-del-bg); color: var(--diff-del-fg); }
  .diff-hunk { background: rgba(56, 139, 253, 0.14); color: var(--accent); padding: 4px 14px; margin-top: 6px; font-weight: 600; }
  .diff-ctx { color: var(--text); opacity: .85; }

  /* PDF & Image & Office */
  .pdf-frame { width: 100%; height: 100%; border: 0; flex: 1 1 auto; background: #fff; }
  .img-wrap { flex: 1 1 auto; display: flex; align-items: center; justify-content: center; padding: 16px; background: var(--bg); }
  .img-wrap img { max-width: 100%; max-height: 100%; border-radius: 8px; box-shadow: 0 4px 18px rgba(0,0,0,.15); }
  .office-card { padding: 24px 20px; display: flex; flex-direction: column; gap: 14px; }
  .office-box {
    border: 1px dashed var(--line); border-radius: 12px; padding: 18px;
    background: var(--bg); display: flex; flex-direction: column; gap: 10px;
  }
  .office-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }

  /* Manual text editor */
  .ed-wrap { flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; }
  .ed-area {
    flex: 1 1 auto; width: 100%; border: 0; outline: 0; resize: none; padding: 14px;
    background: var(--bg); color: var(--text);
    font: 13px/1.6 ui-monospace, Menlo, Consolas, monospace;
  }
  .ed-bar {
    flex: 0 0 auto; display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
    padding: 10px 14px; border-top: 1px solid var(--line); background: var(--side);
  }
  .ed-bar input {
    flex: 1 1 180px; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--line);
    background: var(--card); color: var(--text); font: 12.5px/1.2 inherit;
  }
  .hist-mini { border-top: 1px solid var(--line); padding: 10px 14px; font-size: 12px; }
  .hist-mini-row { display: flex; gap: 8px; padding: 4px 0; border-bottom: 1px dashed var(--line); align-items: center; }
  .hist-mini-row:last-child { border-bottom: 0; }
  @media (max-width: 980px) {
    .resizer-right { display: none !important; }
    .fpane { position: fixed; inset: 0 0 0 auto; width: 92vw; max-width: 680px; z-index: 35; box-shadow: -8px 0 32px rgba(0,0,0,.32); }
  }
`

export const PANE_HTML = `
  <div class="resizer resizer-right" id="resizerRight" title="拖动调整文件预览宽度"></div>
  <aside class="fpane" id="fpane">
    <div class="fp-head">
      <span class="fp-title" id="fpTitle">文件</span>
      <a class="btn" id="fpDownload" style="text-decoration:none;display:none" target="_blank" rel="noopener">下载</a>
      <button class="btn" id="fpClose" type="button">关闭</button>
    </div>
    <div class="fp-tabs">
      <button class="fp-tab active" data-fptab="preview" type="button">预览</button>
      <button class="fp-tab" data-fptab="diff" type="button">改动 Diff</button>
      <button class="fp-tab" data-fptab="edit" type="button">编辑 / 上传</button>
      <span class="fp-meta" id="fpMeta"></span>
    </div>
    <div class="fp-body" id="fpBody"></div>
  </aside>
`

export const NEW_FILE_MODAL_HTML = `
<div class="backdrop" id="newFileModal">
  <div class="modal">
    <div class="modal-head"><h3 id="nfTitle">新建文档</h3><button class="btn" id="closeNewFile" type="button">关闭</button></div>
    <div id="nfTextWrap">
      <div class="field"><label>文件路径（相对共享根目录，例如 notes/meeting.md）</label><input id="nfPath" placeholder="notes/new-note.md"></div>
      <div class="field"><label>初始内容（可选）</label><textarea id="nfContent" rows="6" placeholder="# 标题&#10;&#10;写点内容…" style="min-height:110px"></textarea></div>
    </div>
    <div id="nfUploadWrap" style="display:none">
      <div class="field"><label>选择本机文件（Word / Excel / PPT / PDF / 图片 / 文本）</label><input id="nfFile" type="file"></div>
      <div class="field"><label>保存到共享目录的路径（选文件后自动填入，也可加子目录如 docs/报告.docx）</label><input id="nfUploadPath" placeholder="例如 docs/report.docx"></div>
    </div>
    <div class="field"><label>提交说明（可选，会写入 Git 历史）</label><input id="nfMsg" placeholder="例如：新建会议纪要"></div>
    <div id="nfErr" style="color:var(--bad);font-size:12px;margin-bottom:8px;white-space:pre-wrap"></div>
    <div style="display:flex;justify-content:flex-end;gap:8px">
      <button class="btn primary" id="nfSubmit" type="button">创建并提交</button>
    </div>
  </div>
</div>
`

export const PANE_SCRIPT = `
  function initThemeAndSplitters() {
    var savedTheme = 'dark'
    try { savedTheme = localStorage.getItem('dsh-colab-theme') || 'dark' } catch (e) {}
    function applyTheme(theme) {
      document.documentElement.setAttribute('data-theme', theme)
      var btn = $('themeBtn')
      if (btn) btn.textContent = theme === 'dark' ? '☀️ 浅色' : '🌙 深色'
      try { localStorage.setItem('dsh-colab-theme', theme) } catch (e) {}
    }
    applyTheme(savedTheme)
    var tBtn = $('themeBtn')
    if (tBtn) {
      tBtn.onclick = function () {
        var cur = document.documentElement.getAttribute('data-theme') || 'dark'
        applyTheme(cur === 'dark' ? 'light' : 'dark')
      }
    }

    try {
      var sw = localStorage.getItem('dsh-colab-side-w')
      if (sw) document.documentElement.style.setProperty('--side-w', sw)
      var pw = localStorage.getItem('dsh-colab-pane-w')
      if (pw) document.documentElement.style.setProperty('--pane-w', pw)
    } catch (e) {}

    function bindResizer(handle, side) {
      if (!handle) return
      handle.addEventListener('mousedown', function (ev) {
        ev.preventDefault()
        document.body.classList.add('resizing')
        handle.classList.add('dragging')
        function onMove(e) {
          if (side === 'left') {
            var w = Math.max(180, Math.min(520, e.clientX))
            document.documentElement.style.setProperty('--side-w', w + 'px')
          } else {
            var maxW = Math.floor(window.innerWidth * 0.75)
            var rw = Math.max(280, Math.min(maxW, window.innerWidth - e.clientX))
            document.documentElement.style.setProperty('--pane-w', rw + 'px')
          }
        }
        function onUp() {
          document.body.classList.remove('resizing')
          handle.classList.remove('dragging')
          window.removeEventListener('mousemove', onMove)
          window.removeEventListener('mouseup', onUp)
          try {
            if (side === 'left') localStorage.setItem('dsh-colab-side-w', getComputedStyle(document.documentElement).getPropertyValue('--side-w').trim())
            else localStorage.setItem('dsh-colab-pane-w', getComputedStyle(document.documentElement).getPropertyValue('--pane-w').trim())
          } catch (e) {}
        }
        window.addEventListener('mousemove', onMove)
        window.addEventListener('mouseup', onUp)
      })
    }
    bindResizer($('resizerLeft'), 'left')
    bindResizer($('resizerRight'), 'right')
  }

  function initNewMenuAndModal(opts) {
    var btn = $('newMenuBtn')
    var menu = $('newMenu')
    if (btn && menu) {
      btn.onclick = function (e) { e.stopPropagation(); menu.classList.toggle('open') }
      document.addEventListener('click', function () { menu.classList.remove('open') })
      menu.onclick = function (e) { e.stopPropagation() }
    }

    var mode = 'text'
    function openModal(nextMode) {
      if (menu) menu.classList.remove('open')
      if (opts.canCreate && !opts.canCreate()) {
        opts.toast('err', '请先选择或加入一个共享文件夹')
        return
      }
      mode = nextMode
      $('nfErr').textContent = ''
      $('nfMsg').value = ''
      $('nfTitle').textContent = mode === 'upload' ? '上传新文件' : '新建文档'
      $('nfTextWrap').style.display = mode === 'upload' ? 'none' : 'block'
      $('nfUploadWrap').style.display = mode === 'upload' ? 'block' : 'none'
      $('nfSubmit').textContent = mode === 'upload' ? '上传并提交' : '创建并提交'
      if (mode === 'upload') { $('nfFile').value = ''; $('nfUploadPath').value = '' }
      else { $('nfPath').value = ''; $('nfContent').value = '' }
      $('newFileModal').classList.add('open')
      if (mode === 'text') $('nfPath').focus()
    }

    var mNewText = $('menuNewText')
    var mUpload = $('menuUploadFile')
    if (mNewText) mNewText.onclick = function () { openModal('text') }
    if (mUpload) mUpload.onclick = function () { openModal('upload') }
    $('closeNewFile').onclick = function () { $('newFileModal').classList.remove('open') }
    $('newFileModal').onclick = function (e) { if (e.target === $('newFileModal')) $('newFileModal').classList.remove('open') }
    $('nfFile').onchange = function () {
      var f = $('nfFile').files && $('nfFile').files[0]
      if (f && !$('nfUploadPath').value.trim()) $('nfUploadPath').value = f.name
    }

    $('nfSubmit').onclick = function () {
      $('nfErr').textContent = ''
      var msg = $('nfMsg').value.trim()
      if (mode === 'text') {
        var p = $('nfPath').value.trim()
        if (!p) { $('nfErr').textContent = '请填写文件路径，例如 notes/todo.md'; return }
        $('nfSubmit').disabled = true
        opts.saveFile(p, { text: $('nfContent').value, message: msg || ('create ' + p) }).then(function (v) {
          $('newFileModal').classList.remove('open')
          opts.toast('ok', '已创建 ' + p + (v.commit && v.commit.short ? ' (' + v.commit.short + ')' : ''))
          if (opts.onCreated) opts.onCreated(p)
        }).catch(function (e) { $('nfErr').textContent = e.message }).then(function () { $('nfSubmit').disabled = false })
      } else {
        var f = $('nfFile').files && $('nfFile').files[0]
        var up = $('nfUploadPath').value.trim() || (f ? f.name : '')
        if (!f || !up) { $('nfErr').textContent = '请选择文件并确认保存路径'; return }
        $('nfSubmit').disabled = true
        var reader = new FileReader()
        reader.onload = function () {
          var res = String(reader.result || '')
          var b64 = res.indexOf(',') >= 0 ? res.slice(res.indexOf(',') + 1) : res
          opts.saveFile(up, { base64: b64, message: msg || ('upload ' + up) }).then(function (v) {
            $('newFileModal').classList.remove('open')
            opts.toast('ok', '已上传 ' + up + (v.commit && v.commit.short ? ' (' + v.commit.short + ')' : ''))
            if (opts.onCreated) opts.onCreated(up)
          }).catch(function (e) { $('nfErr').textContent = e.message }).then(function () { $('nfSubmit').disabled = false })
        }
        reader.onerror = function () { $('nfSubmit').disabled = false; $('nfErr').textContent = '读取本地文件失败' }
        reader.readAsDataURL(f)
      }
    }
    return { openModal: openModal }
  }

  function createFilePane(opts) {
    var pane = $('fpane')
    var resizerRight = $('resizerRight')
    var currentPath = null
    var currentTab = 'preview'
    var previewData = null
    var diffData = null

    function setOpen(open) {
      pane.classList.toggle('open', open)
      if (resizerRight) resizerRight.classList.toggle('open', open)
    }

    function setTab(tab) {
      currentTab = tab
      pane.querySelectorAll('[data-fptab]').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-fptab') === tab)
      })
      renderBody()
    }

    pane.querySelectorAll('[data-fptab]').forEach(function (b) {
      b.onclick = function () { setTab(b.getAttribute('data-fptab')) }
    })
    $('fpClose').onclick = function () { setOpen(false); currentPath = null }

    function renderNumberedText(text) {
      var lines = String(text || '').replace(/\\r\\n/g, '\\n').split('\\n')
      var html = '<div class="fp-code">'
      for (var i = 0; i < lines.length; i += 1) {
        html += '<div class="fp-line"><span class="fp-ln">' + (i + 1) + '</span><span class="fp-lc">' + esc(lines[i]) + '</span></div>'
      }
      html += '</div>'
      return html
    }

    function renderDiffHtml(d) {
      if (!d) return '<div style="padding:16px;color:var(--muted)">加载中…</div>'
      var head = '<div class="diff-head">'
      if (d.uncommitted) head += '<span class="pill" style="background:rgba(248,81,73,.15);color:var(--bad)">未提交改动</span>'
      else if (d.commit) head += '<code>' + esc(d.commit.short) + '</code><strong>' + esc(d.commit.author) + '</strong><span>' + esc(d.commit.subject) + '</span>'
      else head += '<span>暂无 Git 改动记录</span>'
      head += '</div>'

      var body = ''
      if (d.binary) {
        body = '<div class="office-card"><div class="office-box"><strong>二进制文档（' + esc((d.kind || 'file').toUpperCase()) + '）</strong><div style="font-size:12.5px;color:var(--muted)">Word / Excel / PPT / PDF 按整份文件存入 Git 版本历史，无法按行标红标绿，但每一次修改都有作者记录且可随时回退。</div></div></div>'
      } else if (!d.diff || !d.diff.trim()) {
        body = '<div style="padding:18px;color:var(--muted);font-size:13px">这个文件目前没有行级增删对比记录。</div>'
      } else {
        var lines = d.diff.replace(/\\r\\n/g, '\\n').split('\\n')
        body = '<div class="diff-wrap">'
        for (var i = 0; i < lines.length; i += 1) {
          var line = lines[i]
          if (line.indexOf('diff --git') === 0 || line.indexOf('index ') === 0 || line.indexOf('--- ') === 0 || line.indexOf('+++ ') === 0) continue
          var cls = 'diff-ctx'
          if (line.indexOf('@@') === 0) cls = 'diff-hunk'
          else if (line.indexOf('+') === 0) cls = 'diff-add'
          else if (line.indexOf('-') === 0) cls = 'diff-del'
          body += '<div class="diff-line ' + cls + '">' + esc(line) + '</div>'
        }
        body += '</div>'
      }

      var hist = ''
      if (d.history && d.history.length) {
        hist = '<div class="hist-mini"><div style="font-weight:600;margin-bottom:6px">该文件的提交记录</div>' + d.history.map(function (c) {
          return '<div class="hist-mini-row"><code>' + esc(c.short) + '</code><span style="flex:1">' + esc(c.subject) + '</span><span style="color:var(--muted)">' + esc(c.author) + '</span></div>'
        }).join('') + '</div>'
      }
      return head + body + hist
    }

    function bindUploadWidget(container) {
      var fileInput = container.querySelector('[data-upfile]')
      var msgInput = container.querySelector('[data-upmsg]')
      var upBtn = container.querySelector('[data-upbtn]')
      var pushBtn = container.querySelector('[data-pushlocal]')
      if (upBtn && fileInput) {
        upBtn.onclick = function () {
          var file = fileInput.files && fileInput.files[0]
          if (!file) { opts.toast('err', '请先选择要上传的文件'); return }
          upBtn.disabled = true
          upBtn.textContent = '上传中…'
          var reader = new FileReader()
          reader.onload = function () {
            var res = String(reader.result || '')
            var b64 = res.indexOf(',') >= 0 ? res.slice(res.indexOf(',') + 1) : res
            opts.saveFile(currentPath, { base64: b64, message: msgInput ? msgInput.value.trim() : '' }).then(function (v) {
              opts.toast('ok', '已上传并提交：' + currentPath + (v.commit && v.commit.short ? ' (' + v.commit.short + ')' : ''))
              refresh()
              if (opts.onChanged) opts.onChanged()
            }).catch(function (e) { opts.toast('err', e.message) }).then(function () {
              upBtn.disabled = false
              upBtn.textContent = '上传并提交新版本'
            })
          }
          reader.onerror = function () { upBtn.disabled = false; upBtn.textContent = '上传并提交新版本'; opts.toast('err', '读取本地文件失败') }
          reader.readAsDataURL(file)
        }
      }
      if (pushBtn && opts.pushLocal) {
        pushBtn.onclick = function () {
          pushBtn.disabled = true
          pushBtn.textContent = '推送中…'
          opts.pushLocal(currentPath, msgInput ? msgInput.value.trim() : '').then(function (v) {
            opts.toast('ok', '已把本机改好的文件推回主机' + (v.commit && v.commit.short ? ' (' + v.commit.short + ')' : ''))
            refresh()
            if (opts.onChanged) opts.onChanged()
          }).catch(function (e) { opts.toast('err', e.message) }).then(function () {
            pushBtn.disabled = false
            pushBtn.textContent = '把我本机改好的这份文件推回主机'
          })
        }
      }
    }

    function renderEditHtml(p) {
      if (!p) return '<div style="padding:16px;color:var(--muted)">加载中…</div>'
      if (p.kind === 'code') {
        return '<div class="office-card"><div class="office-box"><strong>代码文件仅通过 Git / Agent 修改</strong>'
          + '<div style="font-size:13px;color:var(--muted)">按照团队规范，代码文件不支持在网页里直接手改覆盖。请在左侧聊天室告诉 DSH Agent 修改，或在你的 Git 工作区提交；你可以在「改动 Diff」标签里用红绿高亮查看每次增删。</div></div></div>'
      }
      if (p.binary || !p.editable) {
        return '<div class="office-card">'
          + '<div class="office-box">'
          + '<strong>手动更新文档（Word / Excel / PPT / PDF）</strong>'
          + '<div style="font-size:12.5px;color:var(--muted)">下载或在本地软件里改完后，上传新版本即可自动覆盖并记一条你的 Git 提交，随时可回退。</div>'
          + '<input type="file" data-upfile style="font-size:12.5px">'
          + '<input data-upmsg placeholder="修改说明（可选，例如：更新第一页数据）" style="padding:7px 10px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--text)">'
          + '<div class="office-actions">'
          + '<button class="btn primary" data-upbtn type="button">上传并提交新版本</button>'
          + (opts.pushLocal ? '<button class="btn" data-pushlocal type="button">把我本机改好的这份文件推回主机</button>' : '')
          + '</div></div></div>'
      }
      var extraUpload = p.kind === 'docx'
        ? '<div style="padding:10px 14px;border-top:1px solid var(--line);background:var(--bg);font-size:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">'
          + '<span style="color:var(--muted)">或者直接上传本地 Word (.docx)：</span>'
          + '<input type="file" accept=".docx" data-upfile style="font-size:12px;max-width:220px">'
          + '<button class="btn" data-upbtn type="button">上传并提交</button>'
          + (opts.pushLocal ? '<button class="btn" data-pushlocal type="button">推回本地修改</button>' : '')
          + '</div>'
        : ''
      return '<div class="ed-wrap">'
        + '<textarea class="ed-area" id="fpEditor" placeholder="' + (p.kind === 'docx' ? '在这里直接输入 Word 文档内容（每行一个段落）…' : '') + '"></textarea>'
        + '<div class="ed-bar">'
        + '<input id="fpCommitMsg" placeholder="修改说明（可选，会写入 Git 提交）">'
        + '<button class="btn primary" id="fpSaveBtn" type="button">保存并提交</button>'
        + '</div>' + extraUpload + '</div>'
    }

    function renderBody() {
      var body = $('fpBody')
      if (!currentPath) { body.innerHTML = ''; return }
      if (currentTab === 'diff') {
        body.innerHTML = renderDiffHtml(diffData)
        return
      }
      if (currentTab === 'edit') {
        body.innerHTML = renderEditHtml(previewData)
        if (previewData && previewData.editable && !previewData.binary) {
          var ed = $('fpEditor')
          if (ed) ed.value = previewData.text || ''
          var saveBtn = $('fpSaveBtn')
          if (saveBtn) {
            saveBtn.onclick = function () {
              saveBtn.disabled = true
              saveBtn.textContent = '保存中…'
              opts.saveFile(currentPath, { text: ed.value, message: $('fpCommitMsg').value.trim() }).then(function (v) {
                opts.toast('ok', '已保存并提交' + (v.commit && v.commit.short ? ' (' + v.commit.short + ')' : ''))
                refresh()
                if (opts.onChanged) opts.onChanged()
              }).catch(function (e) { opts.toast('err', e.message) }).then(function () {
                saveBtn.disabled = false
                saveBtn.textContent = '保存并提交'
              })
            }
          }
          bindUploadWidget(body)
        } else {
          bindUploadWidget(body)
        }
        return
      }

      // Preview tab
      if (!previewData) { body.innerHTML = '<div style="padding:16px;color:var(--muted)">加载中…</div>'; return }
      var rawUrl = opts.rawUrl(currentPath, false)
      var dlUrl = opts.rawUrl(currentPath, true)
      if (previewData.kind === 'pdf') {
        body.innerHTML = '<iframe class="pdf-frame" src="' + esc(rawUrl) + '"></iframe>'
      } else if (previewData.kind === 'image') {
        body.innerHTML = '<div class="img-wrap"><img src="' + esc(rawUrl) + '" alt="' + esc(currentPath) + '"></div>'
      } else if (previewData.kind === 'office' || previewData.binary) {
        body.innerHTML = '<div class="office-card"><div class="office-box">'
          + '<strong>' + esc(currentPath) + '（' + esc(previewData.bytesText || '') + '）</strong>'
          + '<div style="font-size:13px;color:var(--muted)">这是 Office / 二进制文档。你可以下载到本地用 Word / Excel / PowerPoint 打开修改，改完后切到「编辑 / 上传」标签把新版本传回来（会自动记录 Git 版本）。</div>'
          + '<div class="office-actions"><a class="btn primary" style="text-decoration:none" href="' + esc(dlUrl) + '" target="_blank" rel="noopener">下载文档</a>'
          + '<button class="btn" id="fpGoEdit" type="button">上传新版本 / 推回本地修改</button></div>'
          + '</div></div>'
        var ge = $('fpGoEdit'); if (ge) ge.onclick = function () { setTab('edit') }
      } else if (previewData.kind === 'docx') {
        var docxHint = '<div style="padding:8px 14px;border-bottom:1px solid var(--line);background:var(--bg);font-size:12px;color:var(--muted);display:flex;align-items:center;gap:8px">'
          + '<span>Word 文档文本预览</span>'
          + '<button class="btn" id="fpGoEdit" type="button" style="margin-left:auto;padding:4px 9px;font-size:11.5px">直接编辑 / 上传新版本</button>'
          + '</div>'
        body.innerHTML = docxHint + (previewData.text ? renderNumberedText(previewData.text) : '<div style="padding:18px;color:var(--muted);font-size:13px">（空白 Word 文档 — 点右上角「直接编辑 / 上传新版本」即可开始写内容）</div>')
        var ge2 = $('fpGoEdit'); if (ge2) ge2.onclick = function () { setTab('edit') }
      } else {
        body.innerHTML = renderNumberedText(previewData.text)
      }
    }

    function refresh() {
      if (!currentPath) return
      var path = currentPath
      $('fpTitle').textContent = path
      var dl = $('fpDownload')
      dl.href = opts.rawUrl(path, true)
      dl.style.display = 'inline-flex'
      opts.loadFile(path).then(function (v) {
        if (currentPath !== path) return
        previewData = v
        $('fpMeta').textContent = (v.bytesText || '') + (v.kind === 'code' ? ' · 代码只读' : v.editable ? ' · 可编辑' : v.uploadable ? ' · 可上传替换' : '')
        renderBody()
      }).catch(function (e) {
        if (currentPath !== path) return
        $('fpBody').innerHTML = '<div style="padding:16px;color:var(--bad)">无法打开：' + esc(e.message) + '</div>'
      })
      opts.loadDiff(path).then(function (d) {
        if (currentPath !== path) return
        diffData = d
        if (currentTab === 'diff') renderBody()
      }).catch(function () {})
    }

    return {
      open: function (path, tab) {
        currentPath = path
        previewData = null
        diffData = null
        setOpen(true)
        setTab(tab || 'preview')
        refresh()
      },
      refresh: refresh,
      close: function () { setOpen(false); currentPath = null },
      current: function () { return currentPath }
    }
  }
`

/**
 * Shared Cursor/DSH-style docked right-side File / Diff / Editor pane.
 *
 * Embedded directly into `join.js`, `admin.js`, and `page.js` so all three
 * surfaces share the same PDF viewer, red/green Git diff view, and manual
 * edit/upload controls without external assets.
 *
 * @module dsh-colab/pane
 */

export const PANE_CSS = `
  .fpane {
    width: 46%; min-width: 340px; max-width: 780px; flex: 0 0 auto;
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
  .fp-tab.active { background: var(--active, rgba(26,115,232,.14)); color: var(--accent); font-weight: 600; }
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
  .diff-add { background: rgba(46, 160, 67, 0.18); color: #1a7f37; }
  .diff-del { background: rgba(248, 81, 73, 0.18); color: #cf222e; }
  .diff-hunk { background: rgba(56, 139, 253, 0.13); color: var(--accent); padding: 4px 14px; margin-top: 6px; font-weight: 600; }
  .diff-ctx { color: var(--text); opacity: .85; }
  @media (prefers-color-scheme: dark) {
    .diff-add { background: rgba(46, 160, 67, 0.24); color: #7ee787; }
    .diff-del { background: rgba(248, 81, 73, 0.24); color: #ffa198; }
  }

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
    .fpane { position: fixed; inset: 0 0 0 auto; width: 92vw; max-width: 680px; z-index: 35; box-shadow: -8px 0 32px rgba(0,0,0,.32); }
  }
`

export const PANE_HTML = `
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

export const PANE_SCRIPT = `
  function createFilePane(opts) {
    var pane = $('fpane')
    var currentPath = null
    var currentTab = 'preview'
    var previewData = null
    var diffData = null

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
    $('fpClose').onclick = function () { pane.classList.remove('open'); currentPath = null }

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
      return '<div class="ed-wrap">'
        + '<textarea class="ed-area" id="fpEditor"></textarea>'
        + '<div class="ed-bar">'
        + '<input id="fpCommitMsg" placeholder="修改说明（可选，会写入 Git 提交）">'
        + '<button class="btn primary" id="fpSaveBtn" type="button">保存并提交</button>'
        + '</div></div>'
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
        pane.classList.add('open')
        setTab(tab || 'preview')
        refresh()
      },
      refresh: refresh,
      close: function () { pane.classList.remove('open'); currentPath = null },
      current: function () { return currentPath }
    }
  }
`

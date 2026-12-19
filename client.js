/**
 * dsh-colab browser half: the owner's share panel.
 *
 * One floating pill in `shell.overlay` opens a panel that creates shares for a
 * directory, hands out one link per guest, and shows what guests asked for,
 * what the agent answered, and which commit each request produced.
 *
 * All data comes from the Host routes in `index.js`; the module is loaded
 * through the Web module loader, so it imports React from the shared table.
 */

window.__ModuleLoader__.load({
  id: 'dsh-colab',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useState, useSyncExternalStore } = React

    /** Dictionary namespace owned by this plugin. */
    const NS = 'dshColab'
    const STATUS_POLL_MS = 5000

    const en = {
      'pill': 'Share folder',
      'title': 'Shared folder',
      'subtitle': 'Guests open their link and send requests to the DSH agent working in this folder. Each answered request becomes a git commit.',
      'create.title': 'Share a directory',
      'create.dir': 'Directory',
      'create.dirPlaceholder': 'C:\\path\\to\\folder',
      'create.label': 'Name',
      'create.labelPlaceholder': 'Project name',
      'create.guest': 'First guest',
      'create.guestPlaceholder': 'Alice',
      'create.action': 'Create link',
      'create.working': 'Sharing…',
      'shares.title': 'Active shares',
      'shares.empty': 'No shared directory yet.',
      'shares.guest': 'Guest links',
      'shares.pending': '{count} waiting',
      'shares.paused': 'paused',
      'shares.copy': 'Copy link',
      'shares.copied': 'Copied',
      'shares.addGuest': 'New guest',
      'shares.invite': 'Invite',
      'shares.pause': 'Pause',
      'shares.resume': 'Resume',
      'shares.stop': 'Stop sharing',
      'shares.history': 'Git history',
      'shares.revert': 'Revert',
      'shares.requests': 'Requests',
      'shares.noRequests': 'No guest request yet.',
      'shares.network': 'Links are served by the plugin’s own port (default 4311), not by the DSH UI. Allow that port through the firewall for guests on other machines.',
      'shares.loopback': 'The sharing port did not start (it may be taken), so these links only work on this machine. Change `listen.port` in the plugin config and reload it.',
      'status.queued': 'queued',
      'status.running': 'agent working',
      'status.done': 'answered',
      'status.failed': 'failed',
      'status.needs-owner': 'owner input needed',
      'error.generic': 'The request failed. Try again.',
      'error.title': 'Something went wrong',
      'history.empty': 'No commits yet.',
    }

    const zh = {
      'pill': '共享文件夹',
      'title': '共享文件夹',
      'subtitle': '访客打开自己的链接，向这个文件夹里的 DSH Agent 发请求；每次答复都会留下一条 git 提交。',
      'create.title': '共享一个目录',
      'create.dir': '目录',
      'create.dirPlaceholder': 'C:\\路径\\到\\文件夹',
      'create.label': '名称',
      'create.labelPlaceholder': '项目名',
      'create.guest': '第一个访客',
      'create.guestPlaceholder': '小明',
      'create.action': '创建链接',
      'create.working': '创建中…',
      'shares.title': '进行中的共享',
      'shares.empty': '还没有共享目录。',
      'shares.guest': '访客链接',
      'shares.pending': '{count} 个待处理',
      'shares.paused': '已暂停',
      'shares.copy': '复制链接',
      'shares.copied': '已复制',
      'shares.addGuest': '添加访客',
      'shares.invite': '邀请',
      'shares.pause': '暂停',
      'shares.resume': '继续',
      'shares.stop': '停止共享',
      'shares.history': 'Git 历史',
      'shares.revert': '回退',
      'shares.requests': '请求',
      'shares.noRequests': '还没有访客请求。',
      'shares.network': '链接由插件自己的端口提供（默认 4311），不影响 DSH 主界面。让别的机器访问需要放行该端口。',
      'shares.loopback': '共享端口没起来（可能被占用），链接只能在本机打开。改插件配置里的 `listen.port` 后重新加载。',
      'status.queued': '排队中',
      'status.running': 'Agent 工作中',
      'status.done': '已回答',
      'status.failed': '失败',
      'status.needs-owner': '等待主人处理',
      'error.generic': '请求失败，请重试。',
      'error.title': '出错了',
      'history.empty': '还没有提交。',
    }

    const CSS = `
.dshclb-pill { position: fixed; right: 16px; top: 96px; z-index: 900; display: inline-flex; align-items: center; gap: 7px;
  padding: 8px 13px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.12));
  background: var(--dsw-alias-bg-layer-2, #fff); color: var(--dsw-alias-label-primary, inherit);
  font: 500 13px/1.2 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; cursor: pointer;
  box-shadow: 0 6px 18px rgba(0,0,0,.12); }
.dshclb-pill:hover { filter: brightness(.98); }
.dshclb-pill .dot { width: 7px; height: 7px; border-radius: 999px; background: #16a34a; }
.dshclb-pill .count { font-variant-numeric: tabular-nums; opacity: .7; }
.dshclb-panel { position: fixed; right: 16px; top: 140px; width: 380px; max-width: calc(100vw - 32px);
  max-height: min(72vh, 640px); overflow: auto; z-index: 900; padding: 16px;
  border-radius: 16px; border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.12));
  background: var(--dsw-alias-bg-layer-2, #fff); color: var(--dsw-alias-label-primary, inherit);
  box-shadow: 0 18px 48px rgba(0,0,0,.18); font: 13px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
body:has([aria-modal="true"]) .dshclb-pill, body:has([aria-modal="true"]) .dshclb-panel { display: none; }
.dshclb-head { display: flex; align-items: baseline; gap: 8px; margin-bottom: 2px; }
.dshclb-title { font-size: 15px; font-weight: 600; }
.dshclb-x { margin-left: auto; border: 0; background: transparent; color: inherit; opacity: .55; cursor: pointer; font-size: 16px; }
.dshclb-sub { margin: 0 0 12px; opacity: .62; font-size: 12px; }
.dshclb-card { border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.12)); border-radius: 12px; padding: 12px; margin-bottom: 12px; }
.dshclb-label { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; opacity: .55; margin-bottom: 4px; }
.dshclb-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.dshclb-input, .dshclb-select { width: 100%; padding: 7px 9px; border-radius: 8px; font: inherit;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.14)); background: var(--dsw-alias-bg-layer-1, transparent); color: inherit; }
.dshclb-field { margin-bottom: 9px; }
.dshclb-btn { padding: 7px 12px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.14));
  background: transparent; color: inherit; font: 500 12px/1.1 inherit; cursor: pointer; }
.dshclb-btn:hover { background: rgba(127,127,127,.10); }
.dshclb-btn.primary { background: var(--dsw-alias-bg-layer-1, #16181d); border-color: transparent; color: var(--dsw-alias-label-primary, #fff); }
.dark .dshclb-btn.primary, body[data-theme="dark"] .dshclb-btn.primary { background: #f9fafb; color: #111214; }
.dshclb-btn:disabled { opacity: .5; cursor: default; }
.dshclb-share { border-top: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.08)); padding-top: 10px; margin-top: 10px; }
.dshclb-share:first-of-type { border-top: 0; margin-top: 0; padding-top: 0; }
.dshclb-name { font-weight: 600; }
.dshclb-path { font: 11px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; opacity: .55; word-break: break-all; margin: 2px 0 8px; }
.dshclb-link { font: 11px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; opacity: .8; word-break: break-all; }
.dshclb-badge { font-size: 11px; padding: 2px 7px; border-radius: 999px; background: rgba(127,127,127,.14); }
.dshclb-badge.warn { color: #b45309; background: rgba(180,83,9,.14); }
.dshclb-req { padding: 7px 0; border-bottom: 1px dashed var(--dsw-alias-border-l2, rgba(0,0,0,.08)); }
.dshclb-req:last-child { border-bottom: 0; }
.dshclb-req-text { white-space: pre-wrap; word-break: break-word; }
.dshclb-meta { font-size: 11px; opacity: .55; display: flex; gap: 8px; flex-wrap: wrap; margin-top: 3px; }
.dshclb-code { font: 11px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: rgba(127,127,127,.16); padding: 2px 5px; border-radius: 4px; }
.dshclb-err { color: #b42318; font-size: 12px; margin-top: 6px; }
.dshclb-guest { display: flex; align-items: center; gap: 8px; margin-top: 5px; }
.dshclb-hint { font-size: 11px; opacity: .5; margin-top: 8px; }
`

    /** Read one JSON route. */
    async function call(name, init) {
      const response = await fetch(`/colab/${name}`, {
        credentials: 'same-origin',
        ...init,
        headers: { 'content-type': 'application/json', ...(init && init.headers ? init.headers : {}) },
      })
      let body
      try {
        body = await response.json()
      } catch {
        body = undefined
      }
      if (!response.ok || !body || body.ok === false) {
        const error = new Error(body && body.message ? body.message : `HTTP ${response.status}`)
        error.code = body && body.code
        throw error
      }
      return body
    }

    /** Copy text, falling back to a temporary selection. */
    async function copyText(text) {
      try {
        await navigator.clipboard.writeText(text)
        return true
      } catch {
        try {
          const area = document.createElement('textarea')
          area.value = text
          area.style.position = 'fixed'
          area.style.opacity = '0'
          document.body.appendChild(area)
          area.select()
          const copied = document.execCommand('copy')
          area.remove()
          return copied
        } catch {
          return false
        }
      }
    }

    /** The host part of one origin, for a `--host` hint. */
    function hostOnly(origin) {
      try {
        return new URL(origin).hostname
      } catch {
        return '<LAN IP>'
      }
    }

    /** External store fed by the Host status route. */
    function createStore() {
      let snapshot = { ready: false, status: undefined, error: undefined, busy: undefined }
      const listeners = new Set()
      let timer
      let stopped = true
      const publish = (patch) => {
        snapshot = { ...snapshot, ...patch }
        for (const listener of listeners) listener()
      }
      const refresh = async () => {
        try {
          const status = await call('status', { method: 'GET' })
          publish({ ready: true, status, error: undefined })
        } catch (error) {
          publish({ ready: true, error: error.message })
        }
      }
      const schedule = () => {
        clearTimeout(timer)
        if (stopped) return
        timer = setTimeout(() => { void refresh().then(schedule) }, STATUS_POLL_MS)
      }
      const act = async (name, body) => {
        publish({ busy: name })
        try {
          const result = await call(name, { method: 'POST', body: JSON.stringify(body ?? {}) })
          publish({ busy: undefined })
          await refresh()
          return result
        } catch (error) {
          publish({ busy: undefined })
          throw error
        }
      }
      return {
        getSnapshot: () => snapshot,
        subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
        start: () => {
          stopped = false
          void refresh().then(schedule)
          return () => { stopped = true; clearTimeout(timer) }
        },
        refresh,
        act,
      }
    }

    /** Status chip for one request. */
    function StatusChip({ status, t }) {
      const tone = status === 'done' ? 'ok' : status === 'failed' || status === 'needs-owner' ? 'bad' : 'warn'
      return h('span', { className: `dshclb-badge ${tone === 'ok' ? '' : 'warn'}` }, t(`status.${status}`))
    }

    /** Copy-link button that flips to "copied". */
    function CopyButton({ text, t }) {
      const [copied, setCopied] = useState(false)
      useEffect(() => {
        if (!copied) return undefined
        const timer = setTimeout(() => setCopied(false), 1600)
        return () => clearTimeout(timer)
      }, [copied])
      return h('button', {
        type: 'button',
        className: 'dshclb-btn',
        onClick: () => { void copyText(text).then((ok) => { if (ok) setCopied(true) }) },
      }, copied ? t('shares.copied') : t('shares.copy'))
    }

    /** The share panel. */
    function Panel({ store, t, open, onClose }) {
      const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot)
      const [dir, setDir] = useState('')
      const [label, setLabel] = useState('')
      const [guestName, setGuestName] = useState('')
      const [error, setError] = useState('')
      const [created, setCreated] = useState(undefined)
      const [expanded, setExpanded] = useState(undefined)
      const [history, setHistory] = useState(undefined)

      useEffect(() => {
        if (open) void store.refresh()
      }, [open, store])

      if (!open) return null
      const status = snapshot.status
      const shares = status?.shares ?? []
      const directories = status?.directories ?? []
      const busy = snapshot.busy !== undefined

      const create = async () => {
        setError('')
        try {
          const result = await store.act('share', { dir, label, guestName })
          setCreated(result)
          setDir('')
          setLabel('')
          setGuestName('')
        } catch (caught) {
          setError(caught.message)
        }
      }

      const addGuest = async (shareId) => {
        const name = window.prompt(t('create.guestPlaceholder'))
        if (name === null) return
        try {
          const result = await call('guest', { method: 'POST', body: JSON.stringify({ shareId, name }) })
          await store.refresh()
          setExpanded(undefined)
          setCreated({ ...result, shareId })
        } catch (caught) {
          setError(caught.message)
        }
      }

      const invite = async (share) => {
        try {
          const result = await call('invite', { method: 'POST', body: JSON.stringify({ shareId: share.id }) })
          const copied = await copyText(result.invite)
          window.alert([copied ? t('shares.copied') : '', result.invite, result.hint].filter(part => part).join('\n\n'))
        } catch (caught) {
          setError(caught.message)
        }
      }

      const togglePause = async (share) => {
        try {
          await call('pause', { method: 'POST', body: JSON.stringify({ shareId: share.id, paused: !share.paused }) })
          await store.refresh()
        } catch (caught) {
          setError(caught.message)
        }
      }

      const stop = async (share) => {
        if (!window.confirm(`Stop sharing “${share.label}”? Guest links stop working.`)) return
        try {
          await call('revoke', { method: 'POST', body: JSON.stringify({ shareId: share.id }) })
          await store.refresh()
        } catch (caught) {
          setError(caught.message)
        }
      }

      const loadHistory = async (share) => {
        const response = await fetch(`/colab/history?shareId=${encodeURIComponent(share.id)}`, { credentials: 'same-origin' })
        const body = await response.json()
        setHistory(body.commits ?? [])
        setExpanded(share.id)
      }

      const openHistory = async (share) => {
        if (expanded === share.id) { setExpanded(undefined); setHistory(undefined); return }
        try {
          await loadHistory(share)
        } catch (caught) {
          setError(caught.message)
        }
      }

      const revert = async (share, sha) => {
        if (!window.confirm(`Revert ${sha.slice(0, 7)}? This adds a revert commit; nothing is deleted.`)) return
        try {
          await call('revert', { method: 'POST', body: JSON.stringify({ shareId: share.id, sha }) })
          await loadHistory(share)
          await store.refresh()
        } catch (caught) {
          setError(caught.message)
        }
      }

      const shareCard = (share) => h('div', { className: 'dshclb-share', key: share.id }, [
        h('div', { className: 'dshclb-row', key: 'head' }, [
          h('span', { className: 'dshclb-name', key: 'name' }, share.label),
          share.paused ? h('span', { className: 'dshclb-badge warn', key: 'paused' }, t('shares.paused')) : null,
          share.pending > 0 ? h('span', { className: 'dshclb-badge warn', key: 'pending' }, t('shares.pending').replace('{count}', String(share.pending))) : null,
          h('button', {
            key: 'hist', type: 'button', className: 'dshclb-btn', style: { marginLeft: 'auto' },
            onClick: () => { void openHistory(share) },
          }, t('shares.history')),
        ]),
        h('div', { className: 'dshclb-path', key: 'path' }, share.dir),
        h('div', { className: 'dshclb-label', key: 'gl' }, t('shares.guest')),
        ...share.guests.map(guest => h('div', { className: 'dshclb-guest', key: guest.id }, [
          h('span', { key: 'n', style: { minWidth: '56px' } }, guest.name),
          h('span', { className: 'dshclb-link', key: 'l', style: { flex: '1 1 auto' } }, guest.url),
          h(CopyButton, { key: 'c', text: guest.url, t }),
        ])),
        h('div', { className: 'dshclb-row', key: 'actions', style: { marginTop: '8px' } }, [
          h('button', { key: 'i', type: 'button', className: 'dshclb-btn', onClick: () => { void invite(share) } }, t('shares.invite')),
          h('button', { key: 'g', type: 'button', className: 'dshclb-btn', onClick: () => { void addGuest(share.id) } }, t('shares.addGuest')),
          h('button', { key: 'p', type: 'button', className: 'dshclb-btn', onClick: () => { void togglePause(share) } }, share.paused ? t('shares.resume') : t('shares.pause')),
          h('button', { key: 's', type: 'button', className: 'dshclb-btn', onClick: () => { void stop(share) } }, t('shares.stop')),
        ]),
        h('div', { className: 'dshclb-label', key: 'rl', style: { marginTop: '10px' } }, t('shares.requests')),
        share.requests.length === 0
          ? h('div', { className: 'dshclb-meta', key: 'none' }, t('shares.noRequests'))
          : share.requests.slice(0, 5).map(request => h('div', { className: 'dshclb-req', key: request.id }, [
            h('div', { className: 'dshclb-req-text', key: 't' }, request.text),
            h('div', { className: 'dshclb-meta', key: 'm' }, [
              h('strong', { key: 'g' }, request.guestName ?? 'guest'),
              h(StatusChip, { key: 's', status: request.status, t }),
              request.commit && request.commit.short
                ? h('span', { key: 'c' }, [h('span', { className: 'dshclb-code', key: 'k' }, request.commit.short), ` ${String(request.commit.files ?? 0)} file(s)`])
                : null,
            ]),
            request.reply ? h('div', { key: 'r', style: { marginTop: '4px', opacity: '.8' } }, request.reply.slice(0, 240)) : null,
            request.error ? h('div', { className: 'dshclb-err', key: 'e' }, request.error) : null,
            request.commitError ? h('div', { className: 'dshclb-err', key: 'ce' }, request.commitError) : null,
          ])),
        expanded === share.id && history !== undefined
          ? h('div', { key: 'history', style: { marginTop: '10px' } }, history.length === 0
            ? h('div', { className: 'dshclb-meta' }, t('history.empty'))
            : history.map(commit => h('div', { className: 'dshclb-meta', key: commit.sha, style: { alignItems: 'center' } }, [
              h('span', { className: 'dshclb-code', key: 's' }, commit.short),
              h('span', { key: 'a' }, commit.author),
              h('span', { key: 'sub', style: { flex: '1 1 auto' } }, commit.subject),
              h('button', {
                key: 'r', type: 'button', className: 'dshclb-btn',
                onClick: () => { void revert(share, commit.sha) },
              }, t('shares.revert')),
            ])))
          : null,
      ])

      return h('div', { className: 'dshclb-panel' }, [
        h('div', { className: 'dshclb-head', key: 'head' }, [
          h('span', { className: 'dshclb-title', key: 'title' }, t('title')),
          h('button', { key: 'x', type: 'button', className: 'dshclb-x', onClick: onClose, 'aria-label': 'Close' }, '×'),
        ]),
        h('p', { className: 'dshclb-sub', key: 'sub' }, t('subtitle')),

        status !== undefined && (typeof status.surface !== 'string' || status.surface === '')
          ? h('div', {
            className: 'dshclb-card',
            key: 'loopback',
            style: { borderColor: 'rgba(180,83,9,.35)' },
          }, [
            h('div', { className: 'dshclb-label', key: 'l' }, '⚠ reach'),
            h('div', { key: 't', style: { fontSize: '12px', opacity: '.75' } },
              t('shares.loopback')),
          ])
          : null,

        h('div', { className: 'dshclb-card', key: 'create' }, [
          h('div', { className: 'dshclb-label', key: 't' }, t('create.title')),
          directories.length > 0
            ? h('div', { className: 'dshclb-field', key: 'pick' }, h('select', {
              className: 'dshclb-select',
              value: dir,
              onChange: (event) => setDir(event.target.value),
            }, [
              h('option', { key: 'none', value: '' }, '—'),
              ...directories.map(item => h('option', { key: item.dir, value: item.dir }, `${item.title || item.dir.split(/[\\\\/]/).pop()} · ${item.dir}`)),
            ]))
            : null,
          h('div', { className: 'dshclb-field', key: 'dir' }, h('input', {
            className: 'dshclb-input', value: dir, placeholder: t('create.dirPlaceholder'),
            onChange: (event) => setDir(event.target.value),
          })),
          h('div', { className: 'dshclb-field', key: 'label' }, h('input', {
            className: 'dshclb-input', value: label, placeholder: t('create.labelPlaceholder'),
            onChange: (event) => setLabel(event.target.value),
          })),
          h('div', { className: 'dshclb-field', key: 'guest' }, h('input', {
            className: 'dshclb-input', value: guestName, placeholder: t('create.guestPlaceholder'),
            onChange: (event) => setGuestName(event.target.value),
          })),
          h('div', { className: 'dshclb-row', key: 'act' }, [
            h('button', {
              key: 'b', type: 'button', className: 'dshclb-btn primary', disabled: busy || dir.trim() === '',
              onClick: () => { void create() },
            }, busy ? t('create.working') : t('create.action')),
          ]),
          error !== '' ? h('div', { className: 'dshclb-err', key: 'err' }, error) : null,
          created !== undefined && created.url
            ? h('div', { key: 'made', style: { marginTop: '10px' } }, [
              h('div', { className: 'dshclb-label', key: 'l' }, t('shares.guest')),
              h('div', { className: 'dshclb-row', key: 'r' }, [
                h('span', { className: 'dshclb-link', key: 'u', style: { flex: '1 1 auto' } }, created.url),
                h(CopyButton, { key: 'c', text: created.url, t }),
              ]),
            ])
            : null,
        ]),

        h('div', { className: 'dshclb-label', key: 'st' }, t('shares.title')),
        shares.length === 0 ? h('div', { className: 'dshclb-card', key: 'empty' }, t('shares.empty')) : shares.map(shareCard),
        h('div', { className: 'dshclb-hint', key: 'net' }, t('shares.network')),
      ])
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const store = createStore()
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dsh-colab: dictionaries')
        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.dshPlugin = 'dsh-colab'
          style.textContent = CSS
          document.head.appendChild(style)
          return () => { style.remove() }
        }, 'dsh-colab: styles')
        const t = ctx.locale.bind(NS)
        function ColabSurface() {
          const [open, setOpen] = useState(false)
          const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot)
          useEffect(() => {
            const stop = store.start()
            return () => { stop() }
          }, [])
          const shares = snapshot.status?.shares ?? []
          const pending = shares.reduce((sum, share) => sum + (share.pending ?? 0), 0)
          return h('div', null, [
            h('button', {
              key: 'pill', type: 'button', className: 'dshclb-pill',
              onClick: () => setOpen(value => !value),
              title: t('pill'),
            }, [
              h('span', { className: 'dot', key: 'dot' }),
              h('span', { key: 'label' }, t('pill')),
              shares.length > 0 ? h('span', { className: 'count', key: 'count' }, String(shares.length)) : null,
              pending > 0 ? h('span', { className: 'dshclb-badge warn', key: 'p' }, String(pending)) : null,
            ]),
            h(Panel, { key: 'panel', store, t, open, onClose: () => setOpen(false) }),
          ])
        }
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'dsh-colab.pill', order: 90, locale: NS,
        }, ColabSurface))
      },
    }
  },
})

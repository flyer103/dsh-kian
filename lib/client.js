/**
 * dsh-kian — Client half.
 *
 * Hand-written DSH browser ModuleLoader bundle (no build step), following the
 * packaging shape of @flyer103/dsh-side-chat. The bundle id is the package name
 * and the factory's require resolves the shell's frozen platform seed table.
 *
 * One conversation, two mount points:
 *   - the central 'main' panel (keyed slot 'main', opened from the sidebar icon)
 *   - the right-sidebar tab (sidebarRightTabs kind 'kian' + 'sidebar.right.pane.tab')
 * Each mount owns its own store and stream; rows are seq-ordered and deduped by
 * seq, so a send in one mount appears in the other within one stream interval.
 */
window.__ModuleLoader__.load({
  id: '@flyer103/dsh-kian',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports

    const React = require('react')
    const h = React.createElement

    const PANEL_ID = 'kian'
    const LOCALE_NS = 'dsh-kian'
    const TAB_TYPE_ID = '@flyer103/dsh-kian'
    const TAB_KIND = 'kian'
    const API_PREFIX = '/dsh-kian/api/'
    const STYLE_ATTR = 'dsh-kian'
    const HEALTH_POLL_MS = 10000
    const WORKERS_POLL_MS = 10000
    const STATS_POLL_MS = 5000
    const STICK_THRESHOLD_PX = 40
    const STREAM_RETRY_MS = 1000

    const EN_DICT = {
      'panel.label': 'Kian',
      'panel.title': 'Kian conversation',
      'tab.title': 'Kian',
      'guide.title': 'Kian',
      'guide.description': 'Talk to the Kian router from this window.',
      'status.connecting': 'Connecting to Kian',
      'status.live': 'Kian is live',
      'status.offline': 'Kian is unreachable',
      'banner.offline': 'The Kian bridge is unreachable. Check that the bridge is running and that ~/.config/kian/dsh-kian.json points at it.',
      'panel.empty': 'No messages yet. Say hello to the Kian router.',
      'composer.placeholder': 'Message Kian',
      'composer.send': 'Send',
      'composer.sending': 'Sending',
      'composer.error': 'Send failed. The text is kept; press Enter to retry.',
      'composer.hint': 'Enter to send, Shift+Enter for a new line',
      'jump.latest': 'Jump to latest',
      'direction.in': 'You',
      'direction.out': 'Kian',
      'workers.label': 'Workers',
      'workers.unknown': 'workers unknown',
      'workers.none': 'no workers',
      'workers.onlineWord': 'online',
      'workers.drainingWord': 'draining',
      'workers.stale': 'stale',
      'workers.lastSeen': 'last seen',
      'workers.state.online': 'online',
      'workers.state.draining': 'draining',
      'workers.state.offline': 'offline',
      'workers.state.unknown': 'unknown',
      'workers.popUnknown': 'The live worker board is unavailable. Chat keeps working while only the board is down.',
      'stats.turns': 'turns',
      'stats.steps': 'steps',
      'stats.rate': 'tok/s',
      'stats.tokens': 'tok',
      'stats.cache': 'cache hit',
      'stats.title': 'Kian router session usage, folded from the kian event stream',
      'stats.input': 'input',
      'stats.output': 'output',
      'stats.cached': 'cached',
      'stats.missed': 'cache miss',
      'stats.reasoning': 'reasoning'
    }

    const ZH_DICT = {
      'panel.label': 'Kian',
      'panel.title': 'Kian 对话',
      'tab.title': 'Kian',
      'guide.title': 'Kian',
      'guide.description': '在这个窗口里与 Kian 路由器对话。',
      'status.connecting': '正在连接 Kian',
      'status.live': 'Kian 在线',
      'status.offline': 'Kian 不可达',
      'banner.offline': 'Kian 桥不可达。请确认桥正在运行，且 ~/.config/kian/dsh-kian.json 指向它。',
      'panel.empty': '还没有消息。先向 Kian 路由器打个招呼。',
      'composer.placeholder': '发消息给 Kian',
      'composer.send': '发送',
      'composer.sending': '发送中',
      'composer.error': '发送失败。文本已保留；按 Enter 重试。',
      'composer.hint': 'Enter 发送，Shift+Enter 换行',
      'jump.latest': '跳到最新',
      'direction.in': '你',
      'direction.out': 'Kian',
      'workers.label': '工作节点',
      'workers.unknown': '工作节点未知',
      'workers.none': '暂无工作节点',
      'workers.onlineWord': '在线',
      'workers.drainingWord': '排空中',
      'workers.stale': '缓存数据',
      'workers.lastSeen': '最近出现',
      'workers.state.online': '在线',
      'workers.state.draining': '排空中',
      'workers.state.offline': '离线',
      'workers.state.unknown': '未知',
      'workers.popUnknown': '实时工作节点面板不可用；只有该面板受影响，对话仍可继续。',
      'stats.turns': '轮',
      'stats.steps': '步',
      'stats.rate': 'tok/s',
      'stats.tokens': 'tok',
      'stats.cache': '缓存命中',
      'stats.title': 'Kian 路由器会话用量（由 kian 事件流折叠）',
      'stats.input': '输入',
      'stats.output': '输出',
      'stats.cached': '命中',
      'stats.missed': '未命中',
      'stats.reasoning': '推理'
    }

    function apiPath(path, query) {
      const params = []
      if (query !== undefined && query !== null) {
        for (const key of Object.keys(query)) {
          const value = query[key]
          if (value === undefined || value === null) continue
          params.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)))
        }
      }
      return params.length === 0 ? path : path + '?' + params.join('&')
    }

    function mergeRows(existing, incoming) {
      const bySeq = new Map()
      for (const row of Array.isArray(existing) ? existing : []) {
        if (row !== null && typeof row === 'object' && Number.isSafeInteger(row.seq)) bySeq.set(row.seq, row)
      }
      for (const row of Array.isArray(incoming) ? incoming : []) {
        if (row !== null && typeof row === 'object' && Number.isSafeInteger(row.seq)) bySeq.set(row.seq, row)
      }
      return Array.from(bySeq.values()).sort((left, right) => left.seq - right.seq)
    }

    function latestSeq(rows) {
      let seq = 0
      for (const row of Array.isArray(rows) ? rows : []) {
        if (row !== null && typeof row === 'object' && Number.isSafeInteger(row.seq) && row.seq > seq) seq = row.seq
      }
      return seq
    }

    function parseSseBlock(raw) {
      const lines = String(raw).split('\n')
      let id = null
      let event = null
      const data = []
      for (const rawLine of lines) {
        const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
        if (line === '' || line.startsWith(':')) continue
        const colon = line.indexOf(':')
        const field = colon === -1 ? line : line.slice(0, colon)
        let value = colon === -1 ? '' : line.slice(colon + 1)
        if (value.startsWith(' ')) value = value.slice(1)
        if (field === 'id') id = value
        else if (field === 'event') event = value
        else if (field === 'data') data.push(value)
      }
      if (id === null && event === null && data.length === 0) return null
      return { id, event, data: data.join('\n') }
    }

    function createSseParser() {
      let buffer = ''
      return {
        push(text) {
          buffer += String(text)
          const frames = []
          let index = buffer.indexOf('\n\n')
          while (index !== -1) {
            const raw = buffer.slice(0, index)
            buffer = buffer.slice(index + 2)
            const frame = parseSseBlock(raw)
            if (frame !== null) frames.push(frame)
            index = buffer.indexOf('\n\n')
          }
          return frames
        }
      }
    }

    function editorKeyAction(event) {
      if (event === null || event === undefined) return 'ignore'
      const native = event.nativeEvent ?? event
      if (native.isComposing === true || event.isComposing === true) return 'ignore'
      if (native.keyCode === 229 || event.keyCode === 229) return 'ignore'
      if (event.key !== 'Enter') return 'ignore'
      if (event.shiftKey === true || event.altKey === true) return 'newline'
      return 'submit'
    }

    function formatTime(ms) {
      if (!Number.isFinite(ms)) return ''
      try {
        return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      } catch (error) {
        return ''
      }
    }

    function formatWorkerAge(ageMs) {
      if (!Number.isFinite(ageMs) || ageMs < 0) return ''
      if (ageMs < 1000) return '0s'
      const seconds = Math.round(ageMs / 1000)
      if (seconds < 60) return seconds + 's'
      const minutes = Math.round(seconds / 60)
      if (minutes < 60) return minutes + 'm'
      const hours = Math.round(minutes / 60)
      if (hours < 24) return hours + 'h'
      return Math.round(hours / 24) + 'd'
    }

    function summarizeWorkers(value) {
      const unknown = { known: false, total: null, online: null, draining: null, offline: null, rows: [] }
      if (value === null || typeof value !== 'object' || !Array.isArray(value.workers)) return unknown
      const now = Number.isFinite(value.now_ms) ? value.now_ms : null
      const rows = []
      let online = 0
      let draining = 0
      let offline = 0
      for (const worker of value.workers) {
        if (worker === null || typeof worker !== 'object') continue
        const state = worker.state === 'online' || worker.state === 'draining' || worker.state === 'offline' ? worker.state : 'unknown'
        if (state === 'online') online += 1
        else if (state === 'draining') draining += 1
        else if (state === 'offline') offline += 1
        let ageMs = null
        if (now !== null && Number.isFinite(worker.last_seen_ms)) ageMs = Math.max(0, now - worker.last_seen_ms)
        rows.push({
          id: typeof worker.id === 'string' ? worker.id : '',
          state,
          age_ms: ageMs,
          declaration_stale: worker.declaration_stale === true
        })
      }
      return { known: true, total: rows.length, online, draining, offline, rows }
    }

    function workerBadgeText(summary, t) {
      const tr = typeof t === 'function' ? t : (key) => key
      if (summary === null || summary === undefined || summary.known !== true) return tr('workers.unknown')
      if (summary.total === 0) return tr('workers.none')
      const parts = []
      if (summary.online > 0 || summary.draining === 0) parts.push(summary.online + ' ' + tr('workers.onlineWord'))
      if (summary.draining > 0) parts.push(summary.draining + ' ' + tr('workers.drainingWord'))
      return parts.join(' · ')
    }

    function workerBadgeTone(summary) {
      if (summary === null || summary === undefined || summary.known !== true) return 'unknown'
      if (summary.total === 0) return 'none'
      if (summary.draining > 0) return 'attention'
      if (summary.online === summary.total) return 'online'
      if (summary.online === 0) return 'offline'
      return 'partial'
    }

    function formatCompactNumber(value) {
      if (!Number.isFinite(value) || value <= 0) return '0'
      const scaled = (units) => String(Math.round((value / units) * 10) / 10)
      if (value < 1000) return String(Math.round(value))
      if (value < 1000000) return scaled(1000) + 'K'
      if (value < 1000000000) return scaled(1000000) + 'M'
      return scaled(1000000000) + 'B'
    }

    function summarizeStats(value) {
      if (value === null || typeof value !== 'object' || value.ok !== true || value.available !== true) return null
      const tokens = value.tokens !== null && typeof value.tokens === 'object' ? value.tokens : {}
      const num = (candidate) => (Number.isFinite(candidate) ? candidate : 0)
      const turns = num(value.turns)
      const steps = num(value.steps)
      const input = num(tokens.input)
      const output = num(tokens.output)
      const cacheHit = num(tokens.cache_hit)
      const cacheMiss = num(tokens.cache_miss)
      const reasoning = num(tokens.reasoning)
      const total = num(tokens.total) > 0 ? num(tokens.total) : input + output
      if (turns === 0 && steps === 0 && total === 0) return null
      const rate = Number.isFinite(value.tokens_per_second) && value.tokens_per_second > 0 ? value.tokens_per_second : null
      let cacheRate = null
      if (Number.isFinite(value.cache_hit_rate) && value.cache_hit_rate >= 0) cacheRate = value.cache_hit_rate
      else if (cacheHit + cacheMiss > 0) cacheRate = cacheHit / (cacheHit + cacheMiss)
      return {
        turns,
        steps,
        input,
        output,
        cache_hit: cacheHit,
        cache_miss: cacheMiss,
        reasoning,
        total,
        tokens_per_second: rate,
        cache_hit_rate: cacheRate
      }
    }

    function statsSegments(summary, t) {
      if (summary === null) return []
      const tr = typeof t === 'function' ? t : (key) => key
      const first = []
      if (summary.turns > 0) first.push(summary.turns + ' ' + tr('stats.turns'))
      if (summary.steps > 0) first.push(summary.steps + ' ' + tr('stats.steps'))
      if (summary.tokens_per_second !== null) first.push(Math.round(summary.tokens_per_second) + ' ' + tr('stats.rate'))
      const second = []
      if (summary.total > 0) second.push(formatCompactNumber(summary.total) + ' ' + tr('stats.tokens'))
      if (summary.cache_hit_rate !== null) second.push(Math.round(summary.cache_hit_rate * 100) + '% ' + tr('stats.cache'))
      return [first.join(' · '), second.join(' · ')].filter((part) => part !== '')
    }

    function statsTooltip(summary, t) {
      const tr = typeof t === 'function' ? t : (key) => key
      const parts = [
        tr('stats.input') + ' ' + formatCompactNumber(summary.input),
        tr('stats.output') + ' ' + formatCompactNumber(summary.output),
        tr('stats.cached') + ' ' + formatCompactNumber(summary.cache_hit),
        tr('stats.missed') + ' ' + formatCompactNumber(summary.cache_miss)
      ]
      if (summary.reasoning > 0) parts.push(tr('stats.reasoning') + ' ' + formatCompactNumber(summary.reasoning))
      parts.push(tr('stats.title'))
      return parts.join(' · ')
    }

    function makeClientId() {
      const crypto = globalThis.crypto
      if (crypto !== null && crypto !== undefined && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
      return 'kian-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
    }

    function createRuntime() {
      return {
        dispose() {}
      }
    }

    function injectStyle() {
      if (typeof document === 'undefined' || document === null || typeof document.createElement !== 'function') return null
      const style = document.createElement('style')
      style.dataset.dyn = STYLE_ATTR
      style.textContent = PANEL_CSS
      document.head.append(style)
      return style
    }

    function statusLabel(status, t) {
      if (status === 'live') return t('status.live')
      if (status === 'offline') return t('status.offline')
      return t('status.connecting')
    }

    function apply(ctx) {
      const runtime = createRuntime()
      const t = ctx.locale.bind(LOCALE_NS)
      ctx.effect(() => {
        const disposeEn = ctx.locale.register(LOCALE_NS, 'en', EN_DICT)
        const disposeZh = ctx.locale.register(LOCALE_NS, 'zh', ZH_DICT)
        return () => {
          disposeZh()
          disposeEn()
        }
      }, 'dsh-kian: copy')
      ctx.effect(() => {
        const style = injectStyle()
        return () => {
          if (style !== null && typeof style.remove === 'function') style.remove()
        }
      }, 'dsh-kian: panel stylesheet')
      ctx.effect(() => () => runtime.dispose(), 'dsh-kian: panel runtime')
      ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: LOCALE_NS,
        inject: () => ({ runtime, t })
      }, KianPanel)), 'dsh-kian: main panel')
      ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 1,
        label: () => t('panel.label'),
        locale: LOCALE_NS
      }, KianPanelIcon)), 'dsh-kian: sidebar entry')
      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: TAB_TYPE_ID,
        kind: TAB_KIND,
        priority: 'extension',
        title: () => t('tab.title'),
        guide: [{
          id: 'kian',
          order: 20,
          title: () => t('guide.title'),
          description: () => t('guide.description')
        }],
        keepMounted: true,
        multiple: true
      }), 'dsh-kian: sidebar tab type')
      ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab',
        key: TAB_TYPE_ID,
        locale: LOCALE_NS,
        inject: (sessionId) => ({ runtime, sessionId, t })
      }, KianTabBody)), 'dsh-kian: sidebar tab body')
      ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab.title',
        key: TAB_TYPE_ID,
        locale: LOCALE_NS,
        inject: (sessionId) => ({ runtime, sessionId, t })
      }, KianTabTitle)), 'dsh-kian: sidebar tab title')
      if (ctx.sidebarRight !== null && ctx.sidebarRight !== undefined && typeof ctx.sidebarRight.registerCloseHandler === 'function') {
        ctx.effect(() => ctx.sidebarRight.registerCloseHandler(TAB_KIND, () => {
          runtime.dispose()
        }), 'dsh-kian: sidebar tab close')
      }
    }

    function KianPanelIcon(props) {
      const size = props !== null && props !== undefined && typeof props.size === 'number' ? props.size : 16
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        'aria-hidden': 'true',
        className: 'dk-icon'
      }, h('path', {
        d: 'M2.5 3.5h11v6.5h-6.2L4 13v-3H2.5z',
        stroke: 'currentColor',
        strokeWidth: 1.2,
        strokeLinejoin: 'round'
      }))
    }

    function KianPanel(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      return h('div', { className: 'dk-root' }, h(KianConversation, { runtime: props.runtime, t, compact: false }))
    }

    function KianTabBody(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      return h('div', { className: 'dk-root dk-root-tab' }, h(KianConversation, { runtime: props.runtime, t, compact: true }))
    }

    function KianTabTitle(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      return h('span', { className: 'dk-tab-title' }, t('tab.title'))
    }

    function WorkerBadge(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const summary = summarizeWorkers(props.workers)
      const [open, setOpen] = React.useState(false)
      const label = workerBadgeText(summary, t)
      const tone = workerBadgeTone(summary)
      const rows = summary.rows.map((worker, index) => h('div', { key: String(index) + ':' + worker.id, className: 'dk-worker-row' },
        h('span', { className: 'dk-worker-state dk-worker-state-' + worker.state }, t('workers.state.' + worker.state)),
        h('span', { className: 'dk-worker-id' }, worker.id),
        worker.age_ms === null ? null : h('span', { className: 'dk-worker-age' }, t('workers.lastSeen') + ' ' + formatWorkerAge(worker.age_ms)),
        worker.declaration_stale ? h('span', { className: 'dk-worker-stale' }, t('workers.stale')) : null))
      return h('div', {
        className: 'dk-workers',
        onMouseEnter: () => setOpen(true),
        onMouseLeave: () => setOpen(false)
      }, h('button', {
        type: 'button',
        className: 'dk-workers-badge dk-tone-' + tone,
        'aria-expanded': open,
        'aria-label': t('workers.label') + ': ' + label,
        onFocus: () => setOpen(true),
        onBlur: () => setOpen(false),
        onKeyDown: (event) => { if (event.key === 'Escape') setOpen(false) },
        onClick: () => setOpen(true)
      }, h('span', { className: 'dk-worker-dot' }), h('span', { className: 'dk-workers-label' }, label)),
      open
        ? h('div', { className: 'dk-workers-pop', role: 'status' }, summary.known
          ? (rows.length === 0 ? h('div', { className: 'dk-workers-empty' }, t('workers.none')) : rows)
          : h('div', { className: 'dk-workers-empty' }, t('workers.popUnknown')))
        : null)
    }

    function StatsFooter(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const summary = summarizeStats(props.stats)
      if (summary === null) return null
      const segments = statsSegments(summary, t)
      return h('div', { className: 'dk-stats', title: statsTooltip(summary, t) },
        segments.map((segment, index) => h(React.Fragment, { key: String(index) },
          index === 0 ? null : h('span', { className: 'dk-stats-sep' }, '|'),
          h('span', { className: 'dk-stats-seg' }, segment))))
    }

    function KianConversation(props) {
      const runtime = props.runtime
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const compact = props.compact === true
      const [rows, setRows] = React.useState([])
      const [status, setStatus] = React.useState('connecting')
      const [bridge, setBridge] = React.useState(null)
      const [workers, setWorkers] = React.useState(null)
      const [stats, setStats] = React.useState(null)
      const [draft, setDraft] = React.useState('')
      const [sending, setSending] = React.useState(false)
      const [error, setError] = React.useState(null)
      const [atBottom, setAtBottom] = React.useState(true)
      const listRef = React.useRef(null)
      const seqRef = React.useRef(0)
      const clientIdRef = React.useRef(null)

      React.useEffect(() => {
        let disposed = false
        let controller = null
        if (typeof AbortController === 'function') controller = new AbortController()
        const signal = controller === null ? undefined : controller.signal
        const appendRows = (incoming) => {
          if (!Array.isArray(incoming) || incoming.length === 0) return
          setRows((previous) => mergeRows(previous, incoming))
          const next = latestSeq(incoming)
          if (next > seqRef.current) seqRef.current = next
        }
        const applyFrame = (frame) => {
          if (frame.event === 'error') { setStatus('offline'); return }
          if (frame.event === 'retry' || frame.event === 'gap') return
          if (typeof frame.data !== 'string' || frame.data === '') return
          let row = null
          try { row = JSON.parse(frame.data) } catch (parseError) { return }
          appendRows([row])
        }
        const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
        const consumeStream = async () => {
          while (!disposed) {
            try {
              const response = await fetch(apiPath(API_PREFIX + 'stream', { since_seq: seqRef.current }), { headers: { 'x-dsh-kian': '1' }, cache: 'no-store', signal })
              if (!response.ok || response.body === null) throw new Error('stream unavailable')
              setStatus('live')
              const reader = response.body.getReader()
              const decoder = new TextDecoder()
              const parser = createSseParser()
              for (;;) {
                const chunk = await reader.read()
                if (chunk.done) break
                const frames = parser.push(decoder.decode(chunk.value, { stream: true }))
                for (const frame of frames) applyFrame(frame)
              }
              throw new Error('stream ended')
            } catch (streamError) {
              if (disposed) return
              setStatus('offline')
              await sleep(STREAM_RETRY_MS)
            }
          }
        }
        const refreshWorkers = async () => {
          try {
            const response = await fetch(apiPath(API_PREFIX + 'workers'), { headers: { 'x-dsh-kian': '1' }, cache: 'no-store', signal })
            if (!response.ok) { setWorkers(null); return }
            setWorkers(await response.json())
          } catch (workersError) {
            setWorkers(null)
          }
        }
        const refreshStats = async () => {
          try {
            const response = await fetch(apiPath(API_PREFIX + 'stats'), { headers: { 'x-dsh-kian': '1' }, cache: 'no-store', signal })
            if (!response.ok) { setStats(null); return }
            setStats(await response.json())
          } catch (statsError) {
            setStats(null)
          }
        }
        const refreshHealth = async () => {
          try {
            const response = await fetch(apiPath(API_PREFIX + 'health'), { headers: { 'x-dsh-kian': '1' }, cache: 'no-store', signal })
            const value = response.ok ? await response.json() : null
            setBridge(value)
            if (!response.ok) setStatus('offline')
          } catch (healthError) {
            setBridge(null)
            setStatus('offline')
          }
        }
        void (async () => {
          try {
            const response = await fetch(apiPath(API_PREFIX + 'history', { since_seq: 0, limit: 200 }), { headers: { 'x-dsh-kian': '1' }, cache: 'no-store', signal })
            const value = response.ok ? await response.json() : null
            if (disposed) return
            if (value !== null && Array.isArray(value.rows)) appendRows(value.rows)
            setStatus(response.ok ? 'live' : 'offline')
          } catch (historyError) {
            if (!disposed) setStatus('offline')
          }
          if (!disposed) void consumeStream()
        })()
        const poll = setInterval(() => { void refreshHealth() }, HEALTH_POLL_MS)
        const workersPoll = setInterval(() => { void refreshWorkers() }, WORKERS_POLL_MS)
        const statsPoll = setInterval(() => { void refreshStats() }, STATS_POLL_MS)
        void refreshHealth()
        void refreshWorkers()
        void refreshStats()
        return () => {
          disposed = true
          clearInterval(poll)
          clearInterval(workersPoll)
          clearInterval(statsPoll)
          if (controller !== null) controller.abort()
          if (runtime !== null && runtime !== undefined && typeof runtime.dispose === 'function') runtime.dispose()
        }
      }, [])

      React.useEffect(() => {
        const node = listRef.current
        if (node !== null && node !== undefined && atBottom) node.scrollTop = node.scrollHeight
      }, [rows, atBottom])

      const onScroll = (event) => {
        const node = event.currentTarget
        const distance = node.scrollHeight - node.scrollTop - node.clientHeight
        setAtBottom(distance < STICK_THRESHOLD_PX)
      }
      const jumpToLatest = () => {
        const node = listRef.current
        if (node !== null && node !== undefined) node.scrollTop = node.scrollHeight
        setAtBottom(true)
      }
      const submit = () => {
        if (sending || draft.trim() === '') return
        void (async () => {
          const clientId = clientIdRef.current === null ? makeClientId() : clientIdRef.current
          clientIdRef.current = clientId
          setSending(true)
          setError(null)
          try {
            const response = await fetch(apiPath(API_PREFIX + 'send'), {
              method: 'POST',
              headers: { 'x-dsh-kian': '1', 'content-type': 'application/json' },
              body: JSON.stringify({ text: draft, client_id: clientId })
            })
            let value = null
            try { value = await response.json() } catch (parseError) { value = null }
            if (!response.ok || value === null || value.ok !== true) { setError(t('composer.error')); return }
            setDraft('')
            clientIdRef.current = null
            if (Number.isSafeInteger(value.seq)) setRows((previous) => mergeRows(previous, [{ seq: value.seq, direction: 'in', text: draft, client_id: clientId, created_at_ms: value.created_at_ms }]))
          } catch (sendError) {
            setError(t('composer.error'))
          } finally {
            setSending(false)
          }
        })()
      }
      const onKeyDown = (event) => {
        const action = editorKeyAction(event)
        if (action === 'submit') { event.preventDefault(); submit(); return }
        if (action === 'newline') return
        if (event.key === 'Enter') event.preventDefault()
      }
      const renderRow = (row) => {
        const mine = row.direction === 'in'
        const label = mine ? t('direction.in') : t('direction.out')
        return h('div', { key: String(row.seq), className: 'dk-row ' + (mine ? 'dk-in' : 'dk-out') },
          h('div', { className: 'dk-bubble' },
            h('div', { className: 'dk-text' }, row.text),
            h('div', { className: 'dk-meta' }, label + ' · ' + formatTime(row.created_at_ms))))
      }
      const bridgeDown = bridge === null || (typeof bridge === 'object' && bridge.ok === false)
      return h('div', { className: compact ? 'dk-conversation dk-compact' : 'dk-conversation' },
        h('div', { className: 'dk-shell' },
          h('div', { className: 'dk-statusbar' },
            h('span', { className: 'dk-dot dk-dot-' + status }),
            h('span', { className: 'dk-status-text' }, statusLabel(status, t)),
            h('span', { className: 'dk-spacer' }),
            h(WorkerBadge, { workers, t })),
          bridgeDown ? h('div', { className: 'dk-banner', role: 'status' }, t('banner.offline')) : null,
          h('div', { className: 'dk-list', ref: listRef, onScroll },
            rows.length === 0 ? h('div', { className: 'dk-empty' }, t('panel.empty')) : rows.map(renderRow),
            atBottom ? null : h('button', { className: 'dk-jump', type: 'button', onClick: jumpToLatest }, t('jump.latest'))),
          h('div', { className: 'dk-composer' },
            h('textarea', {
              className: 'dk-input',
              value: draft,
              rows: 2,
              placeholder: t('composer.placeholder'),
              'aria-label': t('composer.placeholder'),
              onChange: (event) => setDraft(event.target.value),
              onKeyDown
            }),
            h('div', { className: 'dk-composer-row' },
              h('span', { className: 'dk-hint' }, t('composer.hint')),
              h('button', { className: 'dk-send', type: 'button', disabled: sending || draft.trim() === '', onClick: submit }, sending ? t('composer.sending') : t('composer.send'))),
            error === null ? null : h('div', { className: 'dk-error', role: 'alert' }, error)),
          h(StatsFooter, { stats, t })))
    }

    const PANEL_CSS = `.dk-root {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--dsw-alias-bg-base, #ffffff);
  color: var(--dsw-alias-label-primary, #0f1115);
  font-size: 15px;
  line-height: 1.55;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Helvetica Neue', Arial, sans-serif;
}
.dk-conversation {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
}
.dk-shell {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  max-width: 820px;
  margin: 0 auto;
}
.dk-compact { font-size: 14px; }
.dk-compact .dk-shell { max-width: none; }
.dk-statusbar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 14px 20px 6px;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}
.dk-status-text { letter-spacing: 0.01em; }
.dk-workers { position: relative; flex: none; }
.dk-workers-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.12));
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  font: inherit;
  font-size: 11px;
  line-height: 18px;
  cursor: default;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}
.dk-worker-dot { width: 6px; height: 6px; border-radius: 50%; background: #9aa0a6; flex: none; }
.dk-tone-online {
  color: var(--dsw-alias-state-success-primary, #1a7f4b);
  color: color-mix(in oklab, var(--dsw-alias-state-success-primary, #1a7f4b) 62%, var(--dsw-alias-label-primary, #0f1115));
  border-color: rgba(34, 197, 94, 0.34);
  background: rgba(34, 197, 94, 0.12);
}
.dk-tone-online .dk-worker-dot { background: var(--dsw-alias-state-success-primary, #22a06b); }
.dk-tone-attention, .dk-tone-partial {
  color: var(--dsw-alias-state-warn-label, #8a5a00);
  color: color-mix(in oklab, var(--dsw-alias-state-warn-label, #8a5a00) 62%, var(--dsw-alias-label-primary, #0f1115));
  border-color: rgba(245, 158, 11, 0.36);
  background: rgba(245, 158, 11, 0.12);
}
.dk-tone-attention .dk-worker-dot, .dk-tone-partial .dk-worker-dot { background: var(--dsw-alias-state-warn-primary, #b7791f); }
.dk-tone-offline, .dk-tone-none {
  color: var(--dsw-alias-label-secondary, #61666b);
  border-color: rgba(128, 132, 140, 0.30);
  background: rgba(128, 132, 140, 0.10);
}
.dk-tone-offline .dk-worker-dot, .dk-tone-none .dk-worker-dot { background: #9aa0a6; }
.dk-tone-unknown {
  color: var(--dsw-alias-state-error-primary, #c43333);
  color: color-mix(in oklab, var(--dsw-alias-state-error-primary, #c43333) 62%, var(--dsw-alias-label-primary, #0f1115));
  border-color: rgba(242, 90, 90, 0.36);
  background: rgba(242, 90, 90, 0.12);
}
.dk-tone-unknown .dk-worker-dot { background: var(--dsw-alias-state-error-primary, #d94f4f); }
.dk-workers-badge:focus-visible { outline: 2px solid var(--dsw-alias-border-selected, #4176e6); outline-offset: 1px; }
.dk-workers-pop {
  position: absolute;
  right: 0;
  bottom: calc(100% + 6px);
  z-index: 20;
  min-width: 210px;
  max-width: 320px;
  padding: 8px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.12));
  background: var(--dsw-alias-bg-elevated, #ffffff);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.14);
  text-align: left;
}
.dk-worker-row {
  display: flex;
  align-items: baseline;
  gap: 7px;
  padding: 3px 4px;
  font-size: 11px;
  color: var(--dsw-alias-label-primary, #0f1115);
  white-space: nowrap;
}
.dk-worker-state { flex: none; font-weight: 600; }
.dk-worker-state-online { color: color-mix(in oklab, var(--dsw-alias-state-success-primary, #1a7f4b) 62%, var(--dsw-alias-label-primary, #0f1115)); }
.dk-worker-state-draining { color: color-mix(in oklab, var(--dsw-alias-state-warn-label, #8a5a00) 62%, var(--dsw-alias-label-primary, #0f1115)); }
.dk-worker-state-offline { color: var(--dsw-alias-label-secondary, #61666b); }
.dk-worker-state-unknown { color: color-mix(in oklab, var(--dsw-alias-state-error-primary, #c43333) 62%, var(--dsw-alias-label-primary, #0f1115)); }
.dk-worker-id { overflow: hidden; text-overflow: ellipsis; }
.dk-worker-age { color: var(--dsw-alias-label-tertiary, #81858c); }
.dk-worker-stale { color: color-mix(in oklab, var(--dsw-alias-state-warn-label, #8a5a00) 62%, var(--dsw-alias-label-primary, #0f1115)); }
.dk-workers-empty { font-size: 11px; color: var(--dsw-alias-label-tertiary, #81858c); padding: 2px 4px; white-space: normal; }
.dk-dot { width: 7px; height: 7px; border-radius: 50%; background: #c9ccd1; flex: none; }
.dk-dot-live { background: var(--dsw-alias-state-success-primary, #22a06b); }
.dk-dot-offline { background: var(--dsw-alias-state-error-primary, #d94f4f); }
.dk-spacer { flex: 1 1 auto; }
.dk-banner {
  flex: none;
  margin: 2px 20px 4px;
  padding: 9px 12px;
  border-radius: 10px;
  font-size: 12px;
  background: rgba(242, 90, 90, 0.10);
  border: 1px solid rgba(242, 90, 90, 0.24);
  color: var(--dsw-alias-state-error-primary, #b42318);
  color: color-mix(in oklab, var(--dsw-alias-state-error-primary, #b42318) 62%, var(--dsw-alias-label-primary, #0f1115));
}
.dk-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 20px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  position: relative;
  scrollbar-gutter: stable;
}
.dk-compact .dk-list { padding: 8px 14px 14px; gap: 10px; }
.dk-empty {
  margin: auto 0;
  color: var(--dsw-alias-label-tertiary, #81858c);
  font-size: 13px;
  padding: 24px 4px;
  text-align: center;
}
.dk-row { display: flex; flex-direction: column; max-width: min(86%, 620px); }
.dk-in { align-self: flex-end; align-items: flex-end; }
.dk-out { align-self: flex-start; align-items: flex-start; }
.dk-bubble {
  border-radius: 14px;
  padding: 9px 13px;
  background: var(--dsw-alias-bg-layer-1, #f4f5f7);
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  word-break: break-word;
}
.dk-compact .dk-bubble { border-radius: 12px; padding: 8px 11px; }
.dk-in .dk-bubble {
  background: rgba(65, 118, 230, 0.18);
  border-color: rgba(65, 118, 230, 0.26);
  color: var(--dsw-alias-label-primary, #0f1115);
}
.dk-text { white-space: pre-wrap; word-break: break-word; }
.dk-meta { margin-top: 5px; font-size: 11px; color: var(--dsw-alias-label-tertiary, #81858c); }
.dk-jump {
  position: sticky;
  bottom: 6px;
  align-self: center;
  margin-top: 6px;
  padding: 5px 12px;
  font-size: 12px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.12));
  background: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-base, #ffffff));
  color: inherit;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.10);
}
.dk-composer {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 20px 6px;
}
.dk-compact .dk-composer { padding: 8px 14px 6px; }
.dk-input {
  width: 100%;
  resize: none;
  min-height: 48px;
  max-height: 200px;
  box-sizing: border-box;
  padding: 11px 13px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.12));
  background: var(--dsw-alias-bg-layer-1, #f4f5f7);
  color: inherit;
  font: inherit;
  line-height: 1.45;
  outline: none;
}
.dk-input:focus {
  border-color: var(--dsw-alias-border-selected, #4176e6);
  box-shadow: 0 0 0 3px rgba(65, 118, 230, 0.16);
}
.dk-input::placeholder { color: var(--dsw-alias-label-tertiary, #81858c); }
.dk-composer-row { display: flex; align-items: center; gap: 8px; }
.dk-hint { flex: 1 1 auto; font-size: 11px; color: var(--dsw-alias-label-tertiary, #81858c); }
.dk-send {
  padding: 6px 16px;
  border-radius: 9px;
  border: 1px solid transparent;
  background: #4176e6;
  color: #ffffff;
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}
.dk-send:hover:not(:disabled) { background: #3567d4; }
.dk-send:disabled { opacity: 0.45; cursor: default; }
.dk-error { font-size: 12px; color: #b42318; }
.dk-stats {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px;
  padding: 0 20px 12px;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, #81858c);
  font-variant-numeric: tabular-nums;
}
.dk-compact .dk-stats { padding: 0 14px 10px; gap: 8px; }
.dk-stats-sep { opacity: 0.55; }
.dk-stats-seg { white-space: nowrap; }
.dk-tab-title { font-size: 13px; }`

    exports.name = 'dsh-kian'
    exports.inject = ['slots', 'sidebarRightTabs', 'locale', 'sidebarRight']
    exports.apply = apply
    exports.createRuntime = createRuntime
    exports.createSseParser = createSseParser
    exports.mergeRows = mergeRows
    exports.latestSeq = latestSeq
    exports.apiPath = apiPath
    exports.editorKeyAction = editorKeyAction
    exports.formatTime = formatTime
    exports.formatWorkerAge = formatWorkerAge
    exports.summarizeWorkers = summarizeWorkers
    exports.formatCompactNumber = formatCompactNumber
    exports.summarizeStats = summarizeStats
    exports.statsSegments = statsSegments
    exports.statsTooltip = statsTooltip
    exports.workerBadgeText = workerBadgeText
    exports.workerBadgeTone = workerBadgeTone
    exports.makeClientId = makeClientId
    exports.statusLabel = statusLabel
    exports.PANEL_ID = PANEL_ID
    exports.TAB_TYPE_ID = TAB_TYPE_ID
    exports.TAB_KIND = TAB_KIND

    return module.exports
  }
})
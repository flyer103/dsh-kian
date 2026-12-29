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
    const RUNS_POLL_MS = 1000
    const THREADS_POLL_MS = 1000
    const VIEW_MODE_KEY = 'dsh-kian:view-mode'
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
      'workers.busyWord': 'busy',
      'workers.stale': 'stale',
      'workers.lastSeen': 'last seen',
      'workers.state.online': 'online',
      'workers.state.draining': 'draining',
      'workers.state.offline': 'offline',
      'workers.state.unknown': 'unknown',
      'workers.activity.busy': 'busy',
      'workers.activity.idle': 'idle',
      'workers.activity.unknown': 'unknown',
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
      'stats.reasoning': 'reasoning',
      'tabs.chat': 'Chat',
      'tabs.trajectory': 'Trajectory',
      'view.label': 'Chat view',
      'view.threads': 'Threads',
      'view.expand': 'Expand',
      'thread.label': 'Thread',
      'thread.replies': 'replies',
      'thread.noReplies': 'No replies',
      'thread.open': 'Open thread',
      'thread.back': 'All threads',
      'thread.replying': 'Replying in thread',
      'composer.placeholder.thread': 'Reply in thread',
      'run.sent': 'Sent · waiting for Kian',
      'run.accepted': 'Accepted · routing',
      'run.routing': 'Routing',
      'run.running': 'Running',
      'run.waiting': 'Waiting for async result',
      'run.returning': 'Worker done · waiting for reply',
      'run.replying': 'Replying',
      'run.done': 'Done',
      'run.failed': 'Failed',
      'run.unknown': 'Progress unavailable',
      'run.progressUnavailable': 'Kian read surface is unavailable; progress is unknown.',
      'run.steps': 'steps',
      'run.latest': 'latest',
      'run.worker': 'worker',
      'run.openTrajectory': 'Open trajectory',
      'run.batch': 'batched requests',
      'trajectory.empty': 'No runs yet. Send a message to Kian.',
      'trajectory.noSteps': 'Waiting for the next step…',
      'trajectory.select': 'Select a run',
      'inspector.title': 'Kian activity',
      'inspector.now': 'Now',
      'inspector.noActive': 'No active run',
      'inspector.workers': 'Workers',
      'inspector.background': 'Background agents',
      'inspector.noBackground': 'No active background agent',
      'inspector.other': 'Other channels (recent 10m)',
      'inspector.noOther': 'No recent other-channel request',
      'inspector.usage': 'Usage',
      'inspector.noUsage': 'Usage unavailable',
      'inspector.job': 'job'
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
      'workers.busyWord': '忙碌',
      'workers.stale': '缓存数据',
      'workers.lastSeen': '最近出现',
      'workers.state.online': '在线',
      'workers.state.draining': '排空中',
      'workers.state.offline': '离线',
      'workers.state.unknown': '未知',
      'workers.activity.busy': '忙碌',
      'workers.activity.idle': '空闲',
      'workers.activity.unknown': '未知',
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
      'stats.reasoning': '推理',
      'tabs.chat': '对话',
      'tabs.trajectory': '轨迹',
      'view.label': '对话视图',
      'view.threads': '话题',
      'view.expand': '展开',
      'thread.label': '话题',
      'thread.replies': '条回复',
      'thread.noReplies': '暂无回复',
      'thread.open': '打开话题',
      'thread.back': '全部话题',
      'thread.replying': '正在话题中回复',
      'composer.placeholder.thread': '在话题中回复',
      'run.sent': '已发送 · 等待 Kian 受理',
      'run.accepted': '已受理 · 路由中',
      'run.routing': '路由中',
      'run.running': '运行中',
      'run.waiting': '等待异步结果',
      'run.returning': 'Worker 完成 · 等待回复',
      'run.replying': '回复中',
      'run.done': '完成',
      'run.failed': '失败',
      'run.unknown': '进展未知',
      'run.progressUnavailable': 'Kian 读接口不可用，进展未知。',
      'run.steps': '步',
      'run.latest': '最新',
      'run.worker': 'worker',
      'run.openTrajectory': '查看轨迹',
      'run.batch': '同批请求',
      'trajectory.empty': '还没有请求。先给 Kian 发条消息。',
      'trajectory.noSteps': '等待下一个步骤…',
      'trajectory.select': '选择一个请求',
      'inspector.title': 'Kian 活动',
      'inspector.now': '当前',
      'inspector.noActive': '没有进行中的请求',
      'inspector.workers': '工作节点',
      'inspector.background': '后台 agent',
      'inspector.noBackground': '没有运行中的后台 agent',
      'inspector.other': '其他渠道（最近 10 分钟）',
      'inspector.noOther': '最近没有其他渠道请求',
      'inspector.usage': '用量',
      'inspector.noUsage': '用量不可用',
      'inspector.job': '任务'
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

    function buildThreads(rows, threadInfo) {
      const list = (Array.isArray(rows) ? rows : [])
        .filter((row) => row !== null && typeof row === 'object' && Number.isSafeInteger(row.seq))
        .sort((left, right) => left.seq - right.seq)
      const info = threadInfo !== null && typeof threadInfo === 'object' ? threadInfo : {}
      const threadOfEvent = info.thread_of_event !== null && typeof info.thread_of_event === 'object' ? info.thread_of_event : {}
      const messageThreads = info.message_threads !== null && typeof info.message_threads === 'object' ? info.message_threads : {}
      const threads = new Map()
      const ensure = (rootId, orderSeq) => {
        let thread = threads.get(rootId)
        if (thread === undefined) {
          thread = { root_id: rootId, root: null, rows: [], order_seq: orderSeq }
          threads.set(rootId, thread)
        } else if (orderSeq < thread.order_seq) {
          thread.order_seq = orderSeq
        }
        return thread
      }
      const pendingOut = []
      let lastInboundThreadId = null
      for (const row of list) {
        if (row.direction === 'in') {
          const eventId = typeof row.event_id === 'string' && row.event_id !== '' ? row.event_id : null
          const mapped = eventId !== null && typeof threadOfEvent[eventId] === 'string' && threadOfEvent[eventId] !== '' ? threadOfEvent[eventId] : null
          const rootId = eventId === null ? 'seq:' + row.seq : (mapped !== null && mapped !== eventId ? mapped : eventId)
          const thread = ensure(rootId, row.seq)
          if (eventId !== null && eventId === rootId) {
            if (thread.root === null) thread.root = row
          }
          lastInboundThreadId = rootId
          thread.rows.push(row)
          continue
        }
        if (row.direction !== 'out') continue
        const messageId = typeof row.message_id === 'string' ? row.message_id : ''
        const mappedRoot = messageId !== '' && typeof messageThreads[messageId] === 'string' && messageThreads[messageId] !== '' ? messageThreads[messageId] : null
        const rootId = mappedRoot !== null ? mappedRoot : lastInboundThreadId
        if (rootId === null) {
          pendingOut.push(row)
          continue
        }
        ensure(rootId, row.seq).rows.push(row)
      }
      if (pendingOut.length > 0) {
        let target = null
        for (const thread of threads.values()) {
          if (target === null || thread.order_seq < target.order_seq) target = thread
        }
        if (target === null) target = ensure('out:' + pendingOut[0].seq, pendingOut[0].seq)
        for (const row of pendingOut) target.rows.push(row)
      }
      return [...threads.values()]
        .map((thread) => {
          thread.rows.sort((left, right) => left.seq - right.seq)
          return {
            root_id: thread.root_id,
            root: thread.root,
            rows: thread.rows,
            order_seq: thread.root === null ? thread.order_seq : thread.root.seq,
            replies: thread.rows.length - (thread.root === null ? 0 : 1)
          }
        })
        .sort((left, right) => left.order_seq - right.order_seq)
    }

    function readViewMode() {
      try {
        if (typeof window !== 'undefined' && window.localStorage !== undefined && window.localStorage !== null) {
          return window.localStorage.getItem(VIEW_MODE_KEY) === 'threads' ? 'threads' : 'expand'
        }
      } catch (error) {
        // Storage can be unavailable under a restricted renderer.
      }
      return 'expand'
    }

    function writeViewMode(mode) {
      try {
        if (typeof window !== 'undefined' && window.localStorage !== undefined && window.localStorage !== null) window.localStorage.setItem(VIEW_MODE_KEY, mode === 'threads' ? 'threads' : 'expand')
      } catch (error) {
        // The in-memory choice still applies when storage is unavailable.
      }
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
      const unknown = { known: false, total: null, online: null, draining: null, offline: null, busy: null, rows: [] }
      if (value === null || typeof value !== 'object' || !Array.isArray(value.workers)) return unknown
      const now = Number.isFinite(value.now_ms) ? value.now_ms : null
      const rows = []
      let online = 0
      let draining = 0
      let offline = 0
      let busy = 0
      for (const worker of value.workers) {
        if (worker === null || typeof worker !== 'object') continue
        const state = worker.state === 'online' || worker.state === 'draining' || worker.state === 'offline' ? worker.state : 'unknown'
        const activity = worker.activity === 'busy' || worker.activity === 'idle' || worker.activity === 'unknown' ? worker.activity : null
        const capabilities = Array.isArray(worker.capabilities) ? worker.capabilities : []
        if (state === 'offline' && capabilities.includes('pool.ephemeral')) continue
        if (state === 'online') online += 1
        else if (state === 'draining') draining += 1
        else if (state === 'offline') offline += 1
        if (activity === 'busy') busy += 1
        let ageMs = null
        if (now !== null && Number.isFinite(worker.last_seen_ms)) ageMs = Math.max(0, now - worker.last_seen_ms)
        rows.push({
          id: typeof worker.id === 'string' ? worker.id : '',
          state,
          activity,
          age_ms: ageMs,
          declaration_stale: worker.declaration_stale === true,
          agents: Array.isArray(worker.agents) ? worker.agents.map((agent) => (agent && typeof agent === 'object' ? agent.name : agent)).filter((name) => typeof name === 'string' && name !== '') : []
        })
      }
      return { known: true, total: rows.length, online, draining, offline, busy, rows }
    }

    function workerBadgeText(summary, t) {
      const tr = typeof t === 'function' ? t : (key) => key
      if (summary === null || summary === undefined || summary.known !== true) return tr('workers.unknown')
      if (summary.total === 0) return tr('workers.none')
      const parts = []
      if (summary.online > 0 || summary.draining === 0) parts.push(summary.online + ' ' + tr('workers.onlineWord'))
      if (summary.draining > 0) parts.push(summary.draining + ' ' + tr('workers.drainingWord'))
      if (summary.busy > 0) parts.push(summary.busy + ' ' + tr('workers.busyWord'))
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

    function formatDuration(ms) {
      if (!Number.isFinite(ms) || ms < 0) return ''
      const totalSeconds = Math.floor(ms / 1000)
      if (totalSeconds < 60) return totalSeconds + 's'
      const minutes = Math.floor(totalSeconds / 60)
      const seconds = totalSeconds % 60
      if (minutes < 60) return minutes + 'm' + String(seconds).padStart(2, '0') + 's'
      const hours = Math.floor(minutes / 60)
      return hours + 'h' + String(minutes % 60).padStart(2, '0') + 'm'
    }

    function runStatusKey(state) {
      if (state === 'accepted') return 'run.accepted'
      if (state === 'routing') return 'run.routing'
      if (state === 'running') return 'run.running'
      if (state === 'waiting') return 'run.waiting'
      if (state === 'returning') return 'run.returning'
      if (state === 'replying') return 'run.replying'
      if (state === 'done' || state === 'replied') return 'run.done'
      if (state === 'failed') return 'run.failed'
      if (state === 'unknown') return 'run.unknown'
      return 'run.sent'
    }

    function runDisplayState(run, outRow, runsInfo) {
      if (run !== null && run !== undefined && typeof run === 'object') {
        if (run.reply !== null && run.reply !== undefined && typeof run.reply.message_id === 'string') {
          if (typeof run.state === 'string' && run.state !== '' && run.state !== 'replied') return run.state
          return outRow !== undefined && outRow !== null ? 'done' : 'replying'
        }
        if (typeof run.state === 'string' && run.state !== '') return run.state
        return 'accepted'
      }
      if (runsInfo !== null && runsInfo !== undefined && runsInfo.available === false) return 'unknown'
      return 'sent'
    }

    function runIsActive(state) {
      return state !== 'done' && state !== 'failed' && state !== 'unknown'
    }

    function shorten(value, max) {
      const text = value === null || value === undefined ? '' : String(value)
      if (text.length <= max) return text
      return text.slice(0, Math.max(1, max - 1)) + '…'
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

    function workerActivitySpan(worker, t) {
      if (worker.activity === null || worker.activity === undefined) return null
      return h('span', { className: 'dk-worker-activity dk-worker-activity-' + worker.activity }, '· ' + t('workers.activity.' + worker.activity))
    }

    function WorkerBadge(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const summary = summarizeWorkers(props.workers)
      const [open, setOpen] = React.useState(false)
      const label = workerBadgeText(summary, t)
      const tone = workerBadgeTone(summary)
      const rows = summary.rows.map((worker, index) => h('div', { key: String(index) + ':' + worker.id, className: 'dk-worker-row' },
        h('span', { className: 'dk-worker-state dk-worker-state-' + worker.state }, t('workers.state.' + worker.state)),
        workerActivitySpan(worker, t),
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

    function ViewModeToggle(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      return h('div', { className: 'dk-viewmode', role: 'group', 'aria-label': t('view.label') },
        ['threads', 'expand'].map((mode) => h('button', {
          key: mode,
          type: 'button',
          className: 'dk-viewmode-btn' + (props.mode === mode ? ' dk-viewmode-active' : ''),
          'aria-pressed': props.mode === mode,
          onClick: () => props.onChange(mode)
        }, t('view.' + mode))))
    }

    function workerChip(t, worker, board) {
      const summary = summarizeWorkers(board)
      const id = typeof worker.exec_worker === 'string' && worker.exec_worker !== '' ? worker.exec_worker : shorten(worker.worker_id, 8)
      const boardRow = summary.rows.find((row) => row.id === worker.exec_worker)
      const state = boardRow ? boardRow.state : 'unknown'
      const fold = worker.state === 'running' ? 'running' : worker.state === 'waiting' ? 'waiting' : worker.state === 'failed' ? 'failed' : 'done'
      return h('span', {
        key: worker.worker_id,
        className: 'dk-run-worker dk-run-worker-' + fold,
        title: t('run.worker') + ': ' + id + ' · ' + state
      }, id + ' · ' + (boardRow ? t('workers.state.' + state) : fold === 'running' ? t('run.running') : fold === 'waiting' ? t('run.waiting') : fold === 'failed' ? t('run.failed') : t('run.done')))
    }

    function RunCard(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const run = props.run
      const outRow = props.outRow
      const runsInfo = props.runsInfo
      const state = runDisplayState(run, outRow, runsInfo)
      const active = runIsActive(state)
      const label = t(runStatusKey(state))
      let elapsed = run !== null && run !== undefined && Number.isFinite(run.elapsed_ms) ? run.elapsed_ms : null
      if (state === 'done' && run !== null && run !== undefined && run.reply !== null && run.reply !== undefined && Number.isFinite(run.reply.replied_at_ms) && Number.isFinite(run.admitted_at_ms)) {
        elapsed = Math.max(0, run.reply.replied_at_ms - run.admitted_at_ms)
      }
      const duration = elapsed === null ? '' : formatDuration(elapsed)
      const workers = run !== null && run !== undefined && Array.isArray(run.workers) ? run.workers : []
      const latest = run !== null && run !== undefined && run.latest_step !== null && run.latest_step !== undefined ? run.latest_step : null
      const stepCount = run !== null && run !== undefined && Array.isArray(run.steps) ? run.steps.length : 0
      const stale = runsInfo !== null && runsInfo !== undefined && runsInfo.available === false
      const open = () => {
        if (run !== null && run !== undefined && typeof props.onOpen === 'function') props.onOpen(run.event_id)
      }
      const head = h('button', {
        type: 'button',
        className: 'dk-run-head',
        onClick: open,
        disabled: run === null || run === undefined,
        'aria-label': label + (run === null || run === undefined ? '' : ' — ' + t('run.openTrajectory'))
      },
      h('span', { className: 'dk-run-dot dk-run-dot-' + state }),
      h('span', { className: 'dk-run-state' }, label),
      duration === '' ? null : h('span', { className: 'dk-run-elapsed' }, duration),
      workers.slice(0, 3).map((worker) => workerChip(t, worker, props.workers)),
      workers.length === 0 ? null : h('span', { className: 'dk-run-spacer' }),
      stepCount > 0 ? h('span', { className: 'dk-run-count' }, stepCount + ' ' + t('run.steps')) : null,
      run === null || run === undefined ? null : h('span', { className: 'dk-run-arrow', 'aria-hidden': 'true' }, '›'))
      return h('div', { className: 'dk-run-card dk-run-card-' + state },
        head,
        active && latest !== null
          ? h('div', { className: 'dk-run-latest' },
            h('span', { className: 'dk-run-latest-label' }, t('run.latest')),
            h('span', { className: 'dk-run-latest-title' }, latest.title || latest.kind || ''),
            latest.detail ? h('span', { className: 'dk-run-latest-detail' }, shorten(latest.detail, 140)) : null)
          : null,
        stale ? h('div', { className: 'dk-run-stale' }, t('run.progressUnavailable')) : null,
        run === null || run === undefined
          ? h('div', { className: 'dk-run-waiting' }, runsInfo !== null && runsInfo !== undefined && runsInfo.available === false ? t('run.unknown') : t('run.sent'))
          : null)
    }

    function RunTrajectory(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const runs = Array.isArray(props.runs) ? props.runs : []
      const outByMessageId = props.outByMessageId instanceof Map ? props.outByMessageId : new Map()
      const workers = props.workers
      const runsInfo = props.runsInfo
      if (runs.length === 0) return h('div', { className: 'dk-trajectory dk-trajectory-empty' }, t('trajectory.empty'))
      const selected = runs.find((run) => run.event_id === props.selectedEventId) || runs[0]
      const selectedOut = selected !== null && selected !== undefined && selected.reply !== null && selected.reply !== undefined ? outByMessageId.get(selected.reply.message_id) : undefined
      const state = runDisplayState(selected, selectedOut, runsInfo)
      const steps = selected !== null && selected !== undefined && Array.isArray(selected.steps) ? selected.steps : []
      return h('div', { className: 'dk-trajectory' },
        h('div', { className: 'dk-traj-list', role: 'tablist', 'aria-label': t('trajectory.select') },
          runs.slice(0, 30).map((run) => {
            const outRow = run.reply !== null && run.reply !== undefined ? outByMessageId.get(run.reply.message_id) : undefined
            const runState = runDisplayState(run, outRow, runsInfo)
            const active = runIsActive(runState)
            return h('button', {
              key: run.event_id,
              type: 'button',
              className: 'dk-traj-item' + (run.event_id === selected.event_id ? ' dk-traj-item-selected' : ''),
              onClick: () => props.onSelect(run.event_id)
            },
            h('span', { className: 'dk-traj-item-dot dk-run-dot-' + runState }),
            h('span', { className: 'dk-traj-item-main' },
              h('span', { className: 'dk-traj-item-id' }, (run.event_id || '').slice(0, 8)),
              h('span', { className: 'dk-traj-item-state' }, t(runStatusKey(runState)))),
            h('span', { className: 'dk-traj-item-time' }, formatDuration(run.elapsed_ms || 0)),
            active ? h('span', { className: 'dk-traj-item-spin', 'aria-hidden': 'true' }, '◐') : null)
          })),
        h('div', { className: 'dk-traj-detail' },
          h('div', { className: 'dk-traj-head' },
            h('span', { className: 'dk-run-dot dk-run-dot-' + state }),
            h('span', { className: 'dk-traj-state' }, t(runStatusKey(state))),
            h('span', { className: 'dk-traj-head-id' }, selected.event_id),
            Array.isArray(selected.workers) ? selected.workers.map((worker) => workerChip(t, worker, workers)) : null),
          selected !== null && selected !== undefined && selected.reply !== null && selected.reply !== undefined
            ? h('div', { className: 'dk-traj-reply' }, 'reply · ' + shorten(selected.reply.message_id, 64))
            : null,
          steps.length === 0
            ? h('div', { className: 'dk-traj-empty' }, t('trajectory.noSteps'))
            : steps.map((step) => h('div', { key: step.id + ':' + (step.started_at_ms || ''), className: 'dk-step dk-step-' + step.status },
              h('div', { className: 'dk-step-top' },
                h('span', { className: 'dk-step-time' }, formatTime(step.started_at_ms)),
                h('span', { className: 'dk-step-layer' }, step.layer === 'router' ? 'Router' : 'Worker'),
                h('span', { className: 'dk-step-title' }, step.title || step.kind || ''),
                step.ended_at_ms !== null && step.ended_at_ms !== undefined && Number.isFinite(step.started_at_ms) ? h('span', { className: 'dk-step-time' }, formatDuration(Math.max(0, step.ended_at_ms - step.started_at_ms))) : null,
                h('span', { className: 'dk-step-mark', 'aria-hidden': 'true' }, step.status === 'running' ? '◐' : step.status === 'failed' ? '!' : '✓')),
              step.detail ? h('div', { className: 'dk-step-detail' }, step.detail) : null)))
      )
    }

    function KianInspector(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const runs = Array.isArray(props.runs) ? props.runs : []
      const outByMessageId = props.outByMessageId instanceof Map ? props.outByMessageId : new Map()
      const activeRuns = runs.filter((run) => {
        const outRow = run.reply !== null && run.reply !== undefined ? outByMessageId.get(run.reply.message_id) : undefined
        return runIsActive(runDisplayState(run, outRow, props.runsInfo))
      })
      const latestRun = activeRuns.length > 0 ? activeRuns[0] : null
      const board = summarizeWorkers(props.workers)
      const jobs = []
      for (const run of runs) {
        if (!Array.isArray(run.agent_jobs)) continue
        for (const job of run.agent_jobs) {
          if (job.status === 'pending' || job.status === 'inflight') jobs.push(job)
        }
      }
      const other = props.runsInfo !== null && props.runsInfo !== undefined && Array.isArray(props.runsInfo.other_channels) ? props.runsInfo.other_channels : []
      const usage = summarizeStats(props.stats)
      const usageSegments = usage === null ? [] : statsSegments(usage, t)
      return h('aside', { className: 'dk-inspector', 'aria-label': t('inspector.title') },
        h('div', { className: 'dk-insp-title' }, t('inspector.title')),
        h('section', { className: 'dk-insp-sec' },
          h('div', { className: 'dk-insp-head' }, t('inspector.now')),
          activeRuns.length === 0
            ? h('div', { className: 'dk-insp-empty' }, t('inspector.noActive'))
            : h('div', { className: 'dk-insp-now' },
              h('div', { className: 'dk-insp-line' }, activeRuns.length + ' active'),
              latestRun.latest_step !== null && latestRun.latest_step !== undefined
                ? h('div', { className: 'dk-insp-detail' }, shorten((latestRun.latest_step.title || '') + (latestRun.latest_step.detail ? ' · ' + latestRun.latest_step.detail : ''), 120))
                : null)),
        h('section', { className: 'dk-insp-sec' },
          h('div', { className: 'dk-insp-head' }, t('inspector.workers')),
          board.known
            ? (board.rows.length === 0 ? h('div', { className: 'dk-insp-empty' }, t('workers.none')) : board.rows.map((row) => h('div', { key: row.id, className: 'dk-insp-worker' },
              h('span', { className: 'dk-worker-state dk-worker-state-' + row.state }, t('workers.state.' + row.state)),
              workerActivitySpan(row, t),
              h('span', { className: 'dk-insp-worker-id' }, row.id),
              row.agents.length > 0 ? h('span', { className: 'dk-insp-worker-agents' }, row.agents.join(' ')) : null)))
            : h('div', { className: 'dk-insp-empty' }, t('workers.unknown'))),
        h('section', { className: 'dk-insp-sec' },
          h('div', { className: 'dk-insp-head' }, t('inspector.background')),
          jobs.length === 0 ? h('div', { className: 'dk-insp-empty' }, t('inspector.noBackground')) : jobs.map((job) => h('div', { key: job.job_id, className: 'dk-insp-job' },
            h('div', { className: 'dk-insp-job-top' }, (job.agent || 'agent') + ' · ' + job.status),
            job.phase || job.text ? h('div', { className: 'dk-insp-detail' }, shorten([job.phase ? job.phase + ':' : '', job.text || ''].filter(Boolean).join(' '), 120)) : null))),
        h('section', { className: 'dk-insp-sec' },
          h('div', { className: 'dk-insp-head' }, t('inspector.other')),
          other.length === 0 ? h('div', { className: 'dk-insp-empty' }, t('inspector.noOther')) : other.map((entry) => h('div', { key: entry.channel, className: 'dk-insp-other' }, entry.channel + ' · ' + entry.count))),
        h('section', { className: 'dk-insp-sec' },
          h('div', { className: 'dk-insp-head' }, t('inspector.usage')),
          usageSegments.length === 0 ? h('div', { className: 'dk-insp-empty' }, t('inspector.noUsage')) : usageSegments.map((segment, index) => h('div', { key: String(index), className: 'dk-insp-detail' }, segment))))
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
      const [runs, setRuns] = React.useState([])
      const [runsInfo, setRunsInfo] = React.useState(null)
      const [threadInfo, setThreadInfo] = React.useState({ thread_of_event: {}, message_threads: {} })
      const [tab, setTab] = React.useState('chat')
      const [viewMode, setViewMode] = React.useState(() => readViewMode())
      const [selectedThreadId, setSelectedThreadId] = React.useState(null)
      const [selectedRunId, setSelectedRunId] = React.useState(null)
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
        const refreshRuns = async () => {
          try {
            const response = await fetch(apiPath(API_PREFIX + 'runs', { limit: 50 }), { headers: { 'x-dsh-kian': '1' }, cache: 'no-store', signal })
            if (!response.ok) {
              setRunsInfo({ ok: false, available: false, reason: 'runs unavailable' })
              return
            }
            const value = await response.json()
            if (disposed) return
            if (value === null || typeof value !== 'object' || value.ok !== true) {
              setRunsInfo({ ok: false, available: false, reason: 'runs unavailable' })
              return
            }
            setRunsInfo(value)
            setRuns(Array.isArray(value.runs) ? value.runs : [])
          } catch (runsError) {
            if (!disposed) setRunsInfo({ ok: false, available: false, reason: 'runs unavailable' })
          }
        }
        const refreshThreads = async () => {
          try {
            const response = await fetch(apiPath(API_PREFIX + 'threads'), { headers: { 'x-dsh-kian': '1' }, cache: 'no-store', signal })
            if (!response.ok) return
            const value = await response.json()
            if (disposed || value === null || typeof value !== 'object' || value.ok !== true) return
            setThreadInfo((previous) => {
              const before = previous !== null && typeof previous === 'object' ? previous : {}
              const beforeEvents = before.thread_of_event !== null && typeof before.thread_of_event === 'object' ? before.thread_of_event : {}
              const beforeMessages = before.message_threads !== null && typeof before.message_threads === 'object' ? before.message_threads : {}
              return {
                ...value,
                thread_of_event: { ...beforeEvents, ...(value.thread_of_event !== null && typeof value.thread_of_event === 'object' ? value.thread_of_event : {}) },
                message_threads: { ...beforeMessages, ...(value.message_threads !== null && typeof value.message_threads === 'object' ? value.message_threads : {}) }
              }
            })
          } catch (threadsError) {
            // Thread attribution is additive; the flat chat keeps working without it.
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
        const runsPoll = setInterval(() => { void refreshRuns() }, RUNS_POLL_MS)
        const threadsPoll = setInterval(() => { void refreshThreads() }, THREADS_POLL_MS)
        void refreshHealth()
        void refreshWorkers()
        void refreshStats()
        void refreshRuns()
        void refreshThreads()
        return () => {
          disposed = true
          clearInterval(poll)
          clearInterval(workersPoll)
          clearInterval(statsPoll)
          clearInterval(runsPoll)
          clearInterval(threadsPoll)
          if (controller !== null) controller.abort()
          if (runtime !== null && runtime !== undefined && typeof runtime.dispose === 'function') runtime.dispose()
        }
      }, [])

      React.useEffect(() => {
        const node = listRef.current
        if (node !== null && node !== undefined && atBottom) node.scrollTop = node.scrollHeight
      }, [rows, atBottom])

      React.useEffect(() => {
        if (tab !== 'chat') return
        const node = listRef.current
        if (node !== null && node !== undefined) {
          node.scrollTop = node.scrollHeight
          setAtBottom(true)
        }
      }, [tab, viewMode, selectedThreadId])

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
      const threads = buildThreads(rows, threadInfo)
      const activeThread = viewMode === 'threads' && selectedThreadId !== null ? threads.find((thread) => thread.root_id === selectedThreadId) || null : null
      const selectedThreadPresent = selectedThreadId === null || threads.some((thread) => thread.root_id === selectedThreadId)
      React.useEffect(() => {
        if (selectedThreadId !== null && !selectedThreadPresent) setSelectedThreadId(null)
      }, [selectedThreadId, selectedThreadPresent])
      const changeViewMode = (mode) => {
        setViewMode(mode)
        writeViewMode(mode)
        if (mode === 'expand') setSelectedThreadId(null)
      }
      const submit = () => {
        if (sending || draft.trim() === '') return
        void (async () => {
          const clientId = clientIdRef.current === null ? makeClientId() : clientIdRef.current
          const threadId = activeThread === null ? null : activeThread.root_id
          clientIdRef.current = clientId
          setSending(true)
          setError(null)
          try {
            const body = { text: draft, client_id: clientId }
            if (threadId !== null) body.thread_id = threadId
            const response = await fetch(apiPath(API_PREFIX + 'send'), {
              method: 'POST',
              headers: { 'x-dsh-kian': '1', 'content-type': 'application/json' },
              body: JSON.stringify(body)
            })
            let value = null
            try { value = await response.json() } catch (parseError) { value = null }
            if (!response.ok || value === null || value.ok !== true) { setError(t('composer.error')); return }
            setDraft('')
            clientIdRef.current = null
            if (threadId !== null && value.deduplicated !== true && typeof value.event_id === 'string' && value.event_id !== '') {
              setThreadInfo((previous) => {
                const base = previous !== null && typeof previous === 'object' ? previous : {}
                const events = base.thread_of_event !== null && typeof base.thread_of_event === 'object' ? base.thread_of_event : {}
                return { ...base, thread_of_event: { [value.event_id]: threadId, ...events } }
              })
            }
            if (Number.isSafeInteger(value.seq)) setRows((previous) => mergeRows(previous, [{ seq: value.seq, direction: 'in', event_id: value.event_id, text: draft, client_id: clientId, created_at_ms: value.created_at_ms }]))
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
      const runMap = new Map()
      for (const run of runs) {
        if (run !== null && run !== undefined && typeof run.event_id === 'string') runMap.set(run.event_id, run)
      }
      const outByMessageId = new Map()
      for (const row of rows) {
        if (row !== null && row !== undefined && row.direction === 'out' && typeof row.message_id === 'string') outByMessageId.set(row.message_id, row)
      }
      const openRun = (eventId) => {
        if (typeof eventId !== 'string' || eventId === '') return
        setSelectedRunId(eventId)
        setTab('trajectory')
      }
      const selectedRun = runs.find((run) => run.event_id === selectedRunId) || runs[0] || null
      const renderRow = (row) => {
        const mine = row.direction === 'in'
        const label = mine ? t('direction.in') : t('direction.out')
        const run = mine && typeof row.event_id === 'string' ? runMap.get(row.event_id) : undefined
        const outRow = run !== undefined && run !== null && run.reply !== null && run.reply !== undefined && typeof run.reply.message_id === 'string' ? outByMessageId.get(run.reply.message_id) : undefined
        return h('div', { key: String(row.seq), className: 'dk-row ' + (mine ? 'dk-in' : 'dk-out') },
          h('div', { className: 'dk-bubble' },
            h('div', { className: 'dk-text' }, row.text),
            h('div', { className: 'dk-meta' }, label + ' · ' + formatTime(row.created_at_ms))),
          mine
            ? h(RunCard, { run: run === undefined ? null : run, outRow: outRow === undefined ? null : outRow, runsInfo, workers, t, onOpen: openRun })
            : null)
      }
      const threadTitle = (thread) => thread.root !== null ? thread.root.text : thread.root_id
      const threadCountText = (thread) => thread.replies === 0 ? t('thread.noReplies') : String(thread.replies) + ' ' + t('thread.replies')
      const renderThreadBar = (thread) => h('button', {
        key: 'thread:' + thread.root_id,
        type: 'button',
        className: 'dk-thread-bar',
        title: t('thread.open'),
        onClick: () => setSelectedThreadId(thread.root_id)
      },
      h('span', { className: 'dk-thread-bar-label' }, t('thread.label')),
      h('span', { className: 'dk-thread-bar-count' }, threadCountText(thread)),
      h('span', { className: 'dk-thread-bar-arrow', 'aria-hidden': 'true' }, '›'))
      const renderThreadsList = () => {
        const items = []
        for (const thread of threads) {
          if (thread.root !== null) {
            items.push(h(React.Fragment, { key: 'root:' + thread.root_id }, renderRow(thread.root), renderThreadBar(thread)))
            continue
          }
          for (const row of thread.rows) items.push(renderRow(row))
          items.push(renderThreadBar(thread))
        }
        return items
      }
      const activeThreadTitle = activeThread === null ? '' : threadTitle(activeThread)
      const chatItems = activeThread !== null ? activeThread.rows.map(renderRow) : viewMode === 'threads' ? renderThreadsList() : rows.map(renderRow)
      const bridgeDown = bridge === null || (typeof bridge === 'object' && bridge.ok === false)
      return h('div', { className: compact ? 'dk-conversation dk-compact' : 'dk-conversation' },
        h('div', { className: 'dk-shell' },
          h('div', { className: 'dk-statusbar' },
            h('span', { className: 'dk-dot dk-dot-' + status }),
            h('span', { className: 'dk-status-text' }, statusLabel(status, t)),
            h('span', { className: 'dk-spacer' }),
            compact ? h(ViewModeToggle, { mode: viewMode, onChange: changeViewMode, t }) : null,
            compact ? h(WorkerBadge, { workers, t }) : null),
          bridgeDown ? h('div', { className: 'dk-banner', role: 'status' }, t('banner.offline')) : null,
          h('div', { className: 'dk-body' },
            h('div', { className: 'dk-main' },
              !compact
                ? h('div', { className: 'dk-tabs', role: 'tablist' },
                  h('button', {
                    type: 'button',
                    role: 'tab',
                    'aria-selected': tab === 'chat',
                    className: 'dk-tab' + (tab === 'chat' ? ' dk-tab-active' : ''),
                    onClick: () => setTab('chat')
                  }, t('tabs.chat')),
                  h('button', {
                    type: 'button',
                    role: 'tab',
                    'aria-selected': tab === 'trajectory',
                    className: 'dk-tab' + (tab === 'trajectory' ? ' dk-tab-active' : ''),
                    onClick: () => setTab('trajectory')
                  }, t('tabs.trajectory')),
                  h('span', { className: 'dk-spacer' }),
                  tab === 'chat' ? h(ViewModeToggle, { mode: viewMode, onChange: changeViewMode, t }) : null)
                : null,
              activeThread !== null && (compact || tab === 'chat')
                ? h('div', { className: 'dk-thread-head' },
                  h('button', { type: 'button', className: 'dk-thread-back', onClick: () => setSelectedThreadId(null) }, '← ' + t('thread.back')),
                  h('div', { className: 'dk-thread-title' }, activeThreadTitle),
                  h('div', { className: 'dk-thread-sub' }, t('thread.label') + ' · ' + threadCountText(activeThread)))
                : null,
              !compact && tab === 'trajectory'
                ? h('div', { className: 'dk-list dk-list-trajectory' },
                  h(RunTrajectory, {
                    runs,
                    selectedEventId: selectedRun === null ? null : selectedRun.event_id,
                    onSelect: setSelectedRunId,
                    outByMessageId,
                    workers,
                    runsInfo,
                    t
                  }))
                : h('div', { className: 'dk-list', ref: listRef, onScroll },
                  rows.length === 0 ? h('div', { className: 'dk-empty' }, t('panel.empty')) : chatItems,
                  atBottom ? null : h('button', { className: 'dk-jump', type: 'button', onClick: jumpToLatest }, t('jump.latest'))),
              h('div', { className: 'dk-composer' },
                activeThread === null
                  ? null
                  : h('div', { className: 'dk-reply-context' },
                    h('span', { className: 'dk-reply-context-label' }, t('thread.replying')),
                    h('span', { className: 'dk-reply-context-text' }, activeThreadTitle)),
                h('textarea', {
                  className: 'dk-input',
                  value: draft,
                  rows: 2,
                  placeholder: activeThread === null ? t('composer.placeholder') : t('composer.placeholder.thread'),
                  'aria-label': activeThread === null ? t('composer.placeholder') : t('composer.placeholder.thread'),
                  onChange: (event) => setDraft(event.target.value),
                  onKeyDown
                }),
                h('div', { className: 'dk-composer-row' },
                  h('span', { className: 'dk-hint' }, t('composer.hint')),
                  h('button', { className: 'dk-send', type: 'button', disabled: sending || draft.trim() === '', onClick: submit }, sending ? t('composer.sending') : t('composer.send'))),
                error === null ? null : h('div', { className: 'dk-error', role: 'alert' }, error)),
              compact ? h(StatsFooter, { stats, t }) : null),
            !compact
              ? h(KianInspector, { runs, workers, stats, runsInfo, outByMessageId, t })
              : null)
        ))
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
  max-width: 1180px;
  margin: 0 auto;
}
.dk-compact { font-size: 14px; }
.dk-compact .dk-shell { max-width: none; }
.dk-body {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  gap: 0;
}
.dk-main {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}
.dk-tabs {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px 20px 6px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
}
.dk-tab {
  padding: 4px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dk-tab:hover { background: var(--dsw-alias-bg-layer-1, #f4f5f7); }
.dk-tab-active {
  color: var(--dsw-alias-label-primary, #0f1115);
  background: var(--dsw-alias-bg-layer-1, #f4f5f7);
  font-weight: 600;
}
.dk-tab:focus-visible, .dk-run-head:focus-visible, .dk-traj-item:focus-visible {
  outline: 2px solid var(--dsw-alias-border-selected, #4176e6);
  outline-offset: 1px;
}
.dk-viewmode {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, #f4f5f7);
}
.dk-viewmode-btn {
  padding: 2px 9px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  font: inherit;
  font-size: 11px;
  line-height: 18px;
  cursor: pointer;
}
.dk-viewmode-btn:hover { color: var(--dsw-alias-label-primary, #0f1115); }
.dk-viewmode-active {
  background: var(--dsw-alias-bg-base, #ffffff);
  color: var(--dsw-alias-label-primary, #0f1115);
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}
.dk-viewmode-btn:focus-visible, .dk-thread-back:focus-visible, .dk-thread-bar:focus-visible {
  outline: 2px solid var(--dsw-alias-border-selected, #4176e6);
  outline-offset: 1px;
}
.dk-thread-head {
  flex: none;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  padding: 8px 20px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
}
.dk-compact .dk-thread-head { padding: 6px 14px; }
.dk-thread-back {
  padding: 2px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dk-thread-back:hover { background: var(--dsw-alias-bg-layer-1, #f4f5f7); }
.dk-thread-title {
  flex: 1 1 140px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
}
.dk-thread-sub { font-size: 11px; color: var(--dsw-alias-label-tertiary, #81858c); white-space: nowrap; }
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
.dk-worker-activity { flex: none; font-weight: 500; }
.dk-worker-activity-busy { color: var(--dsw-alias-label-primary, #0f1115); }
.dk-worker-activity-idle { color: var(--dsw-alias-label-secondary, #61666b); }
.dk-worker-activity-unknown { color: color-mix(in oklab, var(--dsw-alias-state-error-primary, #c43333) 62%, var(--dsw-alias-label-primary, #0f1115)); }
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
.dk-row { display: flex; flex-direction: column; width: 100%; }
.dk-in { align-self: flex-end; align-items: flex-end; }
.dk-out { align-self: flex-start; align-items: flex-start; }
.dk-bubble {
  max-width: min(86%, 620px);
  border-radius: 14px;
  padding: 9px 13px;
  background: var(--dsw-alias-bg-layer-1, #f4f5f7);
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  word-break: break-word;
}
.dk-compact .dk-bubble { border-radius: 12px; padding: 8px 11px; max-width: 90%; }
.dk-in .dk-bubble {
  background: rgba(65, 118, 230, 0.18);
  border-color: rgba(65, 118, 230, 0.26);
  color: var(--dsw-alias-label-primary, #0f1115);
}
.dk-text { white-space: pre-wrap; word-break: break-word; }
.dk-meta { margin-top: 5px; font-size: 11px; color: var(--dsw-alias-label-tertiary, #81858c); }
.dk-thread-bar {
  align-self: flex-end;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: -6px;
  padding: 3px 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.10));
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.dk-thread-bar:hover { background: var(--dsw-alias-bg-layer-1, #f4f5f7); color: var(--dsw-alias-label-primary, #0f1115); }
.dk-thread-bar-arrow { opacity: 0.7; }
.dk-reply-context {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 0 2px;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}
.dk-reply-context-label { flex: none; font-weight: 600; }
.dk-reply-context-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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
.dk-tab-title { font-size: 13px; }

.dk-run-card {
  width: min(100%, 620px);
  margin-top: 6px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.10));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1, #f7f8fa);
  overflow: hidden;
}
.dk-compact .dk-run-card { width: 100%; }
.dk-run-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  width: 100%;
  padding: 6px 9px;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  font: inherit;
  font-size: 11px;
  text-align: left;
  cursor: pointer;
}
.dk-run-head:disabled { cursor: default; }
.dk-run-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: #9aa0a6; }
.dk-run-dot-done { background: var(--dsw-alias-state-success-primary, #22a06b); }
.dk-run-dot-replying, .dk-run-dot-returning, .dk-run-dot-running, .dk-run-dot-waiting, .dk-run-dot-routing, .dk-run-dot-accepted, .dk-run-dot-sent { background: var(--dsw-alias-state-warn-primary, #b7791f); }
.dk-run-dot-failed, .dk-run-dot-unknown { background: var(--dsw-alias-state-error-primary, #d94f4f); }
.dk-run-state { font-weight: 600; color: var(--dsw-alias-label-primary, #0f1115); }
.dk-run-elapsed { color: var(--dsw-alias-label-tertiary, #81858c); font-variant-numeric: tabular-nums; }
.dk-run-worker {
  padding: 0 5px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.10));
  font-size: 10px;
  white-space: nowrap;
}
.dk-run-worker-running { color: var(--dsw-alias-state-warn-label, #8a5a00); }
.dk-run-worker-waiting { color: var(--dsw-alias-state-warn-label, #8a5a00); }
.dk-run-worker-done { color: var(--dsw-alias-label-secondary, #61666b); }
.dk-run-worker-failed { color: var(--dsw-alias-state-error-primary, #c43333); }
.dk-run-spacer { flex: 1 1 auto; }
.dk-run-count { color: var(--dsw-alias-label-tertiary, #81858c); white-space: nowrap; }
.dk-run-arrow { color: var(--dsw-alias-label-tertiary, #81858c); font-size: 15px; line-height: 1; }
.dk-run-latest {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding: 0 9px 7px;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary, #61666b);
}
.dk-run-latest-label { color: var(--dsw-alias-label-tertiary, #81858c); }
.dk-run-latest-title { font-weight: 600; }
.dk-run-latest-detail { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-run-stale, .dk-run-waiting {
  padding: 0 9px 7px;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}
.dk-run-waiting { padding-top: 0; }
.dk-run-stale { color: var(--dsw-alias-state-warn-label, #8a5a00); }

.dk-inspector {
  flex: none;
  width: 280px;
  overflow-y: auto;
  padding: 14px 16px 16px;
  border-left: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
  font-size: 13px;
  line-height: 1.5;
  color: var(--dsw-alias-label-secondary, #61666b);
}
.dk-insp-title { font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary, #0f1115); margin-bottom: 10px; }
.dk-insp-sec { padding: 10px 0; border-top: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06)); }
.dk-insp-sec:first-of-type { border-top: 0; padding-top: 0; }
.dk-insp-head { font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--dsw-alias-label-tertiary, #81858c); margin-bottom: 6px; }
.dk-insp-empty { font-size: 13px; color: var(--dsw-alias-label-tertiary, #81858c); }
.dk-insp-line { color: var(--dsw-alias-label-primary, #0f1115); font-weight: 600; margin-bottom: 3px; }
.dk-insp-detail { font-size: 13px; color: var(--dsw-alias-label-secondary, #61666b); line-height: 1.5; word-break: break-word; }
.dk-insp-worker, .dk-insp-job { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; margin: 4px 0; }
.dk-insp-worker-id { color: var(--dsw-alias-label-primary, #0f1115); }
.dk-insp-worker-agents { font-size: 12px; color: var(--dsw-alias-label-tertiary, #81858c); }
.dk-insp-job-top { font-weight: 600; color: var(--dsw-alias-label-primary, #0f1115); }
.dk-insp-other { margin: 2px 0; }

.dk-list-trajectory { padding-top: 12px; }
.dk-trajectory { display: flex; gap: 14px; width: 100%; min-height: 0; flex: 1 1 auto; }
.dk-trajectory-empty { color: var(--dsw-alias-label-tertiary, #81858c); font-size: 13px; padding: 24px 0; }
.dk-traj-list { flex: none; width: 190px; overflow-y: auto; display: flex; flex-direction: column; gap: 3px; }
.dk-traj-item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 5px 6px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  font: inherit;
  font-size: 11px;
  text-align: left;
  cursor: pointer;
}
.dk-traj-item:hover { background: var(--dsw-alias-bg-layer-1, #f4f5f7); }
.dk-traj-item-selected { background: var(--dsw-alias-bg-layer-1, #f4f5f7); border-color: var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.10)); }
.dk-traj-item-main { display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto; }
.dk-traj-item-id { color: var(--dsw-alias-label-primary, #0f1115); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; }
.dk-traj-item-state { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-traj-item-time { color: var(--dsw-alias-label-tertiary, #81858c); white-space: nowrap; }
.dk-traj-item-spin { color: var(--dsw-alias-state-warn-label, #8a5a00); }
.dk-traj-detail { flex: 1 1 auto; min-width: 0; overflow-y: auto; }
.dk-traj-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding-bottom: 8px; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08)); }
.dk-traj-state { font-weight: 600; color: var(--dsw-alias-label-primary, #0f1115); font-size: 12px; }
.dk-traj-head-id { color: var(--dsw-alias-label-tertiary, #81858c); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; margin-right: 4px; }
.dk-traj-reply { padding: 6px 0; font-size: 10px; color: var(--dsw-alias-label-tertiary, #81858c); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; word-break: break-all; }
.dk-traj-empty { padding: 14px 0; color: var(--dsw-alias-label-tertiary, #81858c); font-size: 12px; }
.dk-step { padding: 7px 0; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.05)); font-size: 11px; }
.dk-step-top { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; }
.dk-step-time { color: var(--dsw-alias-label-tertiary, #81858c); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dk-step-layer { flex: none; padding: 0 5px; border-radius: 4px; background: var(--dsw-alias-bg-layer-1, #f4f5f7); color: var(--dsw-alias-label-secondary, #61666b); font-size: 9px; text-transform: uppercase; }
.dk-step-title { font-weight: 600; color: var(--dsw-alias-label-primary, #0f1115); }
.dk-step-mark { margin-left: auto; color: var(--dsw-alias-label-tertiary, #81858c); }
.dk-step-running .dk-step-mark { color: var(--dsw-alias-state-warn-primary, #b7791f); }
.dk-step-failed .dk-step-mark { color: var(--dsw-alias-state-error-primary, #d94f4f); }
.dk-step-detail { padding: 3px 0 0 0; color: var(--dsw-alias-label-secondary, #61666b); line-height: 1.45; word-break: break-word; }

@media (max-width: 1080px) {
  .dk-inspector { display: none; }
}
@media (max-width: 720px) {
  .dk-trajectory { flex-direction: column; }
  .dk-traj-list { width: 100%; max-height: 160px; }
}
`

    exports.name = 'dsh-kian'
    exports.inject = ['slots', 'sidebarRightTabs', 'locale', 'sidebarRight']
    exports.apply = apply
    exports.createRuntime = createRuntime
    exports.createSseParser = createSseParser
    exports.mergeRows = mergeRows
    exports.latestSeq = latestSeq
    exports.buildThreads = buildThreads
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
    exports.WorkerBadge = WorkerBadge
    exports.makeClientId = makeClientId
    exports.statusLabel = statusLabel
    exports.formatDuration = formatDuration
    exports.runStatusKey = runStatusKey
    exports.runDisplayState = runDisplayState
    exports.runIsActive = runIsActive
    exports.RunCard = RunCard
    exports.RunTrajectory = RunTrajectory
    exports.KianInspector = KianInspector
    exports.KianConversation = KianConversation
    exports.PANEL_ID = PANEL_ID
    exports.TAB_TYPE_ID = TAB_TYPE_ID
    exports.TAB_KIND = TAB_KIND

    return module.exports
  }
})

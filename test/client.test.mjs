import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const SOURCE = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

function makeReactStub() {
  return {
    createElement(type, props, ...children) {
      return { type, props: { ...(props ?? {}), children: children.length === 0 ? undefined : children } }
    },
    useState(initial) {
      return [typeof initial === 'function' ? initial() : initial, () => {}]
    },
    useEffect() {},
    useLayoutEffect() {},
    useRef(value) {
      return { current: value }
    },
    useCallback(fn) {
      return fn
    },
    useMemo(fn) {
      return fn()
    },
    Fragment: 'Fragment'
  }
}

function loadBundle() {
  let entry = null
  const appended = []
  const documentStub = {
    createElement() {
      return { dataset: {}, textContent: '', remove() {} }
    },
    head: {
      append(node) {
        appended.push(node)
      }
    }
  }
  const windowStub = {
    __ModuleLoader__: {
      load(value) {
        entry = value
      }
    }
  }
  class AbortControllerStub {
    constructor() {
      this.signal = {}
    }
    abort() {}
  }
  const run = new Function('window', 'document', 'fetch', 'AbortController', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', SOURCE)
  run(windowStub, documentStub, () => Promise.reject(new Error('fetch disabled in tests')), AbortControllerStub, setInterval, clearInterval, setTimeout, clearTimeout)
  assert.ok(entry !== null, 'window.__ModuleLoader__.load was not called')
  assert.equal(entry.id, '@flyer103/dsh-kian')
  const requireStub = (name) => {
    if (name === 'react') return makeReactStub()
    if (name === '@deepseek-ai/dsh-client-ui-primitives') return {}
    throw new Error('unexpected require: ' + name)
  }
  return { exports: entry.factory(requireStub), appended }
}

const bundle = loadBundle()
const kian = bundle.exports

function makeClientContext() {
  const effects = []
  const injected = []
  const registrations = []
  const tabTypes = []
  const closeHandlers = []
  const context = {
    effect(fn, label) {
      effects.push(label)
      fn()
      return () => {}
    },
    locale: {
      bind() {
        return (key) => key
      },
      register() {
        return () => {}
      }
    },
    slots: {
      inject(name, callback) {
        injected.push(name)
        callback()
        return () => {}
      },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      }
    },
    sidebarRightTabs: {
      register(options) {
        tabTypes.push(options)
        return () => {}
      }
    },
    sidebarRight: {
      registerCloseHandler(kind, handler) {
        closeHandlers.push({ kind, handler })
        return () => {}
      }
    }
  }
  return { context, effects, injected, registrations, tabTypes, closeHandlers }
}
test('the bundle registers the package id and exposes its helpers', () => {
  assert.equal(kian.name, 'dsh-kian')
  assert.deepEqual(kian.inject, ['slots', 'sidebarRightTabs', 'locale', 'sidebarRight'])
  assert.equal(typeof kian.apply, 'function')
  assert.equal(kian.PANEL_ID, 'kian')
  assert.equal(kian.TAB_KIND, 'kian')
  for (const helper of ['summarizeWorkers', 'workerBadgeText', 'workerBadgeTone', 'formatWorkerAge']) assert.equal(typeof kian[helper], 'function')
})

test('mergeRows dedupes by seq and keeps seq order', () => {
  const merged = kian.mergeRows([{ seq: 3, text: 'c' }, { seq: 1, text: 'a' }], [{ seq: 2, text: 'b' }, { seq: 3, text: 'c2' }])
  assert.deepEqual(merged.map((row) => row.seq), [1, 2, 3])
  assert.equal(merged[2].text, 'c2')
  assert.deepEqual(kian.mergeRows(undefined, []), [])
})

test('buildThreads groups each inbound event as a root with its attributed replies', () => {
  const rows = [
    { seq: 1, direction: 'in', event_id: 'root-a', text: 'first' },
    { seq: 2, direction: 'in', event_id: 'root-b', text: 'second' },
    { seq: 3, direction: 'out', message_id: 'dsh/a-out', text: 'answer a' },
    { seq: 4, direction: 'in', event_id: 'reply-a', text: 'follow up' },
    { seq: 5, direction: 'out', message_id: 'dsh/a-late', text: 'answer follow up' },
    { seq: 6, direction: 'in', event_id: 'root-c', text: 'third' },
    { seq: 7, direction: 'out', message_id: 'dsh/unmapped', text: 'no mapping' }
  ]
  const threadInfo = {
    thread_of_event: { 'reply-a': 'root-a' },
    message_threads: { 'dsh/a-out': 'root-a', 'dsh/a-late': 'root-a' }
  }
  const threads = kian.buildThreads(rows, threadInfo)
  assert.deepEqual(threads.map((thread) => thread.root_id), ['root-a', 'root-b', 'root-c'])
  assert.deepEqual(threads.map((thread) => thread.root.seq), [1, 2, 6])
  assert.deepEqual(threads.map((thread) => thread.replies), [3, 0, 1])
  assert.deepEqual(threads[0].rows.map((row) => row.seq), [1, 3, 4, 5])
  assert.deepEqual(threads[2].rows.map((row) => row.seq), [6, 7])
  assert.deepEqual(kian.buildThreads(undefined, null), [])
})

test('buildThreads keeps roots that fell out of the history window and attaches early outbound rows', () => {
  const orphan = kian.buildThreads([
    { seq: 10, direction: 'in', event_id: 'reply-orphan', text: 'reply whose root is older than the window' },
    { seq: 11, direction: 'out', message_id: 'dsh/orphan-answer', text: 'answer' }
  ], {
    thread_of_event: { 'reply-orphan': 'missing-root' },
    message_threads: { 'dsh/orphan-answer': 'missing-root' }
  })
  assert.equal(orphan.length, 1)
  assert.equal(orphan[0].root_id, 'missing-root')
  assert.equal(orphan[0].root, null)
  assert.deepEqual(orphan[0].rows.map((row) => row.seq), [10, 11])
  assert.equal(orphan[0].replies, 2)

  const early = kian.buildThreads([
    { seq: 1, direction: 'out', message_id: 'dsh/early', text: 'before any inbound row' },
    { seq: 2, direction: 'in', event_id: 'root', text: 'root' }
  ], { thread_of_event: {}, message_threads: {} })
  assert.equal(early.length, 1)
  assert.equal(early[0].root_id, 'root')
  assert.deepEqual(early[0].rows.map((row) => row.seq), [1, 2])
  assert.equal(early[0].replies, 1)
})

test('buildThreads puts an unmatched out row in the thread of the most recent inbound row', () => {
  const threads = kian.buildThreads([
    { seq: 1, direction: 'in', event_id: 'root-a', text: 'a' },
    { seq: 2, direction: 'in', event_id: 'root-b', text: 'b' },
    { seq: 3, direction: 'in', event_id: 'reply-a', text: 'follow up a' },
    { seq: 4, direction: 'out', message_id: 'dsh/unknown', text: 'answer' }
  ], { thread_of_event: { 'reply-a': 'root-a' }, message_threads: {} })
  assert.deepEqual(threads.map((thread) => thread.root_id), ['root-a', 'root-b'])
  assert.deepEqual(threads[0].rows.map((row) => row.seq), [1, 3, 4])
  assert.deepEqual(threads[1].rows.map((row) => row.seq), [2])
})

test('createSseParser splits frames across chunk boundaries', () => {
  const parser = kian.createSseParser()
  assert.deepEqual(parser.push('id: 3'), [])
  const frames = parser.push(String.fromCharCode(10) + 'data: {one}' + String.fromCharCode(10, 10) + 'event: gap' + String.fromCharCode(10) + 'data: {two}' + String.fromCharCode(10, 10))
  assert.deepEqual(frames, [{ id: '3', event: null, data: '{one}' }, { id: null, event: 'gap', data: '{two}' }])
  assert.deepEqual(parser.push(': ping' + String.fromCharCode(10, 10)), [])
})

test('editorKeyAction keeps IME and Shift+Enter out of the submit path', () => {
  assert.equal(kian.editorKeyAction({ key: 'Enter' }), 'submit')
  assert.equal(kian.editorKeyAction({ key: 'Enter', shiftKey: true }), 'newline')
  assert.equal(kian.editorKeyAction({ key: 'Enter', nativeEvent: { isComposing: true } }), 'ignore')
  assert.equal(kian.editorKeyAction({ key: 'Enter', keyCode: 229 }), 'ignore')
  assert.equal(kian.editorKeyAction({ key: 'a' }), 'ignore')
  assert.equal(kian.editorKeyAction(null), 'ignore')
})

test('apiPath builds the query string', () => {
  assert.equal(kian.apiPath('/dsh-kian/api/history', { since_seq: 0, limit: 200 }), '/dsh-kian/api/history?since_seq=0&limit=200')
  assert.equal(kian.apiPath('/dsh-kian/api/health'), '/dsh-kian/api/health')
  assert.equal(kian.apiPath('/x', { skip: undefined }), '/x')
})

test('formatTime and makeClientId stay defensive', () => {
  assert.equal(kian.formatTime(undefined), '')
  assert.equal(typeof kian.formatTime(0), 'string')
  const first = kian.makeClientId()
  const second = kian.makeClientId()
  assert.equal(typeof first, 'string')
  assert.ok(first.length > 0)
  assert.notEqual(first, second)
})

test('apply mounts one conversation as both a main panel and a right-sidebar tab', () => {
  const built = makeClientContext()
  kian.apply(built.context)
  assert.deepEqual(built.injected, ['main', 'sidebar.panellist', 'sidebar.right.pane.tab', 'sidebar.right.pane.tab.title'])
  assert.deepEqual(built.effects, [
    'dsh-kian: copy',
    'dsh-kian: panel stylesheet',
    'dsh-kian: panel runtime',
    'dsh-kian: main panel',
    'dsh-kian: sidebar entry',
    'dsh-kian: sidebar tab type',
    'dsh-kian: sidebar tab body',
    'dsh-kian: sidebar tab title',
    'dsh-kian: sidebar tab close'
  ])
  assert.equal(bundle.appended.length, 1)
  const main = built.registrations.find((entry) => entry.options.name === 'main')
  assert.ok(main)
  assert.equal(main.options.key, 'kian')
  const pane = built.registrations.find((entry) => entry.options.name === 'sidebar.panellist')
  assert.equal(pane.options.id, 'kian')
  assert.equal(pane.options.order, 1)
  assert.equal(built.tabTypes.length, 1)
  assert.equal(built.tabTypes[0].id, '@flyer103/dsh-kian')
  assert.equal(built.tabTypes[0].kind, 'kian')
  assert.equal(built.tabTypes[0].keepMounted, true)
  assert.equal(built.closeHandlers[0].kind, 'kian')
})

test('summarizeWorkers is unknown until a live board arrives', () => {
  for (const value of [null, undefined, {}, { workers: null }, { rows: [] }]) {
    const summary = kian.summarizeWorkers(value)
    assert.equal(summary.known, false)
    assert.equal(summary.online, null)
    assert.equal(summary.draining, null)
    assert.equal(summary.busy, null)
    assert.equal(summary.total, null)
    assert.deepEqual(summary.rows, [])
  }
})

test('summarizeWorkers counts states and derives age from now_ms', () => {
  const summary = kian.summarizeWorkers({
    view: 'live',
    now_ms: 100000,
    offline_after_ms: 90000,
    workers: [
      { id: 'mac-mini', state: 'online', last_seen_ms: 95000, declaration_stale: false },
      { id: 'vps', state: 'draining', last_seen_ms: 40000, declaration_stale: true },
      { id: 'old', state: 'offline', last_seen_ms: 500 },
      { id: 'weird', state: 'paused' }
    ]
  })
  assert.equal(summary.known, true)
  assert.equal(summary.total, 4)
  assert.equal(summary.online, 1)
  assert.equal(summary.draining, 1)
  assert.equal(summary.offline, 1)
  assert.deepEqual(summary.rows.map((row) => [row.id, row.state, row.age_ms, row.declaration_stale]), [
    ['mac-mini', 'online', 5000, false],
    ['vps', 'draining', 60000, true],
    ['old', 'offline', 99500, false],
    ['weird', 'unknown', null, false]
  ])
})

test('summarizeWorkers keeps valid activity values, counts busy rows and drops missing or invalid ones', () => {
  const summary = kian.summarizeWorkers({
    now_ms: 1000,
    workers: [
      { id: 'a', state: 'online', activity: 'busy' },
      { id: 'b', state: 'online', activity: 'idle' },
      { id: 'c', state: 'offline', activity: 'busy' },
      { id: 'd', state: 'draining', activity: 'unknown' },
      { id: 'e', state: 'online' },
      { id: 'f', state: 'online', activity: 'BUSY' },
      { id: 'g', state: 'online', activity: null },
      { id: 'h', state: 'offline', activity: 'busy', capabilities: ['pool.ephemeral'] }
    ]
  })
  assert.equal(summary.known, true)
  assert.equal(summary.total, 7)
  assert.equal(summary.busy, 2)
  assert.deepEqual(summary.rows.map((row) => [row.id, row.state, row.activity]), [
    ['a', 'online', 'busy'],
    ['b', 'online', 'idle'],
    ['c', 'offline', 'busy'],
    ['d', 'draining', 'unknown'],
    ['e', 'online', null],
    ['f', 'online', null],
    ['g', 'online', null]
  ])
  const missing = kian.summarizeWorkers({ now_ms: 1, workers: [{ id: 'only', state: 'online' }] })
  assert.equal(missing.rows[0].activity, null)
  assert.equal(missing.busy, 0)
  const explicitUnknown = kian.summarizeWorkers({ now_ms: 1, workers: [{ id: 'only', state: 'online', activity: 'unknown' }] })
  assert.equal(explicitUnknown.rows[0].activity, 'unknown')
  assert.equal(explicitUnknown.busy, 0)
})

test('workerBadgeText reads unknown or no-workers instead of counts', () => {
  const t = (key) => ({ 'workers.unknown': 'unknown', 'workers.none': 'none', 'workers.onlineWord': 'online', 'workers.drainingWord': 'draining', 'workers.busyWord': 'busy' })[key] ?? key
  assert.equal(kian.workerBadgeText(kian.summarizeWorkers(null), t), 'unknown')
  assert.equal(kian.workerBadgeText(kian.summarizeWorkers({ now_ms: 1, workers: [] }), t), 'none')
  const one = kian.summarizeWorkers({ now_ms: 1, workers: [{ id: 'a', state: 'online' }] })
  assert.equal(kian.workerBadgeText(one, t), '1 online')
  const mixed = kian.summarizeWorkers({ now_ms: 1, workers: [{ id: 'a', state: 'online' }, { id: 'b', state: 'draining' }] })
  assert.equal(kian.workerBadgeText(mixed, t), '1 online · 1 draining')
  const drainingOnly = kian.summarizeWorkers({ now_ms: 1, workers: [{ id: 'b', state: 'draining' }] })
  assert.equal(kian.workerBadgeText(drainingOnly, t), '1 draining')
  const idle = kian.summarizeWorkers({ now_ms: 1, workers: [{ id: 'a', state: 'online', activity: 'idle' }, { id: 'b', state: 'online', activity: 'idle' }] })
  assert.equal(kian.workerBadgeText(idle, t), '2 online')
  const busy = kian.summarizeWorkers({ now_ms: 1, workers: [{ id: 'a', state: 'online', activity: 'busy' }, { id: 'b', state: 'online', activity: 'idle' }] })
  assert.equal(kian.workerBadgeText(busy, t), '2 online · 1 busy')
  const changed = kian.summarizeWorkers({ now_ms: 1, workers: [{ id: 'a', state: 'online', activity: 'busy' }, { id: 'b', state: 'draining', activity: 'idle' }] })
  assert.equal(kian.workerBadgeText(changed, t), '1 online · 1 draining · 1 busy')
  const offlineBusy = kian.summarizeWorkers({ now_ms: 1, workers: [{ id: 'a', state: 'offline', activity: 'busy' }] })
  assert.equal(kian.workerBadgeText(offlineBusy, t), '0 online · 1 busy')
  const unknownActivity = kian.summarizeWorkers({ now_ms: 1, workers: [{ id: 'a', state: 'online', activity: 'unknown' }] })
  assert.equal(kian.workerBadgeText(unknownActivity, t), '1 online')
})

test('offline ephemeral pool workers are hidden while manual workers keep their state', () => {
  const summary = kian.summarizeWorkers({
    now_ms: 100000,
    workers: [
      { id: 'mac-mini', state: 'offline', last_seen_ms: 40000 },
      { id: 'vultr-container-1', state: 'offline', last_seen_ms: 40000, capabilities: ['container', 'pool.ephemeral'] },
      { id: 'vultr-container-2', state: 'online', last_seen_ms: 99000, capabilities: ['container', 'pool.ephemeral'] },
      { id: 'manual-ephemeral-looking', state: 'offline', last_seen_ms: 40000, capabilities: [] }
    ]
  })
  assert.equal(summary.total, 3)
  assert.equal(summary.online, 1)
  assert.equal(summary.offline, 2)
  assert.deepEqual(summary.rows.map((row) => row.id), ['mac-mini', 'vultr-container-2', 'manual-ephemeral-looking'])
})

test('workerBadgeTone colours success, warning, idle and error honestly', () => {
  const summarize = (workers) => kian.summarizeWorkers({ now_ms: 1, workers })
  assert.equal(kian.workerBadgeTone(kian.summarizeWorkers(null)), 'unknown')
  assert.equal(kian.workerBadgeTone(kian.summarizeWorkers(undefined)), 'unknown')
  assert.equal(kian.workerBadgeTone(summarize([])), 'none')
  assert.equal(kian.workerBadgeTone(summarize([{ id: 'a', state: 'online' }, { id: 'b', state: 'online' }])), 'online')
  assert.equal(kian.workerBadgeTone(summarize([{ id: 'a', state: 'online' }, { id: 'b', state: 'offline' }])), 'partial')
  assert.equal(kian.workerBadgeTone(summarize([{ id: 'a', state: 'offline' }, { id: 'b', state: 'offline' }])), 'offline')
  assert.equal(kian.workerBadgeTone(summarize([{ id: 'a', state: 'online' }, { id: 'b', state: 'draining' }])), 'attention')
  assert.equal(kian.workerBadgeTone(summarize([{ id: 'b', state: 'draining' }])), 'attention')
  assert.equal(kian.workerBadgeTone(summarize([{ id: 'c', state: 'paused' }])), 'offline')
  assert.equal(kian.workerBadgeTone(summarize([{ id: 'a', state: 'online', activity: 'busy' }, { id: 'b', state: 'online', activity: 'idle' }])), 'online')
  assert.equal(kian.workerBadgeTone(summarize([{ id: 'a', state: 'online', activity: 'busy' }, { id: 'b', state: 'offline', activity: 'idle' }])), 'partial')
  assert.equal(kian.workerBadgeTone(summarize([{ id: 'a', state: 'offline', activity: 'busy' }])), 'offline')
  assert.equal(kian.workerBadgeTone(summarize([{ id: 'a', state: 'draining', activity: 'busy' }])), 'attention')
})

test('worker rows render activity only when the board reports it', () => {
  const t = (key) => ({
    'workers.onlineWord': 'online',
    'workers.busyWord': 'busy',
    'workers.state.online': 'online',
    'workers.state.offline': 'offline',
    'workers.activity.busy': 'busy',
    'workers.activity.unknown': 'unknown'
  })[key] ?? key
  const collect = (node, predicate, found = []) => {
    if (Array.isArray(node)) {
      for (const item of node) collect(item, predicate, found)
      return found
    }
    if (node === null || typeof node !== 'object') return found
    if (typeof node.type === 'function') {
      collect(node.type(node.props), predicate, found)
      return found
    }
    if (predicate(node)) found.push(node)
    if (node.props !== undefined && node.props !== null) collect(node.props.children, predicate, found)
    return found
  }
  const isClass = (name) => (node) => typeof node.props?.className === 'string' && node.props.className.split(' ').includes(name)
  const workers = {
    now_ms: 1,
    workers: [
      { id: 'mac-mini', state: 'offline', activity: 'busy' },
      { id: 'vps', state: 'online', activity: 'unknown' },
      { id: 'old', state: 'online' }
    ]
  }
  const inspector = kian.KianInspector({ runs: [], workers, stats: null, runsInfo: { available: true }, outByMessageId: new Map(), t })
  const activities = collect(inspector, (node) => typeof node.props?.className === 'string' && node.props.className.startsWith('dk-worker-activity'))
  assert.deepEqual(activities.map((node) => [node.props.className, [].concat(node.props.children).join('')]), [
    ['dk-worker-activity dk-worker-activity-busy', '· busy'],
    ['dk-worker-activity dk-worker-activity-unknown', '· unknown']
  ])
  const badge = kian.WorkerBadge({ workers, t })
  assert.equal([].concat(collect(badge, isClass('dk-workers-label'))[0].props.children).join(''), '2 online · 1 busy')
  const idleWorkers = { now_ms: 1, workers: [{ id: 'mac-mini', state: 'online', activity: 'idle' }] }
  assert.equal([].concat(collect(kian.WorkerBadge({ workers: idleWorkers, t }), isClass('dk-workers-label'))[0].props.children).join(''), '1 online')
})

test('formatWorkerAge renders compact ages', () => {
  assert.equal(kian.formatWorkerAge(null), '')
  assert.equal(kian.formatWorkerAge(undefined), '')
  assert.equal(kian.formatWorkerAge(-1), '')
  assert.equal(kian.formatWorkerAge(900), '0s')
  assert.equal(kian.formatWorkerAge(42000), '42s')
  assert.equal(kian.formatWorkerAge(300000), '5m')
  assert.equal(kian.formatWorkerAge(7200000), '2h')
  assert.equal(kian.formatWorkerAge(172800000), '2d')
})

test('formatCompactNumber keeps DSH-style compact magnitudes', () => {
  assert.equal(kian.formatCompactNumber(0), '0')
  assert.equal(kian.formatCompactNumber(999), '999')
  assert.equal(kian.formatCompactNumber(1500), '1.5K')
  assert.equal(kian.formatCompactNumber(89600000), '89.6M')
  assert.equal(kian.formatCompactNumber(1200000000), '1.2B')
})

test('summarizeStats hides an unavailable or empty snapshot', () => {
  for (const value of [null, undefined, {}, { ok: true, available: false }, { ok: false, available: true, turns: 3 }]) {
    assert.equal(kian.summarizeStats(value), null)
  }
  const summary = kian.summarizeStats({
    ok: true,
    available: true,
    turns: 2,
    steps: 5,
    tokens: { input: 2000, output: 400, cache_hit: 1500, cache_miss: 500, reasoning: 100, total: 2400 },
    cache_hit_rate: 0.75,
    tokens_per_second: 123.4
  })
  assert.equal(summary.turns, 2)
  assert.equal(summary.steps, 5)
  assert.equal(summary.total, 2400)
  assert.equal(summary.cache_hit_rate, 0.75)
  assert.equal(summary.tokens_per_second, 123.4)
})

test('statsSegments matches the DSH footer grouping', () => {
  const t = (key) => ({ 'stats.turns': 'turns', 'stats.steps': 'steps', 'stats.rate': 'tok/s', 'stats.tokens': 'tok', 'stats.cache': 'cache hit' })[key] ?? key
  const summary = kian.summarizeStats({
    ok: true,
    available: true,
    turns: 20,
    steps: 705,
    tokens: { input: 67500, output: 47200, cache_hit: 11000000, cache_miss: 70000, total: 89600000 },
    cache_hit_rate: 0.994,
    tokens_per_second: 253.4
  })
  assert.deepEqual(kian.statsSegments(summary, t), ['20 turns · 705 steps · 253 tok/s', '89.6M tok · 99% cache hit'])
  assert.deepEqual(kian.statsSegments(null, t), [])
})

test('run helpers describe progress, elapsed time and reply matching', () => {
  assert.equal(kian.formatDuration(45_000), '45s')
  assert.equal(kian.formatDuration(65_000), '1m05s')
  assert.equal(kian.formatDuration(3_660_000), '1h01m')
  assert.equal(kian.runStatusKey('running'), 'run.running')
  assert.equal(kian.runStatusKey('waiting'), 'run.waiting')
  assert.equal(kian.runStatusKey('done'), 'run.done')
  assert.equal(kian.runDisplayState({ state: 'running' }, undefined, { available: true }), 'running')
  assert.equal(kian.runDisplayState({ state: 'replied', reply: { message_id: 'dsh/a' } }, undefined, { available: true }), 'replying')
  assert.equal(kian.runDisplayState({ state: 'replied', reply: { message_id: 'dsh/a' } }, { seq: 9 }, { available: true }), 'done')
  assert.equal(kian.runDisplayState({ state: 'running', reply: { message_id: 'dsh/ack' } }, { seq: 9 }, { available: true }), 'running')
  assert.equal(kian.runDisplayState(undefined, undefined, { available: false }), 'unknown')
  assert.equal(kian.runIsActive('running'), true)
  assert.equal(kian.runIsActive('done'), false)
  assert.equal(kian.runIsActive('unknown'), false)
})

test('run card, trajectory and inspector render with a sample run', () => {
  const t = (key) => key
  const run = {
    event_id: 'evt-12345678',
    state: 'running',
    admitted_at_ms: 1000,
    updated_at_ms: 3000,
    elapsed_ms: 2500,
    workers: [{ worker_id: 'worker-session-1', exec_worker: 'vultr-builder', state: 'running' }],
    latest_step: { title: 'agent_status', detail: 'tool: rg foo', status: 'running' },
    agent_jobs: [{ job_id: 'job-1', agent: 'pi', status: 'inflight', phase: 'tool', text: 'rg foo', started_at_ms: 2000, updated_at_ms: 3000 }],
    steps: [
      { id: 's1', layer: 'router', kind: 'spawn', title: 'spawn_worker', detail: 'worker=vultr-builder', status: 'done', started_at_ms: 1100, ended_at_ms: 1200 },
      { id: 's2', layer: 'worker', kind: 'agent', title: 'agent_status', detail: 'tool: rg foo', status: 'running', started_at_ms: 2000, ended_at_ms: null }
    ],
    reply: null
  }
  const outRow = { seq: 9, message_id: 'dsh/abc', direction: 'out' }
  const card = kian.RunCard({ run, outRow: null, runsInfo: { available: true }, workers: null, t, onOpen() {} })
  assert.equal(card.type, 'div')
  const trajectory = kian.RunTrajectory({
    runs: [run],
    selectedEventId: run.event_id,
    onSelect() {},
    outByMessageId: new Map(),
    workers: null,
    runsInfo: { available: true },
    t
  })
  assert.equal(trajectory.type, 'div')
  const inspector = kian.KianInspector({
    runs: [run],
    workers: null,
    stats: null,
    runsInfo: { available: true, other_channels: [{ channel: 'feishu', count: 1 }] },
    outByMessageId: new Map(),
    t
  })
  assert.equal(inspector.type, 'aside')
  const replied = { ...run, state: 'replied', reply: { message_id: 'dsh/abc', replied_at_ms: 4000 } }
  const doneCard = kian.RunCard({ run: replied, outRow, runsInfo: { available: true }, workers: null, t, onOpen() {} })
  assert.equal(doneCard.type, 'div')
})

test('the conversation offers Threads and Expand in both mounts', () => {
  const t = (key) => key
  const collect = (node, predicate, found = []) => {
    if (Array.isArray(node)) {
      for (const item of node) collect(item, predicate, found)
      return found
    }
    if (node === null || typeof node !== 'object') return found
    if (typeof node.type === 'function') {
      collect(node.type(node.props), predicate, found)
      return found
    }
    if (predicate(node)) found.push(node)
    if (node.props !== undefined && node.props !== null) collect(node.props.children, predicate, found)
    return found
  }
  const isClass = (name) => (node) => typeof node.props?.className === 'string' && node.props.className.split(' ').includes(name)
  for (const compact of [false, true]) {
    const tree = kian.KianConversation({ runtime: null, t, compact })
    const toggles = collect(tree, isClass('dk-viewmode'))
    assert.equal(toggles.length, 1)
    const buttons = collect(toggles[0], isClass('dk-viewmode-btn'))
    assert.deepEqual(buttons.map((button) => [].concat(button.props.children).join('')), ['view.threads', 'view.expand'])
    assert.equal(buttons[0].props['aria-pressed'], false)
    assert.equal(buttons[1].props['aria-pressed'], true)
  }
})

test('the redesigned conversation renders a header, navigation, unified composer and welcome empty state', () => {
  const t = (key) => key
  const collect = (node, predicate, found = []) => {
    if (Array.isArray(node)) {
      for (const item of node) collect(item, predicate, found)
      return found
    }
    if (node === null || typeof node !== 'object') return found
    if (typeof node.type === 'function') {
      collect(node.type(node.props), predicate, found)
      return found
    }
    if (predicate(node)) found.push(node)
    if (node.props !== undefined && node.props !== null) collect(node.props.children, predicate, found)
    return found
  }
  const isClass = (name) => (node) => typeof node.props?.className === 'string' && node.props.className.split(' ').includes(name)
  const textOf = (node) => {
    if (node === null || node === undefined) return ''
    if (typeof node === 'string') return node
    if (Array.isArray(node)) return node.map(textOf).join('')
    if (typeof node === 'object' && node.props !== undefined && node.props !== null) return textOf(node.props.children)
    return ''
  }
  const main = kian.KianConversation({ runtime: null, t, compact: false })
  assert.equal(collect(main, isClass('dk-header')).length, 1)
  assert.deepEqual(collect(main, isClass('dk-tab')).map(textOf), ['tabs.chat', 'tabs.trajectory', 'tabs.activity'])
  assert.equal(collect(main, isClass('dk-tab-activity')).length, 1)
  assert.equal(collect(main, isClass('dk-activity-toggle')).length, 1)
  assert.equal(collect(main, isClass('dk-workers')).length, 1)
  assert.equal(collect(main, isClass('dk-composer-box')).length, 1)
  assert.equal(textOf(collect(main, isClass('dk-empty-title'))[0]), 'panel.emptyTitle')
  assert.equal(textOf(collect(main, isClass('dk-empty-hint'))[0]), 'panel.emptyHint')

  const compact = kian.KianConversation({ runtime: null, t, compact: true })
  assert.equal(collect(compact, isClass('dk-header')).length, 1)
  assert.equal(collect(compact, isClass('dk-tabs')).length, 0)
  assert.equal(collect(compact, isClass('dk-activity-toggle')).length, 1)
  assert.equal(collect(compact, isClass('dk-composer-box')).length, 1)
})

test('the inspector hides empty secondary sections and collapses other channels', () => {
  const t = (key) => key
  const collect = (node, predicate, found = []) => {
    if (Array.isArray(node)) {
      for (const item of node) collect(item, predicate, found)
      return found
    }
    if (node === null || typeof node !== 'object') return found
    if (typeof node.type === 'function') {
      collect(node.type(node.props), predicate, found)
      return found
    }
    if (predicate(node)) found.push(node)
    if (node.props !== undefined && node.props !== null) collect(node.props.children, predicate, found)
    return found
  }
  const isClass = (name) => (node) => typeof node.props?.className === 'string' && node.props.className.split(' ').includes(name)
  const workers = { now_ms: 1, workers: [{ id: 'mac-mini', state: 'online', activity: 'idle' }] }
  const empty = kian.KianInspector({ runs: [], workers, stats: null, runsInfo: { available: true, other_channels: [] }, outByMessageId: new Map(), t })
  assert.equal(collect(empty, isClass('dk-insp-sec')).length, 2)
  assert.equal(collect(empty, isClass('dk-disclosure')).length, 0)

  const full = kian.KianInspector({
    runs: [{ event_id: 'e1', state: 'running', elapsed_ms: 1, workers: [], steps: [], agent_jobs: [{ job_id: 'j1', agent: 'pi', status: 'inflight', text: 'work' }], reply: null }],
    workers,
    stats: { ok: true, available: true, turns: 1, steps: 1, tokens: { input: 10, output: 5, cache_hit: 0, cache_miss: 0, reasoning: 0, total: 15 } },
    runsInfo: { available: true, other_channels: [{ channel: 'feishu', count: 2 }] },
    outByMessageId: new Map(),
    t
  })
  assert.equal(collect(full, isClass('dk-insp-sec')).length, 4)
  assert.equal(collect(full, isClass('dk-disclosure')).length, 1)
})

test('the run card keeps completed runs quiet and the hidden inspector class is opt-in', () => {
  const t = (key) => key
  const replied = {
    event_id: 'evt-1',
    state: 'replied',
    admitted_at_ms: 1000,
    elapsed_ms: 2000,
    workers: [{ worker_id: 'w1', exec_worker: 'mac-mini', state: 'done' }],
    latest_step: { title: 'agent_status', detail: 'done', status: 'done' },
    steps: [{ id: 's1', layer: 'router', kind: 'spawn', title: 'spawn_worker', status: 'done', started_at_ms: 1, ended_at_ms: 2 }],
    agent_jobs: [],
    reply: { message_id: 'dsh/abc', replied_at_ms: 3000 }
  }
  const card = kian.RunCard({ run: replied, outRow: { seq: 1 }, runsInfo: { available: true }, workers: null, t, onOpen() {} })
  assert.match(card.props.className, /dk-run-card-done/)
  const inspector = kian.KianInspector({ runs: [], workers: null, stats: null, runsInfo: { available: true }, outByMessageId: new Map(), hidden: true, t })
  assert.equal(inspector.props.className, 'dk-inspector dk-inspector-hidden')
})

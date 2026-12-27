/**
 * dsh-kian — Host half.
 *
 * The Kian panel's transport floor: eight exact webServer routes for the client
 * bundle. Four proxy the local kian bridge (kian-runtime design/CHANNEL-DSH.md
 * §3.2 and §4); `workers`, `stats`, `runs` and `threads` read the kian deployment's
 * read-only surfaces (the live worker board, router usage and session events)
 * and local panel state, and carry no bridge token. The bearer token never leaves
 * this module: the browser only
 * ever talks to /dsh-kian/api/*.
 */
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { RunProjection } from './runs.js'

export const name = 'dsh-kian'
export const inject = ['webServer']

export const ROUTE_PREFIX = '/dsh-kian/api/'
export const ROUTES = {
  health: ROUTE_PREFIX + 'health',
  history: ROUTE_PREFIX + 'history',
  stream: ROUTE_PREFIX + 'stream',
  send: ROUTE_PREFIX + 'send',
  workers: ROUTE_PREFIX + 'workers',
  stats: ROUTE_PREFIX + 'stats',
  runs: ROUTE_PREFIX + 'runs',
  threads: ROUTE_PREFIX + 'threads'
}
export const DEFAULT_CONFIG_PATH = '~/.config/kian/dsh-kian.json'
const BRIDGE_PROTOCOL = 1
const MAX_BODY_BYTES = 64 * 1024
const MAX_TEXT_BYTES = 64 * 1024
const DEFAULT_LIMIT = 200
const MAX_LIMIT = 500
const MAX_WAIT_MS = 25000
const SSE_HEARTBEAT_MS = 15000
const BRIDGE_TIMEOUT_MS = 5000
const STREAM_RETRY_MS = 1000
const STREAM_IDLE_MS = 250
const FORBIDDEN_LOG_INTERVAL_MS = 60000
const MAX_THREAD_ROOTS = 2000
export const DEFAULT_KIAN_URL = 'http://127.0.0.1:7433'
const WORKERS_TIMEOUT_MS = 5000
const STATS_POLL_MS = 15000
const STATS_RETRY_MS = 2000
const STATS_ROTATION_WAIT_MS = 5000
const STATS_METRICS_TIMEOUT_MS = 5000
const SSE_HEADERS = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-cache, no-transform',
  connection: 'keep-alive',
  'x-accel-buffering': 'no'
}

export function errorMessage(error) {
  const text = error instanceof Error ? error.message : String(error)
  return text.length > 500 ? text.slice(0, 500) : text
}

export function expandHomePath(value, home = homedir()) {
  if (typeof value !== 'string') return ''
  if (value === '~') return home
  if (value.startsWith('~/')) return join(home, value.slice(2))
  return value
}

function isLoopbackHost(hostname) {
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1' || hostname === '[::1]'
}

function parseLoopbackHttpUrl(raw, field) {
  if (typeof raw !== 'string' || raw.trim() === '') throw new Error(field + ' must be a non-empty string')
  const url = new URL(raw)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(field + ' must use http or https')
  if (!isLoopbackHost(url.hostname)) throw new Error(field + ' must point at the loopback interface')
  return url
}

export function parseBridgeUrl(raw) {
  return parseLoopbackHttpUrl(raw, 'bridge_url')
}

export function parseKianUrl(raw) {
  if (raw === undefined) return new URL(DEFAULT_KIAN_URL)
  return parseLoopbackHttpUrl(raw, 'kian_url')
}

export function parseConfigText(text) {
  let value = null
  try {
    value = JSON.parse(text)
  } catch (error) {
    throw new Error('config file is not valid JSON')
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('config file must contain a JSON object')
  const bridgeUrl = parseBridgeUrl(value.bridge_url)
  if (typeof value.token_file !== 'string' || value.token_file.trim() === '') throw new Error('token_file must be a non-empty string')
  return { bridgeUrl, tokenFile: expandHomePath(value.token_file.trim()), kianUrl: parseKianUrl(value.kian_url) }
}

export function readTokenFile(tokenFile) {
  const info = statSync(tokenFile)
  const mode = info.mode & 0o777
  if ((mode & 0o077) !== 0) {
    const error = new Error('token file ' + tokenFile + ' is readable by other users (mode ' + mode.toString(8) + '); run chmod 600 ' + tokenFile)
    error.code = 'token_permissions'
    throw error
  }
  const token = readFileSync(tokenFile, 'utf8').trim()
  if (token === '') throw new Error('token file ' + tokenFile + ' is empty')
  return token
}

export function loadConfig(configPath) {
  let parsed = null
  try {
    parsed = parseConfigText(readFileSync(configPath, 'utf8'))
  } catch (error) {
    return { ok: false, message: errorMessage(error) }
  }
  let token = null
  try {
    token = readTokenFile(parsed.tokenFile)
  } catch (error) {
    return { ok: false, message: errorMessage(error), kianUrl: parsed.kianUrl }
  }
  return { ok: true, config: { bridgeUrl: parsed.bridgeUrl, tokenFile: parsed.tokenFile, kianUrl: parsed.kianUrl, token, configPath } }
}

export function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': String(Buffer.byteLength(body))
  }
  if (typeof res.writeHead === 'function') res.writeHead(status, headers)
  else res.statusCode = status
  res.end(body)
}

export function sendBridgeError(res, status, kind, detail, retrySafe) {
  const value = { protocol: BRIDGE_PROTOCOL, ok: false, kind }
  if (detail !== undefined) value.detail = detail
  if (retrySafe === true) value.retry_safe = true
  sendJson(res, status, value)
}

class BodyTooLargeError extends Error {
  constructor(maxBytes) { super('request body exceeds ' + maxBytes + ' bytes'); this.code = 'too_large' }
}

export async function readRequestBody(req, maxBytes = MAX_BODY_BYTES) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
    size += buffer.length
    if (size > maxBytes) throw new BodyTooLargeError(maxBytes)
    chunks.push(buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export function parseQuery(url) {
  const index = typeof url === 'string' ? url.indexOf('?') : -1
  return new URLSearchParams(index === -1 ? '' : url.slice(index + 1))
}

export function parseCountParam(raw, fallback) {
  if (raw === null || raw === undefined || raw === '') return { ok: true, value: fallback }
  if (!/^\d+$/.test(String(raw))) return { ok: false, message: 'must be a non-negative integer' }
  const value = Number(raw)
  if (!Number.isSafeInteger(value)) return { ok: false, message: 'is out of range' }
  return { ok: true, value }
}

function delay(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms) })
}

function sseFrame(event, data) {
  const payload = 'data: ' + JSON.stringify(data) + '\n\n'
  return event === null || event === undefined ? payload : 'event: ' + event + '\n' + payload
}

export function emptyStatsFold() {
  return { turns: 0, steps: 0, input: 0, output: 0, cacheHit: 0, cacheMiss: 0, reasoning: 0, total: 0, turnDurationMs: 0 }
}

export function addUsageFold(fold, usage) {
  const promptDetails = usage.prompt_tokens_details !== null && typeof usage.prompt_tokens_details === 'object' ? usage.prompt_tokens_details : {}
  const completionDetails = usage.completion_tokens_details !== null && typeof usage.completion_tokens_details === 'object' ? usage.completion_tokens_details : {}
  const prompt = Number.isFinite(usage.prompt_tokens) ? usage.prompt_tokens : null
  const hit = Number.isFinite(usage.prompt_cache_hit_tokens) ? usage.prompt_cache_hit_tokens : (Number.isFinite(promptDetails.cached_tokens) ? promptDetails.cached_tokens : 0)
  let miss = Number.isFinite(usage.prompt_cache_miss_tokens) ? usage.prompt_cache_miss_tokens : null
  if (miss === null) miss = prompt !== null ? Math.max(0, prompt - hit) : 0
  const completion = Number.isFinite(usage.completion_tokens) ? usage.completion_tokens : 0
  const reasoning = Number.isFinite(completionDetails.reasoning_tokens) ? completionDetails.reasoning_tokens : 0
  const total = Number.isFinite(usage.total_tokens) ? usage.total_tokens : (prompt !== null ? prompt : hit + miss) + completion
  fold.input += prompt !== null ? prompt : hit + miss
  fold.output += completion
  fold.cacheHit += hit
  fold.cacheMiss += miss
  fold.reasoning += reasoning
  fold.total += total
}

export function createFrameParser() {
  let buffer = ''
  const parse = (raw) => {
    const frame = { event: null, id: null, data: '' }
    for (const line of raw.split('\n')) {
      if (line === '' || line.startsWith(':')) continue
      if (line.startsWith('event:')) frame.event = line.slice(6).trim()
      else if (line.startsWith('id:')) frame.id = line.slice(3).trim()
      else if (line.startsWith('data:')) frame.data += line.slice(5).replace(/^ /, '')
    }
    return frame
  }
  return {
    push(text) {
      buffer += text
      const frames = []
      let index = buffer.indexOf('\n\n')
      while (index !== -1) {
        frames.push(parse(buffer.slice(0, index)))
        buffer = buffer.slice(index + 2)
        index = buffer.indexOf('\n\n')
      }
      return frames
    }
  }
}
export class KianBridgeService {
  constructor(options = {}) {
    this.logger = options.logger ?? null
    this.env = options.env ?? process.env
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch
    this.heartbeatMs = options.heartbeatMs ?? SSE_HEARTBEAT_MS
    this.bridgeTimeoutMs = options.bridgeTimeoutMs ?? BRIDGE_TIMEOUT_MS
    this.retryDelayMs = options.retryDelayMs ?? STREAM_RETRY_MS
    this.streamIdleMs = options.streamIdleMs ?? STREAM_IDLE_MS
    this.now = options.now ?? Date.now
    this.workersTimeoutMs = options.workersTimeoutMs ?? WORKERS_TIMEOUT_MS
    this.configPath = expandHomePath(this.env.KIAN_DSH_CONFIG ?? DEFAULT_CONFIG_PATH)
    this.kianUrl = new URL(DEFAULT_KIAN_URL)
    this.config = null
    this.failure = null
    this.lastForbiddenLogAt = 0
    this.activeStreams = new Set()
    this.statsPollMs = options.statsPollMs ?? STATS_POLL_MS
    this.statsRetryMs = options.statsRetryMs ?? STATS_RETRY_MS
    this.statsRotationWaitMs = options.statsRotationWaitMs ?? STATS_ROTATION_WAIT_MS
    this.statsMetricsTimeoutMs = options.statsMetricsTimeoutMs ?? STATS_METRICS_TIMEOUT_MS
    this.statsStarted = false
    this.statsClosed = false
    this.statsController = null
    this.statsSessionId = null
    this.statsSinceSeq = 0
    this.statsTurnStartTs = null
    this.statsFold = emptyStatsFold()
    this.statsCarried = emptyStatsFold()
    this.statsLive = false
    this.statsReason = null
    this.statsUpdatedAtMs = 0
    this.projection = new RunProjection({ now: this.now })
    this.workerControllers = new Map()
    this.runHistory = new Map()
    this.runHistoryPath = null
    this.runSaveTimer = null
    this.threadRoots = new Map()
    this.threadRootsPath = null
    this.pendingThreadIntents = new Map()
  }

  load() {
    const result = loadConfig(this.configPath)
    if (result.kianUrl instanceof URL) this.kianUrl = result.kianUrl
    else if (result.ok && result.config.kianUrl instanceof URL) this.kianUrl = result.config.kianUrl
    if (result.ok) {
      this.config = result.config
      this.failure = null
      this.logger?.info?.('[dsh-kian] bridge configured at ' + this.config.bridgeUrl.origin + ' (token file ' + this.config.tokenFile + ')')
    } else {
      this.config = null
      this.failure = { message: result.message, configPath: this.configPath }
      this.logger?.warn?.('[dsh-kian] bridge is not configured: ' + result.message)
    }
    this.runHistoryPath = join(dirname(this.configPath), 'dsh-kian-runs.json')
    this.loadRunHistory()
    this.threadRootsPath = join(dirname(this.configPath), 'dsh-kian-threads.json')
    this.loadThreadRoots()
    return result.ok
  }

  loadRunHistory() {
    if (this.runHistoryPath === null) return
    try {
      const raw = readFileSync(this.runHistoryPath, 'utf8')
      const parsed = JSON.parse(raw)
      const rows = Array.isArray(parsed) ? parsed : (parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.runs) ? parsed.runs : [])
      for (const run of rows) {
        if (run !== null && typeof run === 'object' && typeof run.event_id === 'string') this.runHistory.set(run.event_id, run)
      }
    } catch (error) {
      // Missing or unreadable history is not an error: live projection still works.
    }
  }

  scheduleRunSave() {
    if (this.runHistoryPath === null || this.runSaveTimer !== null) return
    this.runSaveTimer = setTimeout(() => {
      this.runSaveTimer = null
      this.saveRunHistory()
    }, 500)
    this.runSaveTimer.unref?.()
  }

  saveRunHistory() {
    if (this.runHistoryPath === null) return
    try {
      const live = this.projection.snapshot({ limit: 50, nowMs: this.now() }).runs
      for (const run of live) this.runHistory.set(run.event_id, run)
      const rows = [...this.runHistory.values()]
        .sort((left, right) => (right.admitted_at_ms ?? 0) - (left.admitted_at_ms ?? 0))
        .slice(0, 100)
      this.runHistory = new Map(rows.map((run) => [run.event_id, run]))
      mkdirSync(dirname(this.runHistoryPath), { recursive: true })
      const temp = this.runHistoryPath + '.tmp'
      writeFileSync(temp, JSON.stringify({ version: 1, saved_at_ms: this.now(), runs: rows }), { mode: 0o600 })
      renameSync(temp, this.runHistoryPath)
    } catch (error) {
      this.logger?.warn?.('[dsh-kian] run history could not be saved: ' + errorMessage(error))
    }
  }

  loadThreadRoots() {
    if (this.threadRootsPath === null) return
    try {
      const parsed = JSON.parse(readFileSync(this.threadRootsPath, 'utf8'))
      const source = parsed !== null && typeof parsed === 'object' && parsed.thread_of_event !== null && typeof parsed.thread_of_event === 'object' ? parsed.thread_of_event : {}
      for (const [eventId, rootId] of Object.entries(source)) {
        if (typeof eventId === 'string' && eventId !== '' && typeof rootId === 'string' && rootId !== '' && rootId !== eventId) this.threadRoots.set(eventId, rootId)
      }
    } catch (error) {
      // Missing or unreadable thread mappings are not an error: messages still render as threads.
    }
  }

  saveThreadRoots() {
    if (this.threadRootsPath === null) return
    try {
      mkdirSync(dirname(this.threadRootsPath), { recursive: true })
      const temp = this.threadRootsPath + '.tmp'
      writeFileSync(temp, JSON.stringify({ version: 1, saved_at_ms: this.now(), thread_of_event: Object.fromEntries(this.threadRoots) }), { mode: 0o600 })
      renameSync(temp, this.threadRootsPath)
    } catch (error) {
      this.logger?.warn?.('[dsh-kian] thread roots could not be saved: ' + errorMessage(error))
    }
  }

  recordThreadRoot(eventId, threadId) {
    if (typeof eventId !== 'string' || eventId === '' || typeof threadId !== 'string' || threadId === '' || eventId === threadId) return false
    if (this.threadRoots.has(eventId)) return false
    const rootId = this.threadRoots.get(threadId) || threadId
    if (rootId === eventId) return false
    this.threadRoots.set(eventId, rootId)
    while (this.threadRoots.size > MAX_THREAD_ROOTS) this.threadRoots.delete(this.threadRoots.keys().next().value)
    this.saveThreadRoots()
    return true
  }

  checkGuard(req) {
    const headers = req.headers ?? {}
    if (headers['x-dsh-kian'] !== '1') return 'missing x-dsh-kian header'
    const origin = headers.origin
    if (origin !== undefined && origin !== null) {
      const host = headers.host
      if (typeof host !== 'string' || host === '') return 'missing Host header'
      let originHost = null
      try {
        originHost = new URL(origin).host
      } catch (error) {
        return 'malformed Origin header'
      }
      if (originHost.toLowerCase() !== host.toLowerCase()) return 'Origin does not match Host'
    }
    return null
  }

  noteForbidden(reason) {
    const now = this.now()
    if (now - this.lastForbiddenLogAt < FORBIDDEN_LOG_INTERVAL_MS) return
    this.lastForbiddenLogAt = now
    this.logger?.warn?.('[dsh-kian] rejected request: ' + reason)
  }

  reject(res, reason) {
    this.noteForbidden(reason)
    sendJson(res, 403, { ok: false, code: 'forbidden', reason })
  }

  ensureConfigured(res) {
    if (this.config !== null) return true
    const message = this.failure === null ? 'the dsh-kian config could not be loaded' : this.failure.message
    sendJson(res, 503, { ok: false, code: 'plugin_misconfigured', message, config_path: this.configPath })
    return false
  }

  async callBridge(path, options = {}) {
    const config = this.config
    if (config === null) throw new Error('the kian bridge is not configured')
    const url = new URL(path, config.bridgeUrl)
    const query = options.query
    if (query !== undefined && query !== null) {
      for (const key of Object.keys(query)) {
        const value = query[key]
        if (value !== undefined && value !== null) url.searchParams.set(key, String(value))
      }
    }
    const headers = { authorization: 'Bearer ' + config.token, accept: 'application/json' }
    const init = { method: options.method ?? 'GET', headers, signal: AbortSignal.timeout(options.timeoutMs ?? this.bridgeTimeoutMs) }
    if (options.body !== undefined) {
      headers['content-type'] = 'application/json'
      init.body = JSON.stringify(options.body)
    }
    const response = await this.fetchImpl(url, init)
    const text = await response.text()
    let value = null
    if (text !== '') {
      try {
        value = JSON.parse(text)
      } catch (error) {
        value = { protocol: BRIDGE_PROTOCOL, ok: false, kind: 'bridge_unavailable', detail: 'the kian bridge returned a non-JSON response', retry_safe: true }
      }
    }
    return { status: response.status, value }
  }

  forward(res, upstream) {
    if (upstream.value === null) {
      sendBridgeError(res, 502, 'bridge_unavailable', 'the kian bridge returned an empty response', true)
      return
    }
    sendJson(res, upstream.status, upstream.value)
  }

  unreachable(res, error) {
    this.logger?.warn?.('[dsh-kian] bridge request failed: ' + errorMessage(error))
    sendBridgeError(res, 503, 'bridge_unavailable', 'the kian bridge is unreachable', true)
  }

  badRequest(res, message) {
    sendJson(res, 400, { ok: false, code: 'bad_request', message })
  }

  workersUnavailable(res, message) {
    sendJson(res, 503, { error: { kind: 'workers_unavailable', message, retry_safe: true } })
  }

  async callWorkers() {
    const url = new URL('/workers', this.kianUrl)
    const response = await this.fetchImpl(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.workersTimeoutMs)
    })
    const text = await response.text()
    return { status: response.status, text }
  }

  sendRawJson(res, text) {
    const body = String(text)
    const headers = {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': String(Buffer.byteLength(body))
    }
    if (typeof res.writeHead === 'function') res.writeHead(200, headers)
    else res.statusCode = 200
    res.end(body)
  }

  async handleWorkers(req, res) {
    const guard = this.checkGuard(req)
    if (guard !== null) {
      this.reject(res, guard)
      return
    }
    let upstream = null
    try {
      upstream = await this.callWorkers()
    } catch (error) {
      this.workersUnavailable(res, 'the kian worker board is unreachable')
      return
    }
    if (upstream.status !== 200) {
      this.workersUnavailable(res, 'the kian worker board is unavailable (upstream HTTP ' + upstream.status + ')')
      return
    }
    let parsed = null
    try {
      parsed = JSON.parse(upstream.text)
    } catch (error) {
      parsed = null
    }
    if (parsed === null || typeof parsed !== 'object') {
      this.workersUnavailable(res, 'the kian worker board returned a non-JSON response')
      return
    }
    this.sendRawJson(res, upstream.text)
  }

  statsSnapshot() {
    const fold = this.statsFold
    const carried = this.statsCarried
    const tokens = {
      input: carried.input + fold.input,
      output: carried.output + fold.output,
      cache_hit: carried.cacheHit + fold.cacheHit,
      cache_miss: carried.cacheMiss + fold.cacheMiss,
      reasoning: carried.reasoning + fold.reasoning,
      total: carried.total + fold.total
    }
    const turns = carried.turns + fold.turns
    const steps = carried.steps + fold.steps
    const durationMs = carried.turnDurationMs + fold.turnDurationMs
    const cacheDenominator = tokens.cache_hit + tokens.cache_miss
    const available = this.statsSessionId !== null && (this.statsLive || turns > 0 || steps > 0)
    return {
      ok: true,
      available,
      live: this.statsLive,
      stale: available && !this.statsLive,
      session_id: this.statsSessionId,
      reason: available ? null : this.statsReason,
      updated_at_ms: this.statsUpdatedAtMs,
      turns,
      steps,
      tokens,
      cache_hit_rate: cacheDenominator > 0 ? tokens.cache_hit / cacheDenominator : null,
      tokens_per_second: durationMs > 0 ? (tokens.output * 1000) / durationMs : null
    }
  }

  async waitStats(ms) {
    const step = 100
    let elapsed = 0
    while (!this.statsClosed && elapsed < ms) {
      const slice = Math.min(step, ms - elapsed)
      await delay(slice)
      elapsed += slice
    }
  }

  startStats() {
    if (this.statsStarted) return
    this.statsStarted = true
    this.statsLoop().catch((error) => {
      this.logger?.warn?.('[dsh-kian] stats loop failed: ' + errorMessage(error))
    })
  }

  stopStats() {
    this.statsClosed = true
    if (this.statsController !== null) {
      try {
        this.statsController.abort()
      } catch (error) {
        // The stream is already closed.
      }
      this.statsController = null
    }
    for (const controller of this.workerControllers.values()) {
      try {
        controller.abort()
      } catch (error) {
        // Already closed.
      }
    }
    this.workerControllers.clear()
  }

  async statsLoop() {
    while (!this.statsClosed) {
      let sessionId = null
      try {
        sessionId = await this.discoverRouterSession()
      } catch (error) {
        sessionId = null
      }
      if (this.statsClosed) return
      if (sessionId === null) {
        this.statsLive = false
        if (this.statsReason === null) this.statsReason = 'the kian read surfaces are unavailable'
        await this.waitStats(this.statsPollMs)
        continue
      }
      await this.consumeStatsSession(sessionId)
      if (this.statsClosed) return
      await this.waitStats(this.statsRotationWaitMs)
    }
  }

  async discoverRouterSession() {
    const url = new URL('/metrics', this.kianUrl)
    const response = await this.fetchImpl(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.statsMetricsTimeoutMs)
    })
    if (!response.ok) {
      this.statsReason = 'kian /metrics answered HTTP ' + response.status
      return null
    }
    let value = null
    try {
      value = await response.json()
    } catch (error) {
      value = null
    }
    const superagent = value !== null && typeof value === 'object' ? value.superagent : null
    const sessionId = superagent !== null && typeof superagent === 'object' ? superagent.router_session : null
    if (typeof sessionId !== 'string' || sessionId === '') {
      this.statsReason = 'kian /metrics does not publish a router session'
      return null
    }
    this.statsReason = null
    return sessionId
  }

  async consumeStatsSession(sessionId) {
    if (sessionId !== this.statsSessionId) {
      if (this.statsSessionId !== null) this.archiveStatsFold()
      this.statsSessionId = sessionId
      this.statsSinceSeq = 0
      this.statsTurnStartTs = null
      this.statsFold = emptyStatsFold()
    }
    const controller = new AbortController()
    this.statsController = controller
    const url = new URL('/sessions/' + encodeURIComponent(sessionId) + '/events', this.kianUrl)
    const headers = { accept: 'text/event-stream' }
    if (this.statsSinceSeq > 0) headers['last-event-id'] = String(this.statsSinceSeq)
    let response = null
    try {
      response = await this.fetchImpl(url, { headers, signal: controller.signal })
    } catch (error) {
      this.statsController = null
      this.statsLive = false
      if (!this.statsClosed) this.statsReason = 'the kian session stream is unreachable'
      return
    }
    if (!response.ok) {
      this.statsController = null
      this.statsLive = false
      this.statsReason = 'kian answered the session stream with HTTP ' + response.status
      return
    }
    this.statsLive = true
    this.statsReason = null
    const decoder = new TextDecoder()
    const parser = createFrameParser()
    try {
      for await (const chunk of response.body) {
        if (this.statsClosed) break
        const frames = parser.push(decoder.decode(chunk, { stream: true }))
        for (const frame of frames) {
          if (frame.event === 'done') return
          if (frame.event === 'error') {
            this.statsReason = 'kian closed the session stream: ' + (frame.data === '' ? 'error' : frame.data.slice(0, 200))
            return
          }
          if (frame.event !== 'kian' || frame.data === '') continue
          let event = null
          try {
            event = JSON.parse(frame.data)
          } catch (error) {
            event = null
          }
          if (event !== null && typeof event === 'object') this.applyStatsEvent(event, sessionId)
        }
      }
    } catch (error) {
      if (!this.statsClosed) this.statsReason = 'the kian session stream failed'
    } finally {
      this.statsController = null
      this.statsLive = false
    }
  }

  applyStatsEvent(event, sessionId = this.statsSessionId) {
    if (Number.isFinite(event.ts)) this.statsUpdatedAtMs = this.now()
    if (Number.isSafeInteger(event.seq) && event.seq > this.statsSinceSeq) this.statsSinceSeq = event.seq
    this.projection.applyRouterEvent(sessionId, event)
    this.ensureWorkerStreams()
    if (this.projection.runs.size > 0) this.scheduleRunSave()
    const bytes = event.bytes !== null && typeof event.bytes === 'object' ? event.bytes : {}
    if (event.kind === 'input/admitted') {
      this.statsFold.turns += 1
      return
    }
    if (event.kind === 'turn/start') {
      if (Number.isFinite(event.ts)) this.statsTurnStartTs = event.ts
      return
    }
    if (event.kind !== 'turn/end') return
    const toolCalls = Number.isFinite(bytes.tool_calls) ? bytes.tool_calls : 0
    this.statsFold.steps += 1 + toolCalls
    if (this.statsTurnStartTs !== null && Number.isFinite(event.ts) && event.ts >= this.statsTurnStartTs) {
      this.statsFold.turnDurationMs += event.ts - this.statsTurnStartTs
    }
    this.statsTurnStartTs = null
    if (bytes.usage !== null && typeof bytes.usage === 'object') addUsageFold(this.statsFold, bytes.usage)
  }

  archiveStatsFold() {
    const fold = this.statsFold
    const carried = this.statsCarried
    carried.turns += fold.turns
    carried.steps += fold.steps
    carried.input += fold.input
    carried.output += fold.output
    carried.cacheHit += fold.cacheHit
    carried.cacheMiss += fold.cacheMiss
    carried.reasoning += fold.reasoning
    carried.total += fold.total
    carried.turnDurationMs += fold.turnDurationMs
  }

  async handleStats(req, res) {
    const guard = this.checkGuard(req)
    if (guard !== null) {
      this.reject(res, guard)
      return
    }
    this.startStats()
    sendJson(res, 200, this.statsSnapshot())
  }

  runsSnapshot(limit) {
    const snapshot = this.projection.snapshot({ limit, nowMs: this.now() })
    const liveIds = new Set(snapshot.runs.map((run) => run.event_id))
    const merged = [...snapshot.runs]
    for (const [eventId, run] of this.runHistory) {
      if (liveIds.has(eventId)) continue
      merged.push({
        ...run,
        recovered: true,
        stale: run.reply === null || run.reply === undefined,
        state: run.reply === null || run.reply === undefined ? 'unknown' : run.state
      })
    }
    merged.sort((left, right) => (right.admitted_at_ms ?? 0) - (left.admitted_at_ms ?? 0))
    const carriesTurns = this.statsCarried.turns + this.statsFold.turns > 0
    const available =
      (this.statsSessionId !== null && (this.statsLive || carriesTurns || merged.length > 0)) ||
      merged.length > 0
    return {
      ok: true,
      available,
      live: this.statsLive,
      stale: available && !this.statsLive,
      reason: available ? null : this.statsReason,
      router_session_id: this.statsSessionId,
      updated_at_ms: Math.max(this.statsUpdatedAtMs, snapshot.updated_at_ms),
      server_time_ms: this.now(),
      runs: merged.slice(0, limit),
      other_channels: snapshot.other_channels
    }
  }

  async handleRuns(req, res) {
    const guard = this.checkGuard(req)
    if (guard !== null) {
      this.reject(res, guard)
      return
    }
    this.startStats()
    const query = parseQuery(req.url)
    const limit = parseCountParam(query.get('limit'), 50)
    if (!limit.ok) {
      this.badRequest(res, 'limit ' + limit.message)
      return
    }
    if (limit.value < 1 || limit.value > 100) {
      this.badRequest(res, 'limit must be between 1 and 100')
      return
    }
    sendJson(res, 200, this.runsSnapshot(limit.value))
  }

  threadsSnapshot() {
    const nowMs = this.now()
    const byEvent = new Map()
    for (const run of this.runHistory.values()) byEvent.set(run.event_id, run)
    for (const run of this.projection.runs.values()) {
      const deliveryMessageIds = []
      for (const workerId of run.workerIds) {
        const fold = this.projection.workers.get(workerId)
        if (fold === undefined || fold.kind !== 'job') continue
        for (const id of Array.isArray(fold.deliveryMessageIds) ? fold.deliveryMessageIds : []) {
          if (!deliveryMessageIds.includes(id)) deliveryMessageIds.push(id)
        }
      }
      byEvent.set(run.event_id, {
        event_id: run.event_id,
        admitted_at_ms: run.admitted_at_ms,
        reply: run.reply,
        replyMessageIds: Array.isArray(run.replyMessageIds) ? run.replyMessageIds : [],
        deliveryMessageIds
      })
    }
    const runs = [...byEvent.values()].sort((left, right) => (left.admitted_at_ms ?? 0) - (right.admitted_at_ms ?? 0))
    const messageThreads = {}
    for (const run of runs) {
      if (typeof run.event_id !== 'string' || run.event_id === '') continue
      const rootId = this.threadRoots.get(run.event_id) || run.event_id
      const messageIds = []
      if (run.reply !== null && run.reply !== undefined && typeof run.reply.message_id === 'string') messageIds.push(run.reply.message_id)
      for (const id of Array.isArray(run.replyMessageIds) ? run.replyMessageIds : []) messageIds.push(id)
      for (const id of Array.isArray(run.deliveryMessageIds) ? run.deliveryMessageIds : []) messageIds.push(id)
      for (const id of messageIds) {
        if (typeof id === 'string' && id !== '' && messageThreads[id] === undefined) messageThreads[id] = rootId
      }
    }
    return {
      ok: true,
      thread_of_event: Object.fromEntries(this.threadRoots),
      message_threads: messageThreads,
      server_time_ms: nowMs
    }
  }

  async handleThreads(req, res) {
    const guard = this.checkGuard(req)
    if (guard !== null) {
      this.reject(res, guard)
      return
    }
    this.startStats()
    sendJson(res, 200, this.threadsSnapshot())
  }

  ensureWorkerStreams() {
    for (const [workerId, fold] of this.projection.workers) {
      if (fold.streamStarted === true || fold.terminated === true) continue
      fold.streamStarted = true
      void this.startWorkerLoop(workerId).catch((error) => {
        this.logger?.warn?.('[dsh-kian] worker stream failed: ' + errorMessage(error))
      })
    }
  }

  async startWorkerLoop(workerId) {
    const fold = this.projection.workers.get(workerId)
    if (fold === undefined) return
    while (!this.statsClosed && fold.terminated !== true) {
      const controller = new AbortController()
      this.workerControllers.set(workerId, controller)
      const headers = { accept: 'text/event-stream' }
      if (fold.sinceSeq > 0) headers['last-event-id'] = String(fold.sinceSeq)
      const url = new URL('/sessions/' + encodeURIComponent(workerId) + '/events', this.kianUrl)
      let response = null
      try {
        response = await this.fetchImpl(url, { headers, signal: controller.signal })
      } catch (error) {
        this.workerControllers.delete(workerId)
        if (this.statsClosed || fold.terminated === true) break
        await delay(this.statsRetryMs)
        continue
      }
      if (!response.ok || response.body === null) {
        this.workerControllers.delete(workerId)
        if (this.statsClosed || fold.terminated === true) break
        await delay(this.statsRetryMs)
        continue
      }
      const decoder = new TextDecoder()
      const parser = createFrameParser()
      let ended = false
      try {
        for await (const chunk of response.body) {
          if (this.statsClosed || fold.terminated === true) break
          const frames = parser.push(decoder.decode(chunk, { stream: true }))
          for (const frame of frames) {
            if (frame.event === 'done' || frame.event === 'error') {
              ended = true
              break
            }
            if (frame.event !== 'kian' || frame.data === '') continue
            let event = null
            try {
              event = JSON.parse(frame.data)
            } catch (error) {
              event = null
            }
            if (event !== null && typeof event === 'object') {
              this.projection.applyWorkerEvent(workerId, event)
              this.ensureWorkerStreams()
            }
            if (this.projection.runs.size > 0) this.scheduleRunSave()
            if (fold.terminated === true) break
          }
          if (ended || fold.terminated === true) break
        }
      } catch (error) {
        // Aborted or closed: retry below while the session is still live.
      }
      this.workerControllers.delete(workerId)
      if (this.statsClosed || fold.terminated === true) break
      await delay(this.statsRetryMs)
    }
  }

  async handleHealth(req, res) {
    const guard = this.checkGuard(req)
    if (guard !== null) {
      this.reject(res, guard)
      return
    }
    if (!this.ensureConfigured(res)) return
    let upstream = null
    try {
      upstream = await this.callBridge('/v1/health', { timeoutMs: this.bridgeTimeoutMs })
    } catch (error) {
      this.unreachable(res, error)
      return
    }
    this.forward(res, upstream)
  }

  async handleHistory(req, res) {
    const guard = this.checkGuard(req)
    if (guard !== null) {
      this.reject(res, guard)
      return
    }
    if (!this.ensureConfigured(res)) return
    const query = parseQuery(req.url)
    const sinceSeq = parseCountParam(query.get('since_seq'), 0)
    if (!sinceSeq.ok) { this.badRequest(res, 'since_seq ' + sinceSeq.message); return }
    const limit = parseCountParam(query.get('limit'), DEFAULT_LIMIT)
    if (!limit.ok) { this.badRequest(res, 'limit ' + limit.message); return }
    if (limit.value < 1 || limit.value > MAX_LIMIT) { this.badRequest(res, 'limit must be between 1 and ' + MAX_LIMIT); return }
    const waitMs = parseCountParam(query.get('wait_ms'), 0)
    if (!waitMs.ok) { this.badRequest(res, 'wait_ms ' + waitMs.message); return }
    if (waitMs.value > MAX_WAIT_MS) { this.badRequest(res, 'wait_ms must be between 0 and ' + MAX_WAIT_MS); return }
    let upstream = null
    try {
      upstream = await this.callBridge('/v1/panel/updates', {
        query: { since_seq: sinceSeq.value, limit: limit.value, wait_ms: waitMs.value },
        timeoutMs: Math.max(this.bridgeTimeoutMs, waitMs.value + 5000)
      })
    } catch (error) {
      this.unreachable(res, error)
      return
    }
    this.forward(res, upstream)
  }

  async handleSend(req, res) {
    const guard = this.checkGuard(req)
    if (guard !== null) {
      this.reject(res, guard)
      return
    }
    const headers = req.headers ?? {}
    const contentType = String(headers['content-type'] ?? '').toLowerCase()
    if (!contentType.startsWith('application/json')) {
      this.reject(res, 'content-type must be application/json')
      return
    }
    let text = ''
    try {
      text = await readRequestBody(req)
    } catch (error) {
      if (error instanceof BodyTooLargeError || error?.code === 'too_large') {
        this.reject(res, 'request body exceeds ' + MAX_BODY_BYTES + ' bytes')
        return
      }
      throw error
    }
    if (!this.ensureConfigured(res)) return
    let payload = null
    try {
      payload = JSON.parse(text)
    } catch (error) {
      this.badRequest(res, 'body is not valid JSON')
      return
    }
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
      this.badRequest(res, 'body must be a JSON object')
      return
    }
    if (typeof payload.text !== 'string' || payload.text.trim() === '') {
      this.badRequest(res, 'text must be a non-empty string')
      return
    }
    if (Buffer.byteLength(payload.text, 'utf8') > MAX_TEXT_BYTES) {
      this.badRequest(res, 'text exceeds ' + MAX_TEXT_BYTES + ' bytes')
      return
    }
    const clientId = payload.client_id
    if (clientId !== undefined && (typeof clientId !== 'string' || clientId === '' || clientId.length > 128)) {
      this.badRequest(res, 'client_id must be a string of 1 to 128 characters')
      return
    }
    const threadId = payload.thread_id
    if (threadId !== undefined && (typeof threadId !== 'string' || threadId === '' || threadId.length > 200)) {
      this.badRequest(res, 'thread_id must be a string of 1 to 200 characters')
      return
    }
    const body = { protocol: BRIDGE_PROTOCOL, conversation: 'main', text: payload.text }
    if (clientId !== undefined) body.client_id = clientId
    const pendingThreadId = clientId !== undefined ? this.pendingThreadIntents.get(clientId) : undefined
    if (clientId !== undefined && threadId !== undefined) {
      this.pendingThreadIntents.set(clientId, threadId)
      while (this.pendingThreadIntents.size > MAX_THREAD_ROOTS) this.pendingThreadIntents.delete(this.pendingThreadIntents.keys().next().value)
    }
    let upstream = null
    try {
      upstream = await this.callBridge('/v1/panel/send', { method: 'POST', body, timeoutMs: this.bridgeTimeoutMs })
    } catch (error) {
      this.unreachable(res, error)
      return
    }
    const value = upstream.value
    const accepted = value !== null && typeof value === 'object' && value.ok === true && typeof value.event_id === 'string'
    if (accepted) {
      if (value.deduplicated === true) {
        if (clientId !== undefined && pendingThreadId !== undefined) this.recordThreadRoot(value.event_id, pendingThreadId)
      } else if (threadId !== undefined) {
        this.recordThreadRoot(value.event_id, threadId)
      }
      if (clientId !== undefined) this.pendingThreadIntents.delete(clientId)
    }
    this.forward(res, upstream)
  }

  handleStream(req, res) {
    const guard = this.checkGuard(req)
    if (guard !== null) {
      this.reject(res, guard)
      return Promise.resolve()
    }
    if (!this.ensureConfigured(res)) return Promise.resolve()
    return this.openStream(req, res)
  }

  async openStream(req, res) {
    const query = parseQuery(req.url)
    const since = parseCountParam(query.get('since_seq'), 0)
    if (!since.ok) {
      this.badRequest(res, 'since_seq ' + since.message)
      return
    }
    const stream = { closed: false }
    this.activeStreams.add(stream)
    const closeStream = () => { stream.closed = true }
    if (typeof res.writeHead === 'function') res.writeHead(200, SSE_HEADERS)
    else res.statusCode = 200
    const onClose = () => { closeStream() }
    req.on?.('close', onClose)
    res.on?.('close', onClose)
    const heartbeat = setInterval(() => {
      if (stream.closed) return
      try {
        res.write(': ping\n\n')
      } catch (error) {
        closeStream()
      }
    }, this.heartbeatMs)
    if (typeof heartbeat.unref === 'function') heartbeat.unref()
    const write = (chunk) => {
      if (stream.closed) return false
      try {
        res.write(chunk)
        return true
      } catch (error) {
        closeStream()
        return false
      }
    }
    let sinceSeq = since.value
    try {
      write(': kian stream\n\n')
      while (!stream.closed) {
        let upstream = null
        try {
          upstream = await this.callBridge('/v1/panel/updates', {
            query: { since_seq: sinceSeq, limit: DEFAULT_LIMIT, wait_ms: MAX_WAIT_MS },
            timeoutMs: MAX_WAIT_MS + 5000
          })
        } catch (error) {
          if (stream.closed) break
          this.logger?.warn?.('[dsh-kian] stream bridge request failed: ' + errorMessage(error))
          if (!write(sseFrame('retry', { protocol: BRIDGE_PROTOCOL, ok: false, kind: 'bridge_unavailable', retry_safe: true }))) break
          await delay(this.retryDelayMs)
          continue
        }
        if (stream.closed) break
        const value = upstream.value
        const status = upstream.status
        if (status === 401 || (value !== null && value.ok === false && value.kind === 'unauthorized')) {
          write(sseFrame('error', value ?? { protocol: BRIDGE_PROTOCOL, ok: false, kind: 'unauthorized' }))
          break
        }
        if (status >= 500) {
          if (!write(sseFrame('retry', value ?? { protocol: BRIDGE_PROTOCOL, ok: false, kind: 'bridge_unavailable', retry_safe: true }))) break
          await delay(this.retryDelayMs)
          continue
        }
        if (status >= 400) {
          write(sseFrame('error', value ?? { protocol: BRIDGE_PROTOCOL, ok: false, kind: 'bad_request' }))
          break
        }
        if (value === null || !Array.isArray(value.rows)) {
          if (!write(sseFrame('retry', { protocol: BRIDGE_PROTOCOL, ok: false, kind: 'bridge_unavailable', detail: 'the kian bridge returned no rows', retry_safe: true }))) break
          await delay(this.retryDelayMs)
          continue
        }
        if (value.gap !== undefined && value.gap !== null) write(sseFrame('gap', value.gap))
        for (const row of value.rows) {
          if (stream.closed) break
          if (!write('id: ' + row.seq + '\ndata: ' + JSON.stringify(row) + '\n\n')) break
          if (Number.isSafeInteger(row.seq) && row.seq > sinceSeq) sinceSeq = row.seq
        }
        if (stream.closed) break
        if (Number.isSafeInteger(value.next_seq) && value.next_seq > sinceSeq) sinceSeq = value.next_seq
        if (value.has_more === true) continue
        await delay(this.streamIdleMs)
      }
    } finally {
      clearInterval(heartbeat)
      this.activeStreams.delete(stream)
      req.off?.('close', onClose)
      res.off?.('close', onClose)
      try {
        res.end?.()
      } catch (error) {
        // The carrier is already gone.
      }
    }
  }

  disposeAll() {
    for (const stream of this.activeStreams) stream.closed = true
    this.activeStreams.clear()
    this.stopStats()
    if (this.runSaveTimer !== null) {
      clearTimeout(this.runSaveTimer)
      this.runSaveTimer = null
    }
    this.saveRunHistory()
    this.saveThreadRoots()
    this.pendingThreadIntents.clear()
    this.projection = new RunProjection({ now: this.now })
  }

  routes() {
    const bind = (handler) => (req, res) => Promise.resolve(handler.call(this, req, res)).catch((error) => {
      this.logger?.warn?.('[dsh-kian] request failed: ' + errorMessage(error))
      try {
        if (res.headersSent === true) res.end?.()
        else sendJson(res, 500, { ok: false, code: 'internal_error' })
      } catch (failure) {
        // Nothing is left to answer.
      }
    })
    return [
      { kind: 'exact', path: ROUTES.health, handler: bind(this.handleHealth) },
      { kind: 'exact', path: ROUTES.history, handler: bind(this.handleHistory) },
      { kind: 'exact', path: ROUTES.stream, handler: bind(this.handleStream) },
      { kind: 'exact', path: ROUTES.send, handler: bind(this.handleSend) },
      { kind: 'exact', path: ROUTES.workers, handler: bind(this.handleWorkers) },
      { kind: 'exact', path: ROUTES.stats, handler: bind(this.handleStats) },
      { kind: 'exact', path: ROUTES.runs, handler: bind(this.handleRuns) },
      { kind: 'exact', path: ROUTES.threads, handler: bind(this.handleThreads) }
    ]
  }
}

export function apply(ctx) {
  const service = new KianBridgeService({ logger: ctx.logger })
  service.load()
  const webServer = ctx.webServer
  if (webServer === undefined || webServer === null || typeof webServer.register !== 'function') {
    ctx.logger?.warn?.('[dsh-kian] webServer is unavailable; the kian routes are not mounted')
    return
  }
  const disposers = []
  for (const route of service.routes()) {
    try {
      disposers.push(webServer.register(route))
    } catch (error) {
      ctx.logger?.warn?.('[dsh-kian] route ' + route.path + ' not registered: ' + errorMessage(error))
    }
  }
  if (typeof ctx.effect === 'function') ctx.effect(() => () => {
    for (const dispose of disposers) {
      if (typeof dispose === 'function') dispose()
    }
    service.disposeAll()
  }, 'dsh-kian: routes')
}

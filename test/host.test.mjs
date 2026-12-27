import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  DEFAULT_KIAN_URL,
  apply,
  KianBridgeService,
  ROUTES,
  expandHomePath,
  loadConfig,
  parseBridgeUrl,
  parseConfigText,
  parseCountParam,
  parseKianUrl,
  readTokenFile
} from '../lib/index.js'

const NL = String.fromCharCode(10)

function makeResponse() {
  const state = { status: 0, headers: null, chunks: [], ended: false }
  const listeners = new Map()
  const response = {
    state,
    writeHead(status, headers) {
      state.status = status
      state.headers = headers ?? {}
      return response
    },
    write(chunk) {
      state.chunks.push(String(chunk))
      return true
    },
    end(chunk) {
      if (chunk !== undefined) state.chunks.push(String(chunk))
      state.ended = true
    },
    on(event, listener) {
      listeners.set(event, listener)
      return response
    },
    off(event) {
      listeners.delete(event)
      return response
    },
    emit(event) {
      const listener = listeners.get(event)
      if (typeof listener === 'function') listener()
    },
    get headersSent() {
      return state.status !== 0
    },
    body() {
      return state.chunks.join('')
    },
    json() {
      return JSON.parse(response.body())
    }
  }
  return response
}

function makeRequest(settings) {
  const options = settings ?? {}
  const headers = { host: '127.0.0.1:49300', 'x-dsh-kian': '1', ...(options.headers ?? {}) }
  const listeners = new Map()
  const request = {
    method: options.method ?? 'GET',
    url: options.url ?? '/',
    headers,
    on(event, listener) {
      listeners.set(event, listener)
      return request
    },
    off() {
      return request
    },
    emit(event) {
      const listener = listeners.get(event)
      if (typeof listener === 'function') listener()
    },
    async *[Symbol.asyncIterator]() {
      if (options.body !== undefined) yield Buffer.from(options.body)
    }
  }
  return request
}
async function startFakeBridge(handler) {
  const requests = []
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    const record = { method: request.method, url: request.url, headers: request.headers, body }
    requests.push(record)
    try {
      await handler(record, response)
    } catch (error) {
      response.writeHead(500, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: String(error) }))
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  return {
    url: 'http://127.0.0.1:' + port,
    requests,
    close() {
      return new Promise((resolve) => server.close(resolve))
    }
  }
}

function sendBridgeJson(response, status, value) {
  const body = JSON.stringify(value)
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(body)
}

async function makeConfigDirectory(settings) {
  const options = settings ?? {}
  const directory = await mkdtemp(join(tmpdir(), 'dsh-kian-test-'))
  const tokenFile = join(directory, 'dsh-bridge.token')
  await writeFile(tokenFile, (options.token ?? 'test-token') + NL)
  await chmod(tokenFile, options.tokenMode ?? 0o600)
  const configFile = join(directory, 'dsh-kian.json')
  const raw = { bridge_url: options.bridgeUrl, token_file: tokenFile }
  if (options.kianUrl !== undefined) raw.kian_url = options.kianUrl
  await writeFile(configFile, JSON.stringify(raw))
  return {
    directory,
    tokenFile,
    configFile,
    cleanup() {
      return rm(directory, { recursive: true, force: true })
    }
  }
}

function makeService(options) {
  const warnings = []
  const infos = []
  const logger = {
    warn(message) { warnings.push(String(message)) },
    info(message) { infos.push(String(message)) },
    error() {}
  }
  const service = new KianBridgeService({ logger, heartbeatMs: 40, retryDelayMs: 5, streamIdleMs: 5, ...(options ?? {}) })
  service.load()
  return { service, logger, warnings, infos }
}

function routeOf(service, path) {
  const route = service.routes().find((entry) => entry.path === path)
  assert.ok(route, 'route missing: ' + path)
  return route
}

async function call(service, path, request) {
  const response = makeResponse()
  await routeOf(service, path).handler(request, response)
  return response
}

async function waitFor(predicate, timeoutMs) {
  const limit = timeoutMs ?? 2000
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > limit) throw new Error('waitFor timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}
test('parseBridgeUrl only accepts a loopback http(s) origin', () => {
  assert.equal(parseBridgeUrl('http://127.0.0.1:7421').port, '7421')
  assert.equal(parseBridgeUrl('http://localhost:7421').hostname, 'localhost')
  assert.throws(() => parseBridgeUrl('http://10.0.0.5:7421'), /loopback/)
  assert.throws(() => parseBridgeUrl('file:///tmp/socket'), /http or https/)
  assert.throws(() => parseBridgeUrl(''), /non-empty/)
})

test('parseConfigText requires bridge_url and token_file', () => {
  const config = parseConfigText(JSON.stringify({ bridge_url: 'http://127.0.0.1:7421', token_file: '~/.config/kian/token' }))
  assert.equal(config.bridgeUrl.hostname, '127.0.0.1')
  assert.ok(config.tokenFile.endsWith('/.config/kian/token'))
  assert.throws(() => parseConfigText('not json'), /valid JSON/)
  assert.throws(() => parseConfigText('[]'), /JSON object/)
  assert.throws(() => parseConfigText(JSON.stringify({ bridge_url: 'http://127.0.0.1:7421' })), /token_file/)
})

test('kian_url defaults to the loopback 7433 forward and is loopback-only', () => {
  const defaults = parseConfigText(JSON.stringify({ bridge_url: 'http://127.0.0.1:7421', token_file: '~/.config/kian/token' }))
  assert.equal(defaults.kianUrl.href, DEFAULT_KIAN_URL + '/')
  const explicit = parseConfigText(JSON.stringify({ bridge_url: 'http://127.0.0.1:7421', token_file: '~/.config/kian/token', kian_url: 'http://localhost:7500' }))
  assert.equal(explicit.kianUrl.port, '7500')
  assert.equal(parseKianUrl(undefined).href, DEFAULT_KIAN_URL + '/')
  assert.throws(() => parseKianUrl('http://10.0.0.5:7433'), /kian_url must point at the loopback/)
  assert.throws(() => parseKianUrl('file:///tmp/kian.sock'), /kian_url must use http or https/)
})

test('readTokenFile enforces a 0600 token file', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-kian-token-'))
  try {
    const tokenFile = join(directory, 'token')
    await writeFile(tokenFile, 'secret' + NL)
    await chmod(tokenFile, 0o600)
    assert.equal(readTokenFile(tokenFile), 'secret')
    await chmod(tokenFile, 0o644)
    assert.throws(() => readTokenFile(tokenFile), /chmod 600/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('loadConfig names a missing config file and never a token', () => {
  const missing = join(tmpdir(), 'dsh-kian-missing-' + Date.now() + '.json')
  const result = loadConfig(missing)
  assert.equal(result.ok, false)
  assert.ok(result.message.includes(missing))
})

test('parseCountParam rejects non-numeric and unsafe values', () => {
  assert.deepEqual(parseCountParam('7', 0), { ok: true, value: 7 })
  assert.deepEqual(parseCountParam(null, 200), { ok: true, value: 200 })
  assert.equal(parseCountParam('x', 0).ok, false)
  assert.equal(parseCountParam('9007199254740993', 0).ok, false)
})

test('apply registers the eight exact routes and a cleanup effect', async () => {
  const bridge = await startFakeBridge((record, response) => sendBridgeJson(response, 200, { protocol: 1 }))
  const config = await makeConfigDirectory({ bridgeUrl: bridge.url })
  const routes = []
  const effects = []
  const ctx = {
    logger: { warn() {}, info() {} },
    webServer: {
      register(route) {
        routes.push(route)
        return () => {}
      }
    },
    effect(fn, label) {
      effects.push(label)
      fn()
    }
  }
  const previous = process.env.KIAN_DSH_CONFIG
  process.env.KIAN_DSH_CONFIG = config.configFile
  try {
    apply(ctx)
  } finally {
    if (previous === undefined) delete process.env.KIAN_DSH_CONFIG
    else process.env.KIAN_DSH_CONFIG = previous
  }
  try {
    assert.deepEqual(routes.map((route) => route.path), [ROUTES.health, ROUTES.history, ROUTES.stream, ROUTES.send, ROUTES.workers, ROUTES.stats, ROUTES.runs, ROUTES.threads])
    assert.ok(routes.every((route) => route.kind === 'exact'))
    assert.deepEqual(effects, ['dsh-kian: routes'])
  } finally {
    await bridge.close()
    await config.cleanup()
  }
})
async function startService(bridge) {
  const config = await makeConfigDirectory({ bridgeUrl: bridge.url })
  const built = makeService({ env: { KIAN_DSH_CONFIG: config.configFile } })
  return { ...built, config }
}

test('the guard rejects a missing header, a foreign Origin and a non-JSON POST', async () => {
  const bridge = await startFakeBridge((record, response) => sendBridgeJson(response, 200, { protocol: 1, ok: true }))
  const { service, config, warnings } = await startService(bridge)
  try {
    let response = await call(service, ROUTES.health, makeRequest({ url: ROUTES.health, headers: { 'x-dsh-kian': undefined } }))
    assert.equal(response.state.status, 403)
    assert.equal(response.json().code, 'forbidden')
    response = await call(service, ROUTES.health, makeRequest({ url: ROUTES.health, headers: { origin: 'http://evil.example' } }))
    assert.equal(response.state.status, 403)
    assert.match(response.json().reason, /Origin/)
    response = await call(service, ROUTES.health, makeRequest({ url: ROUTES.health, headers: { origin: 'http://127.0.0.1:49300' } }))
    assert.equal(response.state.status, 200)
    response = await call(service, ROUTES.send, makeRequest({ method: 'POST', url: ROUTES.send, headers: { 'content-type': 'text/plain' }, body: '{}' }))
    assert.equal(response.state.status, 403)
    const oversized = JSON.stringify({ text: 'a'.repeat(70000) })
    response = await call(service, ROUTES.send, makeRequest({ method: 'POST', url: ROUTES.send, headers: { 'content-type': 'application/json' }, body: oversized }))
    assert.equal(response.state.status, 403)
    response = await call(service, ROUTES.send, makeRequest({ method: 'POST', url: ROUTES.send, headers: { 'content-type': 'application/json' }, body: 'not json' }))
    assert.equal(response.state.status, 400)
    assert.equal(response.json().code, 'bad_request')
    assert.equal(warnings.filter((message) => message.includes('rejected request')).length, 1)
  } finally {
    await bridge.close()
    await config.cleanup()
  }
})

test('health and history proxy to the bridge with the bearer token', async () => {
  const health = { protocol: 1, bridge_version: 'test-1', instance_id: 'i1', database: { ready: true, generation: 2, path: '/tmp/kian.db' } }
  const updates = { protocol: 1, generation: 2, rows: [{ seq: 7, direction: 'out', conversation: 'main', text: 'hello from router', created_at_ms: 1000 }], next_seq: 8, has_more: false }
  const bridge = await startFakeBridge((record, response) => {
    if (record.url.startsWith('/v1/health')) sendBridgeJson(response, 200, health)
    else sendBridgeJson(response, 200, updates)
  })
  const { service, config } = await startService(bridge)
  try {
    let response = await call(service, ROUTES.health, makeRequest({ url: ROUTES.health }))
    assert.equal(response.state.status, 200)
    assert.deepEqual(response.json(), health)
    assert.equal(bridge.requests[0].headers.authorization, 'Bearer test-token')
    response = await call(service, ROUTES.history, makeRequest({ url: ROUTES.history + '?since_seq=5&wait_ms=0&limit=50' }))
    assert.equal(response.state.status, 200)
    assert.deepEqual(response.json(), updates)
    const target = new URL(bridge.requests[1].url, 'http://bridge')
    assert.equal(target.pathname, '/v1/panel/updates')
    assert.equal(target.searchParams.get('since_seq'), '5')
    assert.equal(target.searchParams.get('limit'), '50')
    assert.equal(target.searchParams.get('wait_ms'), '0')
  } finally {
    await bridge.close()
    await config.cleanup()
  }
})

test('send forwards text and client_id and passes the bridge envelope back', async () => {
  const accepted = { protocol: 1, ok: true, event_id: 'e1', seq: 9, created_at_ms: 1200, deduplicated: false }
  const bridge = await startFakeBridge((record, response) => sendBridgeJson(response, 200, accepted))
  const { service, config } = await startService(bridge)
  try {
    let response = await call(service, ROUTES.send, makeRequest({ method: 'POST', url: ROUTES.send, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'hello', client_id: 'abc' }) }))
    assert.equal(response.state.status, 200)
    assert.deepEqual(response.json(), accepted)
    assert.deepEqual(JSON.parse(bridge.requests[0].body), { protocol: 1, conversation: 'main', text: 'hello', client_id: 'abc' })
    assert.equal(bridge.requests[0].method, 'POST')
    response = await call(service, ROUTES.send, makeRequest({ method: 'POST', url: ROUTES.send, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'no id' }) }))
    assert.deepEqual(JSON.parse(bridge.requests[1].body), { protocol: 1, conversation: 'main', text: 'no id' })
    response = await call(service, ROUTES.send, makeRequest({ method: 'POST', url: ROUTES.send, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '   ' }) }))
    assert.equal(response.state.status, 400)
  } finally {
    await bridge.close()
    await config.cleanup()
  }
})

test('send records an optional thread_id locally without forwarding it to the bridge', async () => {
  const accepted = { protocol: 1, ok: true, event_id: 'e-thread', seq: 12, created_at_ms: 1300, deduplicated: false }
  const bridge = await startFakeBridge((record, response) => sendBridgeJson(response, 200, accepted))
  const { service, config } = await startService(bridge)
  try {
    let response = await call(service, ROUTES.send, makeRequest({ method: 'POST', url: ROUTES.send, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'follow up', client_id: 'def', thread_id: 'root-event' }) }))
    assert.equal(response.state.status, 200)
    assert.deepEqual(response.json(), accepted)
    assert.deepEqual(JSON.parse(bridge.requests[0].body), { protocol: 1, conversation: 'main', text: 'follow up', client_id: 'def' })

    response = await call(service, ROUTES.threads, makeRequest({ url: ROUTES.threads }))
    assert.equal(response.state.status, 200)
    const threads = response.json()
    assert.equal(threads.ok, true)
    assert.deepEqual(threads.thread_of_event, { 'e-thread': 'root-event' })
    assert.deepEqual(threads.message_threads, {})
    assert.equal(typeof threads.server_time_ms, 'number')

    for (const threadId of ['', 5, 'x'.repeat(201)]) {
      response = await call(service, ROUTES.send, makeRequest({ method: 'POST', url: ROUTES.send, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'bad thread', thread_id: threadId }) }))
      assert.equal(response.state.status, 400)
      assert.equal(response.json().code, 'bad_request')
    }
    response = await call(service, ROUTES.send, makeRequest({ method: 'POST', url: ROUTES.send, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'flat message' }) }))
    assert.equal(response.state.status, 200)
    assert.equal(JSON.parse(bridge.requests[1].body).thread_id, undefined)

    response = await call(service, ROUTES.threads, makeRequest({ url: ROUTES.threads, headers: { 'x-dsh-kian': undefined } }))
    assert.equal(response.state.status, 403)
  } finally {
    service.disposeAll()
    await bridge.close()
    await config.cleanup()
  }
})

test('a deduplicated send does not record a thread mapping for an existing message', async () => {
  const accepted = { protocol: 1, ok: true, event_id: 'e-existing', seq: 4, created_at_ms: 1000, deduplicated: true }
  const bridge = await startFakeBridge((record, response) => sendBridgeJson(response, 200, accepted))
  const { service, config } = await startService(bridge)
  try {
    let response = await call(service, ROUTES.send, makeRequest({ method: 'POST', url: ROUTES.send, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'retry', client_id: 'abc', thread_id: 'root-event' }) }))
    assert.equal(response.state.status, 200)
    assert.deepEqual(response.json(), accepted)
    assert.deepEqual(JSON.parse(bridge.requests[0].body), { protocol: 1, conversation: 'main', text: 'retry', client_id: 'abc' })
    response = await call(service, ROUTES.threads, makeRequest({ url: ROUTES.threads }))
    assert.deepEqual(response.json().thread_of_event, {})
  } finally {
    service.disposeAll()
    await bridge.close()
    await config.cleanup()
  }
})

test('send records a thread mapping even when client_id is omitted', async () => {
  const accepted = { protocol: 1, ok: true, event_id: 'e-no-client', seq: 6, created_at_ms: 1600, deduplicated: false }
  const bridge = await startFakeBridge((record, response) => sendBridgeJson(response, 200, accepted))
  const { service, config } = await startService(bridge)
  try {
    let response = await call(service, ROUTES.send, makeRequest({ method: 'POST', url: ROUTES.send, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'in thread', thread_id: 'root-no-client' }) }))
    assert.equal(response.state.status, 200)
    assert.deepEqual(response.json(), accepted)
    assert.deepEqual(JSON.parse(bridge.requests[0].body), { protocol: 1, conversation: 'main', text: 'in thread' })
    response = await call(service, ROUTES.threads, makeRequest({ url: ROUTES.threads }))
    assert.deepEqual(response.json().thread_of_event, { 'e-no-client': 'root-no-client' })
  } finally {
    service.disposeAll()
    await bridge.close()
    await config.cleanup()
  }
})

test('a deduplicated retry recovers the original thread intent for an unacknowledged send', async () => {
  const accepted = { protocol: 1, ok: true, event_id: 'e-recovered', seq: 5, created_at_ms: 1500, deduplicated: true }
  let attempts = 0
  const bridge = await startFakeBridge((record, response) => {
    attempts += 1
    if (attempts === 1) {
      sendBridgeJson(response, 503, { protocol: 1, ok: false, kind: 'bridge_unavailable', detail: 'timed out after insert', retry_safe: true })
      return
    }
    sendBridgeJson(response, 200, accepted)
  })
  const { service, config } = await startService(bridge)
  const send = (threadId, clientId) => call(service, ROUTES.send, makeRequest({
    method: 'POST',
    url: ROUTES.send,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'in thread', client_id: clientId, thread_id: threadId })
  }))
  try {
    let response = await send('root-original', 'retry-abc')
    assert.equal(response.state.status, 503)
    response = await send('root-other', 'retry-abc')
    assert.equal(response.state.status, 200)
    assert.deepEqual(response.json(), accepted)
    response = await call(service, ROUTES.threads, makeRequest({ url: ROUTES.threads }))
    assert.deepEqual(response.json().thread_of_event, { 'e-recovered': 'root-original' })

    response = await send('root-third', 'retry-abc')
    assert.equal(response.json().deduplicated, true)
    response = await call(service, ROUTES.threads, makeRequest({ url: ROUTES.threads }))
    assert.deepEqual(response.json().thread_of_event, { 'e-recovered': 'root-original' })
    assert.equal(bridge.requests.length, 3)
  } finally {
    service.disposeAll()
    await bridge.close()
    await config.cleanup()
  }
})

test('an unconfigured plugin answers plugin_misconfigured without a secret', async () => {
  const missing = join(tmpdir(), 'dsh-kian-missing-' + Date.now() + '.json')
  const { service, warnings } = makeService({ env: { KIAN_DSH_CONFIG: missing } })
  const response = await call(service, ROUTES.health, makeRequest({ url: ROUTES.health }))
  assert.equal(response.state.status, 503)
  const value = response.json()
  assert.equal(value.code, 'plugin_misconfigured')
  assert.ok(value.message.includes(missing))
  assert.equal(warnings.length, 1)
})

test('an unreachable bridge answers bridge_unavailable retry_safe', async () => {
  const bridge = await startFakeBridge((record, response) => sendBridgeJson(response, 200, { protocol: 1 }))
  const url = bridge.url
  await bridge.close()
  const config = await makeConfigDirectory({ bridgeUrl: url })
  const { service } = makeService({ env: { KIAN_DSH_CONFIG: config.configFile } })
  try {
    const response = await call(service, ROUTES.health, makeRequest({ url: ROUTES.health }))
    assert.equal(response.state.status, 503)
    assert.equal(response.json().kind, 'bridge_unavailable')
    assert.equal(response.json().retry_safe, true)
  } finally {
    await config.cleanup()
  }
})

test('a bridge 401 envelope passes through unchanged', async () => {
  const unauthorized = { protocol: 1, ok: false, kind: 'unauthorized', detail: 'bad token' }
  const bridge = await startFakeBridge((record, response) => sendBridgeJson(response, 401, unauthorized))
  const { service, config } = await startService(bridge)
  try {
    const response = await call(service, ROUTES.send, makeRequest({ method: 'POST', url: ROUTES.send, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'hi' }) }))
    assert.equal(response.state.status, 401)
    assert.deepEqual(response.json(), unauthorized)
  } finally {
    await bridge.close()
    await config.cleanup()
  }
})
test('the stream forwards rows as id/data frames with heartbeats', async () => {
  const updates = {
    protocol: 1,
    generation: 1,
    rows: [
      { seq: 1, direction: 'out', conversation: 'main', text: 'first', created_at_ms: 1 },
      { seq: 2, direction: 'in', conversation: 'main', text: 'second', created_at_ms: 2 }
    ],
    next_seq: 3,
    has_more: false
  }
  const bridge = await startFakeBridge((record, response) => sendBridgeJson(response, 200, updates))
  const { service, config } = await startService(bridge)
  try {
    const request = makeRequest({ url: ROUTES.stream + '?since_seq=0' })
    const response = makeResponse()
    const done = routeOf(service, ROUTES.stream).handler(request, response)
    await waitFor(() => response.body().includes('id: 2'))
    await waitFor(() => response.body().includes(': ping'))
    request.emit('close')
    await done
    const body = response.body()
    assert.equal(response.state.headers['content-type'], 'text/event-stream; charset=utf-8')
    assert.match(body, /id: 1\ndata: \{"seq":1/)
    assert.match(body, /id: 2\ndata: \{"seq":2/)
    assert.equal(response.state.ended, true)
    const firstFetch = new URL(bridge.requests[0].url, 'http://bridge')
    assert.equal(firstFetch.pathname, '/v1/panel/updates')
    assert.equal(firstFetch.searchParams.get('since_seq'), '0')
  } finally {
    await bridge.close()
    await config.cleanup()
  }
})

async function startWorkersService(handler, options) {
  const kian = await startFakeBridge(handler)
  const config = await makeConfigDirectory({ bridgeUrl: 'http://127.0.0.1:1', kianUrl: kian.url, ...(options ?? {}) })
  const built = makeService({ env: { KIAN_DSH_CONFIG: config.configFile } })
  return { ...built, kian, config }
}

test('workers passes the live board through with no bridge token', async () => {
  const board = {
    view: 'live',
    now_ms: 1796473571310,
    offline_after_ms: 90000,
    workers: [{ id: 'mac-mini', state: 'online', last_seen_ms: 1796473571290, protocol_version: 7, description: 'macOS worker', capabilities: ['exec'], agents: [{ name: 'dsh' }], declaration_stale: false }]
  }
  const { service, kian, config } = await startWorkersService((record, response) => sendBridgeJson(response, 200, board))
  try {
    let response = await call(service, ROUTES.workers, makeRequest({ url: ROUTES.workers, headers: { 'x-dsh-kian': undefined } }))
    assert.equal(response.state.status, 403)
    assert.equal(response.json().code, 'forbidden')
    assert.equal(kian.requests.length, 0)
    response = await call(service, ROUTES.workers, makeRequest({ url: ROUTES.workers }))
    assert.equal(response.state.status, 200)
    assert.equal(response.state.headers['content-type'], 'application/json; charset=utf-8')
    assert.equal(response.state.headers['cache-control'], 'no-store')
    assert.equal(response.body(), JSON.stringify(board))
    assert.equal(kian.requests.length, 1)
    assert.equal(kian.requests[0].method, 'GET')
    assert.equal(kian.requests[0].url, '/workers')
    assert.equal(kian.requests[0].headers.authorization, undefined)
    assert.equal(kian.requests[0].headers.accept, 'application/json')
  } finally {
    await kian.close()
    await config.cleanup()
  }
})

test('workers maps upstream 404 and 503 to workers_unavailable without echoing the body', async () => {
  let calls = 0
  const { service, kian, config } = await startWorkersService((record, response) => {
    calls += 1
    sendBridgeJson(response, calls === 1 ? 404 : 503, { error: 'upstream-body-marker' })
  })
  try {
    for (const status of [404, 503]) {
      const response = await call(service, ROUTES.workers, makeRequest({ url: ROUTES.workers }))
      assert.equal(response.state.status, 503)
      const value = response.json()
      assert.equal(value.error.kind, 'workers_unavailable')
      assert.equal(value.error.retry_safe, true)
      assert.match(value.error.message, new RegExp('HTTP ' + status))
      assert.equal(response.body().includes('upstream-body-marker'), false)
    }
  } finally {
    await kian.close()
    await config.cleanup()
  }
})

test('workers answers workers_unavailable when kian_url is unreachable', async () => {
  const kian = await startFakeBridge((record, response) => sendBridgeJson(response, 200, {}))
  const url = kian.url
  await kian.close()
  const config = await makeConfigDirectory({ bridgeUrl: 'http://127.0.0.1:1', kianUrl: url })
  const { service } = makeService({ env: { KIAN_DSH_CONFIG: config.configFile } })
  try {
    const response = await call(service, ROUTES.workers, makeRequest({ url: ROUTES.workers }))
    assert.equal(response.state.status, 503)
    const value = response.json()
    assert.equal(value.error.kind, 'workers_unavailable')
    assert.equal(value.error.retry_safe, true)
    assert.match(value.error.message, /unreachable/)
  } finally {
    await config.cleanup()
  }
})

test('workers does not depend on the bridge token', async () => {
  const board = { view: 'live', now_ms: 5, offline_after_ms: 90000, workers: [] }
  const kian = await startFakeBridge((record, response) => sendBridgeJson(response, 200, board))
  const config = await makeConfigDirectory({ bridgeUrl: 'http://127.0.0.1:1', kianUrl: kian.url })
  await rm(config.tokenFile)
  const { service } = makeService({ env: { KIAN_DSH_CONFIG: config.configFile } })
  try {
    assert.equal(service.config, null)
    let response = await call(service, ROUTES.health, makeRequest({ url: ROUTES.health }))
    assert.equal(response.state.status, 503)
    assert.equal(response.json().code, 'plugin_misconfigured')
    response = await call(service, ROUTES.workers, makeRequest({ url: ROUTES.workers }))
    assert.equal(response.state.status, 200)
    assert.equal(response.body(), JSON.stringify(board))
  } finally {
    await kian.close()
    await config.cleanup()
  }
})

function sseEvent(event, id, data) {
  const lines = []
  if (event !== null) lines.push('event: ' + event)
  if (id !== null) lines.push('id: ' + id)
  lines.push('data: ' + JSON.stringify(data))
  return lines.join(NL) + NL + NL
}

async function startStatsService(handler, options) {
  const kian = await startFakeBridge(handler)
  const config = await makeConfigDirectory({ bridgeUrl: 'http://127.0.0.1:1', kianUrl: kian.url })
  const built = makeService({
    env: { KIAN_DSH_CONFIG: config.configFile },
    statsPollMs: 20,
    statsRotationWaitMs: 10000,
    statsMetricsTimeoutMs: 2000,
    ...(options ?? {})
  })
  return { ...built, kian, config }
}

test('stats folds the router session into turns, steps, tokens and cache rate', async () => {
  const sessionId = '11111111-2222-3333-4444-555555555555'
  const frames = [
    sseEvent('kian', 1, { seq: 1, ts: 1000, kind: 'input/admitted', bytes: { content: 'hi' } }),
    sseEvent('kian', 2, { seq: 2, ts: 1200, kind: 'turn/start', bytes: {} }),
    sseEvent('kian', 3, { seq: 3, ts: 3200, kind: 'turn/end', bytes: { tool_calls: 1, usage: { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200, prompt_cache_hit_tokens: 800, prompt_cache_miss_tokens: 200 } } }),
    sseEvent('done', null, {})
  ].join('')
  const { service, kian, config } = await startStatsService((record, response) => {
    if (record.url === '/metrics') {
      sendBridgeJson(response, 200, { superagent: { router_session: sessionId } })
      return
    }
    if (record.url.startsWith('/sessions/')) {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
      for (const frame of frames) response.write(frame)
      response.end()
      return
    }
    sendBridgeJson(response, 404, {})
  })
  try {
    let response = await call(service, ROUTES.stats, makeRequest({ url: ROUTES.stats, headers: { 'x-dsh-kian': undefined } }))
    assert.equal(response.state.status, 403)
    response = await call(service, ROUTES.stats, makeRequest({ url: ROUTES.stats }))
    assert.equal(response.state.status, 200)
    assert.equal(response.state.headers['content-type'], 'application/json; charset=utf-8')
    await waitFor(() => service.statsSnapshot().turns === 1 && service.statsSnapshot().steps === 2)
    const snapshot = service.statsSnapshot()
    assert.equal(snapshot.ok, true)
    assert.equal(snapshot.available, true)
    assert.equal(snapshot.session_id, sessionId)
    assert.equal(snapshot.turns, 1)
    assert.equal(snapshot.steps, 2)
    assert.deepEqual(snapshot.tokens, { input: 1000, output: 200, cache_hit: 800, cache_miss: 200, reasoning: 0, total: 1200 })
    assert.equal(snapshot.cache_hit_rate, 0.8)
    assert.equal(snapshot.tokens_per_second, 100)
    assert.ok(kian.requests.some((request) => request.url === '/metrics'))
    assert.ok(kian.requests.some((request) => request.url.startsWith('/sessions/' + sessionId + '/events')))
    assert.equal(kian.requests.some((request) => request.headers.authorization !== undefined), false)
  } finally {
    service.disposeAll()
    await kian.close()
    await config.cleanup()
  }
})

test('stats answers an unavailable snapshot when the kian read surfaces are down', async () => {
  const kian = await startFakeBridge((record, response) => sendBridgeJson(response, 200, {}))
  const url = kian.url
  await kian.close()
  const config = await makeConfigDirectory({ bridgeUrl: 'http://127.0.0.1:1', kianUrl: url })
  const { service } = makeService({
    env: { KIAN_DSH_CONFIG: config.configFile },
    statsPollMs: 20,
    statsRotationWaitMs: 20,
    statsMetricsTimeoutMs: 500
  })
  try {
    const response = await call(service, ROUTES.stats, makeRequest({ url: ROUTES.stats }))
    assert.equal(response.state.status, 200)
    const snapshot = response.json()
    assert.equal(snapshot.ok, true)
    assert.equal(snapshot.available, false)
    await waitFor(() => service.statsSnapshot().reason !== null)
    assert.equal(typeof service.statsSnapshot().reason, 'string')
  } finally {
    service.disposeAll()
    await config.cleanup()
  }
})

test('stats does not depend on the bridge token', async () => {
  const sessionId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
  const frames = [
    sseEvent('kian', 1, { seq: 1, ts: 1000, kind: 'input/admitted', bytes: {} }),
    sseEvent('done', null, {})
  ].join('')
  const { service, kian, config } = await startStatsService((record, response) => {
    if (record.url === '/metrics') {
      sendBridgeJson(response, 200, { superagent: { router_session: sessionId } })
      return
    }
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const frame of frames) response.write(frame)
    response.end()
  })
  await rm(config.tokenFile)
  try {
    const response = await call(service, ROUTES.stats, makeRequest({ url: ROUTES.stats }))
    assert.equal(response.state.status, 200)
    await waitFor(() => service.statsSnapshot().turns === 1)
    assert.equal(service.statsSnapshot().session_id, sessionId)
  } finally {
    service.disposeAll()
    await kian.close()
    await config.cleanup()
  }
})

test('runs serves normalized runs from the router/worker projection', async () => {
  const bridge = await startFakeBridge((record, response) => sendBridgeJson(response, 200, { protocol: 1 }))
  const { service, config } = await startService(bridge)
  try {
    service.statsStarted = true
    service.statsSessionId = 'router-1'
    service.statsLive = true
    service.projection.applyRouterEvent('router-1', {
      kind: 'input/admitted',
      ts: 1000,
      seq: 1,
      bytes: { content: { kian: { channel: 'dsh', event_id: 'evt-route-1' } } }
    })
    const response = await call(service, ROUTES.runs, makeRequest({ url: ROUTES.runs + '?limit=10' }))
    assert.equal(response.state.status, 200)
    const value = response.json()
    assert.equal(value.ok, true)
    assert.equal(value.available, true)
    assert.equal(value.runs.length, 1)
    assert.equal(value.runs[0].event_id, 'evt-route-1')
    assert.equal(value.runs[0].state, 'accepted')
    const denied = await call(service, ROUTES.runs, makeRequest({ url: ROUTES.runs, headers: { 'x-dsh-kian': undefined } }))
    assert.equal(denied.state.status, 403)
  } finally {
    service.disposeAll()
    await bridge.close()
    await config.cleanup()
  }
})

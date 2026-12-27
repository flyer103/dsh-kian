import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RunProjection, agentProgressDetail, progressOf } from '../lib/runs.js'
import { KianBridgeService } from '../lib/index.js'

const ROUTER = 'router-session'
const WORKER = 'worker-session'

function input(eventId, ts, channel = 'dsh') {
  return {
    kind: 'input/admitted',
    ts,
    seq: ts,
    bytes: { content: { kian: { channel, event_id: eventId, topic: channel } } }
  }
}

function toolCall(id, name, args, ts) {
  return { kind: 'tool/call', ts, seq: ts, bytes: { content: { id, name, arguments: args } } }
}

function toolResult(id, output, ts, isError = false) {
  return { kind: 'tool/result', ts, seq: ts, bytes: { content: { call_id: id, is_error: isError, output } } }
}

test('router admission, spawn_worker and reply correlate a run and its worker', () => {
  const p = new RunProjection({ now: () => 10_000 })
  p.applyRouterEvent(ROUTER, input('evt-1', 1000))
  p.applyRouterEvent(ROUTER, toolCall('call-1', 'spawn_worker', { exec_worker: 'vultr-builder', correlation: 'task-a' }, 2000))
  p.applyRouterEvent(ROUTER, { kind: 'thread/started', ts: 2050, seq: 2050, bytes: { worker: WORKER, exec_worker: 'vultr-builder', thread_id: 'th-1' } })
  p.applyRouterEvent(ROUTER, toolResult('call-1', { status: 'dispatched', worker: WORKER, exec_worker: 'vultr-builder', thread_id: 'th-1' }, 2100))
  let snap = p.snapshot({ nowMs: 5000 })
  assert.equal(snap.runs.length, 1)
  assert.equal(snap.runs[0].event_id, 'evt-1')
  assert.equal(snap.runs[0].state, 'running')
  assert.equal(snap.runs[0].workers[0].worker_id, WORKER)
  assert.equal(snap.runs[0].workers[0].exec_worker, 'vultr-builder')

  p.applyWorkerEvent(WORKER, { kind: 'session/ended', ts: 3000, seq: 3000, bytes: { reason: 'completed' } })
  snap = p.snapshot({ nowMs: 5000 })
  assert.equal(snap.runs[0].state, 'returning')
  p.applyRouterEvent(ROUTER, toolCall('call-2', 'reply', { channel: 'dsh', correlation: 'task-a' }, 4000))
  p.applyRouterEvent(ROUTER, toolResult('call-2', { message_id: 'dsh/abc' }, 4100))
  snap = p.snapshot({ nowMs: 5000 })
  assert.equal(snap.runs[0].state, 'replied')
  assert.equal(snap.runs[0].reply.message_id, 'dsh/abc')
  assert.ok(snap.runs[0].steps.some((step) => step.kind === 'spawn'))
  assert.ok(snap.runs[0].steps.some((step) => step.kind === 'reply'))
})

test('agent_status progress is projected into the run and the worker agent job', () => {
  const p = new RunProjection({ now: () => 7000 })
  p.applyRouterEvent(ROUTER, input('evt-agent', 1000))
  p.applyRouterEvent(ROUTER, toolCall('spawn', 'spawn_worker', { exec_worker: 'vultr-builder' }, 1100))
  p.applyRouterEvent(ROUTER, toolResult('spawn', { status: 'dispatched', worker: WORKER, exec_worker: 'vultr-builder' }, 1200))
  p.applyWorkerEvent(WORKER, toolCall('wc-1', 'agent_start', { agent: 'pi', cwd: '/srv/work/code/repo' }, 2000))
  p.applyWorkerEvent(WORKER, toolResult('wc-1', { status: 'started', job_id: 'job-1' }, 2050))
  p.applyWorkerEvent(WORKER, toolCall('wc-2', 'agent_status', { job_id: 'job-1', wait_ms: 10000 }, 3000))
  p.applyWorkerEvent(WORKER, toolResult('wc-2', { job_id: 'job-1', status: 'inflight', progress: { phase: 'tool', text: 'rg foo crates', at_ms: 3500, seq: 2 } }, 3550))
  let snap = p.snapshot({ nowMs: 4000 })
  let run = snap.runs[0]
  assert.equal(run.agent_jobs[0].job_id, 'job-1')
  assert.equal(run.agent_jobs[0].agent, 'pi')
  assert.equal(run.agent_jobs[0].status, 'inflight')
  assert.equal(run.agent_jobs[0].phase, 'tool')
  assert.equal(run.agent_jobs[0].text, 'rg foo crates')
  assert.equal(run.latest_step.kind, 'agent')
  assert.ok(run.latest_step.detail.includes('rg foo crates'))
  assert.ok(run.steps.some((step) => step.kind === 'agent' && step.job_id === 'job-1'))

  p.applyWorkerEvent(WORKER, toolCall('wc-3', 'agent_status', { job_id: 'job-1', wait_ms: 10000 }, 4100))
  p.applyWorkerEvent(WORKER, toolResult('wc-3', { job_id: 'job-1', status: 'done', progress: { phase: 'end', text: 'finished', at_ms: 4500, seq: 3 } }, 4550))
  snap = p.snapshot({ nowMs: 5000 })
  run = snap.runs[0]
  assert.equal(run.agent_jobs[0].status, 'done')
  assert.equal(run.agent_jobs[0].phase, 'end')
  assert.equal(run.workers[0].state, 'running')
})

test('batched DSH inputs share one batch and an independent other channel is counted', () => {
  const p = new RunProjection({ now: () => 3000 })
  p.applyRouterEvent(ROUTER, input('evt-a', 1000))
  p.applyRouterEvent(ROUTER, input('evt-b', 1100))
  p.applyRouterEvent(ROUTER, input('evt-feishu', 1200, 'feishu'))
  const snap = p.snapshot({ nowMs: 3000 })
  assert.equal(snap.runs.length, 2)
  assert.equal(snap.runs[0].batch_id, snap.runs[1].batch_id)
  assert.deepEqual(snap.other_channels.map((entry) => entry.channel), ['feishu'])
  assert.equal(snap.other_channels[0].count, 1)
})

test('progress helpers summarize phase and text honestly', () => {
  const output = { status: 'inflight', progress: { phase: 'tool', text: 'command: rg x', at_ms: 100, seq: 4 } }
  assert.deepEqual(progressOf(output), { phase: 'tool', text: 'command: rg x', at_ms: 100, seq: 4 })
  assert.equal(agentProgressDetail(output), 'tool: command: rg x')
  assert.equal(progressOf({ status: 'pending' }), null)
  assert.equal(agentProgressDetail({ status: 'pending' }), 'status=pending')
})

test('awaiting_input keeps a worker live until the async completion resumes it', () => {
  const p = new RunProjection({ now: () => 5000 })
  p.applyRouterEvent(ROUTER, input('evt-park', 1000))
  p.applyRouterEvent(ROUTER, toolCall('spawn', 'spawn_worker', { exec_worker: 'vultr-builder' }, 1100))
  p.applyRouterEvent(ROUTER, toolResult('spawn', { status: 'dispatched', worker: WORKER, exec_worker: 'vultr-builder' }, 1200))
  p.applyWorkerEvent(WORKER, toolCall('wc-start', 'agent_start', { agent: 'pi', prompt: 'implement' }, 2000))
  p.applyWorkerEvent(WORKER, toolResult('wc-start', { status: 'started', job_id: 'job-park' }, 2050))
  p.applyWorkerEvent(WORKER, { kind: 'session/ended', ts: 2100, seq: 2100, reason: 'awaiting_input', bytes: {} })
  let snap = p.snapshot({ nowMs: 3000 })
  assert.equal(snap.runs[0].workers[0].state, 'waiting')
  assert.equal(snap.runs[0].state, 'waiting')
  assert.equal(p.workers.get(WORKER).terminated, false, 'the worker stream stays open for the resume')
  p.applyWorkerEvent(WORKER, {
    kind: 'input/admitted',
    ts: 4000,
    seq: 4000,
    bytes: { content: { kian: { type: 'async_result', job_id: 'job-park', status: 'done' }, text: 'finished' } }
  })
  snap = p.snapshot({ nowMs: 5000 })
  assert.equal(snap.runs[0].workers[0].state, 'running')
})

test('host service exposes an available runs snapshot and persists run history', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-kian-runs-'))
  try {
    const service = new KianBridgeService({ now: () => 5000 })
    service.runHistoryPath = join(dir, 'dsh-kian-runs.json')
    service.statsSessionId = ROUTER
    service.statsLive = true
    service.projection.applyRouterEvent(ROUTER, input('evt-persist', 1000))
    const snapshot = service.runsSnapshot(50)
    assert.equal(snapshot.available, true)
    assert.equal(snapshot.runs.length, 1)
    assert.equal(snapshot.runs[0].event_id, 'evt-persist')
    service.saveRunHistory()

    const restarted = new KianBridgeService({ now: () => 6000 })
    restarted.runHistoryPath = join(dir, 'dsh-kian-runs.json')
    restarted.loadRunHistory()
    const restored = restarted.runsSnapshot(50)
    assert.equal(restored.runs.length, 1)
    assert.equal(restored.runs[0].event_id, 'evt-persist')
    assert.equal(restored.runs[0].recovered, true)
    assert.equal(restored.runs[0].state, 'unknown')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('run_job follows its job session and child worker through the ack reply to the verdict', () => {
  const JOB = 'job-session'
  const CHILD = 'job-child-worker'
  const p = new RunProjection({ now: () => 10_000 })
  p.applyRouterEvent(ROUTER, input('evt-job', 1000))
  p.applyRouterEvent(ROUTER, toolCall('call-job', 'run_job', { job: 'code-task', plan: { id: 'code-task', limits: {}, steps: [{ id: 'work', action: 'agent', requires: ['container'] }] } }, 1100))
  p.applyRouterEvent(ROUTER, toolResult('call-job', { run_id: 'code-task@router:x', session: JOB, plan_digest: 'sha256:x', state: 'admitted', deduplicated: false }, 1200))
  let snap = p.snapshot({ nowMs: 2000 })
  assert.equal(snap.runs[0].state, 'running')
  assert.equal(snap.runs[0].workers[0].worker_id, JOB)
  assert.equal(snap.runs[0].workers[0].exec_worker, 'job:code-task')

  p.applyWorkerEvent(JOB, {
    kind: 'thread/started',
    ts: 1500,
    seq: 4,
    bytes: {
      worker: CHILD,
      exec_worker: 'vultr-container-1',
      thread_id: 'th-job',
      job: { run: 'code-task@router:x', step: 'work', attempt: 1, candidates: ['vultr-container-1'] }
    }
  })
  snap = p.snapshot({ nowMs: 3000 })
  assert.ok(snap.runs[0].workers.some((worker) => worker.worker_id === CHILD && worker.exec_worker === 'vultr-container-1'))
  assert.ok(snap.runs[0].steps.some((step) => step.kind === 'job-step' && step.status === 'running' && /vultr-container-1/.test(step.detail)))

  p.applyRouterEvent(ROUTER, toolCall('call-reply', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: '已受理，正在排队执行' }, 1600))
  p.applyRouterEvent(ROUTER, toolResult('call-reply', { message_id: 'dsh/ack' }, 1650))
  snap = p.snapshot({ nowMs: 4000 })
  assert.equal(snap.runs[0].state, 'running', 'the ack reply does not end a run with a live job')

  p.applyWorkerEvent(CHILD, toolCall('child-1', 'agent_run', { agent: 'pi' }, 2000))
  p.applyWorkerEvent(CHILD, toolResult('child-1', { status: 'ok', text: 'implemented' }, 2100))
  p.applyWorkerEvent(CHILD, { kind: 'session/ended', ts: 2200, seq: 20, bytes: { reason: 'completed' } })
  p.applyWorkerEvent(JOB, {
    kind: 'evidence/verdict',
    ts: 2300,
    seq: 9,
    bytes: {
      gate: 'step:work',
      attempt: 0,
      passed: true,
      checks: [{ name: 'final_message_present', passed: true }, { name: 'effect_gate', passed: true, detail: 'read' }],
      job: { attempt: 1, outcome: 'succeeded', step: 'work', run: 'code-task@router:x' }
    }
  })
  p.applyWorkerEvent(JOB, {
    kind: 'evidence/verdict',
    ts: 2400,
    seq: 10,
    bytes: { gate: 'run', attempt: 0, passed: true, checks: [{ name: 'work', passed: true }], job: { outcome: 'succeeded', run: 'code-task@router:x' } }
  })
  p.applyWorkerEvent(JOB, { kind: 'session/ended', ts: 2500, seq: 11, bytes: { reason: 'completed' } })
  snap = p.snapshot({ nowMs: 5000 })
  const job = snap.runs[0].workers.find((worker) => worker.worker_id === JOB)
  assert.equal(job.state, 'done')
  assert.ok(snap.runs[0].steps.some((step) => step.kind === 'job-step' && step.status === 'done'))
  assert.equal(snap.runs[0].state, 'replied')
})

test('a run_job submitted outside an open DSH run attaches to the latest DSH run', () => {
  const JOB = 'job-session-late'
  const p = new RunProjection({ now: () => 10_000 })
  p.applyRouterEvent(ROUTER, input('evt-old', 1000))
  p.applyRouterEvent(ROUTER, toolCall('old-reply', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'answered' }, 1100))
  p.applyRouterEvent(ROUTER, toolResult('old-reply', { message_id: 'dsh/old' }, 1150))
  assert.equal(p.snapshot({ nowMs: 2000 }).runs[0].state, 'replied')

  p.applyRouterEvent(ROUTER, { kind: 'input/admitted', ts: 1200, seq: 1200, bytes: { status: 'completed', summary: { text: 'worker report' } } })
  p.applyRouterEvent(ROUTER, toolCall('job-call', 'run_job', { job: 'code-task', plan: { id: 'code-task', limits: {}, steps: [{ id: 'work', requires: ['container'] }] } }, 1300))
  p.applyRouterEvent(ROUTER, toolResult('job-call', { run_id: 'code-task@router:y', session: JOB, plan_digest: 'sha256:y', state: 'admitted' }, 1350))
  const snap = p.snapshot({ nowMs: 2000 })
  assert.equal(snap.runs.length, 1)
  assert.equal(snap.runs[0].event_id, 'evt-old')
  assert.equal(snap.runs[0].state, 'running')
  assert.ok(snap.runs[0].steps.some((step) => step.title === 'run_job'))
  assert.ok(snap.runs[0].workers.some((worker) => worker.worker_id === JOB))
})

test('thread replies attribute reply and job delivery message ids to their root thread', () => {
  const JOB = 'job-session-thread'
  const service = new KianBridgeService({ now: () => 10_000 })
  const p = service.projection
  assert.equal(service.recordThreadRoot('evt-thread-reply', 'evt-root'), true)
  p.applyRouterEvent(ROUTER, input('evt-root', 1000))
  p.applyRouterEvent(ROUTER, toolCall('root-reply', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'root answer' }, 1100))
  p.applyRouterEvent(ROUTER, toolResult('root-reply', { message_id: 'dsh/root-reply' }, 1150))
  p.applyRouterEvent(ROUTER, input('evt-thread-reply', 2000))
  p.applyRouterEvent(ROUTER, toolCall('thread-reply', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'thread answer' }, 2100))
  p.applyRouterEvent(ROUTER, toolResult('thread-reply', { message_id: 'dsh/thread-reply' }, 2150))
  let snapshot = service.threadsSnapshot()
  assert.equal(snapshot.thread_of_event['evt-thread-reply'], 'evt-root')
  assert.equal(snapshot.message_threads['dsh/root-reply'], 'evt-root')
  assert.equal(snapshot.message_threads['dsh/thread-reply'], 'evt-root')
  const threadRun = p.snapshot({ limit: 10, nowMs: 3000 }).runs.find((run) => run.event_id === 'evt-thread-reply')
  assert.deepEqual(threadRun.replyMessageIds, ['dsh/thread-reply'])

  p.applyRouterEvent(ROUTER, { kind: 'input/admitted', ts: 2200, seq: 2200, bytes: { status: 'completed', summary: { text: 'worker report' } } })
  p.applyRouterEvent(ROUTER, toolCall('job-call', 'run_job', { job: 'thread-task', plan: { id: 'thread-task', limits: {}, steps: [] } }, 2300))
  p.applyRouterEvent(ROUTER, toolResult('job-call', { run_id: 'thread-task@router:z', session: JOB }, 2350))
  p.applyWorkerEvent(JOB, {
    kind: 'channel/delivered',
    ts: 2400,
    seq: 6,
    bytes: {
      call_id: 'job:deliver:report:1',
      channel: 'dsh',
      detail: { delivery_key: 'job:deliver:thread-task:report', message_id: 'dsh/job-report' },
      target: { conversation: 'main' }
    }
  })
  snapshot = service.threadsSnapshot()
  assert.equal(snapshot.message_threads['dsh/job-report'], 'evt-root')
  const latest = p.snapshot({ limit: 10, nowMs: 3000 }).runs.find((run) => run.event_id === 'evt-thread-reply')
  assert.deepEqual(latest.deliveryMessageIds, ['dsh/job-report'])
  const job = latest.workers.find((worker) => worker.worker_id === JOB)
  assert.equal(job.state, 'running')
})

test('a DSH reply or deliver_structured made without an open run attaches to the latest DSH run', () => {
  const service = new KianBridgeService({ now: () => 10_000 })
  const p = service.projection
  service.recordThreadRoot('evt-reply', 'evt-root')
  p.applyRouterEvent(ROUTER, input('evt-root', 1000))
  p.applyRouterEvent(ROUTER, toolCall('root-reply', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'root answer' }, 1100))
  p.applyRouterEvent(ROUTER, toolResult('root-reply', { message_id: 'dsh/root-reply' }, 1150))
  p.applyRouterEvent(ROUTER, input('evt-reply', 2000))
  p.applyRouterEvent(ROUTER, toolCall('reply-a', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'first answer' }, 2100))
  p.applyRouterEvent(ROUTER, toolResult('reply-a', { message_id: 'dsh/thread-a' }, 2150))
  p.applyRouterEvent(ROUTER, { kind: 'input/admitted', ts: 2200, seq: 2200, bytes: { status: 'completed', summary: { text: 'worker report' } } })
  p.applyRouterEvent(ROUTER, toolCall('late-reply', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'late progress' }, 2300))
  p.applyRouterEvent(ROUTER, toolResult('late-reply', { message_id: 'dsh/late' }, 2350))
  p.applyRouterEvent(ROUTER, toolCall('late-structured', 'deliver_structured', { channel: 'dsh', target: { conversation: 'main' }, payload: {} }, 2400))
  p.applyRouterEvent(ROUTER, toolResult('late-structured', { message_id: 'dsh/late-structured', sections_delivered: true }, 2450))
  p.applyRouterEvent(ROUTER, toolCall('other-channel-reply', 'reply', { channel: 'mock-im', target: { user_id: 'mock-im' }, text: 'not dsh' }, 2500))
  p.applyRouterEvent(ROUTER, toolResult('other-channel-reply', { message_id: 'mock-mock-im-1' }, 2550))
  const snapshot = service.threadsSnapshot()
  assert.equal(snapshot.message_threads['dsh/thread-a'], 'evt-root')
  assert.equal(snapshot.message_threads['dsh/late'], 'evt-root')
  assert.equal(snapshot.message_threads['dsh/late-structured'], 'evt-root')
  assert.equal(snapshot.message_threads['mock-mock-im-1'], undefined)
  const run = p.snapshot({ limit: 10, nowMs: 3000 }).runs.find((entry) => entry.event_id === 'evt-reply')
  assert.deepEqual(run.replyMessageIds, ['dsh/thread-a', 'dsh/late', 'dsh/late-structured'])
})

test('thread root mappings persist to disk and survive a host restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-kian-threads-'))
  try {
    const path = join(dir, 'dsh-kian-threads.json')
    const service = new KianBridgeService({ now: () => 5000 })
    service.threadRootsPath = path
    assert.equal(service.recordThreadRoot('evt-child', 'evt-root'), true)
    assert.equal(service.recordThreadRoot('evt-grandchild', 'evt-child'), true)
    assert.equal(service.recordThreadRoot('evt-child', 'evt-other'), false)
    assert.equal(service.recordThreadRoot('evt-self', 'evt-self'), false)
    assert.equal(statSync(path).mode & 0o777, 0o600)
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')).thread_of_event, { 'evt-child': 'evt-root', 'evt-grandchild': 'evt-root' })

    const restarted = new KianBridgeService({ now: () => 6000 })
    restarted.threadRootsPath = path
    restarted.loadThreadRoots()
    assert.deepEqual(restarted.threadsSnapshot().thread_of_event, { 'evt-child': 'evt-root', 'evt-grandchild': 'evt-root' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('thread root mappings are capped at 2000 entries', () => {
  const service = new KianBridgeService({ now: () => 5000 })
  for (let index = 0; index < 2002; index += 1) service.recordThreadRoot('evt-' + index, 'root-' + index)
  assert.equal(service.threadRoots.size, 2000)
  assert.equal(service.threadRoots.has('evt-0'), false)
  assert.equal(service.threadRoots.has('evt-2001'), true)
})

test('a worker completion turn attributes its DSH reply and continuation job to the originating thread', () => {
  const JOB = 'job-session-A'
  const service = new KianBridgeService({ now: () => 10_000 })
  const p = service.projection
  p.applyRouterEvent(ROUTER, input('evt-A', 1000))
  p.applyRouterEvent(ROUTER, toolCall('job-A', 'run_job', { job: 'thread-job-A', plan: { id: 'thread-job-A', limits: {}, steps: [] } }, 1100))
  p.applyRouterEvent(ROUTER, toolResult('job-A', { run_id: 'thread-job-A@router:a', session: JOB }, 1150))
  p.applyWorkerEvent(JOB, {
    kind: 'thread/started',
    ts: 1200,
    seq: 4,
    bytes: {
      worker: 'child-A',
      exec_worker: 'vultr-container-1',
      thread_id: 'child-thread-A',
      job: { step: 'work', attempt: 1 },
      task: { content: { spawn_uid: 'child-uid-A' } }
    }
  })
  p.applyRouterEvent(ROUTER, toolCall('ack-A', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'ack A' }, 1250))
  p.applyRouterEvent(ROUTER, toolResult('ack-A', { message_id: 'dsh/ack-A' }, 1300))
  p.applyRouterEvent(ROUTER, { kind: 'turn/end', ts: 1350, seq: 1350, bytes: {} })

  p.applyRouterEvent(ROUTER, input('evt-B', 2000))
  p.applyRouterEvent(ROUTER, toolCall('ack-B', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'ack B' }, 2100))
  p.applyRouterEvent(ROUTER, toolResult('ack-B', { message_id: 'dsh/ack-B' }, 2150))
  p.applyRouterEvent(ROUTER, { kind: 'turn/end', ts: 2200, seq: 2200, bytes: {} })

  p.applyRouterEvent(ROUTER, { kind: 'input/admitted', ts: 2300, seq: 2300, bytes: { content: { spawn_uid: 'child-uid-A', status: 'completed', summary: { text: 'done' } } } })
  p.applyRouterEvent(ROUTER, toolCall('final-A', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'final A' }, 2400))
  p.applyRouterEvent(ROUTER, toolResult('final-A', { message_id: 'dsh/final-A' }, 2450))
  p.applyRouterEvent(ROUTER, toolCall('followup-A', 'run_job', { job: 'followup-A', plan: { id: 'followup-A', limits: {}, steps: [] } }, 2460))
  p.applyRouterEvent(ROUTER, toolResult('followup-A', { run_id: 'followup-A@router:x', session: 'job-session-followup' }, 2470))
  let threads = service.threadsSnapshot()
  assert.equal(threads.message_threads['dsh/ack-A'], 'evt-A')
  assert.equal(threads.message_threads['dsh/ack-B'], 'evt-B')
  assert.equal(threads.message_threads['dsh/final-A'], 'evt-A')
  const runA = p.snapshot({ limit: 10, nowMs: 3000 }).runs.find((run) => run.event_id === 'evt-A')
  const runB = p.snapshot({ limit: 10, nowMs: 3000 }).runs.find((run) => run.event_id === 'evt-B')
  assert.ok(runA.workers.some((worker) => worker.worker_id === 'job-session-followup'))
  assert.ok(runB.workers.every((worker) => worker.worker_id !== 'job-session-followup'))

  p.applyRouterEvent(ROUTER, { kind: 'turn/end', ts: 2500, seq: 2500, bytes: {} })
  p.applyRouterEvent(ROUTER, { kind: 'input/admitted', ts: 2600, seq: 2600, bytes: { content: { thread_id: 'child-thread-A', status: 'completed', summary: { text: 'done again' } } } })
  p.applyRouterEvent(ROUTER, toolCall('final-A2', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'final A again' }, 2700))
  p.applyRouterEvent(ROUTER, toolResult('final-A2', { message_id: 'dsh/final-A2' }, 2750))
  threads = service.threadsSnapshot()
  assert.equal(threads.message_threads['dsh/final-A2'], 'evt-A')

  p.applyRouterEvent(ROUTER, { kind: 'turn/end', ts: 2800, seq: 2800, bytes: {} })
  p.applyRouterEvent(ROUTER, toolCall('late-reply', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'late' }, 2900))
  p.applyRouterEvent(ROUTER, toolResult('late-reply', { message_id: 'dsh/late' }, 2950))
  threads = service.threadsSnapshot()
  assert.equal(threads.message_threads['dsh/late'], 'evt-B')
})

test('consecutive DSH replies in a batch keep the oldest open run and the next reply in order', () => {
  const service = new KianBridgeService({ now: () => 10_000 })
  const p = service.projection
  p.applyRouterEvent(ROUTER, input('evt-batch-a', 1000))
  p.applyRouterEvent(ROUTER, input('evt-batch-b', 2000))
  p.applyRouterEvent(ROUTER, toolCall('reply-batch-a', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'answer a' }, 2100))
  p.applyRouterEvent(ROUTER, toolResult('reply-batch-a', { message_id: 'dsh/batch-a' }, 2150))
  p.applyRouterEvent(ROUTER, toolCall('reply-batch-b', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'answer b' }, 2200))
  p.applyRouterEvent(ROUTER, toolResult('reply-batch-b', { message_id: 'dsh/batch-b' }, 2250))
  const threads = service.threadsSnapshot()
  assert.equal(threads.message_threads['dsh/batch-a'], 'evt-batch-a')
  assert.equal(threads.message_threads['dsh/batch-b'], 'evt-batch-b')
  const snap = p.snapshot({ limit: 10, nowMs: 3000 })
  assert.deepEqual(snap.runs.find((run) => run.event_id === 'evt-batch-a').replyMessageIds, ['dsh/batch-a'])
  assert.deepEqual(snap.runs.find((run) => run.event_id === 'evt-batch-b').replyMessageIds, ['dsh/batch-b'])
})

test('three simultaneous DSH inputs answer in admission order across the closed batch', () => {
  const service = new KianBridgeService({ now: () => 10_000 })
  const p = service.projection
  p.applyRouterEvent(ROUTER, input('evt-three-a', 1000))
  p.applyRouterEvent(ROUTER, input('evt-three-b', 2000))
  p.applyRouterEvent(ROUTER, input('evt-three-c', 3000))
  for (const [id, messageId, ts] of [['a', 'dsh/three-a', 3100], ['b', 'dsh/three-b', 3200], ['c', 'dsh/three-c', 3300]]) {
    p.applyRouterEvent(ROUTER, toolCall('reply-three-' + id, 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'answer ' + id }, ts))
    p.applyRouterEvent(ROUTER, toolResult('reply-three-' + id, { message_id: messageId }, ts + 50))
  }
  const threads = service.threadsSnapshot()
  assert.equal(threads.message_threads['dsh/three-a'], 'evt-three-a')
  assert.equal(threads.message_threads['dsh/three-b'], 'evt-three-b')
  assert.equal(threads.message_threads['dsh/three-c'], 'evt-three-c')
})

test('two worker completions in one focus get distinct DSH replies in admission order', () => {
  const service = new KianBridgeService({ now: () => 10_000 })
  const p = service.projection
  for (const [label, eventId, base] of [['a', 'evt-two-a', 1000], ['b', 'evt-two-b', 2000]]) {
    p.applyRouterEvent(ROUTER, input(eventId, base))
    p.applyRouterEvent(ROUTER, toolCall('spawn-two-' + label, 'spawn_worker', { exec_worker: 'vultr-builder', correlation: 'dsh' }, base + 100))
    p.applyRouterEvent(ROUTER, { kind: 'thread/started', ts: base + 150, seq: base + 150, bytes: { worker: 'worker-two-' + label, exec_worker: 'vultr-builder', thread_id: 'thread-two-' + label, task: { content: { spawn_uid: 'uid-two-' + label } } } })
    p.applyRouterEvent(ROUTER, toolResult('spawn-two-' + label, { worker: 'worker-two-' + label, exec_worker: 'vultr-builder', thread_id: 'thread-two-' + label }, base + 200))
    p.applyRouterEvent(ROUTER, toolCall('ack-two-' + label, 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'ack ' + label }, base + 250))
    p.applyRouterEvent(ROUTER, toolResult('ack-two-' + label, { message_id: 'dsh/ack-two-' + label }, base + 300))
  }
  p.applyRouterEvent(ROUTER, { kind: 'input/admitted', ts: 2400, seq: 2400, bytes: { content: { spawn_uid: 'uid-two-a', status: 'completed' } } })
  p.applyRouterEvent(ROUTER, { kind: 'input/admitted', ts: 2450, seq: 2450, bytes: { content: { spawn_uid: 'uid-two-b', status: 'completed' } } })
  p.applyRouterEvent(ROUTER, toolCall('final-two-a-failed', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'attempt a' }, 2470))
  p.applyRouterEvent(ROUTER, toolResult('final-two-a-failed', { error: 'transient' }, 2480, true))
  p.applyRouterEvent(ROUTER, toolCall('final-two-a', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'final a' }, 2500))
  p.applyRouterEvent(ROUTER, toolResult('final-two-a', { message_id: 'dsh/final-two-a' }, 2550))
  p.applyRouterEvent(ROUTER, toolCall('final-two-b', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'final b' }, 2600))
  p.applyRouterEvent(ROUTER, toolResult('final-two-b', { message_id: 'dsh/final-two-b' }, 2650))
  const threads = service.threadsSnapshot()
  assert.equal(threads.message_threads['dsh/ack-two-a'], 'evt-two-a')
  assert.equal(threads.message_threads['dsh/ack-two-b'], 'evt-two-b')
  assert.equal(threads.message_threads['dsh/final-two-a'], 'evt-two-a')
  assert.equal(threads.message_threads['dsh/final-two-b'], 'evt-two-b')
})

test('an origin added after another origin was replied to is served next', () => {
  const service = new KianBridgeService({ now: () => 10_000 })
  const p = service.projection
  for (const [label, eventId, base] of [['a', 'evt-late-a', 1000], ['b', 'evt-late-b', 2000]]) {
    p.applyRouterEvent(ROUTER, input(eventId, base))
    p.applyRouterEvent(ROUTER, toolCall('spawn-late-' + label, 'spawn_worker', { exec_worker: 'vultr-builder', correlation: 'dsh' }, base + 100))
    p.applyRouterEvent(ROUTER, { kind: 'thread/started', ts: base + 150, seq: base + 150, bytes: { worker: 'worker-late-' + label, exec_worker: 'vultr-builder', thread_id: 'thread-late-' + label, task: { content: { spawn_uid: 'uid-late-' + label } } } })
    p.applyRouterEvent(ROUTER, toolResult('spawn-late-' + label, { worker: 'worker-late-' + label, exec_worker: 'vultr-builder', thread_id: 'thread-late-' + label }, base + 200))
    p.applyRouterEvent(ROUTER, toolCall('ack-late-' + label, 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'ack ' + label }, base + 250))
    p.applyRouterEvent(ROUTER, toolResult('ack-late-' + label, { message_id: 'dsh/ack-late-' + label }, base + 300))
  }
  p.applyRouterEvent(ROUTER, { kind: 'input/admitted', ts: 2400, seq: 2400, bytes: { content: { spawn_uid: 'uid-late-b', status: 'completed' } } })
  p.applyRouterEvent(ROUTER, toolCall('final-late-b', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'final b' }, 2450))
  p.applyRouterEvent(ROUTER, toolResult('final-late-b', { message_id: 'dsh/final-late-b' }, 2500))
  p.applyRouterEvent(ROUTER, { kind: 'input/admitted', ts: 2600, seq: 2600, bytes: { content: { spawn_uid: 'uid-late-a', status: 'completed' } } })
  p.applyRouterEvent(ROUTER, toolCall('final-late-a', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'final a' }, 2650))
  p.applyRouterEvent(ROUTER, toolResult('final-late-a', { message_id: 'dsh/final-late-a' }, 2700))
  const threads = service.threadsSnapshot()
  assert.equal(threads.message_threads['dsh/ack-late-a'], 'evt-late-a')
  assert.equal(threads.message_threads['dsh/ack-late-b'], 'evt-late-b')
  assert.equal(threads.message_threads['dsh/final-late-b'], 'evt-late-b')
  assert.equal(threads.message_threads['dsh/final-late-a'], 'evt-late-a')
})

test('a worker completion attributes its DSH reply to the spawner even while another DSH run is open', () => {
  const service = new KianBridgeService({ now: () => 10_000 })
  const p = service.projection
  p.applyRouterEvent(ROUTER, input('evt-owner', 1000))
  p.applyRouterEvent(ROUTER, toolCall('spawn-owner', 'spawn_worker', { exec_worker: 'vultr-builder', correlation: 'dsh' }, 1100))
  p.applyRouterEvent(ROUTER, { kind: 'thread/started', ts: 1150, seq: 1150, bytes: { worker: 'worker-owner', exec_worker: 'vultr-builder', thread_id: 'thread-owner', task: { content: { spawn_uid: 'spawn-uid-owner' } } } })
  p.applyRouterEvent(ROUTER, toolResult('spawn-owner', { worker: 'worker-owner', exec_worker: 'vultr-builder', thread_id: 'thread-owner' }, 1200))
  p.applyRouterEvent(ROUTER, toolCall('ack-owner', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'ack' }, 1250))
  p.applyRouterEvent(ROUTER, toolResult('ack-owner', { message_id: 'dsh/ack-owner' }, 1300))
  p.applyRouterEvent(ROUTER, { kind: 'turn/end', ts: 1350, seq: 1350, bytes: { tool_calls: 1 } })
  p.applyRouterEvent(ROUTER, input('evt-newer', 2000))
  p.applyRouterEvent(ROUTER, { kind: 'input/admitted', ts: 2300, seq: 2300, bytes: { content: { spawn_uid: 'spawn-uid-owner', status: 'completed', summary: { text: 'done' } } } })
  p.applyRouterEvent(ROUTER, toolCall('final-owner', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'final' }, 2400))
  p.applyRouterEvent(ROUTER, toolResult('final-owner', { message_id: 'dsh/final-owner' }, 2450))
  let threads = service.threadsSnapshot()
  assert.equal(threads.message_threads['dsh/final-owner'], 'evt-owner')
  let snap = p.snapshot({ limit: 10, nowMs: 3000 })
  assert.deepEqual(snap.runs.find((run) => run.event_id === 'evt-owner').replyMessageIds, ['dsh/ack-owner', 'dsh/final-owner'])
  assert.deepEqual(snap.runs.find((run) => run.event_id === 'evt-newer').replyMessageIds, [])

  p.applyRouterEvent(ROUTER, { kind: 'turn/end', ts: 2500, seq: 2500, bytes: { tool_calls: 1 } })
  p.applyRouterEvent(ROUTER, { kind: 'turn/end', ts: 2550, seq: 2550, bytes: { outcome: 'final_answer' } })
  p.applyRouterEvent(ROUTER, toolCall('reply-newer', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'answer' }, 2600))
  p.applyRouterEvent(ROUTER, toolResult('reply-newer', { message_id: 'dsh/reply-newer' }, 2650))
  threads = service.threadsSnapshot()
  assert.equal(threads.message_threads['dsh/reply-newer'], 'evt-newer')
})

test('thread message mapping is rebuilt from persisted run history after a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-kian-thread-history-'))
  try {
    const runsPath = join(dir, 'dsh-kian-runs.json')
    const threadsPath = join(dir, 'dsh-kian-threads.json')
    const service = new KianBridgeService({ now: () => 5000 })
    service.runHistoryPath = runsPath
    service.threadRootsPath = threadsPath
    service.recordThreadRoot('evt-child', 'evt-root')
    const p = service.projection
    p.applyRouterEvent(ROUTER, input('evt-root', 1000))
    p.applyRouterEvent(ROUTER, toolCall('ack-root', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'ack' }, 1100))
    p.applyRouterEvent(ROUTER, toolResult('ack-root', { message_id: 'dsh/ack-root' }, 1150))
    p.applyRouterEvent(ROUTER, toolCall('job-root', 'run_job', { job: 'persist-job', plan: { id: 'persist-job', limits: {}, steps: [] } }, 1160))
    p.applyRouterEvent(ROUTER, toolResult('job-root', { run_id: 'persist-job@router:p', session: 'job-persist' }, 1170))
    p.applyWorkerEvent('job-persist', { kind: 'channel/delivered', ts: 1200, seq: 4, bytes: { channel: 'dsh', detail: { message_id: 'dsh/job-report' } } })
    p.applyRouterEvent(ROUTER, input('evt-child', 2000))
    p.applyRouterEvent(ROUTER, toolCall('ack-child', 'reply', { channel: 'dsh', target: { conversation: 'main' }, text: 'ack child' }, 2100))
    p.applyRouterEvent(ROUTER, toolResult('ack-child', { message_id: 'dsh/ack-child' }, 2150))
    service.saveRunHistory()

    const restarted = new KianBridgeService({ now: () => 6000 })
    restarted.runHistoryPath = runsPath
    restarted.threadRootsPath = threadsPath
    restarted.loadRunHistory()
    restarted.loadThreadRoots()
    const snapshot = restarted.threadsSnapshot()
    assert.equal(snapshot.thread_of_event['evt-child'], 'evt-root')
    assert.equal(snapshot.message_threads['dsh/ack-root'], 'evt-root')
    assert.equal(snapshot.message_threads['dsh/job-report'], 'evt-root')
    assert.equal(snapshot.message_threads['dsh/ack-child'], 'evt-root')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

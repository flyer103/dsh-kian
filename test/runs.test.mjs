import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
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

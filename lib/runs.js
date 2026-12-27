/**
 * Run projection for the Kian panel.
 *
 * Pure state machine over kian session events. The host feeds router events
 * (from the resident router session) and worker events (from each discovered
 * worker session); the client receives normalized run views. No kian wire
 * change is needed for this projection.
 */

const MAX_STEPS_PER_RUN = 200
const MAX_TEXT_CHARS = 220
const OTHER_CHANNEL_WINDOW_MS = 10 * 60 * 1000
const TERMINAL_JOB_STATUSES = new Set(['done', 'cancelled', 'abandoned'])

export function truncateText(value, max = MAX_TEXT_CHARS) {
  if (value === null || value === undefined) return ''
  const text = String(value).replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  return text.slice(0, Math.max(1, max - 1)) + '…'
}

function shortPath(value) {
  if (typeof value !== 'string' || value === '') return ''
  const parts = value.split('/').filter(Boolean)
  return parts.slice(-2).join('/')
}

function contentOf(bytes) {
  const value = bytes && typeof bytes === 'object' ? bytes.content : null
  return value && typeof value === 'object' ? value : {}
}

function textOfContent(content) {
  if (content === null || content === undefined) return ''
  if (typeof content === 'string') return content
  if (typeof content === 'object' && typeof content.text === 'string') return content.text
  return ''
}

function summarizeToolArgs(name, args) {
  if (args === null || typeof args !== 'object') return ''
  if (name === 'spawn_worker') {
    return ['worker=' + truncateText(args.exec_worker, 60), args.correlation ? 'correlation=' + truncateText(args.correlation, 60) : ''].filter(Boolean).join(' · ')
  }
  if (name === 'reply') return ['channel=' + truncateText(args.channel, 40), args.correlation ? 'correlation=' + truncateText(args.correlation, 60) : ''].filter(Boolean).join(' · ')
  if (name === 'recall_thread' || name === 'thread_status') return 'thread=' + truncateText(args.thread_id, 48)
  if (name === 'agent_start' || name === 'agent_run') {
    return ['agent=' + truncateText(args.agent, 40), args.cwd ? 'cwd=' + shortPath(args.cwd) : '', args.session_id ? 'resume' : ''].filter(Boolean).join(' · ')
  }
  if (name === 'agent_status' || name === 'stop') return 'job=' + truncateText(args.job_id, 48)
  if (name === 'fs_read' || name === 'fs_write' || name === 'fs_list') return truncateText(args.path || args.dir || '', 120)
  if (name === 'exec') {
    const command = Array.isArray(args.argv) ? args.argv.join(' ') : args.command || args.cmd || ''
    return truncateText(command, 120)
  }
  const keys = Object.keys(args).slice(0, 3)
  return keys.map((key) => key + '=' + truncateText(typeof args[key] === 'string' ? args[key] : JSON.stringify(args[key]), 50)).join(' · ')
}

function summarizeToolOutput(name, output, isError) {
  if (isError) {
    if (output && typeof output === 'object') return truncateText(output.error || output.message || JSON.stringify(output))
    return truncateText(output)
  }
  if (output === null || output === undefined) return ''
  if (typeof output === 'string') return truncateText(output)
  if (typeof output !== 'object') return truncateText(output)
  if (name === 'spawn_worker') {
    return ['status=' + truncateText(output.status, 30), output.worker ? 'worker=' + truncateText(output.worker, 48) : '', output.thread_id ? 'thread=' + truncateText(output.thread_id, 48) : '', output.error ? truncateText(output.error) : ''].filter(Boolean).join(' · ')
  }
  if (name === 'reply') return output.message_id ? 'message_id=' + truncateText(output.message_id, 80) : truncateText(output.error || 'reply')
  if (name === 'agent_list') {
    const agents = Array.isArray(output.agents) ? output.agents.map((a) => (a && typeof a === 'object' ? a.name : a)).filter(Boolean) : []
    return truncateText(agents.join(', '))
  }
  if (name === 'agent_start') return ['job=' + truncateText(output.job_id, 48), 'status=' + truncateText(output.status, 30)].filter(Boolean).join(' · ')
  if (name === 'agent_status') return agentProgressDetail(output)
  if (name === 'fs_read') return typeof output.content === 'string' ? 'read ' + output.content.length + ' chars' : ''
  if (name === 'exec') return ['exit=' + (output.exit_code === undefined ? '?' : output.exit_code), output.stdout ? truncateText(output.stdout, 100) : ''].filter(Boolean).join(' · ')
  if (typeof output.text === 'string') return truncateText(output.text)
  if (typeof output.summary === 'string') return truncateText(output.summary)
  if (typeof output.error === 'string') return truncateText(output.error)
  return truncateText(JSON.stringify(output))
}

export function progressOf(output) {
  if (!output || typeof output !== 'object') return null
  const progress = output.progress
  if (!progress || typeof progress !== 'object') return null
  return {
    phase: typeof progress.phase === 'string' ? progress.phase : '',
    text: truncateText(progress.text || '', 260),
    at_ms: Number.isFinite(progress.at_ms) ? progress.at_ms : null,
    seq: Number.isFinite(progress.seq) ? progress.seq : null
  }
}

export function agentProgressDetail(output) {
  const progress = progressOf(output)
  const status = output && typeof output.status === 'string' ? output.status : ''
  if (progress === null) return status === '' ? '' : 'status=' + truncateText(status, 40)
  return [progress.phase ? progress.phase + ':' : '', progress.text, status && status !== 'inflight' ? '[' + truncateText(status, 30) + ']' : ''].filter(Boolean).join(' ').trim()
}

function stepView(step) {
  const view = {
    id: step.id,
    layer: step.layer,
    kind: step.kind,
    title: step.title,
    detail: step.detail || '',
    status: step.status,
    started_at_ms: step.started_at_ms,
    ended_at_ms: step.ended_at_ms ?? null
  }
  if (step.worker_id) view.worker_id = step.worker_id
  if (step.exec_worker) view.exec_worker = step.exec_worker
  if (step.phase) view.phase = step.phase
  if (step.job_status) view.job_status = step.job_status
  if (step.job_id) view.job_id = step.job_id
  return view
}

function spawnUidOf(bytes) {
  if (bytes === null || typeof bytes !== 'object') return ''
  if (typeof bytes.spawn_uid === 'string' && bytes.spawn_uid !== '') return bytes.spawn_uid
  const task = bytes.task !== null && typeof bytes.task === 'object' ? bytes.task : null
  const content = task !== null && task.content !== null && typeof task.content === 'object' ? task.content : null
  return content !== null && typeof content.spawn_uid === 'string' ? content.spawn_uid : ''
}

function jobView(job) {
  return {
    job_id: job.job_id,
    agent: job.agent || '',
    status: job.status || 'unknown',
    phase: job.phase || '',
    text: job.text || '',
    at_ms: job.at_ms ?? null,
    started_at_ms: job.started_at_ms,
    updated_at_ms: job.updated_at_ms,
    session_id: job.session_id || null
  }
}

export class RunProjection {
  constructor(options = {}) {
    this.runs = new Map()
    this.openRunIds = []
    this.turnOriginRunIds = new Set()
    this.originServedRunIds = new Set()
    this.routerStepsByCall = new Map()
    this.workers = new Map()
    this.routerSessionId = null
    this.otherChannels = new Map()
    this.batchCounter = 0
    this.currentBatchId = null
    this.updatedAtMs = 0
    this.clock = options.now ?? Date.now
  }

  touch(ts) {
    if (Number.isFinite(ts) && ts > this.updatedAtMs) this.updatedAtMs = ts
  }

  noteOtherChannel(channel, ts) {
    if (typeof channel !== 'string' || channel === '') return
    let entry = this.otherChannels.get(channel)
    if (entry === undefined) {
      entry = { channel, times: [] }
      this.otherChannels.set(channel, entry)
    }
    if (Number.isFinite(ts)) entry.times.push(ts)
    const cutoff = (Number.isFinite(ts) ? ts : this.clock()) - OTHER_CHANNEL_WINDOW_MS
    entry.times = entry.times.filter((t) => t >= cutoff).slice(-50)
  }

  admitDshRun(eventId, ts) {
    if (typeof eventId !== 'string' || eventId === '') return null
    this.clearOriginFocus()
    let run = this.runs.get(eventId)
    if (run !== undefined) {
      if (!run.admitted_at_ms && Number.isFinite(ts)) run.admitted_at_ms = ts
      return run
    }
    if (this.currentBatchId === null) {
      this.batchCounter += 1
      this.currentBatchId = 'batch-' + this.batchCounter
    }
    run = {
      event_id: eventId,
      batch_id: this.currentBatchId,
      router_session_id: this.routerSessionId,
      admitted_at_ms: Number.isFinite(ts) ? ts : this.clock(),
      routerSteps: [],
      workerIds: new Set(),
      reply: null,
      replyMessageIds: []
    }
    this.runs.set(eventId, run)
    this.openRunIds.push(eventId)
    this.touch(ts)
    return run
  }

  registerWorker(workerId, meta, runIds) {
    if (typeof workerId !== 'string' || workerId === '') return
    let fold = this.workers.get(workerId)
    if (fold === undefined) {
      fold = {
        worker_id: workerId,
        exec_worker: meta.exec_worker || '',
        thread_id: meta.thread_id || '',
        spawn_uid: typeof meta.spawn_uid === 'string' ? meta.spawn_uid : '',
        sinceSeq: 0,
        steps: [],
        stepsByCall: new Map(),
        agentJobs: new Map(),
        state: 'running',
        started_at_ms: Number.isFinite(meta.started_at_ms) ? meta.started_at_ms : this.clock(),
        updated_at_ms: Number.isFinite(meta.started_at_ms) ? meta.started_at_ms : this.clock(),
        terminated: false
      }
      this.workers.set(workerId, fold)
    } else {
      if (meta.exec_worker && !fold.exec_worker) fold.exec_worker = meta.exec_worker
      if (meta.thread_id && !fold.thread_id) fold.thread_id = meta.thread_id
      if (meta.spawn_uid && !fold.spawn_uid) fold.spawn_uid = meta.spawn_uid
    }
    for (const runId of runIds) {
      const run = this.runs.get(runId)
      if (run !== undefined) run.workerIds.add(workerId)
    }
  }

  registerJob(sessionId, meta, runIds) {
    if (typeof sessionId !== 'string' || sessionId === '') return
    let fold = this.workers.get(sessionId)
    if (fold === undefined) {
      const label = typeof meta.job === 'string' && meta.job !== '' ? meta.job : sessionId.slice(0, 8)
      fold = {
        worker_id: sessionId,
        kind: 'job',
        exec_worker: 'job:' + label,
        thread_id: typeof meta.run_id === 'string' ? meta.run_id : sessionId,
        sinceSeq: 0,
        steps: [],
        stepsByCall: new Map(),
        agentJobs: new Map(),
        jobSteps: new Map(),
        jobRunIds: new Set(),
        deliveryMessageIds: [],
        state: 'running',
        started_at_ms: this.clock(),
        updated_at_ms: this.clock(),
        terminated: false
      }
      this.workers.set(sessionId, fold)
    }
    for (const runId of runIds) {
      fold.jobRunIds.add(runId)
      const run = this.runs.get(runId)
      if (run !== undefined) run.workerIds.add(sessionId)
    }
    this.touch(this.clock())
  }

  closeOpenRuns(runIds) {
    if (!Array.isArray(runIds) || runIds.length === 0) return
    const closing = new Set(runIds)
    this.openRunIds = this.openRunIds.filter((id) => !closing.has(id))
    if (this.openRunIds.length === 0) this.currentBatchId = null
  }

  noteWorkerCompletion(spawnUid, threadId) {
    const uid = typeof spawnUid === 'string' ? spawnUid : ''
    const thread = typeof threadId === 'string' ? threadId : ''
    if (uid === '' && thread === '') return
    for (const fold of this.workers.values()) {
      const matched = (uid !== '' && fold.spawn_uid === uid) || (thread !== '' && fold.thread_id === thread)
      if (!matched) continue
      for (const run of this.runs.values()) {
        if (run.workerIds.has(fold.worker_id)) this.turnOriginRunIds.add(run.event_id)
      }
    }
  }

  clearOriginFocus() {
    this.turnOriginRunIds.clear()
    this.originServedRunIds.clear()
  }

  originReplyRunIds(originRunIds) {
    const sorted = [...originRunIds].sort((left, right) => {
      const leftRun = this.runs.get(left)
      const rightRun = this.runs.get(right)
      return (leftRun === undefined ? 0 : leftRun.admitted_at_ms) - (rightRun === undefined ? 0 : rightRun.admitted_at_ms)
    })
    for (const runId of sorted) {
      if (!this.originServedRunIds.has(runId)) return [runId]
    }
    this.originServedRunIds.clear()
    return [sorted[0]]
  }

  applyRouterEvent(sessionId, event) {
    if (event === null || typeof event !== 'object') return
    this.routerSessionId = sessionId
    const bytes = event.bytes && typeof event.bytes === 'object' ? event.bytes : {}
    const ts = Number.isFinite(event.ts) ? event.ts : null
    const kind = event.kind
    if (kind === 'session/ended' || kind === 'session/created') {
      this.clearOriginFocus()
      return
    }
    if (kind === 'turn/end') {
      const toolCalls = Number.isFinite(bytes.tool_calls) ? bytes.tool_calls : 0
      if (toolCalls === 0) this.clearOriginFocus()
      return
    }
    if (kind === 'input/admitted') {
      const content = bytes.content
      const wrapper = content && typeof content === 'object' ? content.kian : null
      if (wrapper && typeof wrapper === 'object' && typeof wrapper.channel === 'string') {
        if (wrapper.channel === 'dsh' && typeof wrapper.event_id === 'string') {
          this.admitDshRun(wrapper.event_id, ts)
        } else if (wrapper.channel !== 'dsh') {
          this.noteOtherChannel(wrapper.channel, ts)
        }
      } else if (content !== null && typeof content === 'object') {
        this.noteWorkerCompletion(content.spawn_uid, content.thread_id)
      }
      return
    }
    if (kind === 'tool/call') {
      const content = contentOf(bytes)
      if (typeof content.name !== 'string' || typeof content.id !== 'string') return
      const name = content.name
      const argumentsObject = content.arguments !== null && typeof content.arguments === 'object' ? content.arguments : {}
      const isDshDelivery = (name === 'reply' || name === 'deliver_structured') && argumentsObject.channel === 'dsh'
      if ((name === 'reply' || name === 'deliver_structured') && !isDshDelivery) return
      const originRunIds = [...this.turnOriginRunIds].filter((runId) => this.runs.has(runId))
      let runIds = [...this.openRunIds]
      let closeRunIds = []
      let fromOrigin = false
      if (originRunIds.length > 0) {
        if (isDshDelivery) {
          runIds = this.originReplyRunIds(originRunIds)
          fromOrigin = true
        } else {
          runIds = originRunIds
        }
      } else if (runIds.length === 0) {
        if (name !== 'run_job' && !isDshDelivery) return
        let target = null
        if (isDshDelivery) {
          for (const run of this.runs.values()) {
            if (run.reply !== null) continue
            if (target === null || run.admitted_at_ms < target.admitted_at_ms) target = run
          }
        }
        if (target === null) {
          for (const run of this.runs.values()) {
            if (target === null || run.admitted_at_ms > target.admitted_at_ms) target = run
          }
        }
        if (target === null) return
        runIds = [target.event_id]
      } else if (isDshDelivery) {
        runIds = [this.openRunIds[0]]
        closeRunIds = [...this.openRunIds]
      }
      const layer = 'router'
      const stepKind = name === 'spawn_worker' ? 'spawn' : name === 'reply' ? 'reply' : 'tool'
      const step = {
        id: content.id,
        layer,
        kind: stepKind,
        title: name,
        detail: summarizeToolArgs(name, content.arguments),
        status: 'running',
        started_at_ms: ts ?? this.clock()
      }
      this.routerStepsByCall.set(content.id, { runIds, closeRunIds, fromOrigin, step, toolName: name, arguments: content.arguments })
      for (const runId of runIds) {
        const run = this.runs.get(runId)
        if (run !== undefined) run.routerSteps.push(step)
      }
      this.touch(ts)
      return
    }
    if (kind === 'tool/result') {
      const content = contentOf(bytes)
      if (typeof content.call_id !== 'string') return
      const call = this.routerStepsByCall.get(content.call_id)
      if (call === undefined) return
      const isError = content.is_error === true
      const output = content.output
      const step = call.step
      step.status = isError ? 'failed' : 'done'
      step.ended_at_ms = ts ?? this.clock()
      step.detail = summarizeToolOutput(call.toolName, output, isError)
      if (!isError && call.toolName === 'spawn_worker' && output && typeof output === 'object' && typeof output.worker === 'string') {
        this.registerWorker(output.worker, { exec_worker: output.exec_worker, thread_id: output.thread_id, started_at_ms: step.started_at_ms }, call.runIds)
      }
      if (!isError && (call.toolName === 'reply' || call.toolName === 'deliver_structured') && output && typeof output === 'object' && typeof output.message_id === 'string') {
        for (const runId of call.runIds) {
          const run = this.runs.get(runId)
          if (run === undefined) continue
          run.reply = { message_id: output.message_id, replied_at_ms: ts ?? this.clock() }
          if (!Array.isArray(run.replyMessageIds)) run.replyMessageIds = []
          if (!run.replyMessageIds.includes(output.message_id)) run.replyMessageIds.push(output.message_id)
        }
        const closing = Array.isArray(call.closeRunIds) && call.closeRunIds.length > 0 ? call.closeRunIds : call.runIds
        this.closeOpenRuns(closing)
        if (call.fromOrigin === true) {
          for (const runId of call.runIds) this.originServedRunIds.add(runId)
        }
      }
      if (!isError && call.toolName === 'run_job' && output && typeof output === 'object' && typeof output.session === 'string') {
        this.registerJob(output.session, { job: call.arguments && call.arguments.job, run_id: output.run_id }, call.runIds)
      }
      this.routerStepsByCall.delete(content.call_id)
      this.touch(ts)
      return
    }
    if (kind === 'thread/started') {
      if (typeof bytes.worker === 'string') {
        this.registerWorker(bytes.worker, { exec_worker: bytes.exec_worker, thread_id: bytes.thread_id, spawn_uid: spawnUidOf(bytes), started_at_ms: ts }, [...this.openRunIds])
        this.touch(ts)
      }
    }
  }

  applyWorkerEvent(workerId, event) {
    const fold = this.workers.get(workerId)
    if (fold === undefined || event === null || typeof event !== 'object') return
    if (Number.isSafeInteger(event.seq) && event.seq > fold.sinceSeq) fold.sinceSeq = event.seq
    const bytes = event.bytes && typeof event.bytes === 'object' ? event.bytes : {}
    const ts = Number.isFinite(event.ts) ? event.ts : this.clock()
    fold.updated_at_ms = Math.max(fold.updated_at_ms || 0, ts)
    this.touch(ts)
    const kind = event.kind
    if (fold.kind === 'job') {
      this.applyJobEvent(fold, event, bytes, ts)
      return
    }
    if (kind !== 'session/ended' && fold.state === 'waiting') fold.state = 'running'
    if (kind === 'tool/call') {
      const content = contentOf(bytes)
      if (typeof content.name !== 'string' || typeof content.id !== 'string') return
      const name = content.name
      if (name === 'agent_status') {
        const jobId = content.arguments && content.arguments.job_id
        for (const existing of fold.steps) {
          if (existing.kind === 'agent' && existing.status === 'running' && existing.job_id === jobId) existing.status = 'done'
        }
      }
      const isAgent = name === 'agent_start' || name === 'agent_run' || name === 'agent_status'
      const step = {
        id: content.id,
        layer: 'worker',
        worker_id: workerId,
        exec_worker: fold.exec_worker,
        kind: isAgent ? 'agent' : 'tool',
        title: name + (name === 'agent_start' || name === 'agent_run' ? '(' + (content.arguments && content.arguments.agent ? content.arguments.agent : 'agent') + ')' : ''),
        detail: summarizeToolArgs(name, content.arguments),
        status: 'running',
        started_at_ms: ts
      }
      if (name === 'agent_start' || name === 'agent_run') step.agent = content.arguments && content.arguments.agent ? String(content.arguments.agent) : ''
      if (name === 'agent_status' && content.arguments && typeof content.arguments.job_id === 'string') step.job_id = content.arguments.job_id
      fold.stepsByCall.set(content.id, step)
      fold.steps.push(step)
      if (fold.steps.length > MAX_STEPS_PER_RUN * 2) fold.steps = fold.steps.slice(-MAX_STEPS_PER_RUN)
      return
    }
    if (kind === 'tool/result') {
      const content = contentOf(bytes)
      if (typeof content.call_id !== 'string') return
      const step = fold.stepsByCall.get(content.call_id)
      if (step === undefined) return
      const isError = content.is_error === true
      const output = content.output
      step.status = isError ? 'failed' : 'done'
      step.ended_at_ms = ts
      step.detail = summarizeToolOutput(step.title.startsWith('agent_status') ? 'agent_status' : step.title.replace(/\(.*$/, ''), output, isError)
      if (step.title.startsWith('agent_status') && output && typeof output === 'object') {
        const progress = progressOf(output)
        const status = typeof output.status === 'string' ? output.status : ''
        if (progress !== null) {
          step.phase = progress.phase
          step.detail = agentProgressDetail(output)
        }
        step.job_status = status
        step.job_id = typeof output.job_id === 'string' ? output.job_id : step.job_id
        if (step.job_id && status !== '') step.status = isError ? 'failed' : (TERMINAL_JOB_STATUSES.has(status) ? 'done' : 'running')
        if (step.job_id) {
          let job = fold.agentJobs.get(step.job_id)
          if (job === undefined) {
            job = { job_id: step.job_id, agent: step.agent || '', started_at_ms: step.started_at_ms, updated_at_ms: ts }
            fold.agentJobs.set(step.job_id, job)
          }
          job.status = status || job.status || 'unknown'
          job.updated_at_ms = ts
          if (progress !== null) {
            job.phase = progress.phase
            job.text = progress.text
            job.at_ms = progress.at_ms
          }
          if (typeof output.session_id === 'string') job.session_id = output.session_id
        }
      } else if (step.kind === 'agent' && step.title.startsWith('agent_start') && output && typeof output === 'object' && typeof output.job_id === 'string') {
        const job = { job_id: output.job_id, agent: step.agent || '', status: 'pending', phase: '', text: '', started_at_ms: step.started_at_ms, updated_at_ms: ts, session_id: typeof output.session_id === 'string' ? output.session_id : null }
        fold.agentJobs.set(output.job_id, job)
        step.job_id = output.job_id
        step.detail = 'job=' + truncateText(output.job_id, 48)
      }
      fold.stepsByCall.delete(content.call_id)
      return
    }
    if (kind === 'assistant/message') {
      const content = bytes.content
      const text = textOfContent(content)
      if (text.trim() === '') return
      fold.steps.push({
        id: 'message-' + event.seq,
        layer: 'worker',
        worker_id: workerId,
        exec_worker: fold.exec_worker,
        kind: 'message',
        title: 'Worker update',
        detail: truncateText(text),
        status: 'done',
        started_at_ms: ts,
        ended_at_ms: ts
      })
      if (fold.steps.length > MAX_STEPS_PER_RUN * 2) fold.steps = fold.steps.slice(-MAX_STEPS_PER_RUN)
      return
    }
    if (kind === 'session/ended') {
      const reason = typeof event.reason === 'string' ? event.reason : (typeof bytes.reason === 'string' ? bytes.reason : '')
      if (reason === 'awaiting_input' || reason === 'awaiting_budget') {
        // A parked worker is resumable: keep the stream and the run active
        // so the async completion's wake-up events are still observed.
        fold.state = 'waiting'
        fold.terminated = false
        return
      }
      fold.state = reason === 'failed' || reason === 'cancelled' ? 'failed' : 'done'
      fold.terminated = true
      fold.ended_at_ms = ts
      for (const step of fold.steps) {
        if (step.status === 'running') step.status = 'failed'
      }
      for (const job of fold.agentJobs.values()) {
        if (!TERMINAL_JOB_STATUSES.has(job.status)) {
          job.status = 'unknown'
          job.updated_at_ms = ts
        }
      }
    }
  }

  applyJobEvent(fold, event, bytes, ts) {
    const kind = event.kind
    if (kind === 'channel/delivered') {
      const detail = bytes.detail !== null && typeof bytes.detail === 'object' ? bytes.detail : {}
      const messageId = typeof detail.message_id === 'string' ? detail.message_id : (typeof bytes.message_id === 'string' ? bytes.message_id : '')
      if (messageId !== '' && (bytes.channel === 'dsh' || messageId.startsWith('dsh/'))) {
        if (!Array.isArray(fold.deliveryMessageIds)) fold.deliveryMessageIds = []
        if (!fold.deliveryMessageIds.includes(messageId)) fold.deliveryMessageIds.push(messageId)
      }
      return
    }
    if (kind === 'thread/started') {
      const job = bytes.job && typeof bytes.job === 'object' ? bytes.job : {}
      const stepId = typeof job.step === 'string' ? job.step : ''
      const attempt = Number.isSafeInteger(job.attempt) ? job.attempt : 1
      if (stepId !== '') {
        const key = stepId + ':' + attempt
        let step = fold.jobSteps.get(key)
        if (step === undefined) {
          step = {
            id: 'job-step:' + key,
            layer: 'worker',
            kind: 'job-step',
            title: 'job step ' + stepId,
            detail: '',
            status: 'running',
            started_at_ms: ts,
            ended_at_ms: null,
            job_step: stepId,
            job_attempt: attempt
          }
          fold.jobSteps.set(key, step)
          fold.steps.push(step)
        }
        step.status = 'running'
        step.started_at_ms = ts
        step.ended_at_ms = null
        const candidates = Array.isArray(job.candidates) ? job.candidates.join(', ') : ''
        step.detail = [
          bytes.exec_worker ? 'worker=' + truncateText(bytes.exec_worker, 60) : '',
          candidates ? 'candidates=' + truncateText(candidates, 80) : ''
        ].filter(Boolean).join(' · ')
      }
      if (typeof bytes.worker === 'string') {
        this.registerWorker(bytes.worker, { exec_worker: bytes.exec_worker, thread_id: bytes.thread_id, spawn_uid: spawnUidOf(bytes), started_at_ms: ts }, [...fold.jobRunIds])
      }
      return
    }
    if (kind === 'evidence/verdict') {
      const gate = typeof bytes.gate === 'string' ? bytes.gate : ''
      const job = bytes.job && typeof bytes.job === 'object' ? bytes.job : {}
      const checks = Array.isArray(bytes.checks) ? bytes.checks : []
      const detail = checks.map((check) => {
        const name = check && typeof check.name === 'string' ? check.name : 'check'
        const text = check && typeof check.detail === 'string' && check.detail !== '' ? '(' + check.detail + ')' : ''
        return name + text
      }).join(' · ')
      if (gate.startsWith('step:')) {
        const stepId = gate.slice(5)
        const attempt = Number.isSafeInteger(job.attempt) ? job.attempt : 1
        const key = stepId + ':' + attempt
        let step = fold.jobSteps.get(key)
        if (step === undefined) {
          step = {
            id: 'job-step:' + key,
            layer: 'worker',
            kind: 'job-step',
            title: 'job step ' + stepId,
            detail: '',
            status: 'running',
            started_at_ms: ts,
            ended_at_ms: null,
            job_step: stepId,
            job_attempt: attempt
          }
          fold.jobSteps.set(key, step)
          fold.steps.push(step)
        }
        const outcome = typeof job.outcome === 'string' ? job.outcome : (bytes.passed === false ? 'failed' : 'succeeded')
        step.status = outcome === 'failed' ? 'failed' : 'done'
        step.ended_at_ms = ts
        step.detail = ('outcome=' + outcome + (detail ? ' · ' + detail : '')).slice(0, 400)
      } else if (gate === 'run') {
        const outcome = typeof job.outcome === 'string' ? job.outcome : (bytes.passed === false ? 'failed' : 'succeeded')
        fold.state = outcome === 'succeeded' || outcome === 'unverified' ? 'done' : 'failed'
        fold.ended_at_ms = ts
        fold.detail = 'run outcome=' + outcome + (detail ? ' · ' + detail : '')
      }
      return
    }
    if (kind === 'session/ended') {
      const reason = typeof event.reason === 'string' ? event.reason : (typeof bytes.reason === 'string' ? bytes.reason : '')
      if (reason === 'awaiting_input' || reason === 'awaiting_budget') {
        fold.state = 'waiting'
        fold.terminated = false
        return
      }
      if (fold.state !== 'done' && fold.state !== 'failed') {
        fold.state = reason === 'failed' || reason === 'cancelled' ? 'failed' : 'done'
      }
      fold.terminated = true
      fold.ended_at_ms = ts
      for (const step of fold.jobSteps.values()) {
        if (step.status === 'running') step.status = fold.state === 'failed' ? 'failed' : 'done'
        if (step.ended_at_ms === null || step.ended_at_ms === undefined) step.ended_at_ms = ts
      }
    }
  }

  workerView(fold) {
    return {
      worker_id: fold.worker_id,
      exec_worker: fold.exec_worker,
      thread_id: fold.thread_id,
      state: fold.state,
      started_at_ms: fold.started_at_ms,
      updated_at_ms: fold.updated_at_ms,
      ended_at_ms: fold.ended_at_ms ?? null,
      agent_jobs: [...fold.agentJobs.values()].map(jobView)
    }
  }

  runView(run, nowMs) {
    const workers = []
    for (const id of run.workerIds) {
      const fold = this.workers.get(id)
      if (fold !== undefined) workers.push({ fold, view: this.workerView(fold) })
    }
    const steps = []
    for (const step of run.routerSteps) steps.push(stepView(step))
    for (const worker of workers) {
      for (const step of worker.fold.steps) steps.push(stepView(step))
    }
    steps.sort((a, b) => (a.started_at_ms ?? 0) - (b.started_at_ms ?? 0))
    const capped = steps.slice(-MAX_STEPS_PER_RUN)
    const running = capped.filter((step) => step.status === 'running')
    const latest = running.length > 0 ? running[running.length - 1] : (capped.length > 0 ? capped[capped.length - 1] : null)
    let updatedAt = run.admitted_at_ms
    for (const step of capped) {
      const t = step.ended_at_ms ?? step.started_at_ms
      if (Number.isFinite(t) && t > updatedAt) updatedAt = t
    }
    for (const worker of workers) {
      if (worker.view.updated_at_ms > updatedAt) updatedAt = worker.view.updated_at_ms
    }
    const jobFolds = workers.filter((worker) => worker.fold.kind === 'job')
    const deliveryMessageIds = []
    for (const worker of jobFolds) {
      for (const id of Array.isArray(worker.fold.deliveryMessageIds) ? worker.fold.deliveryMessageIds : []) {
        if (!deliveryMessageIds.includes(id)) deliveryMessageIds.push(id)
      }
    }
    const jobFailed = jobFolds.some((worker) => worker.view.state === 'failed')
    const jobWaiting = jobFolds.some((worker) => worker.view.state === 'waiting')
    const jobActive = jobFolds.some((worker) => worker.view.state === 'running')
    let state = 'accepted'
    if (jobFailed && !jobActive && !jobWaiting) state = 'failed'
    else if (jobActive) state = 'running'
    else if (jobWaiting) state = 'waiting'
    else if (run.reply !== null) state = 'replied'
    else if (workers.some((worker) => worker.view.state === 'running')) state = 'running'
    else if (workers.some((worker) => worker.view.state === 'waiting')) state = 'waiting'
    else if (workers.length > 0) state = 'returning'
    else if (run.routerSteps.length > 0) state = 'routing'
    const openJob = workers.flatMap((worker) => worker.view.agent_jobs).filter((job) => job.status === 'pending' || job.status === 'inflight')
    let latestStep = latest
    if (openJob.length > 0) {
      openJob.sort((a, b) => (a.updated_at_ms ?? 0) - (b.updated_at_ms ?? 0))
      const job = openJob[openJob.length - 1]
      const synthetic = {
        id: 'job:' + job.job_id,
        layer: 'worker',
        kind: 'agent',
        title: 'agent ' + (job.phase || job.status),
        detail: job.text || job.status,
        status: 'running',
        started_at_ms: job.started_at_ms,
        ended_at_ms: null,
        job_id: job.job_id,
        job_status: job.status
      }
      if (latestStep === null || (latestStep.status !== 'running') || (job.updated_at_ms ?? 0) >= (latestStep.ended_at_ms ?? latestStep.started_at_ms ?? 0)) latestStep = synthetic
    }
    return {
      event_id: run.event_id,
      batch_id: run.batch_id,
      router_session_id: run.router_session_id,
      state,
      admitted_at_ms: run.admitted_at_ms,
      updated_at_ms: updatedAt,
      elapsed_ms: Math.max(0, (Number.isFinite(nowMs) ? nowMs : this.clock()) - run.admitted_at_ms),
      workers: workers.map((worker) => worker.view),
      latest_step: latestStep,
      steps: capped,
      reply: run.reply,
      replyMessageIds: Array.isArray(run.replyMessageIds) ? [...run.replyMessageIds] : [],
      deliveryMessageIds,
      agent_jobs: workers.flatMap((worker) => worker.view.agent_jobs)
    }
  }

  snapshot(options = {}) {
    const limit = Number.isSafeInteger(options.limit) && options.limit > 0 ? Math.min(options.limit, 100) : 50
    const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : this.clock()
    const runs = [...this.runs.values()]
      .sort((left, right) => right.admitted_at_ms - left.admitted_at_ms)
      .slice(0, limit)
      .map((run) => this.runView(run, nowMs))
    const cutoff = nowMs - OTHER_CHANNEL_WINDOW_MS
    const otherChannels = []
    for (const entry of this.otherChannels.values()) {
      const times = entry.times.filter((t) => t >= cutoff)
      if (times.length === 0) continue
      otherChannels.push({ channel: entry.channel, count: times.length, last_at_ms: Math.max(...times) })
    }
    return { runs, other_channels: otherChannels, updated_at_ms: this.updatedAtMs }
  }
}

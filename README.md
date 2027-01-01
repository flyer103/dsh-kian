# dsh-kian

A Kian conversation panel for the DSH Web GUI. One conversation, two mount points,
per-request Run Cards, a Trajectory view and a read-only activity inspector (plus the
display-only worker badge):
the central main panel (opened from the sidebar icon) and a right-sidebar tab. Both
read and send through the host half's `/dsh-kian/api/*` routes, which proxy the local
`kian` bridge. The bridge bearer token stays in the host process and never reaches the
renderer.

[![CI](https://github.com/flyer103/dsh-kian/actions/workflows/test.yml/badge.svg)](https://github.com/flyer103/dsh-kian/actions/workflows/test.yml)
[![Release](https://img.shields.io/github/v/release/flyer103/dsh-kian)](https://github.com/flyer103/dsh-kian/releases)
[![npm](https://img.shields.io/npm/v/@flyer103/dsh-kian)](https://www.npmjs.com/package/@flyer103/dsh-kian)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## Related repositories

- [`flyer103/kian-runtime`](https://github.com/flyer103/kian-runtime) — the kian
  server: the DSH channel contract (`design/CHANNEL-DSH.md`), the decision record
  (`design/decisions/ADR-133-dsh-transport-out-of-tree.md`) and the runbook
  (`docs/runbook-dsh-kian.md`).
- [`flyer103/kian-ext`](https://github.com/flyer103/kian-ext) — the transport: the Mac
  daemon `crates/kian-ext-dsh-bridge` and the channel adapter
  `crates/kian-ext-dsh-channel` that runs inside `kian-ext-host serve`.

## Requirements

- DSH Desktop with a profile whose `webServer` service is available (the panel is a
  client bundle plus eight host routes).
- A running kian bridge (see [`design/CHANNEL-DSH.md`](https://github.com/flyer103/kian-runtime/blob/main/design/CHANNEL-DSH.md) §3.2) listening on a
  loopback address, e.g. `http://127.0.0.1:7421`.
- A bridge token file readable only by the current user (mode `0600`).

## Install

```bash
# npm, the published package
dsh plugin --profile desktop add @flyer103/dsh-kian

# GitHub, default branch or a pinned tag
dsh plugin --profile desktop add github:flyer103/dsh-kian
dsh plugin --profile desktop add github:flyer103/dsh-kian#v0.4.0  # x-release-please-version

# local checkout (records a link: dependency)
cd /path/to/dsh-kian
dsh plugin --profile desktop add "$(pwd)"

# or run the idempotent installer from a checkout
node scripts/install.mjs --profile desktop
node scripts/install.mjs --profile desktop --dry-run
```

Use the profile you actually run: `desktop` for the Desktop app, `web` for a web
profile. `add` also appends the bundle to the profile's `dsh.profile.bundles`; you do
not edit the profile's `cordis.patch.yml` by hand. Re-running is safe. Then **restart
DSH**; the bundle patch in `cordis.patch.yml` inserts the plugin into the profile's
layer stack, and `package.json` declares the client bundle and its platform (`web`).

The panel is one end of the kian channel: the Mac daemon `kian-dsh-bridge` must be
running with a 0600 token file, and the server side (`kian-ext-host serve` with the
`type: dsh` channel) must be deployed. Setup and verification live in kian-runtime:
[`docs/runbook-dsh-kian.md`](https://github.com/flyer103/kian-runtime/blob/main/docs/runbook-dsh-kian.md);
the wire contract is
[`design/CHANNEL-DSH.md`](https://github.com/flyer103/kian-runtime/blob/main/design/CHANNEL-DSH.md).

## Configuration

`~/.config/kian/dsh-kian.json` (mode `0600`):

```json
{
  "bridge_url": "http://127.0.0.1:7421",
  "token_file": "~/.config/kian/dsh-bridge.token",
  "kian_url": "http://127.0.0.1:7433"
}
```

`bridge_url` must point at the loopback interface. `token_file` is read at plugin
startup, must have mode `0600`, and is never logged. When the file is missing, invalid,
or the token is world-readable, the plugin's routes answer `503 plugin_misconfigured`,
naming the offending file (never the secret) so the panel can show a fixable error.

`kian_url` is optional and defaults to `http://127.0.0.1:7433`, the second SSH
forward to the kian deployment read surfaces: the live worker board (`GET /workers`),
`GET /metrics` and `GET /sessions/{id}/events` (the session usage footer). It must
also point at the loopback interface and carries no bridge token: the `workers` and
`stats` routes keep working even while the bridge token is unreadable, and their
failures never touch the bridge status line.

## Mounts

- **Main panel**: contributes a keyed `main` slot entry (`kian`) and a
  `sidebar.panellist` icon. DSH maps the sidebar entry id to the keyed `main`
  entry, so clicking the Kian icon opens the panel.
- **Right-sidebar tab**: registers the `kian` tab kind (`keepMounted`, multiple) and
  its body and title seats under `sidebar.right.pane.tab`.

Both mounts render the same conversation component (full width in the main panel,
compact in the right tab). Each mount owns its own store and stream: a message sent in
one mount shows up in the other within one stream interval. Rows are seq-ordered and
deduped by `seq`.

## Behaviour

- User `in` rows and Router `out` rows render as bubbles; text keeps newlines
  (`white-space: pre-wrap`) with a local timestamp. Consecutive rows from the same
  direction are grouped (the repeated sender label is dropped and spacing tightens).
- The shared top bar carries the Kian brand/status, the main panel's segmented
  `Chat` / `Trajectory` navigation, the live worker badge (both mounts), the
  `Threads` / `Expand` toggle and the Activity control. A welcome empty state
  explains the first action and points at Activity.
- History loads `GET /dsh-kian/api/history?since_seq=0&limit=200`, then
  `GET /dsh-kian/api/stream?since_seq=<last>` serves SSE frames (`id: <seq>` plus a
  JSON `data:` row) with a 15 s heartbeat comment.
- The composer sends on Enter, inserts a newline on Shift+Enter, ignores Enter while
  an IME composition is active, and disables sending for empty or in-flight text.
- A failed send keeps the text and reuses the same `client_id` on retry, so the bridge
  deduplicates a retried message.
- A 10 s health poll drives an unreachable-bridge banner.
- The worker badge in the header polls
  `/dsh-kian/api/workers` every 10 s and colours itself by liveness only: green when
  every worker is online, amber when a worker is draining or the board is mixed, grey when
  no worker is online or none is known, and red when the board cannot be read. Its text
  keeps the online/draining counts and appends a busy count only when at least one row
  reports `activity: "busy"` (for example `2 online · 1 busy`); busy never changes the
  badge tone. Hovering or focusing it lists each known worker (id, live state, sample age
  from `now_ms`, a stale-declaration marker, and `state` plus `activity` when the row carries
  `activity`); liveness keeps its colours and the activity word is a rounded chip styled on
  its own: `busy` is filled with accent blue and contrasting text, `idle` is a muted neutral
  outline chip and `unknown` keeps the error tint, so busy and idle read differently at a
  glance in both themes. An explicit `activity` (`busy`, `idle` or
  `unknown`) is rendered as reported — including `offline · busy` — an explicit `unknown`
  carries the unknown label, and a missing `activity` field from an older kian omits the
  activity label rather than reading as idle. While the proxy, the kian deployment or its
  tunnel is down the badge reads `workers unknown` in red — never a zero count — and that
  failure never changes the bridge status line. Both mounts share this header badge; the Kian
  activity panel additionally lists each worker's state, activity and agent chips.
- Auto-scaled pool workers declare the `pool.ephemeral` capability and are hidden from
  the worker list while they are offline; the Kian registry keeps their ids for queued
  placement and the pool scales them back to online on demand. Manually configured
  long-lived workers keep showing their online/offline state.
- The main panel shows turns, steps, output tokens per second, total tokens and cache
  hit rate in the right activity panel's Usage section; the compact right-sidebar
  mount keeps the under-composer usage footer because it has no inspector. Figures
  refresh every 5 s from `/dsh-kian/api/stats` and disappear while unavailable.
- Each `in` message gets a Run Card from `/dsh-kian/api/runs` (polled every 1 s):
  `sent → accepted → routing → dispatched → running → returning → replying → done`
  plus `unknown/failed`, elapsed time, worker chips and the latest step. The main
  panel adds `Chat` / `Trajectory` tabs and a read-only Activity panel (Now,
  Workers, Background agents, recent other-channel counts, Usage). The panel is
  progressive: empty secondary sections are not rendered, Background agents appears only
  while jobs are active, and other-channel counts fold into a disclosure row. On a wide
  container the panel is a docked, collapsible sidebar; below 1040px it becomes an
  `Activity` tab instead of disappearing, and the compact mount opens it as a sheet.
  Trajectory expands a
  selected run into router and worker steps, including `agent_status` progress
  results when a worker polls an `agent_start` job. An unavailable kian read
  surface renders `unknown`, never a fabricated progress percentage.
- Chat offers two views, remembered in `localStorage` (`dsh-kian:view-mode`):
  `Expand` (the flat chat, default) and `Threads`. Every inbound DSH message is a
  thread root. Later messages sent in that thread, and Kian `out` bubbles whose
  `message_id` matches a DSH reply or job delivery receipt, fold under the root; an
  unmatched `out` row attaches to the thread of the most recent inbound row (or the
  earliest thread when it precedes every inbound row). A thread card shows the reply
  count and opens the thread, and the composer then sends `thread_id` with the message.
  Threads are a panel-local view: the host stores `event_id -> root thread_id` in
  `~/.config/kian/dsh-kian-threads.json` (mode 0600, at most 2000 entries) and never
  forwards `thread_id` to the bridge, so Kian still sees one DSH conversation.
- Scope: no editing, deleting, reactions, read receipts, typing indicators,
  attachments, or worker release/interrupt actions (the badge is display-only).
- Layout tokens follow a consistent type/spacing scale, state colours use the DSH semantic
  tokens, icons are inline SVGs, focus-visible rings cover interactive controls, and
  transitions respect `prefers-reduced-motion`.

## Session usage footer

The footer is computed inside the host half; nothing is added to the kian deployment
and the browser never talks to kian directly.

- The host reads `GET /metrics` every 15 s for `superagent.router_session`, the
  current Router session id, then folds that session from
  `GET /sessions/{id}/events` (SSE, `Last-Event-ID` resume). A rotation archives the
  previous fold and starts a new one, so the footer accumulates across the
  conversation.
- `turns` counts `input/admitted` events. `steps` counts each `turn/end` as one model
  turn plus its `tool_calls`. Tokens come from the provider `usage` block on each
  `turn/end`: prompt tokens as input, completion tokens as output, and the
  hit/miss prompt-cache counters as the cache rate. `tok/s` is the output tokens over
  the summed `turn/end.ts - turn/start.ts` durations.
- The footer shows `turns · steps · tok/s`, then `total tok · cache hit`; hover lists
  input, output, cached, missed and reasoning tokens.
- No cost: the kian deployment in this design has no `pricing:` book, so a currency
  figure would be fabricated. `kian cost` is a CLI projection over that book, not an
  HTTP surface.
- Limitation: the fold starts at plugin start. Restarting the plugin (not reloading
  the renderer) resets the footer to the current session events still in the stream;
  `kian` keeps the authoritative numbers either way.

## Run projection and trajectory

The host folds the router session (`/metrics.superagent.router_session`) and each
worker session discovered from `spawn_worker` results / `thread/started` using
`GET /sessions/{id}/events`. A panel `in` row's `event_id` matches the router
`input/admitted` event; worker steps and `agent_status` results are attached to the
run, and a `reply` tool result's `message_id` is joined to the bridge `out` row.
Runs in one router batch share a `batch_id`; an out row without a matching run stays a
normal Kian bubble. The projection is observation only and never drives execution.
An `awaiting_input` worker (parked on a live async job) stays `waiting` and keeps its
stream open; the completion's `input/admitted` event flips it back to `running` on the
same worker session.
`run_job` is followed too: the admitted job session streams as a `job:<id>` fold in the
same run and registers the worker session each job step dispatches. The Router's ack
reply no longer ends a run with a live job; step dispatches and evidence verdicts show
up as `job-step` entries in Trajectory, and the run turns done/failed with the job.
When the Router calls `run_job` in a turn with no open DSH run (for example, while
handling a worker completion report), the job attaches to the most recent DSH run so it
still appears in the inspector. Host-side projection changes need a full DSH restart,
not just a renderer reload.

The projection also keeps each run's DSH reply `message_id`s (from `reply` and
`deliver_structured`) and each job fold's DSH delivery receipt ids (`channel/delivered`);
the host uses them to attribute outbound rows to threads. Non-DSH replies and
deliveries are not projected into a DSH run. DSH `reply` and `deliver_structured` are
treated as terminal for the attributed run: they set its `reply` and close the open DSH
batch when no worker origin is active. When the Router handles a worker completion
report, the input's `spawn_uid` / `thread_id` is matched to the worker fold. With that
focus active, a DSH reply attaches to the first origin run in admission order that has
not yet received a reply in this focus; once every origin run has been served, the
cycle restarts (a single origin run gets every reply). A failed reply does not consume
a turn, and a continuation `run_job` attaches to all origin runs. A new DSH input
resets the worker-origin focus; the focus clears when a
turn ends without tool calls. When several DSH inputs are open together, a DSH reply
attaches to the oldest open run and the whole open batch closes; a later reply with no
open run and no origin picks the oldest run that has not been replied to yet, then the
most recent run. A `run_job` with no open run and no origin attaches to the most recent
DSH run. When several runs share a job delivery or reply id, the oldest run's thread
wins. Kian's delivery carries no thread id, so these are panel heuristics for
simultaneous inputs, not a protocol-level correlation.

The host keeps a bounded recent-run snapshot on disk
(`~/.config/kian/dsh-kian-runs.json`, mode 0600) so a plugin restart can still show
recent runs; a recovered run that was not replied is marked `recovered` and `unknown`.
Other-channel requests are counted per channel for the last 10 minutes without exposing
their text. A kian read-surface outage leaves chat/send working and reports
`available:false` / `stale:true` for runs and stats.

## Routes and guard

| route | method | bridge call |
| --- | --- | --- |
| `/dsh-kian/api/health` | GET | `GET /v1/health` |
| `/dsh-kian/api/history` | GET | `GET /v1/panel/updates` |
| `/dsh-kian/api/stream` | GET (SSE) | `GET /v1/panel/updates` long-poll |
| `/dsh-kian/api/send` | POST | `POST /v1/panel/send` (optional local `thread_id` is not forwarded) |
| `/dsh-kian/api/workers` | GET | `GET /workers` (kian deployment, no bridge token) |
| `/dsh-kian/api/stats` | GET | `GET /metrics` + `GET /sessions/{id}/events` (folded, no bridge token) |
| `/dsh-kian/api/runs` | GET | `GET /metrics` + router/worker `GET /sessions/{id}/events` (folded, no bridge token; optional on-disk history) |
| `/dsh-kian/api/threads` | GET | none (local thread mapping joined with folded reply/delivery message ids) |

Plugin routes are not covered by DSH's own authentication, so every request must carry
`x-dsh-kian: 1`; a POST must be `application/json` with a body of at most 64 KiB; and an
`Origin` header, when present, must match `Host`. Failures answer `403 forbidden` and the
host logs at most one rejection per minute. The bridge answers are passed through with
their `protocol` field and rows unchanged; transport failures become
`503 bridge_unavailable` with `retry_safe: true`. The `workers` route passes a 200
board through verbatim and answers `503` with
`{"error":{"kind":"workers_unavailable","message":...,"retry_safe":true}}` for a
kernel 404 (no `superagent:` bundle), a kernel 503, a timeout or a network error;
it never echoes an upstream failure body and never logs the bridge token. The
`stats` route always answers 200 with a snapshot whose `available`/`reason` fields
say whether the fold is live, stale or unreachable, so a kian outage never breaks
the panel.

`send` accepts an optional `thread_id` of 1 to 200 characters. On a successful bridge
acceptance the host records `event_id -> root thread_id` and answers with the bridge
envelope unchanged. A deduplicated retry never uses the retry's `thread_id` to
re-parent an existing message; it records only an original `client_id -> thread_id`
intent that the host remembered from an earlier attempt, which recovers an accepted
in-thread send whose host response was lost. Pending intents are in memory and capped
at 2000 entries. The bridge body still carries only `protocol`, `conversation`, `text`
and `client_id`. `threads` answers
`{"ok":true,"thread_of_event":{...},"message_threads":{...},"server_time_ms":...}`:
`thread_of_event` maps a thread reply's inbound `event_id` to its root, and
`message_threads` maps a DSH outbound `message_id` to a root. The mapping survives a
plugin restart through `~/.config/kian/dsh-kian-threads.json` (mode 0600).

## Tests

```bash
npm test        # node --test (auto-discovers test/)
npm run check   # node --check lib/index.js && node --check lib/client.js
```

The host suite starts a fake kian bridge on `127.0.0.1` and drives the real service
through fake requests: config and token validation, route registration, the guard,
proxying, error envelopes, the SSE stream, and the worker-board proxy (a 200 body
passed through with no bridge token, 404/503/network mapped to
`workers_unavailable`, guard rejection, and the default `kian_url`). The stats tests
point the service at a fake kian server and assert the folded turns, steps, token
buckets, cache rate and tokens per second, the unavailable snapshot and the missing
bridge token. The client suite loads the real `lib/client.js` bundle with stub React and
a stub module loader; it asserts the exported pure helpers (including the compact number
and footer segment helpers) and the apply-time registrations (both mounts). The run
tests feed router/worker event fixtures through `lib/runs.js`, assert agent `progress`
projection, batch grouping and other-channel counts, and cover the `/api/runs` route
and run-history persistence. Thread tests cover `buildThreads` grouping, batch and
worker-completion reply attribution, job delivery mapping, the `/api/threads` route,
`thread_id` send validation, deduplicated and lost-response retries, and local mapping
persistence.

## Verification

Observed in a real DSH Desktop `0.2.2-rc.5` build: the external bundle loads, the Kian
sidebar entry opens the main panel, history renders, and a composer round trip
(panel -> host proxy -> bridge -> kian Router -> reply -> SSE) completes in one
window. The right-sidebar tab registers and renders the same rows next to the main
panel, and stopping the bridge shows the unreachable banner, which clears when the
bridge returns. Same-origin `fetch` from the renderer passes the plugin guard, so the
renderer sends either no `Origin` header or a matching one.

Before the main panel dropped its badge (the compact mount keeps it), the worker badge was
observed in the same live window: it showed `2 online` matching the kian board, switched to
`workers unknown` when the `-L 7433` forward was stopped (chat kept rendering and sending),
and returned to `2 online` when the forward came back. Across a serve restart the board
stayed reachable and the observable change was `declaration_stale: true` flipping to
`false`; no `0` was ever shown.

The redesigned layout was observed in a live DSH desktop window (0.4.1-alpha.1) after
hot-loading the client bundle: at a wide window the header, segmented Chat/Trajectory
navigation, shared worker badge, Activity sidebar (Now, Workers with agent chips,
Background agents, Usage), quiet single-line completed Run Cards, grouped consecutive
messages, modern composer and welcome empty state rendered, and clicking `Activity`
collapsed the sidebar so the conversation expanded. The same real DSH runtime was then
exercised with temporarily constrained panel widths: at 860px the `Activity` tab appeared
and showed the full-width activity panel; at 500px with the compact prop the compact header,
footer and Activity sheet rendered and opened; at 700px the Trajectory tab stacked the run
list above the step detail. The temporary overrides were removed and the main checkout
restored afterwards.

Light and dark themes were checked against the actual DSH palette tokens (not a stand-in
palette): secondary, tertiary, warning and error text were adjusted to keep WCAG AA contrast
(≥ 4.5:1) on the DSH base and module surfaces in both themes, and the pair was rendered at
1280px, 860px and 500px in headless Chrome. A synthetic long-history page with 2000
messages and 1000 Run Cards produced 15,773 DOM nodes, constructed its tree in ~68 ms, and
reached DOMContentLoaded in ~15 ms in headless Chrome; real DSH React reconciliation and
scroll FPS at that size were not benchmarked.

The worker `activity` field was observed in a live DSH desktop window (0.4.1-alpha.1) after
hot-loading the new client bundle: the main panel inspector rendered `online · idle` for
`mac-mini` and `vultr-builder`, then switched `mac-mini` to `online · busy` while
`GET /workers` reported the same state during a real worker delegation (sampled
`online/idle → online/busy → online/idle`). The client suite also loads `lib/client.js` with stub
React and asserts activity parsing (valid values kept, missing/invalid dropped, busy rows counted),
the badge text with and without busy, the liveness-only tone, and the worker activity labels in the
inspector and badge rendering. The compact badge's busy text and an `offline · busy` label were not
observed live in DSH (the live `offline · busy` board row was an offline `pool.ephemeral` worker,
which the panel hides by design).

The activity chips were rendered from the bundled CSS with the actual DSH light and dark
palette tokens in headless Chrome: `busy` is filled accent blue with contrasting text, `idle` and
`unknown` are outlined chips; chip text clears WCAG AA 4.5:1 against its chip over the base,
module-platform and layer-3 surfaces in both themes (lowest measured 4.82:1 for `unknown` on the
dark module surface; `idle` 5.07:1, `busy` 6.38:1 light and 9.68:1 dark), and `offline · busy`
keeps the grey state with the busy chip. `npm run check` and `npm test` pass (72 tests). The chips
were not observed in a live DSH window after the change (the linked client bundle needs a window
reload or a DSH restart); the live `online · idle` / `online · busy` observation above predates it.

The session usage footer is observed in a reloaded DSH window (0.1.5): the panel rendered
`16 turns · 53 steps · 155 tok/s | 323.3K tok · 91% cache hit`, matching
`GET /dsh-kian/api/stats` at the same moment (turns 16, steps 53, 154.9 tok/s,
323292 total tokens, 91.2% cache hit rate). The fold reads only `kian_url`; it never
touches the bridge.

Still unverified: the footer hover breakdown (native title, not captured), the badge
hover/focus member list (only the collapsed text is proven),
a live `draining`/`offline` transition, the compact badge's live busy text and an
`offline · busy` label in a DSH window, the actual right-sidebar tab slot was not reopened
(the same compact component was exercised in the live DSH runtime via the compact prop at
500px), interactive scroll/reconciliation performance with thousands of rows inside DSH, neither mount against a long
(multi-thousand row) history, the typed `approve <code>` confirmation surface, and the
0.1.2 health-poll status
fix in a reloaded window. The Run Card / Trajectory / activity inspector and run-history
persistence are not yet observed in a live DSH window; the automated tests above are
unit/contract level only. The worker `agent_status` progress path requires a worker to
poll `agent_status` while an `agent_start` job is live and is not yet observed live.
The Threads / Expand views, the in-thread reply round trip and the `/threads` route
through the DSH Desktop webServer are not yet observed in a live DSH window. A standalone
host process against the real local bridge and Kian forward answered `/threads` with
populated outbound message-to-thread mappings and re-attributed a reply after a synthetic mapping;
that is host-level integration, not a browser or Desktop check. The host route requires
a full DSH restart to load.

## Layout

| path | role |
| --- | --- |
| `lib/index.js` | host half: config and token loading, eight routes, guard, bridge proxy, SSE, worker board, session-usage fold, router/worker SSE streams, run-history and thread-mapping persistence |
| `lib/client.js` | client half: hand-written `window.__ModuleLoader__` bundle (no build step) |
| `lib/runs.js` | pure run projection: router admission / spawn / reply correlation, worker steps and `agent_status` progress, other-channel counts |
| `cordis.patch.yml` | bundle patch inserting the plugin |
| `test/host.test.mjs` | host contract tests (fake bridge, fake ctx) |
| `test/client.test.mjs` | client bundle tests (stub React and module loader) |
| `test/runs.test.mjs` | run projection, run route and run-history persistence tests |

## License

MIT

# AGENTS.md (dsh-kian)

Project-level instructions for this repository. The global ~/.agents/AGENTS.md still
applies; this file only adds project-specific rules.

## Commands

```bash
npm run check   # node --check for both halves (no build step, no bundler)
npm test        # node --test (auto-discovers test/)
```

There is no build step and the plugin is dependency-free ESM. Do not add a bundler, a
framework or runtime dependencies for a change that can be written by hand.

## Repository shape

| path | role |
|---|---|
| `lib/index.js` | host half: `webServer` exact routes `/dsh-kian/api/{health,history,stream,send,workers,stats,runs}`, guard, bridge proxy, SSE, kian read-surface folds, router/worker SSE streams, run-history persistence |
| `lib/client.js` | client half: hand-written `window.__ModuleLoader__` bundle (main panel + right-sidebar tab) |
| `lib/runs.js` | pure Run projection over router/worker events (run states, steps, `agent_status` progress, other-channel counts) |
| `test/host.test.mjs` | host contract tests (fake bridge, fake ctx/req/res) |
| `test/client.test.mjs` | client bundle tests (stub React and module loader) |
| `test/runs.test.mjs` | run projection, route and history-persistence tests |
| `scripts/install.mjs` | idempotent local installer (`dsh plugin add` + profile bundle bookkeeping) |
| `dsh.plugin.json`, `cordis.patch.yml` | plugin metadata and the bundle patch row |

The host proxy is the only place that reads the bridge token. The token must never
reach the renderer, a log line, an error body or this repository.

## DSH coupling

- Recorded test target: DSH `0.2.2-rc.5`, loaded in a real Desktop build: both mounts,
  the composer round trip and the same-origin `fetch` path through the guard are
  recorded in the README verification section. Re-check the client module seed when DSH
  moves; a seed change breaks the bundle at load time, not silently.
- Plugin routes are not covered by DSH's own authentication. Every request must carry
  `x-dsh-kian: 1`; a POST must be `application/json` with a body of at most 64 KiB;
  and an `Origin` header, when present, must match `Host`.
- The client bundle may only `require` modules in the shell's platform seed table
  (`react`, `react/jsx-runtime`, `@deepseek-ai/dsh-client-ui-primitives`, ...). Do not import
  `@deepseek-ai/*` packages from this repository.
- Both mounts register through public client seams: `ctx.slots.inject('main')` +
  `ctx.slots.register` + `ctx.layout.selectPanel` for the main panel and
  `ctx.sidebarRightTabs.register` + `ctx.slots.inject('sidebar.right.pane.tab')` for the tab.

## Bridge contract

The transport contract lives in the kian-runtime repository: `design/CHANNEL-DSH.md`.
The Mac daemon it talks to is `kian-ext-dsh-bridge` (kian-ext repository). This repo carries
no wire semantics of its own: a route or frame change must update CHANNEL-DSH.md in the
same change.

The `workers`, `stats` and `runs` routes read documented kian HTTP surfaces (`/workers`,
`/metrics`, `/sessions/{id}/events`) instead of the bridge. They add no kian wire
semantics; their metric definitions and the no-cost decision live in the README.

## Verification expectations

- Host changes: unit tests with the fake bridge and fake `ctx`/`req`/`res`.
- Client changes: the suite loads the real `lib/client.js` with stub React; it verifies
  pure helpers and registrations, not a browser.
- UI changes require a manual smoke after restarting DSH: open both mounts, send, watch
  the stream, force a bridge outage and check the banner, exercise IME and empty input.
  A host-route change needs a DSH restart (renderer reload alone does not load it); the
  session-usage footer additionally needs a live kian deployment behind `kian_url`.
  Record what was actually run; do not describe `node --test` as end-to-end verification.
- Keep README verification claims level-accurate.

## Release process

A merge to `main` is the release: `.github/workflows/release.yml` runs on every push to `main`
and performs these steps. Never tag, release or publish by hand, and never re-push an
already-published version — bump it instead.

1. Bump `version` in `package.json` and `dsh.plugin.json` together; the workflow requires them
   to match.
2. Commit `chore: release X.Y.Z`.
3. Add `.github/release-notes/vX.Y.Z.md` with the release body in the same change. An optional
   first line `# vX.Y.Z — <one-line title>` becomes the release title; the rest is the body,
   carrying a summary, `## What changed`, `## Verification` (level-accurate, with explicit
   not-verified items) and `## Install`. Without the file the body is generated from commits.
4. Merge the change into `main`. The workflow runs `npm run check` and `npm test`, publishes to
   npm through Trusted Publishing (GitHub OIDC, no `NPM_TOKEN`), and creates the tag and the
   `vX.Y.Z` GitHub release when it does not exist yet.

Release notes are written at release time; there is no changelog file. After the workflow goes
green, verify `npm view @flyer103/dsh-kian version` and a clean-room
`npm install @flyer103/dsh-kian` in a temp directory (the registry's packument is the source of
truth for installability, not the publish response). If the machine routes traffic through a
caching HTTP proxy, bypass it (`NO_PROXY='*'`) for this check: the proxy can serve a cached
pre-publish `404` for the package.

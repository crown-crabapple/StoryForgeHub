# v3 Phase 0 baseline

Recorded 2026-11-28 in worktree `storyforge-v3`, branch `v3` at `ecea133` (same as `origin/v2`, the audited commit). No source changes had been made.

## Environment

Windows 11 · node v24.18.0 · npm 11.18.0

## Commands

| Step | Exit | Time | Notes |
| --- | --- | --- | --- |
| `npm ci` | 0 | 9 s | 259 packages; npm reports 3 moderate vulnerabilities; allow-scripts warning for core-js@2.6.12 and es5-ext@0.10.64 |
| `npm run build` | 0 | 2 s | Vite warns about chunks over 500 kB |
| `npm run lint` | 0 | 26 s | no warnings |
| `npm test` | **1** | 659 s | 5961 tests: 5951 pass, **3 fail**, 13 skipped |

`npm run test:large` and `npm run ci` were not run (they run once at the end of each milestone).

## Known failures (Windows only)

All three are in `packages/ai/test/claude-cli.test.mjs` (lines 89, 108, 128). The test writes a fake `claude` script with a `#!${process.execPath}` shebang (line 20), runs `chmod 0o755` (line 39), then spawns it directly. Windows can't run shebang scripts, so the fake CLI never starts. This is a test-harness problem on Windows, not a product bug. Not yet confirmed on Linux.

- `:89` — "the Claude CLI could not be started"
- `:108` — got `[ false, 'CLI_FAILED' ]`, expected `[ false, 'PROVIDER_ERROR' ]`
- `:128` — `false !== true`

## Tests per workspace (tests / pass / fail / skipped)

| Workspace | Result |
| --- | --- |
| ai | 30 / 25 / **3** / 2 |
| claude-book | 82 / 82 / 0 / 0 |
| continuity | 113 / 113 / 0 / 0 |
| core | 419 / 419 / 0 / 0 |
| db | 16 / 16 / 0 / 0 |
| export | 169 / 162 / 0 / 7 |
| format | 862 / 862 / 0 / 0 |
| index | 80 / 80 / 0 / 0 |
| integrations | 21 / 21 / 0 / 0 |
| legacy-import | 81 / 81 / 0 / 0 |
| manuscript | 461 / 461 / 0 / 0 |
| mcp | 51 / 51 / 0 / 0 |
| receipts | 5 / 5 / 0 / 0 |
| shared | 35 / 35 / 0 / 0 |
| store | 109 / 108 / 0 / 1 |
| style | 31 / 31 / 0 / 0 |
| suggestions | 39 / 39 / 0 / 0 |
| templates | 29 / 29 / 0 / 0 |
| server | 1321 / 1318 / 0 / 3 (≈351 s) |
| web | 2017 / 2017 / 0 / 0 (≈114 s) |

## Build output (`apps/web/dist`)

22.19 MiB over 26 files. The largest:

| Bytes | File |
| ---: | --- |
| 20,317,998 | `harper_wasm_slim_bg-*.wasm` (gzip ≈8.4 MB) |
| 2,063,738 | `index-*.js` (gzip ≈630 kB) |
| 156,480 | `index-*.css` |
| 153,707 | `harper.worker-*.js` |

The main JS bundle (2.06 MB) is the number to watch as the shell grows.

## Fixture digests

SHA-256 over sorted lines `<relative path> <file sha256>` (`LC_ALL=C`). `git status --porcelain` after the test run showed no changes outside `docs/`, so the tests did not touch fixtures.

| Root | Files | Digest |
| --- | ---: | --- |
| `packages/core/test/fixtures` | 1 | `1615643c2485a2eb0b33e41eb231af075e68b92a0507707ec06b7b11bd3bcf8d` |
| `packages/format/fixtures` | 941 | `5e0485d55ee76407ad9b2c0d273da920dcc346fc825253439aa585deef6b2816` |
| `packages/legacy-import/fixtures` | 91 | `e597d8cf09432788287a3b4476419ed240bb5fcbac59d4f9dcac6e52e61a652a` |
| `packages/store/test/fixtures` | 1 | `d008b63bf7580a2d4ccc341102996add0484a52de7f2916e3c7d9daf3453c6af` |
| `apps/server/test/fixtures` | 5 | `3367ab5f8e2326bb09815d14c4c96b4145779a1caebc5e5d7e1c38ba7dd681c5` |

Phases 0–2 must leave these digests unchanged.

## Local ports

`GET /api/health` with a 3 s timeout: `127.0.0.1:4831`, `:4840` and `:4317` all refused the connection. No server was running.

## Not yet recorded

The plan's baseline also asks for deep-link checks, a keyboard path, screenshots and a manual accessibility audit of the running app. Those need the app running and are still to do.

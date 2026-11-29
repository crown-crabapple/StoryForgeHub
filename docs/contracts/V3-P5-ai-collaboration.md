# V3-P5 contract — AI collaboration platform

Phase 5 builds on the AI workshop that already exists (`packages/ai`, `apps/server/src/ai-routes.mjs`, `apps/web/src/ai/`). It keeps every existing guarantee:

- No provider means no AI UI and no network traffic.
- The preview is exactly the messages that are sent.
- Cloud sends need `confirmCloud`.
- Cancel keeps nothing.
- AI never writes prose or canon. Rewrites become suggestions, and chat replies are only shown.
- Plugin and MCP AI-level caps stay where they are (`api-v1.mjs`).

Spec: master spec §8. Plan: phased plan, Phase 5.

## Scope

1. **Model facts.** A built-in table of known models (context window, image input, price) that is shown in Settings and in the preview.
2. **AI roles.** These are named, reusable instructions kept in the library (`_prompts/roles/`). A role adds to the system message, and the preview shows it.
3. **Context from story objects.** `ai/context` accepts StoryRefs as well as file paths. The AI panel can add the open object, pins and the basket.
4. **Review task and findings.** A third task, `review`, returns findings. Each finding cites story objects, and the server checks that every cited object was really in the context.
5. **Run history.** Each send leaves one small record: who, when, which prompt or role, model, size and outcome. It never holds text.
6. **Batch review.** The Review queue can accept or decline several suggestions at once.

Two things are not built here and need an owner decision:

- Should the book AI level ("off") also hide the in-app AI?
- Should a finding become a proposal kind of its own, or stay as something shown only?

## 1. Model facts — `packages/ai/src/models.mjs`

```js
/** @typedef {{ id: string, label: string, contextWindow: number, imageInput: boolean, pricePerMTok?: { input: number, output: number } }} ModelFacts */
export const MODEL_FACTS;            // frozen array of ModelFacts plus a match pattern each (see below)
export function modelFacts(modelId)  // ModelFacts | null
export function estimateCost(facts, promptTokens, completionTokens) // number (USD) | null when no price
```

- **Matching.** Matching is on the model id, case-insensitive. Each table row has `match: RegExp`, and the first match wins. Unknown models give `null`, and the UI then says "No details for this model." Values are never invented.
- **Table contents.** The table covers the Claude CLI models (`sonnet`, `opus`, `haiku`) and common OpenAI-compatible ids: `claude-*` via gateways, `gpt-4o*`, `gpt-4.1*`, `llama3*`, `mistral*` and `qwen*`.
  - Local models (llama, mistral, qwen) have no price.
  - Each price has a comment giving its source and the date it was checked.
  - These are estimates, and the UI says "estimated".
- **Profiles.** `GET /api/ai/profiles` adds `facts: ModelFacts | null` to each profile.
- **Preview.** The `ai/context` answer adds:
  - `facts: ModelFacts | null`
  - `estimate: { promptTokens, maxCompletionTokens, costUsd: number | null }`. `maxCompletionTokens` is the profile's `maxTokens`, or 1024 if unset. `costUsd` is null when there is no price or the model is local.
  - `overWindow: boolean`. This is true when `tokens + maxCompletionTokens > facts.contextWindow`. It is a warning, not a refusal.

## 2. AI roles — `_prompts/roles/<slug>.md`

Roles sit beside prompts and workflows. They are library-level, portable and outside any book.

```yaml
---
schema: storyforge.ai-role/v1
id: note_<ULID>
slug: line-editor          # = file name stem
name: Line editor
constraints:               # optional, up to 20 one-line strings
  - Never change dialogue attribution.
review_criteria:           # optional, up to 20 one-line strings
  - Sentence rhythm
---
Body: the role's instructions (required, up to 8,000 characters).
```

- **Loading.** `packages/format/src/prompts.mjs`: `ROLE_SCHEMA = 'storyforge.ai-role/v1'`. `parsePromptFile(text, stem, 'role')` validates a role, and `loadPrompts` returns `{ prompts, workflows, roles, diagnostics }`. A bad role is a diagnostic, never a crash, and `checkPrompts` reports it. `GET /api/prompts` therefore lists roles with no new route.
- **Prompt reference.** A prompt may name a role: `role: <slug>` (optional) in its front matter. If the role does not exist, the prompt run is refused with `ROLE_NOT_FOUND` (404).
- **Use.** `ai/context` takes `role?: string` (a slug). `body.role`, if given, overrides the prompt's role.
- **System message.** The system message becomes:

  ```
  <SYSTEM_PROMPTS[task]>

  Role: <name>
  <body>

  Constraints:
  - …
  Review criteria:
  - …
  ```

  - The "Constraints:" and "Review criteria:" headings appear only when there are items.
  - `buildContext(input, profile)` gets `input.role?: { name, body, constraints, review_criteria }` and builds this text.
  - The role text counts against the budget like the instruction does.
- **Preview answer.** It adds `role: { slug, name } | null`. The messages already show the full text.

## 3. Context from story objects

- **Request.** `ai/context` takes `refs?: string[]`, with at most 50 StoryRef strings (`formatRef` form, `<kind>:<id>`).
  - Allowed kinds: scene, entry, thread, event, note, task. Canvas and suggestion are refused with `BAD_REF` (400).
- **Resolution.** A new repository method resolves refs to book files:

  ```js
  refFiles(bookId, refs) // -> null (no book) | [{ ref: '<kind>:<id>', state: 'ok' | 'archived' | 'missing', title: string | null, path: string | null }]
  ```

  - `path` is book-relative, the same form `getRawFile` takes.
  - It lives in `packages/core/src/resolve-ref.mjs` `createRefMethods`, next to `resolveRefs`. The fs repository exposes it, and so does the DB repository if it builds its own ref methods.
  - A missing ref is refused with `REF_MISSING` (400), naming the ref. An archived ref is allowed, since the author picked it.
- **Merging with files.**
  - Ref paths are added after `files`, and duplicates are dropped.
  - The `MAX_FILES` limit (100) applies to the merged list.
  - The same `safeBookPath` rule applies.
- **Preview answer.** It adds `refs: [{ ref, title, path }]` in request order. The `files` table already shows what was included, truncated or omitted.
- **Web.** The AI panel's "Context" section gets "Add from":
  - the open object (the current selection, `platform/selection.js`)
  - Pinned
  - Basket (`platform/Collections.jsx` data)

  Each added item shows as a removable chip with its title. The file picker stays as it is.

## 4. Review task and findings

- **Task.** `review` is allowed in `ai/context` and as a prompt `task`. It reads the context like chat does and never writes. It needs no selection.
- **System prompt.** `SYSTEM_PROMPTS.review` asks for findings in this exact line form, and nothing else:

  ```
  FINDING: <one sentence> | EVIDENCE: <ref>, <ref> | CONFIDENCE: high|medium|low
  ```

  The user message lists, before the files, a `--- OBJECTS ---` block. It has one line per ref: `<ref> = <title> (<path>)`. This lets the model cite refs.
- **Parser.** `packages/ai/src/findings.mjs` `parseFindings(reply, allowedRefs)` returns `{ findings: [{ text, evidence: [{ ref, cited: boolean }], confidence }], unparsed: string[] }`.
  - `cited` is true only when the ref is in `allowedRefs`, the refs whose files were included (full or truncated) in the sent context.
  - A finding with no cited evidence is kept, and the UI marks it "No source in the context".
  - Lines that do not match the form go to `unparsed` and are shown as plain text. Nothing is dropped silently.
  - At most 100 findings are kept.
- **Result.** A completed review (`ai/send` result and the final `ai/stream` result) has `findings` and `unparsed` next to `reply`.
- **Persistence.** Nothing is written to the book. The run record (section 5) counts the findings.
- **Web.**
  - Findings show as a list. Each evidence chip links with `ref-href.js`, and uncited refs are shown struck, with the text "not in the context".
  - "Make a task" uses the existing task-create route. It is the author's click, and the title is filled from the finding text, editable before saving.

## 5. Run history — `packages/shared/src/ai-runs.mjs`

This uses the same pattern as `workspaces.mjs`. The file is `ai-runs.json`:

- In shared mode it sits in the shared-data folder, so database mode stores it in `shared_doc`.
- In personal mode it sits in the user config folder.

```js
openAiRuns(dir) -> Promise<{ list(bookId, { owner?, limit? }), add(bookId, run), removeOwner(owner) }>
// file: { version: 1, books: { [bookId]: Run[] } }, newest first, at most 200 per book (oldest dropped)
// Run: { id: 'run_<12hex>', at: ISO, owner: 'usr_…' | 'local', task: 'chat'|'rewrite'|'review',
//        prompt?: { slug } | { workflow, step }, role?: slug, refs: number, files: number,
//        profileId, model, locality: 'local'|'cloud', tokens: { prompt, completion, estimated: boolean },
//        contextSha256, outcome: 'completed'|'cancelled'|'failed', code?: string, findings?: number }
```

- **No text.** A run never holds instruction, reply, file text, selection or prompt text. A test checks this.
- **Bad files.** A damaged file is handled like workspaces: `AI_RUNS_DAMAGED`, the file is left alone, and AI keeps working. The failure to record is logged to stderr.
- **Recording.** The server records when a send finishes as completed, fails or is cancelled.
  - A cancel records `outcome: 'cancelled'` once.
  - A preview that is never sent records nothing.
- **Member removal.** Removing a member calls `removeOwner`, like workspaces.
- **Route.** `GET /api/books/:b/ai/runs?limit=` (default 50, max 200) returns `{ runs }`. It goes through `handleAiRead` and is classed as `ai`.
  - In shared mode an editor sees only their own runs. The owner sees all runs.
  - In personal mode every run is `local`.
- **Web.** The AI panel has a "Recent runs" list with time, task, prompt or role, model, tokens and outcome. Finding counts are shown.

## 6. Batch review

- **Route.** `POST /api/books/:b/suggestions/batch` takes `{ ids: string[] (1–50, unique), decision: 'accept' | 'decline' }`. Its route name is `suggestion-batch`, and its policy is `write`. Add it to `WRITE_CLASSES` and to the m07-proof SAMPLES.
- **Behaviour.** Each id is decided independently and in order with the existing `decideSuggestion` (all pending hunks).
  - One stale or missing suggestion does not stop the others.
  - The answer is `200 { results: [{ id, ok: true, opId, status } | { id, ok: false, code, message }] }`.
  - Every accept keeps its own `opId`, so each one can be undone on its own.
- **Web: Review queue** (`revise/ReviewQueue.jsx`).
  - Suggestion rows get a checkbox and the toolbar gets "Accept selected" and "Decline selected". Accepting asks for confirmation and shows the count.
  - After the call, the queue lists what went through and what did not, with the reason in plain words. For example, `SUGGESTION_STALE` reads "The text changed since this was suggested".
  - It then reloads.
- **Proposal view.** `revise/proposal.js` `toProposal(suggestion)` maps a suggestion to the spec §8.2 shape:
  - `kind`: 'text-edit' for scene targets, 'metadata-edit' for entry, thread and event targets
  - `targetRefs`
  - `baseRevision = base_sha256`
  - `rationale`
  - `generatedBy` from `source`, `plugin` and `ai`
  - `status`: pending / accepted / rejected (declined) / partial→pending, plus `stale`

  The queue uses it for the row's "From AI (model)" and "From plugin" badges.

## Accessibility (tests)

- **Cloud confirm.** It is a dialog with a labelled heading. Focus goes to it on open, and Escape cancels.
- **Streaming.** The reply area is `aria-live="polite"`, with a busy state while streaming. Cancel is a real button.
- **Errors.** Errors use `role="alert"` and plain words, never a bare code.
- **Findings.** The list is a `<ul>`, and each evidence link has an accessible name that includes the object title.
- **Batch review.** Each checkbox is labelled with the suggestion's title, and the result summary is `role="status"`.

The checks run through `apps/web/test/a11y-check.mjs` like other pages.

## Tests

| Area | Tests |
|---|---|
| Model facts | `packages/ai/test/models.test.mjs` |
| Findings parser | `packages/ai/test/findings.test.mjs` |
| Roles | `packages/format/test/ai-roles.test.mjs` |
| Run store | `packages/shared/test/ai-runs.test.mjs` |
| Server | `apps/server/test/ai-p5.test.mjs` (refs, role, review, runs, preview facts, zero-traffic still holds); `apps/server/test/suggest-batch.test.mjs` |
| Web | `apps/web/test/ai-p5-render.test.mjs`; `apps/web/test/review-batch.test.mjs` |

## As built

- **OBJECTS block.** It ends with a `--- END OBJECTS ---` line, mirroring the file blocks.
- **Refs.**
  - Refs with a bad shape (not an array, more than 50, or not strings) are refused with `BAD_ARGS`. An unparseable ref or a refused kind gives `BAD_REF`.
  - A shared-world entry has no book-relative path, so it counts as `REF_MISSING`.
- **"Cited" evidence.** A ref counts as cited only when its file was sent in full or truncated. An omitted file does not count.
- **Run history.**
  - Each send records at most one run (`ctx.runOpen`), so a cancel that races a finishing send cannot record twice.
  - In shared mode, a principal that is not a user (a share link) has no run owner. Its sends are not recorded, and `GET ai/runs` answers 403.
- **Batch review.**
  - `suggestion-batch` also passes through the series guard in `book-scope.mjs`. A limited member is refused if any id targets a shared series entry, which mirrors `suggestion-decide`.
  - The web asks with `window.confirm` before accepting.
- **Task from a finding.** "Make a task" sends `{ title, notes }` and no targets.
- **Model prices.** Prices in `models.mjs` are list prices written in 2026-11 and are shown as estimates. Local families (Llama, Mistral, Qwen) have no price.

## Known limits

- The book AI level does not gate the in-app AI routes. This is unchanged and is an owner decision (see Scope).
- Findings are shown, not stored. A finding becomes durable only when the author turns it into a task.
- The batch summary does not offer Undo links. Each accept has its own `opId`, and Undo is still available per operation.
- The cloud-confirm dialog is named with `aria-label`. It is not tied to its heading by `aria-labelledby`, because `shell/Dialog.jsx` takes a label only.

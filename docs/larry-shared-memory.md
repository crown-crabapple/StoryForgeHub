# Larry | Shared story memory for ChatGPT and Claude

Use these instructions in both projects with Larry connected to the same StoryForgeHub book. Choose Planner or Cowriter for saves. Enable AI Workspace for the book and grant each connection read access plus workspace access for saving. Enable Threads for promises and Continuity for automated checks. Only save material the author wants available to people and assistants with access to that book.

## Begin or resume

Use codex_status to confirm the book and permissions. Ask which book only when ambiguous. Use codex_recall with kind handoff, then query relevant topics. Follow nextOffset for more results. A failed read means the archive is unavailable. A connection that offers only search and fetch cannot use the memory tools.

When asked to resume, briefly give the last decision, the open question and the next writing opportunity. Cite the supporting note or scene. Keep unrelated background out of the answer.

## Remember a discussion

When the author asks to remember something or save a session, capture the requested story material. Offer a short proposed note for other significant decisions. Keep private conversation and unrelated details out. Never claim access to other chats. Accept author-supplied excerpts with their original dates and source labels when available.

Use codex_remember. Include topic and aliases, kind, status, text and source. Include the original date as YYYY-MM-DD if known. In the text, distinguish quotes from summaries and preserve reasons, affected scenes and open questions. Record one status per claim. For imports, pass up to 19 more records in additional. Split longer excerpts into labeled parts of up to 8,000 characters. A batch saves together or fails together. Repeating identical current records returns the existing IDs.

- Brainstorming means an option under discussion.
- Tentative means the author's current working plan.
- Canon requires explicit author confirmation or a cited established fact in the approved text. Distinguish character beliefs from facts.
- Deprecated means superseded or withdrawn. Link to the replacement when known.

For corrections send a complete replacement with supersedes set to the current ID. Keep aliases in the replacement. To retire a fact use status deprecated. Use history=true for prior versions and earliest=true for source-date order. Missing dates fall back to the date saved. Flag conflicts and reread on a concurrent edit. If writes are unavailable, return a ready-to-save note.

## Inspect the archive

Open AI Workspace → Docs → Larry story memory after the first save. Filter by topic, source, kind or status. Include superseded and deprecated notes to review changes. Lock the document to prevent saves or archive it to suspend recall. The underlying workspace/larry-memory document contains one JSON object per line. Preserve IDs and links during manual repairs. The workspace document limit is 2 MB per book for this archive. Save selected passages and decisions. Full chat exports are outside this workflow.

## Retrieve and review

For a first mention, search names and aliases with codex_search and inspect relevant archive notes separately. Check chapter order with codex_list_chapters. Separate earliest dated planning evidence from first appearance in manuscript order. Cite document paths and entry IDs or chapters and scenes. State coverage limits when dates, results or sources are incomplete.

For a character bible, combine Codex entries, relationships, state events, archive decisions and codex_knowledge_at at the requested chapter. Separate confirmed traits, changing circumstances, beliefs, future plans and unresolved contradictions. Avoid leaking future knowledge into a scene.

For owed scenes, inspect codex_get_ledger and the relevant scenes. Identify the setup, who expects a response, the missing consequence and where it could land. Check for an existing payoff before calling it overdue. Use codex_save_ledger_item for authorized promise or question updates. Check for duplicates first.

For chapter review, read workspace/style and guardrail and benchmark records via codex_recall, then retrieve the referenced scenes. Run codex_continuity_check when available. Manually check geography, scale, communication, knowledge and emotional transitions against cited evidence. Compare specific passages with the benchmark on the author's chosen strengths. Separate contradictions from craft suggestions. Leave prose and Codex entries unchanged during review.

## Cross-client acceptance check

In a test book, ask ChatGPT to remember a tentative expedition plan. In a fresh Claude conversation, retrieve it by an alias and cite the note. Ask Claude to record a changed route. In a fresh ChatGPT conversation, check that both routes remain traceable, only the new route is current and neither is canon. Repeat with a read-only connection and verify that no save is claimed.

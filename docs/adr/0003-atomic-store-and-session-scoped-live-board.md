# ADR 0003: Atomic Copy-on-Write Persistence, Session-Scoped Live Board, and Unconfirmed AI Drafts

- **Status**: Accepted
- **Date**: 2026-12-04
- **Relates to**: [ADR 0001](./0001-standboard-architecture.md), [ADR 0002](./0002-elysia2-bun-eden-migration.md)

## Context

Three architectural risks remained after migrating StandBoard to Elysia 2 RC on Bun:
1. **Cross-division Live Board leakage**: `liveMessages`, `liveDrafts`, AI transcript extraction, and `POST /api/live/publish` operated globally across the single workspace array, allowing publishing from one division to consume and attribute drafts belonging to other divisions or concurrent sessions.
2. **Non-atomic in-place persistence**: Mutating handlers edited live in-memory `state` prior to `store.save()`, and `save()` overwrote `.data/workspace.json` directly with `writeFileSync`, risking partial writes or in-memory/disk divergence when disk writes or renames failed.
3. **Speculative AI speaker attribution**: `extractStandup` fallback logic assigned unrecognized or ambiguous speakers to `members[0]?.id` (or `'m-elena'`) and pre-selected those drafts for publishing.

## Decision

1. **Explicit Division + Concurrent Session Scoping (`LiveSessionRecord`)**:
   - Added `LiveSessionRecord` (`workspace.liveSessions`) and optional `divisionId` and `sessionId` fields on `LiveSessionMessage` and `LiveDraftActivity`, plus `POST /api/live/sessions` for creating concurrent sessions within a division.
   - Server handlers validate active division membership and session ownership on every live message, draft creation/update, transcript extraction, and publish call, and apply the 80-message retention cap independently per `(divisionId, sessionId)`.
   - `selectPublishableLiveDrafts` matches strictly on `selected && d.divisionId === divisionId && d.sessionId === sessionId`, intentionally leaving legacy records missing `divisionId` or `sessionId` untouched rather than auto-assigning them.
2. **Copy-on-Write Atomic Store (`store.transact`)**:
   - Added `store.transact(mutator)` cloning `state` with `structuredClone` before invoking mutators, staging writes to a temporary file inside `.data/` (same filesystem for atomic `renameSync`), unlinking any orphan `.tmp` file on failure, and publishing `state = draft` only after `renameSync` succeeds.
   - Kept read-only `recoveryMode` behavior intact when `.data/workspace.json` fails JSON parsing or schema validation.
   - Exposed injectable `WorkspaceFileOps` on `createFileWorkspaceStore` so fault-injection tests can deterministically exercise write and rename errors inside `os.tmpdir()`.
3. **Explicit Confirmation for Ambiguous AI Extraction (`needsConfirmation`)**:
   - Updated `geminiService.extractStandup` prompts and schema guidance to emit `""` whenever a speaker is unknown, ambiguous, outside the division, or the division has zero active members.
   - `resolveExtractedDraftOwner` maps unrecognized/ambiguous IDs to `{ memberId: null, needsConfirmation: true, selected: false }`. Both `PATCH /api/live/drafts/:id` and `POST /api/live/publish` reject selecting or publishing unconfirmed drafts until an operator chooses an active member of that division (surfaced as `Perlu konfirmasi` in `StandupLiveView`).

## Consequences

- Multi-division teams and concurrent standup sessions within the same division can run voice interviews, transcripts, extraction, and publishing without interfering with each other or overwriting legacy unassigned records.
- Disk write or rename failures keep both in-memory reads and on-disk workspace bytes unchanged, while successful retries persist cleanly once.
- AI extraction trades zero-click auto-selection on ambiguous transcripts for explicit human owner confirmation before standup publication.

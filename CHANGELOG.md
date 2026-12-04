# Changelog

All notable changes to StandBoard are documented in this file.

## [1.0.9] - 2026-12-04

### Changed & Fixed
- **Division & Concurrent Session Isolation on Live Board (`src/types/standup.ts`, `src/server/app.ts`, `src/App.tsx`, `src/components/StandupLiveView.tsx`, `src/services/workspaceApi.ts`)**:
  - Scoped `liveMessages`, `liveDrafts`, `/api/ai/extract-standup`, and `/api/live/publish` by explicit `divisionId` and `sessionId`, and added `POST /api/live/sessions` + a `Live Session` switcher and `New Session` creation form in `StandupLiveView` for concurrent sessions per division.
  - Enforced active division membership and session ownership validation on the server across standup, task, live message, draft, and publish routes, and left legacy unassigned records intact rather than guessing their division or session.
  - Reset local voice interview and live dictation streams/transcripts when switching division or live session.
- **Atomic Copy-on-Write Workspace Store (`src/server/store.ts`, `src/server/app.ts`)**:
  - Added `store.transact(draft => ...)` cloning workspace state via `structuredClone`, writing serialized JSON to a same-directory temporary file (`.workspace.json.<pid>.<uuid>.tmp`), atomically replacing `.data/workspace.json` with `renameSync`, cleaning up temp files on error, and publishing updated in-memory state only after persistence succeeds while preserving read-only `recoveryMode`.
- **Unconfirmed AI Extraction Ownership (`src/server/geminiService.ts`, `src/utils/standupLogic.ts`, `src/components/StandupLiveView.tsx`)**:
  - Updated Gemini `extractStandup` instructions and server resolution (`resolveExtractedDraftOwner`) to return unowned drafts (`memberId: null`, `needsConfirmation: true`, `selected: false`) whenever a speaker is unknown, ambiguous, cross-division, or the division has zero active members—never guessing or falling back to the first member.
  - Surfaced a `Perlu konfirmasi` badge, disabled selection checkbox, and division-scoped active owner dropdown in `StandupLiveView` so operators confirm ownership before publishing.
- **Tests & Architecture Docs**:
  - Added pure unit assertions in `src/utils/standupLogic.test.ts`, server fault-injection (`writeFileSync`/`renameSync` failures in `os.tmpdir()`), division/session isolation, and unconfirmed extraction tests in `src/server/app.test.ts`, and documented the design in `docs/adr/0003-atomic-store-and-session-scoped-live-board.md`.

## [1.0.8] - 2026-12-04

### Changed
- **Elysia 2 RC + Bun + Eden Treaty Migration (`server.ts`, `src/server/*`, `src/services/workspaceApi.ts`)**:
  - Migrated backend runtime from Express 4 + `ws` on Node.js to **Elysia `2.0.0-rc.7`** running natively on **Bun `1.4.5`** with pinned versions locked in `bun.lock` (`@elysia/eden@2.0.0-rc.1`, `@elysia/static@2.0.0-rc.0`, `jose@6.2.19`, `@types/bun@1.4.5`).
  - Adopted full **Eden Treaty** (`treaty<App>(origin, { parseDate: false })`) across all frontend API requests and native Elysia 2 `.ws()` subscriptions (`/ws/live-interview` and `/ws/live-transcribe` reading `ws.query` with `elysia/websocket`).
  - Normalized Elysia 2 `ValidationError` (`422` Problem JSON) and `ParseError` to `{ error: string }` (`400`) and ensured unknown `/api/*` paths always return `404` JSON across all HTTP methods instead of SPA HTML.
  - Updated reminder trigger API and UI labels (`StandupView`, `RemindersTeamView`) to accurately report in-app audit log recording rather than claiming external delivery.

### Fixed & Hardened
- **Corrupt Workspace Recovery Mode**: `createFileWorkspaceStore` preserves malformed `.data/workspace.json` files untouched on disk and enters read-only recovery mode (`503` `{ error, recoveryMode: true }`) surfaced in `App.tsx`.
- **Strict Calendar Date Validation**: `isValidIsoDate` rejects impossible dates (`2026-02-31`, `2025-02-29`) across standups, carry-over, task creation/editing, draft publishing, and velocity analysis before mutating state.
- **WebSocket Authentication & Disconnect Cleanup**: Added pre-upgrade `Origin` checks and `jose` JWKS Firebase ID token verification on both `/ws/live-interview` and `/ws/live-transcribe` (with Firebase ID tokens sent from `StandupLiveView`), plus `LiveSessionTracker` cleanup across disconnect-before-ready, disconnect-during-stream, and reconnect.
- **Automated Backend & WebSocket Tests**: Added `src/server/app.test.ts` (Bun test suite) and calendar date assertions in `src/utils/standupLogic.test.ts`; documented architecture in `docs/adr/0002-elysia2-bun-eden-migration.md`.

## [1.0.7] - 2026-12-04

### Added
- **Project Documentation & Screenshots (`README.md`)**: Added comprehensive `README.md` covering features, architecture/project structure, environment setup, verification commands, and live app screenshots in `docs/screenshots/` across desktop (light & dark modes) and mobile viewports.

## [1.0.6] - 2026-12-03

### Changed
- **Mobile-First Responsive UI/UX Across All Views**:
  - Added a sticky mobile bottom navigation bar (`Standup`, `Tasks`, `Reports`, `Live`, `Team`) and quick workspace team switcher in the compact mobile header so every primary view and team switch is one thumb-tap away while keeping aggregate sticky chrome under 15% of viewport height.
  - Replaced wide horizontal-scrolling tables in **Tasks** and **Team Directory** with stacked mobile cards (`md:hidden`) while preserving full desktop data tables (`md:block`).
  - Upgraded **Check-in**, **Create/Edit Task**, and **Confirmation** modals into mobile-friendly scrollable bottom sheets with 44px+ touch targets, 2-column action footers, and responsive date/momentum grids.
  - Refined **Standup** week strip, **Reports** 10-day tiles and velocity chart labels, **Standup Live** controls, **Reminders** 7-day selector, and **Floating AI Assistant** positioning above the mobile bottom bar for clean zero-overflow mobile ergonomics.

## [1.0.5] - 2026-12-03

### Added
- **Light / Dark Mode Toggle with Persistence**: Added a cohesive obsidian-emerald dark color palette across all views, modals, charts, floating AI Assistant, and Google Sign-In button, with an accessible theme toggle in both the desktop sidebar and mobile header, instant flash-free boot initialization, and `localStorage` persistence (`standboard-theme`).

## [1.0.4] - 2026-12-03

### Added
- **Floating Expandable AI Assistant Across All Pages**: Added a persistent bottom-right `AI Assistant` floating launcher and expandable chat panel (`FloatingAiAssistant`) available on Standup, Tasks, Reports, Standup Live, and Reminders & Team pages, sharing the same conversation thread and model/High Thinking settings with the full `AI Assistant` view.
- **Natural Bahasa Indonesia / English Chat Matching**: Updated `/api/ai/chat` so the assistant naturally matches the user's language (Bahasa Indonesia or English).

## [1.0.3] - 2026-12-03

### Changed
- **Casual AI Voice Interviewer Tone**: Updated the `gemini-3.8-live` interviewer persona and opening prompts across Bahasa Indonesia (using relaxed `kamu`/`aku` instead of formal `Anda`), English, and Auto modes to sound like a friendly, laid-back teammate rather than a formal interviewer.

## [1.0.2] - 2026-12-03

### Added
- **Bahasa Indonesia AI Voice Interview**: Added a language selector (`Bahasa Indonesia`, `English`, `Auto (ID / EN)`) to the AI Standup Voice Interviewer (`gemini-3.8-live`) with native Bahasa Indonesia interviewer instructions and opening greeting, and updated transcript extraction (`gemini-4-hydrogen`) to preserve the speaker's original language.

## [1.0.1] - 2026-12-03

### Fixed
- **Gemini Live API WebSocket 404 (`gemini-3.8-live` & `gemini-3.5-transcribe-live`)**: Configured a dedicated server-side `v1beta` `GoogleGenAI` client for Live API sessions (`@google/genai` 3.x defaults to `v1`, which does not serve `BidiGenerateContent` and returned HTTP 404).
- **Live Voice & Dictation Handshake / Cleanup**: Delayed audio streaming and the initial AI interviewer greeting until the server emits `ready` after Live setup completes, handled early client disconnects cleanly, and preserved visible error alerts on WebSocket failures.
- **Error Reporting & Tests**: Added `ErrorEvent` message extraction and regression unit tests for Live client `v1beta` configuration and error formatting.

## [1.0.0] - 2026-12-03

### Added
- **Daily Standup Board**: Multi-team remote standup board with 7-day calendar strip, daily KPI cards (Plans, Completed, Blockers, Pending Check-ins), member check-in modal, unfinished task carry-over, quick reminder nudges, and summary copy export.
- **Tasks & Google Tasks Sync**: Sprint progress tracker with List/Board views, search and multi-facet filtering, CRUD modal, and live Google Tasks integration (list, import, push, complete, delete) protected by explicit user confirmation dialogs.
- **Manager Reports & Velocity Dashboard**: Daily and Weekly rollups grouped by role or project, SVG team velocity trend chart, formula-safe CSV export, and **Executive Velocity Briefing** powered by `gemini-4-carbon` with `ThinkingLevel.HIGH`.
- **Standup Live Room (Video Meet + AI Voice Interview + Transcription)**:
  - Instant Google Meet conference room creation and recent conference history via Google Meet API (`meetings.space.created`, `meetings.space.readonly`).
  - Real-time AI standup voice interviewer via `gemini-3.8-live` over WebSocket (16kHz PCM input, 24kHz gapless PCM output, live transcripts).
  - Live microphone dictation via `gemini-3.5-transcribe-live` and pre-recorded voice note transcription via `gemini-3.5-transcribe`.
  - Structured AI draft extraction (`gemini-4-hydrogen`) that converts transcripts directly into selectable daily standup items.
- **Multi-Turn AI Assistant**: Scrollable Gemini standup chatbot with selectable personas, model picker (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`, `gemini-4-neon`, `gemini-4-carbon`), and High Thinking mode toggle.
- **Daily Reminders & Team Directory**: Timezone-aware reminder scheduling, instant team nudges, delivery audit log, and team roster management.
- **Automated Unit Tests**: Added `node:test` coverage for calendar helpers, velocity scoring, task metrics, input validation, CSV formula escaping, and Google Meet URL validation.

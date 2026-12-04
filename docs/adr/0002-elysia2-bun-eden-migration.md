# ADR 0002: Migrate Backend & Client Contract to Elysia 2 RC on Bun with Eden Treaty

- **Status**: Accepted
- **Date**: 2026-12-04
- **Supersedes in part**: [ADR 0001](./0001-standboard-architecture.md) (Runtime, HTTP/WebSocket transport, and typed client layer)

## Context

StandBoard originally ran on Express 4 + `ws` on Node.js with untyped `fetch` calls from `src/services/workspaceApi.ts` and raw `new WebSocket(...)` calls from `StandupLiveView.tsx`. That architecture lacked end-to-end compile-time schema/type parity between backend routes and frontend calls, relied on manual Express JSON error handling, allowed unauthenticated WebSocket upgrades, lacked read-only corruption recovery, and accepted impossible calendar dates such as `2026-02-31`.

## Decision

1. **Pinned Runtime & Elysia 2 RC Stack (`bun.lock`)**:
   - **Runtime**: Bun `1.4.5` (`engines.bun: "1.4.5"`).
   - **Framework**: `elysia@2.0.0-rc.7` (strictly using Elysia 2 APIs: `(path, hook, handler)` route order, `import { websocket } from 'elysia/websocket'`, `ws.query` for query context, and Elysia 2 `onError` class/code normalization).
   - **Static Serving**: `@elysia/static@2.0.0-rc.0` (`await staticPlugin(...)` in production builds).
   - **Typed Client**: `@elysia/eden@2.0.0-rc.1` (`treaty<App>(origin, { parseDate: false })`) in `src/services/workspaceApi.ts` for all `/api/*` RPC calls and `.ws(...)` WebSocket subscriptions (`connectLiveInterviewSocket`, `connectLiveTranscribeSocket`). Setting `parseDate: false` preserves ISO timestamp strings expected by UI formatters and `.data/workspace.json`.
2. **Modular App Composition & Testability (`src/server/*`)**:
   - Extracted the Elysia application factory `createStandBoardApp({ store, gemini, verifyWsAuth })` into `src/server/app.ts`, separating transport routing from filesystem storage (`src/server/store.ts`), Gemini orchestration (`src/server/geminiService.ts`), and WebSocket authentication (`src/server/wsAuth.ts`).
   - Kept `server.ts` as the thin runtime entrypoint bridging Vite on `127.0.0.1:0` in dev and `@elysia/static` + SPA fallback in production on port `3000`.
3. **API Compatibility & Error Contract**:
   - Normalized Elysia 2 `ValidationError` (default `422` RFC 9457 Problem JSON) and `ParseError` via global `.onError('global', ...)` to HTTP `400` `{ error: string }`, matching existing UI expectations.
   - Registered explicit `/api/*` fallback handlers across all HTTP methods before any SPA wildcard fallback so unknown `/api/*` requests always return HTTP `404` `application/json`.
4. **Hardening & Legacy Bug Fixes**:
   - **Corrupt Workspace Recovery Mode**: `createFileWorkspaceStore` preserves corrupt or invalid `.data/workspace.json` files byte-for-byte untouched and enters read-only recovery mode (`503` `{ error, recoveryMode: true }`) on `/api/workspace` and all mutations. Created `.data/workspace.pre-elysia2.bak.json` prior to cutover while preserving identical `.data/workspace.json` schema for Express rollback.
   - **Strict Calendar Date Validation**: `isValidIsoDate` verifies UTC calendar round-trips (`2026-02-31`, `2025-02-29` rejected with `400` prior to state mutation).
   - **Honest Reminder Audit Logging**: `/api/reminders/:divisionId/send` and the UI state that reminders are recorded in the in-app workspace audit log (`logged: true`, external delivery not dispatched).
   - **WebSocket Authentication & Session Lifecycle**: `beforeHandle` validates same-origin headers and verifies Firebase ID tokens against Google's JWKS via `jose` before upgrading `/ws/live-interview` and `/ws/live-transcribe` (optional `ALLOW_UNAUTHENTICATED_WS=true` only when `NODE_ENV !== 'production'`). An internal `LiveSessionTracker` ensures early disconnects (before `ready`), mid-stream disconnects, and reconnects close upstream Gemini Live sessions cleanly with zero zombie sessions.

## Consequences

- Full compile-time TypeScript contract parity between Elysia 2 backend schemas (`src/server/app.ts`) and React frontend calls (`src/services/workspaceApi.ts`, `StandupLiveView.tsx`).
- Vite HMR cannot run over Express middleware; in dev mode, Bun forwards non-API/WS requests to an ephemeral Vite HTTP server on `127.0.0.1:0` (`server.ts`).
- `bun test` runs both pure domain unit tests and live HTTP + mock-Gemini WebSocket integration tests in under 1 second.

# StandBoard

Collaborative remote standup workspace combining daily check-ins, sprint task progress, manager velocity analytics, Google Tasks and Google Meet integration, and live Gemini AI voice interviews and coaching across desktop and mobile.

---

## Screenshots

### Daily Standup Workspace (Desktop — Light Mode)
![StandBoard Daily Standup Desktop](./docs/screenshots/desktop-standup.png)

### Standup Live Room — Google Meet & AI Voice Interviewer (EN / ID / Auto)
![StandBoard Standup Live Room](./docs/screenshots/desktop-standup-live.png)

### Manager Reports & Executive Velocity Briefing (Desktop — Dark Mode)
![StandBoard Reports and Velocity Dark Mode](./docs/screenshots/desktop-reports-dark.png)

### Mobile-First Responsive Layout (390px)
![StandBoard Mobile Responsive Layout](./docs/screenshots/mobile-standup.png)

---

## Key Features

- **Daily Standup Board**: Multi-team workspace (`Product & Engineering`, `Operations & Field`, `Design & Mobile`), 7-day interactive calendar strip, daily KPI metrics (`Plans`, `Completed`, `Blockers`, `Pending Check-in`), member check-in bottom-sheet/modal, unfinished task carry-over, and one-click summary copy.
- **Tasks & Google Tasks Sync**: Sprint progress tracker with List and Kanban Board views, search and multi-facet filtering, responsive mobile task cards, CRUD modals, and Google Tasks sync (list, import, push, status toggle, delete) protected by explicit confirmation dialogs.
- **Standup Live Room (Google Meet + Gemini Live Voice & Transcription)**:
  - Instant Google Meet conference room creation and recent conference history via the Google Meet API.
  - Real-time bidirectional AI voice standup interviewer powered by `gemini-3.8-live` over WebSockets (16kHz PCM mic input, 24kHz PCM playback) supporting casual **Bahasa Indonesia**, **English**, and **Auto (ID / EN)** modes plus selectable voices.
  - Live microphone dictation (`gemini-3.5-transcribe-live`), audio file transcription (`gemini-3.5-transcribe`), and structured AI draft extraction (`gemini-4-hydrogen`) straight into daily standup updates.
- **Manager Reports & Velocity Analytics**: Daily and weekly rollups grouped by member/role or project, SVG team velocity trend chart, formula-safe CSV export, and **Executive Velocity Briefing** powered by `gemini-4-carbon` with `ThinkingLevel.HIGH`.
- **Global Expandable AI Assistant**: Persistent floating `AI Assistant` widget across every page plus a full-view multi-turn coaching workspace sharing conversation state, personas (`Agile Coach`, `Velocity Analyst`, `Standup Interviewer`), model selection, and natural Bahasa Indonesia / English matching.
- **Reminders & Team Directory**: Timezone-aware reminder schedules, active day selection, instant pending-member nudges, audit log, and team roster management.
- **Responsive Mobile UX & Dark Mode**: Compact mobile header with inline team switcher, sticky bottom navigation bar, mobile-adapted cards and bottom sheets, and persistent Light / Dark mode (`localStorage`).

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide icons, Motion
- **Backend**: Node.js, Express (`server.ts`), WebSockets (`ws`), JSON workspace store (`.data/workspace.json`)
- **AI Orchestration**: Server-side `@google/genai` SDK (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-3.8-live`, `gemini-3.5-transcribe`, `gemini-3.5-transcribe-live`)
- **Google Workspace Auth**: Client-side Firebase Authentication (`firebase/auth`) with in-memory OAuth Bearer tokens for Google Tasks and Google Meet
- **Testing**: Built-in Node test runner via `tsx --test`

---

## Project Structure

```text
.
├── server.ts                          # Express API + WebSocket bridges (/ws/live-interview, /ws/live-transcribe)
├── src/
│   ├── App.tsx                        # Main workspace shell, theme & navigation state
│   ├── components/                    # Views (Standup, Tasks, Reports, Standup Live, AI Coach, Reminders, Floating Assistant)
│   ├── hooks/                         # Shared multi-turn AI chat hook
│   ├── services/                      # Workspace API client & Firebase/Google Workspace OAuth helpers
│   ├── utils/                         # Pure domain logic & unit tests (standupLogic.ts / standupLogic.test.ts)
│   └── data/                          # Seed workspace fixtures
├── docs/
│   ├── adr/                           # Architecture Decision Records
│   └── screenshots/                   # App UI screenshots referenced in this README
├── .env.example                       # Environment variable template
└── CHANGELOG.md                       # Version history
```

---

## Getting Started

### Prerequisites

- Node.js 20+
- A Gemini API key (`GEMINI_API_KEY`) configured in your environment or AI Studio Secrets
- *(Optional)* Google Workspace OAuth enabled in `firebase-applet-config.json` for Google Tasks and Google Meet sync

### Environment Variables

Copy `.env.example` to `.env` for local development and set:

```bash
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
APP_URL="http://localhost:3000"
```

> Never expose `GEMINI_API_KEY` in client-side code. All Gemini REST and Live WebSocket calls run exclusively through `server.ts`.

### Install & Run

```bash
npm install
npm run dev
```

The app runs on `http://localhost:3000` (Express API + Vite middleware in development).

### Production Build & Start

```bash
npm run build
npm start
```

---

## Verification Commands

```bash
npm test      # Run unit tests (src/utils/standupLogic.test.ts)
npm run lint  # Run TypeScript type checks (tsc --noEmit)
npm run build # Build production client bundle
```

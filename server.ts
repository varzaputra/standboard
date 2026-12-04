import 'dotenv/config';
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  Type,
  type LiveServerMessage,
} from '@google/genai';
import { createSeedWorkspace } from './src/data/seedWorkspace';
import {
  buildInterviewPromptConfig,
  buildLiveGeminiClientOptions,
  extractErrorMessage,
  isValidMeetUrl,
  normalizeInterviewLanguage,
  validateStandupInput,
  validateTaskInput,
} from './src/utils/standupLogic';
import type {
  DivisionId,
  LiveDraftActivity,
  LiveSessionMessage,
  MeetSpaceRecord,
  ReminderConfig,
  ReminderLog,
  StandupEntry,
  TaskItem,
  TaskPriority,
  TaskStatus,
  WorkspaceState,
} from './src/types/standup';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DATA_FILE = path.resolve(DATA_DIR, 'workspace.json');

const ALLOWED_DIVISIONS = new Set<DivisionId>(['engineering', 'm2mpd', 'design']);
const ALLOWED_CHAT_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
  'gemini-4-carbon',
]);
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mp3',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/aac',
]);
const ALLOWED_TASK_STATUSES = new Set<TaskStatus>(['todo', 'in_progress', 'blocked', 'done']);
const ALLOWED_TASK_PRIORITIES = new Set<TaskPriority>(['low', 'medium', 'high']);

function getGeminiApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Check Settings > Secrets in AI Studio.'
    );
  }
  return apiKey;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Gemini Live API (BidiGenerateContent) requires v1beta; @google/genai 3.x defaults to v1.
function getLiveGeminiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  return new GoogleGenAI(buildLiveGeminiClientOptions(apiKey));
}

function loadWorkspace(): WorkspaceState {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as WorkspaceState;
      if (parsed && Array.isArray(parsed.members) && Array.isArray(parsed.entries)) {
        return parsed;
      }
    }
  } catch (err) {
    console.error('Failed to read persisted workspace, seeding fresh state:', err);
  }
  const seed = createSeedWorkspace();
  saveWorkspace(seed);
  return seed;
}

function saveWorkspace(state: WorkspaceState): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2), 'utf-8');
}

function formatCurrentTimeShort(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function cleanString(value: unknown, maxLen = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

async function startServer() {
  let workspace = loadWorkspace();

  const app = express();
  app.use(express.json({ limit: '20mb' }));

  // Health & Workspace bootstrap
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/workspace', (_req, res) => {
    res.json(workspace);
  });

  // Upsert daily standup entry
  app.post('/api/standups', (req, res) => {
    const body = req.body ?? {};
    const memberId = cleanString(body.memberId, 80);
    const divisionId = cleanString(body.divisionId, 40) as DivisionId;
    const date = cleanString(body.date, 20);
    const mood = cleanString(body.mood, 20) || 'focused';
    const source = cleanString(body.source, 20) || 'manual';

    if (!ALLOWED_DIVISIONS.has(divisionId)) {
      res.status(400).json({ error: 'Invalid division.' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      res.status(400).json({ error: 'Invalid date format (expected YYYY-MM-DD).' });
      return;
    }
    const member = workspace.members.find((m) => m.id === memberId);
    if (!member) {
      res.status(404).json({ error: 'Team member not found.' });
      return;
    }

    const plansRaw: string[] = Array.isArray(body.plans)
      ? body.plans.map((p: unknown) => cleanString(typeof p === 'string' ? p : (p as { text?: string })?.text, 400)).filter(Boolean)
      : [];
    const completedRaw: string[] = Array.isArray(body.completed)
      ? body.completed.map((p: unknown) => cleanString(typeof p === 'string' ? p : (p as { text?: string })?.text, 400)).filter(Boolean)
      : [];
    const blockersRaw: string[] = Array.isArray(body.blockers)
      ? body.blockers.map((p: unknown) => cleanString(typeof p === 'string' ? p : (p as { text?: string })?.text, 400)).filter(Boolean)
      : [];

    const check = validateStandupInput({
      plans: plansRaw,
      completed: completedRaw,
      blockers: blockersRaw,
    });
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    const existingIndex = workspace.entries.findIndex(
      (e) => e.memberId === memberId && e.divisionId === divisionId && e.date === date
    );

    const allowedMoods = new Set(['focused', 'energized', 'blocked', 'steady']);
    const allowedSources = new Set(['manual', 'ai-interview', 'transcript', 'import']);

    const entry: StandupEntry = {
      id: existingIndex >= 0 ? workspace.entries[existingIndex].id : `e-${crypto.randomUUID().slice(0, 8)}`,
      memberId,
      divisionId,
      date,
      plans: plansRaw.map((text, idx) => ({ id: `pl-${Date.now()}-${idx}`, text })),
      completed: completedRaw.map((text, idx) => ({ id: `cp-${Date.now()}-${idx}`, text })),
      blockers: blockersRaw.map((text, idx) => ({ id: `bl-${Date.now()}-${idx}`, text })),
      mood: (allowedMoods.has(mood) ? mood : 'focused') as StandupEntry['mood'],
      updatedAt: `${formatCurrentTimeShort()} Local`,
      source: (allowedSources.has(source) ? source : 'manual') as StandupEntry['source'],
    };

    if (existingIndex >= 0) {
      workspace.entries[existingIndex] = entry;
    } else {
      workspace.entries.push(entry);
    }

    saveWorkspace(workspace);
    res.json({ entry, workspace });
  });

  // Carry over a task into a member's standup plan for a date
  app.post('/api/standups/carry-over', (req, res) => {
    const body = req.body ?? {};
    const taskId = cleanString(body.taskId, 80);
    const date = cleanString(body.date, 20);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      res.status(400).json({ error: 'Invalid date.' });
      return;
    }
    const task = workspace.tasks.find((t) => t.id === taskId);
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }

    const existing = workspace.entries.find(
      (e) => e.memberId === task.assigneeId && e.divisionId === task.divisionId && e.date === date
    );

    if (existing) {
      const alreadyLinked = existing.plans.some(
        (p) => p.linkedTaskId === task.id || p.text.toLowerCase() === task.title.toLowerCase()
      );
      if (!alreadyLinked) {
        existing.plans.push({
          id: `co-${Date.now()}`,
          text: task.title,
          linkedTaskId: task.id,
          source: 'carryover',
        });
        existing.updatedAt = `${formatCurrentTimeShort()} Local`;
      }
    } else {
      workspace.entries.push({
        id: `e-${crypto.randomUUID().slice(0, 8)}`,
        memberId: task.assigneeId,
        divisionId: task.divisionId,
        date,
        plans: [
          {
            id: `co-${Date.now()}`,
            text: task.title,
            linkedTaskId: task.id,
            source: 'carryover',
          },
        ],
        completed: [],
        blockers: [],
        mood: 'focused',
        updatedAt: `${formatCurrentTimeShort()} Local`,
        source: 'manual',
      });
    }

    saveWorkspace(workspace);
    res.json({ workspace });
  });

  // Tasks CRUD
  app.post('/api/tasks', (req, res) => {
    const body = req.body ?? {};
    const title = cleanString(body.title, 180);
    const project = cleanString(body.project, 80);
    const divisionId = cleanString(body.divisionId, 40) as DivisionId;
    const assigneeId = cleanString(body.assigneeId, 80);
    const status = (cleanString(body.status, 20) || 'todo') as TaskStatus;
    const priority = (cleanString(body.priority, 20) || 'medium') as TaskPriority;
    const dueDate = cleanString(body.dueDate, 20);
    const notes = cleanString(body.notes, 1000);
    const googleTaskId = cleanString(body.googleTaskId, 160) || undefined;
    const googleTaskListId = cleanString(body.googleTaskListId, 160) || undefined;

    if (!ALLOWED_DIVISIONS.has(divisionId)) {
      res.status(400).json({ error: 'Invalid division.' });
      return;
    }
    if (!ALLOWED_TASK_STATUSES.has(status) || !ALLOWED_TASK_PRIORITIES.has(priority)) {
      res.status(400).json({ error: 'Invalid task status or priority.' });
      return;
    }

    const validation = validateTaskInput({ title, project, dueDate, assigneeId });
    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const nowIso = new Date().toISOString();
    const task: TaskItem = {
      id: `t-${crypto.randomUUID().slice(0, 8)}`,
      title,
      project,
      divisionId,
      assigneeId,
      status,
      priority,
      dueDate,
      notes,
      googleTaskId,
      googleTaskListId,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    workspace.tasks.unshift(task);
    saveWorkspace(workspace);
    res.status(201).json({ task, workspace });
  });

  app.patch('/api/tasks/:id', (req, res) => {
    const id = cleanString(req.params.id, 80);
    const task = workspace.tasks.find((t) => t.id === id);
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }

    const body = req.body ?? {};
    if (body.title !== undefined) {
      const nextTitle = cleanString(body.title, 180);
      if (!nextTitle) {
        res.status(400).json({ error: 'Task title cannot be empty.' });
        return;
      }
      task.title = nextTitle;
    }
    if (body.project !== undefined) {
      const nextProject = cleanString(body.project, 80);
      if (nextProject) task.project = nextProject;
    }
    if (body.assigneeId !== undefined) {
      const nextAssignee = cleanString(body.assigneeId, 80);
      if (workspace.members.some((m) => m.id === nextAssignee)) {
        task.assigneeId = nextAssignee;
      }
    }
    if (body.status !== undefined) {
      const nextStatus = cleanString(body.status, 20) as TaskStatus;
      if (!ALLOWED_TASK_STATUSES.has(nextStatus)) {
        res.status(400).json({ error: 'Invalid status.' });
        return;
      }
      task.status = nextStatus;
    }
    if (body.priority !== undefined) {
      const nextPriority = cleanString(body.priority, 20) as TaskPriority;
      if (!ALLOWED_TASK_PRIORITIES.has(nextPriority)) {
        res.status(400).json({ error: 'Invalid priority.' });
        return;
      }
      task.priority = nextPriority;
    }
    if (body.dueDate !== undefined) {
      const nextDue = cleanString(body.dueDate, 20);
      if (/^\d{4}-\d{2}-\d{2}$/.test(nextDue)) task.dueDate = nextDue;
    }
    if (body.notes !== undefined) {
      task.notes = cleanString(body.notes, 1000);
    }
    if (body.googleTaskId !== undefined) {
      task.googleTaskId = cleanString(body.googleTaskId, 160) || undefined;
    }
    if (body.googleTaskListId !== undefined) {
      task.googleTaskListId = cleanString(body.googleTaskListId, 160) || undefined;
    }

    task.updatedAt = new Date().toISOString();
    saveWorkspace(workspace);
    res.json({ task, workspace });
  });

  app.delete('/api/tasks/:id', (req, res) => {
    const id = cleanString(req.params.id, 80);
    const before = workspace.tasks.length;
    workspace.tasks = workspace.tasks.filter((t) => t.id !== id);
    if (workspace.tasks.length === before) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    saveWorkspace(workspace);
    res.json({ workspace });
  });

  // Team member creation
  app.post('/api/members', (req, res) => {
    const body = req.body ?? {};
    const name = cleanString(body.name, 80);
    const role = cleanString(body.role, 80);
    const email = cleanString(body.email, 120);
    const timezone = cleanString(body.timezone, 60) || 'UTC';
    const divisionId = cleanString(body.divisionId, 40) as DivisionId;

    if (!name || !role || !ALLOWED_DIVISIONS.has(divisionId)) {
      res.status(400).json({ error: 'Name, role, and valid division are required.' });
      return;
    }

    const parts = name.split(/\s+/).filter(Boolean);
    const initials = (
      parts.length >= 2
        ? `${parts[0][0]}${parts[parts.length - 1][0]}`
        : name.slice(0, 2)
    ).toUpperCase();

    const palettes = [
      { bg: '#D1FAE5', text: '#065F46' },
      { bg: '#DBEAFE', text: '#1E40AF' },
      { bg: '#EDE9FE', text: '#5B21B6' },
      { bg: '#FEF3C7', text: '#92400E' },
      { bg: '#FCE7F3', text: '#9D174D' },
    ];
    const palette = palettes[workspace.members.length % palettes.length];

    const member = {
      id: `m-${crypto.randomUUID().slice(0, 8)}`,
      name,
      initials,
      role,
      divisionId,
      avatarBg: palette.bg,
      avatarText: palette.text,
      email: email || `${name.toLowerCase().replace(/[^a-z0-9]/g, '.')}@standboard.team`,
      timezone,
      active: true,
    };

    workspace.members.push(member);
    saveWorkspace(workspace);
    res.status(201).json({ member, workspace });
  });

  // Daily Reminders configuration & trigger
  app.put('/api/reminders/:divisionId', (req, res) => {
    const divisionId = cleanString(req.params.divisionId, 40) as DivisionId;
    if (!ALLOWED_DIVISIONS.has(divisionId)) {
      res.status(400).json({ error: 'Invalid division.' });
      return;
    }

    const body = req.body ?? {};
    const time = cleanString(body.time, 10);
    if (time && !/^\d{2}:\d{2}$/.test(time)) {
      res.status(400).json({ error: 'Reminder time must be HH:mm format.' });
      return;
    }

    const existing = workspace.reminders.find((r) => r.divisionId === divisionId);
    const allowedChannels = new Set(['in-app', 'email-digest', 'slack-webhook']);
    const nextChannel = allowedChannels.has(body.channel)
      ? (body.channel as ReminderConfig['channel'])
      : existing?.channel ?? 'in-app';

    const nextDays = Array.isArray(body.days)
      ? body.days.filter((d: unknown) => typeof d === 'number' && d >= 0 && d <= 6)
      : existing?.days ?? [1, 2, 3, 4, 5];

    if (existing) {
      if (typeof body.enabled === 'boolean') existing.enabled = body.enabled;
      if (time) existing.time = time;
      if (body.timezone) existing.timezone = cleanString(body.timezone, 60);
      existing.days = nextDays;
      existing.channel = nextChannel;
      if (body.customPrompt !== undefined) {
        existing.customPrompt = cleanString(body.customPrompt, 300);
      }
    } else {
      workspace.reminders.push({
        id: `rem-${divisionId}`,
        divisionId,
        enabled: Boolean(body.enabled ?? true),
        time: time || '09:00',
        timezone: cleanString(body.timezone, 60) || 'UTC',
        days: nextDays,
        channel: nextChannel,
        customPrompt: cleanString(body.customPrompt, 300) || 'Share your daily standup update.',
      });
    }

    saveWorkspace(workspace);
    res.json({ workspace });
  });

  app.post('/api/reminders/:divisionId/send', (req, res) => {
    const divisionId = cleanString(req.params.divisionId, 40) as DivisionId;
    if (!ALLOWED_DIVISIONS.has(divisionId)) {
      res.status(400).json({ error: 'Invalid division.' });
      return;
    }
    const body = req.body ?? {};
    const recipients: string[] = Array.isArray(body.recipientNames)
      ? body.recipientNames.map((n: unknown) => cleanString(n, 80)).filter(Boolean)
      : [];
    const message =
      cleanString(body.message, 300) ||
      'Friendly reminder to submit your daily standup check-in.';

    const config = workspace.reminders.find((r) => r.divisionId === divisionId);
    const nowIso = new Date().toISOString();
    if (config) {
      config.lastTriggeredAt = nowIso;
    }

    const log: ReminderLog = {
      id: `rlog-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: nowIso,
      divisionId,
      recipientNames: recipients.length > 0 ? recipients : ['Pending Team Members'],
      channel: config?.channel ?? 'in-app',
      message,
    };

    workspace.reminderLogs.unshift(log);
    workspace.reminderLogs = workspace.reminderLogs.slice(0, 30);
    saveWorkspace(workspace);
    res.json({ log, workspace });
  });

  // Save created Google Meet space metadata
  app.post('/api/meet-spaces', (req, res) => {
    const body = req.body ?? {};
    const meetingUri = cleanString(body.meetingUri, 300);
    const meetingCode = cleanString(body.meetingCode, 60);
    const name = cleanString(body.name, 120);
    const title = cleanString(body.title, 120) || 'Daily Standup Video Meet';
    const divisionId = cleanString(body.divisionId, 40) as DivisionId;

    if (!isValidMeetUrl(meetingUri)) {
      res.status(400).json({ error: 'Invalid Google Meet URL.' });
      return;
    }
    if (!ALLOWED_DIVISIONS.has(divisionId)) {
      res.status(400).json({ error: 'Invalid division.' });
      return;
    }

    const record: MeetSpaceRecord = {
      id: `meet-${crypto.randomUUID().slice(0, 8)}`,
      name: name || meetingCode,
      meetingUri,
      meetingCode: meetingCode || meetingUri.split('/').pop() || 'standup',
      createdAt: new Date().toISOString(),
      divisionId,
      title,
    };

    workspace.meetSpaces.unshift(record);
    workspace.meetSpaces = workspace.meetSpaces.slice(0, 20);
    saveWorkspace(workspace);
    res.status(201).json({ record, workspace });
  });

  // Live room messages & drafts
  app.post('/api/live/messages', (req, res) => {
    const body = req.body ?? {};
    const text = cleanString(body.text, 1500);
    const speakerId = cleanString(body.speakerId, 80) || 'member';
    const speakerName = cleanString(body.speakerName, 80) || 'Team Member';
    const role =
      body.role === 'ai-interviewer' || body.role === 'transcript'
        ? body.role
        : 'member';

    if (!text) {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }

    const msg: LiveSessionMessage = {
      id: `lm-${crypto.randomUUID().slice(0, 8)}`,
      speakerId,
      speakerName,
      role,
      text,
      timestamp: formatCurrentTimeShort(),
    };
    workspace.liveMessages.push(msg);
    workspace.liveMessages = workspace.liveMessages.slice(-80);
    saveWorkspace(workspace);
    res.status(201).json({ message: msg, workspace });
  });

  app.post('/api/live/drafts', (req, res) => {
    const body = req.body ?? {};
    const draftsInput = Array.isArray(body.drafts) ? body.drafts : [body];
    const added: LiveDraftActivity[] = [];

    for (const raw of draftsInput) {
      const text = cleanString(raw?.text, 400);
      const memberId = cleanString(raw?.memberId, 80);
      const category =
        raw?.category === 'completed' || raw?.category === 'blocker'
          ? raw.category
          : 'plan';
      const source = raw?.source === 'ai-extract' ? 'ai-extract' : 'manual';
      if (text && memberId) {
        const draft: LiveDraftActivity = {
          id: `ld-${crypto.randomUUID().slice(0, 8)}`,
          memberId,
          category,
          text,
          selected: true,
          source,
        };
        workspace.liveDrafts.push(draft);
        added.push(draft);
      }
    }

    saveWorkspace(workspace);
    res.status(201).json({ drafts: added, workspace });
  });

  app.patch('/api/live/drafts/:id', (req, res) => {
    const id = cleanString(req.params.id, 80);
    const draft = workspace.liveDrafts.find((d) => d.id === id);
    if (!draft) {
      res.status(404).json({ error: 'Draft not found.' });
      return;
    }
    if (typeof req.body?.selected === 'boolean') {
      draft.selected = req.body.selected;
    }
    if (typeof req.body?.text === 'string' && req.body.text.trim()) {
      draft.text = cleanString(req.body.text, 400);
    }
    saveWorkspace(workspace);
    res.json({ draft, workspace });
  });

  app.post('/api/live/publish', (req, res) => {
    const body = req.body ?? {};
    const divisionId = cleanString(body.divisionId, 40) as DivisionId;
    const date = cleanString(body.date, 20);
    if (!ALLOWED_DIVISIONS.has(divisionId) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      res.status(400).json({ error: 'Invalid division or date.' });
      return;
    }

    const selectedDrafts = workspace.liveDrafts.filter((d) => d.selected);
    if (selectedDrafts.length === 0) {
      res.status(400).json({ error: 'Select at least one draft activity to publish.' });
      return;
    }

    const byMember = new Map<string, LiveDraftActivity[]>();
    for (const draft of selectedDrafts) {
      const list = byMember.get(draft.memberId) ?? [];
      list.push(draft);
      byMember.set(draft.memberId, list);
    }

    for (const [memberId, items] of byMember.entries()) {
      let entry = workspace.entries.find(
        (e) => e.memberId === memberId && e.divisionId === divisionId && e.date === date
      );
      if (!entry) {
        entry = {
          id: `e-${crypto.randomUUID().slice(0, 8)}`,
          memberId,
          divisionId,
          date,
          plans: [],
          completed: [],
          blockers: [],
          mood: 'focused',
          updatedAt: `${formatCurrentTimeShort()} Local`,
          source: 'ai-interview',
        };
        workspace.entries.push(entry);
      }

      for (const item of items) {
        const standupItem = {
          id: `pub-${crypto.randomUUID().slice(0, 6)}`,
          text: item.text,
          source: 'ai-interview' as const,
        };
        if (item.category === 'plan') entry.plans.push(standupItem);
        else if (item.category === 'completed') entry.completed.push(standupItem);
        else entry.blockers.push(standupItem);
      }
      entry.updatedAt = `${formatCurrentTimeShort()} Local`;
      entry.source = 'ai-interview';
    }

    workspace.liveDrafts = workspace.liveDrafts.filter((d) => !d.selected);
    saveWorkspace(workspace);
    res.json({ publishedCount: selectedDrafts.length, workspace });
  });

  // =========================================================================
  // GEMINI AI ENDPOINTS (Server-side @google/genai SDK only)
  // =========================================================================

  // 1. Multi-turn Gemini Standup Chatbot (supports gemini-4-hydrogen, gemini-3.1-flash-lite, gemini-4-neon, and gemini-4-carbon High Thinking)
  app.post('/api/ai/chat', async (req, res) => {
    try {
      const body = req.body ?? {};
      const message = cleanString(body.message, 4000);
      if (!message) {
        res.status(400).json({ error: 'Message cannot be empty.' });
        return;
      }

      const highThinking = Boolean(body.highThinking);
      const requestedModel = cleanString(body.model, 60);
      const model = highThinking
        ? 'gemini-4-carbon'
        : ALLOWED_CHAT_MODELS.has(requestedModel)
        ? requestedModel
        : 'gemini-4-hydrogen';

      const rolePersona = cleanString(body.rolePersona, 60) || 'scrum-coach';
      const divisionId = (cleanString(body.divisionId, 40) || 'engineering') as DivisionId;

      const personaInstructions: Record<string, string> = {
        'scrum-coach':
          'You are StandBoard Agile Coach, an expert remote engineering scrum facilitator. Help teams run crisp 15-minute standups, sharpen vague updates into actionable deliverables, and unblock dependencies across timezones.',
        'velocity-analyst':
          'You are StandBoard Velocity Analyst, a staff engineering operations partner. Diagnose sprint bottlenecks, recurring blockers, overdue risk patterns, and propose measurable process adjustments.',
        'interviewer':
          'You are StandBoard AI Standup Interviewer. Conduct friendly, concise asynchronous standup check-ins by asking about completed work, today’s top priority, and any blockers, then summarize into structured bullet points.',
      };

      const division = workspace.divisions.find((d) => d.id === divisionId);
      const divMembers = workspace.members.filter((m) => m.divisionId === divisionId && m.active);
      const divTasks = workspace.tasks.filter((t) => t.divisionId === divisionId);
      const recentEntries = workspace.entries
        .filter((e) => e.divisionId === divisionId)
        .slice(-15);

      const contextBrief = [
        `Active Division: ${division?.name ?? divisionId} (${division?.code ?? ''})`,
        `Active Members (${divMembers.length}): ${divMembers.map((m) => `${m.name} (${m.role})`).join(', ')}`,
        `Tracked Tasks (${divTasks.length}): ${divTasks
          .map((t) => `[${t.status}] ${t.title} (due ${t.dueDate})`)
          .join('; ')}`,
        `Recent Standup Highlights: ${recentEntries
          .slice(0, 8)
          .map((e) => {
            const m = divMembers.find((x) => x.id === e.memberId)?.name ?? e.memberId;
            return `${e.date} ${m}: Plans=${e.plans.map((p) => p.text).join(' | ')}; Blockers=${e.blockers.map((b) => b.text).join(' | ') || 'none'}`;
          })
          .join('\n')}`,
      ].join('\n');

      const systemInstruction = `${personaInstructions[rolePersona] ?? personaInstructions['scrum-coach']}\n\nWorkspace Context:\n${contextBrief}\n\nKeep answers structured, practical, and grounded in the team data above. Match the user's language naturally (for example, reply in casual, natural Bahasa Indonesia when the user writes in Bahasa Indonesia, or English when they write in English).`;

      const rawHistory: unknown[] = Array.isArray(body.history)
        ? body.history.slice(-16)
        : [];
      const history = rawHistory
        .filter(
          (item: unknown): item is { role: 'user' | 'model'; text: string } =>
            typeof item === 'object' &&
            item !== null &&
            ((item as { role?: string }).role === 'user' ||
              (item as { role?: string }).role === 'model') &&
            typeof (item as { text?: string }).text === 'string' &&
            (item as { text: string }).text.trim().length > 0
        )
        .map((item: { role: 'user' | 'model'; text: string }) => ({
          role: item.role,
          parts: [{ text: item.text.slice(0, 4000) }],
        }));

      const ai = getGeminiClient();
      const chatConfig: Record<string, unknown> = {
        systemInstruction,
      };
      if (highThinking || model === 'gemini-4-carbon') {
        chatConfig.thinkingConfig = {
          thinkingLevel: ThinkingLevel.HIGH,
        };
      }

      const chat = ai.chats.create({
        model,
        history,
        config: chatConfig,
      });

      const response = await chat.sendMessage({ message });
      const replyText = response.text ?? '';
      if (!replyText.trim()) {
        res.status(502).json({ error: 'Gemini returned an empty response.' });
        return;
      }

      res.json({
        reply: replyText,
        model,
        thinkingUsed: highThinking || model === 'gemini-4-carbon',
      });
    } catch (err: unknown) {
      console.error('Gemini chat error:', err);
      const message =
        err instanceof Error ? err.message : 'Failed to generate AI response.';
      res.status(500).json({ error: message });
    }
  });

  // 2. Manager Deep Velocity & Bottleneck Analysis (MANDATORY gemini-4-carbon + ThinkingLevel.HIGH, no maxOutputTokens)
  app.post('/api/ai/velocity-analysis', async (req, res) => {
    try {
      const body = req.body ?? {};
      const divisionId = (cleanString(body.divisionId, 40) || 'engineering') as DivisionId;
      const date = cleanString(body.date, 20) || '2026-12-03';

      const division = workspace.divisions.find((d) => d.id === divisionId);
      const members = workspace.members.filter((m) => m.divisionId === divisionId && m.active);
      const entries = workspace.entries.filter((e) => e.divisionId === divisionId);
      const tasks = workspace.tasks.filter((t) => t.divisionId === divisionId);

      const prompt = [
        `Perform a deep executive velocity, execution-risk, and bottleneck review for remote engineering/operations division "${division?.name ?? divisionId}" as of ${date}.`,
        `Team Members (${members.length}): ${members.map((m) => `${m.name} — ${m.role} (${m.timezone})`).join('; ')}`,
        `Standup Entries (${entries.length} total):`,
        ...entries.slice(-25).map((e) => {
          const m = members.find((x) => x.id === e.memberId)?.name ?? e.memberId;
          return `- ${e.date} | ${m} | Completed: ${e.completed.map((i) => i.text).join('; ') || 'none'} | Plans: ${e.plans.map((i) => i.text).join('; ') || 'none'} | Blockers: ${e.blockers.map((i) => i.text).join('; ') || 'none'}`;
        }),
        `Tracked Tasks (${tasks.length}):`,
        ...tasks.map(
          (t) =>
            `- [${t.status.toUpperCase()} / ${t.priority}] ${t.title} (Project: ${t.project}, Due: ${t.dueDate}) — ${t.notes}`
        ),
        `Provide a concise, high-signal manager brief with 4 sections:`,
        `1. Executive Velocity Assessment (what is moving well vs stalling)`,
        `2. Root-Cause Bottlenecks & Blocker Clusters (recurring or multi-day risks)`,
        `3. Cross-Timezone & Participation Observations`,
        `4. Top 3 Manager Interventions for the Next 48 Hours`,
      ].join('\n');

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-carbon',
        contents: prompt,
        config: {
          systemInstruction:
            'You are a Principal Engineering Operations Advisor producing concise, evidence-backed executive velocity reports for engineering managers. Cite specific teammates, tasks, and dates from the provided workspace data. Avoid fluff.',
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.HIGH,
          },
        },
      });

      const analysis = response.text ?? '';
      if (!analysis.trim()) {
        res.status(502).json({ error: 'Deep analysis returned empty output.' });
        return;
      }

      res.json({
        analysis,
        model: 'gemini-4-carbon',
        thinkingLevel: 'HIGH',
        generatedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      console.error('Gemini velocity analysis error:', err);
      const message =
        err instanceof Error ? err.message : 'Failed to run deep velocity analysis.';
      res.status(500).json({ error: message });
    }
  });

  // 3. Extract structured standup drafts from Live room transcript/messages
  app.post('/api/ai/extract-standup', async (req, res) => {
    try {
      const body = req.body ?? {};
      const divisionId = (cleanString(body.divisionId, 40) || 'engineering') as DivisionId;
      const transcriptText = cleanString(body.transcript, 12000);
      const members = workspace.members.filter((m) => m.divisionId === divisionId && m.active);

      const sourceText =
        transcriptText ||
        workspace.liveMessages
          .map((m) => `${m.speakerName}: ${m.text}`)
          .join('\n');

      if (!sourceText.trim()) {
        res.status(400).json({ error: 'No transcript or conversation messages to extract from.' });
        return;
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Extract structured daily standup items from the following remote standup conversation.\nValid team members:\n${members
          .map((m) => `- id: "${m.id}", name: "${m.name}"`)
          .join('\n')}\n\nConversation / Transcript:\n${sourceText}`,
        config: {
          systemInstruction:
            'Extract clear, actionable daily standup items categorized strictly as "completed", "plan", or "blocker". Map each item to the closest matching memberId from the provided valid team members list (or the first memberId if speaker is ambiguous). Preserve the original language of each speaker update (for example, keep Bahasa Indonesia items in Bahasa Indonesia).',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                memberId: { type: Type.STRING },
                category: {
                  type: Type.STRING,
                  description: 'One of: completed, plan, blocker',
                },
                text: { type: Type.STRING },
              },
              required: ['memberId', 'category', 'text'],
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '[]').trim()) as Array<{
        memberId: string;
        category: string;
        text: string;
      }>;

      const validMemberIds = new Set(members.map((m) => m.id));
      const fallbackMemberId = members[0]?.id ?? 'm-elena';
      const extracted: LiveDraftActivity[] = [];

      for (const item of parsed.slice(0, 20)) {
        const text = cleanString(item.text, 400);
        if (!text) continue;
        const memberId = validMemberIds.has(item.memberId)
          ? item.memberId
          : fallbackMemberId;
        const category =
          item.category === 'completed' || item.category === 'blocker'
            ? item.category
            : 'plan';

        const draft: LiveDraftActivity = {
          id: `ld-${crypto.randomUUID().slice(0, 8)}`,
          memberId,
          category,
          text,
          selected: true,
          source: 'ai-extract',
        };
        workspace.liveDrafts.push(draft);
        extracted.push(draft);
      }

      saveWorkspace(workspace);
      res.json({ extracted, workspace });
    } catch (err: unknown) {
      console.error('Gemini extract error:', err);
      const message =
        err instanceof Error ? err.message : 'Failed to extract standup items.';
      res.status(500).json({ error: message });
    }
  });

  // 4. Pre-recorded Audio File Transcription (gemini-3.5-transcribe)
  app.post('/api/ai/transcribe', async (req, res) => {
    try {
      const body = req.body ?? {};
      const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
      const mimeType = cleanString(body.mimeType, 60).toLowerCase();

      if (!audioBase64) {
        res.status(400).json({ error: 'Audio data is required.' });
        return;
      }
      if (audioBase64.length > 18_000_000) {
        res.status(413).json({ error: 'Audio file is too large (max ~12MB).' });
        return;
      }
      const normalizedMime = mimeType.split(';')[0].trim();
      if (!ALLOWED_AUDIO_MIMES.has(normalizedMime)) {
        res.status(400).json({
          error: 'Unsupported audio format. Upload MP3, WAV, WEBM, OGG, or M4A.',
        });
        return;
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime,
                data: audioBase64,
              },
            },
            {
              text: 'Transcribe this remote team standup voice update accurately, preserving technical terms and speaker clarity.',
            },
          ],
        },
      });

      const transcript = (response.text ?? '').trim();
      if (!transcript) {
        res.status(502).json({ error: 'Transcription returned empty text.' });
        return;
      }

      res.json({ transcript, model: 'gemini-3.5-transcribe' });
    } catch (err: unknown) {
      console.error('Gemini transcribe error:', err);
      const message =
        err instanceof Error ? err.message : 'Failed to transcribe audio file.';
      res.status(500).json({ error: message });
    }
  });

  // HTTP server + WebSockets for Gemini Live API (gemini-3.8-live & gemini-3.5-transcribe-live)
  const server = http.createServer(app);
  const wssInterview = new WebSocketServer({ noServer: true });
  const wssTranscribe = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (reqUrl.pathname === '/ws/live-interview') {
      wssInterview.handleUpgrade(request, socket, head, (ws) => {
        wssInterview.emit('connection', ws, request);
      });
    } else if (reqUrl.pathname === '/ws/live-transcribe') {
      wssTranscribe.handleUpgrade(request, socket, head, (ws) => {
        wssTranscribe.emit('connection', ws, request);
      });
    } else {
      // Leave unhandled upgrades alone (or destroy if not Vite)
      socket.destroy();
    }
  });

  // WebSocket 1: Real-Time AI Standup Voice Interviewer (gemini-3.8-live)
  wssInterview.on('connection', async (clientWs: WebSocket, req) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const memberName = cleanString(reqUrl.searchParams.get('memberName'), 80) || 'Team Member';
    const divisionName = cleanString(reqUrl.searchParams.get('divisionName'), 80) || 'Product & Engineering';
    const voiceName = cleanString(reqUrl.searchParams.get('voice'), 20) || 'Zephyr';
    const language = normalizeInterviewLanguage(reqUrl.searchParams.get('language'));
    const allowedVoices = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);
    const selectedVoice = allowedVoices.has(voiceName) ? voiceName : 'Zephyr';
    const interviewPrompt = buildInterviewPromptConfig(memberName, divisionName, language);

    let session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let clientClosed = false;

    clientWs.on('close', () => {
      clientClosed = true;
      try {
        session?.close();
      } catch {
        // ignore cleanup error
      }
      session = null;
    });

    try {
      const ai = getLiveGeminiClient();
      const connectedSession = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: selectedVoice },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: interviewPrompt.systemInstruction,
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== clientWs.OPEN) return;
            const content = message.serverContent;
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ type: 'audio', audio: part.inlineData.data }));
              }
            }
            if (content?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  type: 'inputTranscript',
                  text: content.inputTranscription.text,
                })
              );
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  type: 'outputTranscript',
                  text: content.outputTranscription.text,
                })
              );
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ type: 'interrupted' }));
            }
            if (content?.turnComplete) {
              clientWs.send(JSON.stringify({ type: 'turnComplete' }));
            }
          },
          onerror: (err: unknown) => {
            const msg = extractErrorMessage(err, 'Live voice session error.');
            console.error('Live interview session error:', msg);
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'error',
                  error: msg,
                })
              );
            }
          },
          onclose: () => {
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.send(JSON.stringify({ type: 'closed' }));
            }
          },
        },
      });

      if (clientClosed || clientWs.readyState !== clientWs.OPEN) {
        try {
          connectedSession.close();
        } catch {
          // ignore
        }
        return;
      }

      session = connectedSession;
    } catch (err: unknown) {
      const msg = extractErrorMessage(
        err,
        'Could not connect to Gemini Live voice service.'
      );
      console.error('Failed to connect gemini-3.8-live:', msg);
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(
          JSON.stringify({
            type: 'error',
            error: msg,
          })
        );
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session || clientClosed) return;
      try {
        const msg = JSON.parse(raw.toString());
        if (typeof msg.audio === 'string' && msg.audio.length > 0) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (typeof msg.text === 'string' && msg.text.trim()) {
          session.sendRealtimeInput({
            text: msg.text.trim().slice(0, 1000),
          });
        }
      } catch (err) {
        console.error('Invalid WS message in live-interview:', err);
      }
    });

    if (clientWs.readyState === clientWs.OPEN) {
      clientWs.send(JSON.stringify({ type: 'ready', model: 'gemini-3.8-live' }));
    }
  });

  // WebSocket 2: Real-Time Streaming Audio Transcription (gemini-3.5-transcribe-live)
  wssTranscribe.on('connection', async (clientWs: WebSocket) => {
    let session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let clientClosed = false;

    clientWs.on('close', () => {
      clientClosed = true;
      try {
        session?.close();
      } catch {
        // ignore
      }
      session = null;
    });

    try {
      const ai = getLiveGeminiClient();
      const connectedSession = await ai.live.connect({
        model: 'gemini-3.5-transcribe-live',
        config: {
          responseModalities: [Modality.TEXT],
          inputAudioTranscription: {
            languageCodes: [],
          },
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== clientWs.OPEN) return;
            const content = message.serverContent;
            if (content?.interimInputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  type: 'interim',
                  text: content.interimInputTranscription.text,
                })
              );
            }
            if (content?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  type: 'final',
                  text: content.inputTranscription.text,
                })
              );
            }
          },
          onerror: (err: unknown) => {
            const msg = extractErrorMessage(err, 'Live transcription error.');
            console.error('Live transcribe error:', msg);
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'error',
                  error: msg,
                })
              );
            }
          },
          onclose: () => {
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.send(JSON.stringify({ type: 'closed' }));
            }
          },
        },
      });

      if (clientClosed || clientWs.readyState !== clientWs.OPEN) {
        try {
          connectedSession.close();
        } catch {
          // ignore
        }
        return;
      }

      session = connectedSession;
    } catch (err: unknown) {
      const msg = extractErrorMessage(
        err,
        'Could not connect to live transcription service.'
      );
      console.error('Failed to connect gemini-3.5-transcribe-live:', msg);
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(
          JSON.stringify({
            type: 'error',
            error: msg,
          })
        );
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session || clientClosed) return;
      try {
        const msg = JSON.parse(raw.toString());
        if (typeof msg.audio === 'string' && msg.audio.length > 0) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch (err) {
        console.error('Invalid WS message in live-transcribe:', err);
      }
    });

    if (clientWs.readyState === clientWs.OPEN) {
      clientWs.send(
        JSON.stringify({ type: 'ready', model: 'gemini-3.5-transcribe-live' })
      );
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`StandBoard server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start StandBoard server:', err);
  process.exit(1);
});

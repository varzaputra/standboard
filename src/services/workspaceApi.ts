import { treaty } from '@elysia/eden';
import type { App } from '../server/app';
import type {
  DivisionId,
  LiveDraftActivity,
  LiveSessionMessage,
  LiveSessionRecord,
  ReminderConfig,
  ReminderLog,
  StandupEntry,
  TaskPriority,
  TaskStatus,
  WorkspaceState,
} from '../types/standup';

export class WorkspaceApiError extends Error {
  readonly status: number;
  readonly recoveryMode: boolean;

  constructor(message: string, status = 500, recoveryMode = false) {
    super(message);
    this.name = 'WorkspaceApiError';
    this.status = status;
    this.recoveryMode = recoveryMode;
  }
}

export function createStandBoardEdenClient(
  baseUrl?: string,
  config?: Parameters<typeof treaty<App>>[1]
) {
  const origin =
    baseUrl ??
    (typeof window !== 'undefined'
      ? window.location.origin
      : 'http://localhost:3000');
  return treaty<App>(origin, {
    parseDate: false,
    ...config,
  });
}

export const edenClient = createStandBoardEdenClient();

interface EdenResultLike {
  data: unknown;
  error: {
    status?: unknown;
    value?: unknown;
  } | null;
  status: number;
}

function unwrapEden<T>(result: EdenResultLike): T {
  if (result.error) {
    const val = result.error.value;
    const status =
      typeof result.error.status === 'number'
        ? result.error.status
        : result.status || 500;
    if (typeof val === 'object' && val !== null) {
      const record = val as { error?: unknown; message?: unknown; recoveryMode?: unknown };
      const msg =
        (typeof record.error === 'string' && record.error) ||
        (typeof record.message === 'string' && record.message) ||
        `Request failed (${status})`;
      throw new WorkspaceApiError(msg, status, Boolean(record.recoveryMode));
    }
    if (typeof val === 'string' && val.trim()) {
      throw new WorkspaceApiError(val.trim(), status);
    }
    throw new WorkspaceApiError(`Request failed (${status})`, status);
  }

  if (
    typeof result.data === 'object' &&
    result.data !== null &&
    'error' in result.data &&
    typeof (result.data as { error?: unknown }).error === 'string'
  ) {
    const record = result.data as { error: string; recoveryMode?: unknown };
    throw new WorkspaceApiError(
      record.error,
      result.status || 400,
      Boolean(record.recoveryMode)
    );
  }

  return result.data as T;
}

export const workspaceApi = {
  fetchWorkspace: async () =>
    unwrapEden<WorkspaceState>(await edenClient.api.workspace.get()),

  saveStandup: async (payload: {
    memberId: string;
    divisionId: DivisionId;
    date: string;
    plans: string[];
    completed: string[];
    blockers: string[];
    mood: StandupEntry['mood'];
    source?: StandupEntry['source'];
  }) =>
    unwrapEden<{ entry: StandupEntry; workspace: WorkspaceState }>(
      await edenClient.api.standups.post(payload)
    ),

  carryOverTask: async (taskId: string, date: string) =>
    unwrapEden<{ workspace: WorkspaceState }>(
      await edenClient.api.standups['carry-over'].post({ taskId, date })
    ),

  createTask: async (payload: {
    title: string;
    project: string;
    divisionId: DivisionId;
    assigneeId: string;
    status: TaskStatus;
    priority: TaskPriority;
    dueDate: string;
    notes: string;
    googleTaskId?: string;
    googleTaskListId?: string;
  }) =>
    unwrapEden<{ workspace: WorkspaceState }>(
      await edenClient.api.tasks.post(payload)
    ),

  updateTask: async (
    id: string,
    payload: Partial<{
      title: string;
      project: string;
      assigneeId: string;
      status: TaskStatus;
      priority: TaskPriority;
      dueDate: string;
      notes: string;
      googleTaskId: string;
      googleTaskListId: string;
    }>
  ) =>
    unwrapEden<{ workspace: WorkspaceState }>(
      await edenClient.api.tasks({ id }).patch(payload)
    ),

  deleteTask: async (id: string) =>
    unwrapEden<{ workspace: WorkspaceState }>(
      await edenClient.api.tasks({ id }).delete()
    ),

  addMember: async (payload: {
    name: string;
    role: string;
    email: string;
    timezone: string;
    divisionId: DivisionId;
  }) =>
    unwrapEden<{ workspace: WorkspaceState }>(
      await edenClient.api.members.post(payload)
    ),

  saveReminderConfig: async (
    divisionId: DivisionId,
    payload: Partial<ReminderConfig>
  ) =>
    unwrapEden<{ workspace: WorkspaceState }>(
      await edenClient.api.reminders({ divisionId }).put(payload)
    ),

  sendReminderNow: async (
    divisionId: DivisionId,
    payload: { recipientNames: string[]; message: string }
  ) =>
    unwrapEden<{
      logged: boolean;
      notice: string;
      log: ReminderLog;
      workspace: WorkspaceState;
    }>(await edenClient.api.reminders({ divisionId }).send.post(payload)),

  saveMeetSpace: async (payload: {
    name: string;
    meetingUri: string;
    meetingCode: string;
    divisionId: DivisionId;
    title: string;
  }) =>
    unwrapEden<{ workspace: WorkspaceState }>(
      await edenClient.api['meet-spaces'].post(payload)
    ),

  createLiveSession: async (payload: {
    divisionId: DivisionId;
    title?: string;
  }) =>
    unwrapEden<{ session: LiveSessionRecord; workspace: WorkspaceState }>(
      await edenClient.api.live.sessions.post(payload)
    ),

  postLiveMessage: async (payload: {
    divisionId: DivisionId;
    sessionId?: string;
    speakerId: string;
    speakerName: string;
    role: LiveSessionMessage['role'];
    text: string;
  }) =>
    unwrapEden<{ workspace: WorkspaceState }>(
      await edenClient.api.live.messages.post(payload)
    ),

  addLiveDraft: async (payload: {
    divisionId: DivisionId;
    sessionId?: string;
    memberId: string;
    category: LiveDraftActivity['category'];
    text: string;
    source?: LiveDraftActivity['source'];
  }) =>
    unwrapEden<{ workspace: WorkspaceState }>(
      await edenClient.api.live.drafts.post(payload)
    ),

  updateLiveDraft: async (
    id: string,
    payload: Partial<Pick<LiveDraftActivity, 'selected' | 'text'>> & {
      memberId?: string;
    }
  ) =>
    unwrapEden<{ workspace: WorkspaceState }>(
      await edenClient.api.live.drafts({ id }).patch(payload)
    ),

  publishLiveDrafts: async (
    divisionId: DivisionId,
    date: string,
    sessionId?: string
  ) =>
    unwrapEden<{ publishedCount: number; workspace: WorkspaceState }>(
      await edenClient.api.live.publish.post({ divisionId, date, sessionId })
    ),

  // Gemini AI endpoints
  sendChat: async (payload: {
    history: Array<{ role: 'user' | 'model'; text: string }>;
    message: string;
    rolePersona: string;
    model: string;
    highThinking: boolean;
    divisionId: DivisionId;
  }) =>
    unwrapEden<{ reply: string; model: string; thinkingUsed: boolean }>(
      await edenClient.api.ai.chat.post(payload)
    ),

  runVelocityAnalysis: async (divisionId: DivisionId, date: string) =>
    unwrapEden<{
      analysis: string;
      model: string;
      thinkingLevel: string;
      generatedAt: string;
    }>(await edenClient.api.ai['velocity-analysis'].post({ divisionId, date })),

  extractStandupDrafts: async (
    divisionId: DivisionId,
    transcript?: string,
    sessionId?: string
  ) =>
    unwrapEden<{ extracted: LiveDraftActivity[]; workspace: WorkspaceState }>(
      await edenClient.api.ai['extract-standup'].post({
        divisionId,
        transcript,
        sessionId,
      })
    ),

  transcribeAudioFile: async (audioBase64: string, mimeType: string) =>
    unwrapEden<{ transcript: string; model: string }>(
      await edenClient.api.ai.transcribe.post({ audioBase64, mimeType })
    ),
};

export function connectLiveInterviewSocket(query: {
  memberName: string;
  divisionName: string;
  voice: string;
  language: string;
  token?: string;
}) {
  return edenClient.ws['live-interview'].subscribe({
    query: {
      memberName: query.memberName,
      divisionName: query.divisionName,
      voice: query.voice,
      language: query.language,
      ...(query.token ? { token: query.token } : {}),
    },
  });
}

export function connectLiveTranscribeSocket(query?: { token?: string }) {
  return edenClient.ws['live-transcribe'].subscribe({
    query: query?.token ? { token: query.token } : {},
  });
}

export type LiveInterviewEdenSocket = ReturnType<typeof connectLiveInterviewSocket>;
export type LiveTranscribeEdenSocket = ReturnType<typeof connectLiveTranscribeSocket>;

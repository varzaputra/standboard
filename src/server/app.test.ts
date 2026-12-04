import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createStandBoardApp, getLiveSessionTracker } from './app';
import {
  createFileWorkspaceStore,
  createMemoryWorkspaceStore,
} from './store';
import type { GeminiService, LiveSessionLike } from './geminiService';
import type { WsAuthVerifier } from './wsAuth';
import { createSeedWorkspace } from '../data/seedWorkspace';
import { createStandBoardEdenClient } from '../services/workspaceApi';

function createStubGeminiService(overrides?: Partial<GeminiService>): GeminiService {
  const defaultSession = (): LiveSessionLike => ({
    sendRealtimeInput: () => {},
    close: () => {},
  });

  return {
    chat: async () => ({
      reply: 'Mock coach reply',
      model: 'gemini-4-hydrogen',
      thinkingUsed: false,
    }),
    velocityAnalysis: async () => ({
      analysis: 'Mock velocity analysis',
      model: 'gemini-4-carbon',
      thinkingLevel: 'HIGH',
      generatedAt: new Date().toISOString(),
    }),
    extractStandup: async () => [],
    transcribeAudio: async () => ({
      transcript: 'Mock audio transcript',
      model: 'gemini-3.5-transcribe',
    }),
    connectLiveInterview: async () => defaultSession(),
    connectLiveTranscribe: async () => defaultSession(),
    ...overrides,
  };
}

function createTokenAuthVerifier(validToken = 'valid-firebase-jwt'): WsAuthVerifier {
  return async ({ originHeader, hostHeader, token }) => {
    if (originHeader && hostHeader) {
      try {
        if (new URL(originHeader).host !== hostHeader) {
          return {
            authorized: false,
            status: 403,
            error: 'Cross-origin WebSocket connection rejected.',
          };
        }
      } catch {
        return {
          authorized: false,
          status: 403,
          error: 'Invalid WebSocket origin.',
        };
      }
    } else if (originHeader && !hostHeader) {
      return {
        authorized: false,
        status: 403,
        error: 'Cross-origin WebSocket connection rejected.',
      };
    }

    if (token !== validToken) {
      return {
        authorized: false,
        status: 401,
        error: 'Unauthorized WebSocket token.',
      };
    }

    return {
      authorized: true,
      uid: 'test-user-123',
      email: 'dev@standboard.team',
    };
  };
}

function waitForCondition(
  predicate: () => boolean,
  timeoutMs = 2000,
  stepMs = 15
): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error('Timed out waiting for condition'));
        return;
      }
      setTimeout(tick, stepMs);
    };
    tick();
  });
}

describe('Elysia 2 API compatibility, validation, and unknown /api/* 404 JSON', () => {
  test('normalizes Elysia 2 TypeBox validation errors (422 -> 400 { error }) and malformed JSON (400 { error })', async () => {
    const app = createStandBoardApp({
      store: createMemoryWorkspaceStore(),
      gemini: createStubGeminiService(),
      verifyWsAuth: createTokenAuthVerifier(),
    });

    const badValidationRes = await app.handle(
      new Request('http://localhost/api/tasks', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'Invalid division test',
          project: 'Core',
          divisionId: 'invalid-division',
          assigneeId: 'm-marcus',
          dueDate: '2026-12-05',
        }),
      })
    );
    expect(badValidationRes.status).toBe(400);
    const valBody = (await badValidationRes.json()) as Record<string, unknown>;
    expect(typeof valBody.error).toBe('string');
    expect((valBody.error as string).length).toBeGreaterThan(0);

    const badJsonRes = await app.handle(
      new Request('http://localhost/api/standups', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{not valid json',
      })
    );
    expect(badJsonRes.status).toBe(400);
    const jsonBody = (await badJsonRes.json()) as Record<string, unknown>;
    expect(jsonBody.error).toBe('Malformed JSON request body.');
  });

  test('unknown /api/* routes always return 404 JSON, never SPA HTML', async () => {
    const app = createStandBoardApp({
      store: createMemoryWorkspaceStore(),
      gemini: createStubGeminiService(),
      verifyWsAuth: createTokenAuthVerifier(),
    });

    // Simulate production SPA fallback mounted after API routes
    app.get('/*', () => new Response('<html><body>SPA</body></html>', {
      headers: { 'content-type': 'text/html' },
    }));

    const missingApi = await app.handle(
      new Request('http://localhost/api/does-not-exist', { method: 'GET' })
    );
    expect(missingApi.status).toBe(404);
    expect(missingApi.headers.get('content-type')).toContain('application/json');
    const body = (await missingApi.json()) as { error: string };
    expect(body.error).toBe('API route not found.');

    const missingPostApi = await app.handle(
      new Request('http://localhost/api/unknown/action', { method: 'POST' })
    );
    expect(missingPostApi.status).toBe(404);
    expect(missingPostApi.headers.get('content-type')).toContain('application/json');

    const spaPage = await app.handle(
      new Request('http://localhost/dashboard', { method: 'GET' })
    );
    expect(spaPage.status).toBe(200);
    expect(spaPage.headers.get('content-type')).toContain('text/html');
  });

  test('Eden Treaty client performs typed CRUD round-trips and preserves ISO timestamp strings', async () => {
    const app = createStandBoardApp({
      store: createMemoryWorkspaceStore(),
      gemini: createStubGeminiService(),
      verifyWsAuth: createTokenAuthVerifier(),
    });

    const server = app.listen({ port: 0, hostname: '127.0.0.1' });
    const port = server.server?.port;
    expect(typeof port).toBe('number');

    try {
      const client = createStandBoardEdenClient(`http://127.0.0.1:${port}`);

      const wsRes = await client.api.workspace.get();
      expect(wsRes.error).toBeNull();
      expect(wsRes.status).toBe(200);
      expect(wsRes.data && 'divisions' in wsRes.data).toBe(true);

      const created = await client.api.tasks.post({
        title: 'Eden Treaty E2E task',
        project: 'Platform',
        divisionId: 'engineering',
        assigneeId: 'm-marcus',
        status: 'todo',
        priority: 'high',
        dueDate: '2026-12-10',
        notes: 'Created via Eden client',
      });
      expect(created.error).toBeNull();
      expect(created.status).toBe(201);
      const taskData = created.data as { task: { id: string; createdAt: unknown } };
      expect(typeof taskData.task.createdAt).toBe('string');

      const patched = await client.api.tasks({ id: taskData.task.id }).patch({
        status: 'in_progress',
      });
      expect(patched.error).toBeNull();
      expect(patched.status).toBe(200);

      const deleted = await client.api.tasks({ id: taskData.task.id }).delete();
      expect(deleted.error).toBeNull();
      expect(deleted.status).toBe(200);

      const badRes = await client.api.tasks({ id: 'nonexistent-id' }).delete();
      expect(badRes.status).toBe(404);
      expect((badRes.error?.value as { error?: string })?.error).toBe('Task not found.');
    } finally {
      server.stop(true);
    }
  });
});

describe('Three legacy bug regressions (recovery mode, calendar dates, honest reminders)', () => {
  test('corrupt workspace.json is NEVER overwritten and puts API into 503 recovery mode', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'standboard-recovery-'));
    const dataFile = path.join(tmpDir, 'workspace.json');
    const corruptRaw = '{ "broken": true, "unclosed": [';
    fs.writeFileSync(dataFile, corruptRaw, 'utf-8');

    try {
      const store = createFileWorkspaceStore(dataFile);
      expect(store.getRecoveryStatus().recoveryMode).toBe(true);

      const app = createStandBoardApp({
        store,
        gemini: createStubGeminiService(),
        verifyWsAuth: createTokenAuthVerifier(),
      });

      const healthRes = await app.handle(new Request('http://localhost/api/health'));
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toEqual({ ok: false, recoveryMode: true });

      const getWsRes = await app.handle(new Request('http://localhost/api/workspace'));
      expect(getWsRes.status).toBe(503);
      const wsErr = (await getWsRes.json()) as { error: string; recoveryMode: boolean };
      expect(wsErr.recoveryMode).toBe(true);
      expect(wsErr.error).toContain('preserved untouched');

      const mutRes = await app.handle(
        new Request('http://localhost/api/tasks', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            title: 'Should fail in recovery mode',
            project: 'Core',
            divisionId: 'engineering',
            assigneeId: 'm-marcus',
            dueDate: '2026-12-10',
          }),
        })
      );
      expect(mutRes.status).toBe(503);
      const mutErr = (await mutRes.json()) as { error: string; recoveryMode: boolean };
      expect(mutErr.recoveryMode).toBe(true);

      // Corrupt file on disk must remain byte-for-byte untouched
      expect(fs.readFileSync(dataFile, 'utf-8')).toBe(corruptRaw);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('invalid calendar dates (2026-02-31, 2025-02-29) are rejected with 400 before mutating workspace', async () => {
    const store = createMemoryWorkspaceStore(createSeedWorkspace());
    const initialTaskCount = store.getState().tasks.length;
    const initialEntryCount = store.getState().entries.length;
    const existingTaskId = store.getState().tasks[0].id;
    const existingTaskDue = store.getState().tasks[0].dueDate;

    const app = createStandBoardApp({
      store,
      gemini: createStubGeminiService(),
      verifyWsAuth: createTokenAuthVerifier(),
    });

    const standupRes = await app.handle(
      new Request('http://localhost/api/standups', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          memberId: 'm-marcus',
          divisionId: 'engineering',
          date: '2026-02-31',
          plans: ['Ship feature'],
          completed: [],
          blockers: [],
        }),
      })
    );
    expect(standupRes.status).toBe(400);

    const carryRes = await app.handle(
      new Request('http://localhost/api/standups/carry-over', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          taskId: existingTaskId,
          date: '2025-02-29',
        }),
      })
    );
    expect(carryRes.status).toBe(400);

    const createTaskRes = await app.handle(
      new Request('http://localhost/api/tasks', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'Impossible due date',
          project: 'API',
          divisionId: 'engineering',
          assigneeId: 'm-marcus',
          dueDate: '2026-02-31',
        }),
      })
    );
    expect(createTaskRes.status).toBe(400);

    const patchTaskRes = await app.handle(
      new Request(`http://localhost/api/tasks/${existingTaskId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ dueDate: '2026-04-31' }),
      })
    );
    expect(patchTaskRes.status).toBe(400);

    const publishRes = await app.handle(
      new Request('http://localhost/api/live/publish', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          divisionId: 'engineering',
          date: '2026-02-31',
        }),
      })
    );
    expect(publishRes.status).toBe(400);

    expect(store.getState().tasks.length).toBe(initialTaskCount);
    expect(store.getState().entries.length).toBe(initialEntryCount);
    expect(store.getState().tasks[0].dueDate).toBe(existingTaskDue);
  });

  test('rejected mixed task patch stays rejected after reads and later writes', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'standboard-task-patch-'));
    const dataFile = path.join(tmpDir, 'workspace.json');
    try {
      const store = createFileWorkspaceStore(dataFile);
      const before = { ...store.getState().tasks[0] };
      const initialBytes = fs.readFileSync(dataFile, 'utf-8');
      const app = createStandBoardApp({
        store,
        gemini: createStubGeminiService(),
        verifyWsAuth: createTokenAuthVerifier(),
      });

      const patch = (body: Record<string, string>) =>
        app.handle(new Request(`http://localhost/api/tasks/${before.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }));

      const rejectedDate = before.dueDate === '2026-12-11' ? '2026-12-12' : '2026-12-11';
      const rejected = await patch({ dueDate: rejectedDate, title: '   ' });
      expect(rejected.status).toBe(400);
      expect(await rejected.json()).toEqual({ error: 'Task title cannot be empty.' });
      const read = await app.handle(new Request('http://localhost/api/workspace'));
      expect(read.status).toBe(200);
      const snapshot = (await read.json()) as { tasks: (typeof before)[] };
      expect(snapshot.tasks.find((task) => task.id === before.id)).toEqual(before);
      expect(fs.readFileSync(dataFile, 'utf-8')).toBe(initialBytes);

      const accepted = await patch({ notes: 'Independent accepted edit' });
      expect(accepted.status).toBe(200);
      const persisted = createFileWorkspaceStore(dataFile).getState().tasks.find((task) => task.id === before.id);
      expect(persisted?.dueDate).toBe(before.dueDate);
      expect(persisted?.title).toBe(before.title);
      expect(persisted?.notes).toBe('Independent accepted edit');

      expect((await patch({ dueDate: rejectedDate, title: 'Accepted title' })).status).toBe(200);
      const committed = createFileWorkspaceStore(dataFile).getState().tasks.find((task) => task.id === before.id);
      expect(committed?.dueDate).toBe(rejectedDate);
      expect(committed?.title).toBe('Accepted title');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('reminder send endpoint states reminder was recorded in audit log, not externally sent', async () => {
    const app = createStandBoardApp({
      store: createMemoryWorkspaceStore(),
      gemini: createStubGeminiService(),
      verifyWsAuth: createTokenAuthVerifier(),
    });

    const res = await app.handle(
      new Request('http://localhost/api/reminders/engineering/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          recipientNames: ['Devon Brooks'],
          message: 'Please post your standup.',
        }),
      })
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      logged: boolean;
      notice: string;
      log: { recipientNames: string[] };
    };
    expect(body.logged).toBe(true);
    expect(body.notice.toLowerCase()).toContain('recorded in audit log');
    expect(body.notice.toLowerCase()).toContain('external delivery not dispatched');
    expect(body.notice.toLowerCase()).not.toContain('sent');
    expect(body.log.recipientNames).toEqual(['Devon Brooks']);
  });
});

describe('WebSocket authentication & mock-Gemini disconnect lifecycle (/ws/live-interview & /ws/live-transcribe)', () => {
  test('rejects unauthenticated and cross-origin upgrades before Gemini session creation', async () => {
    let connectCalls = 0;
    const app = createStandBoardApp({
      store: createMemoryWorkspaceStore(),
      gemini: createStubGeminiService({
        connectLiveInterview: async () => {
          connectCalls += 1;
          return { sendRealtimeInput: () => {}, close: () => {} };
        },
        connectLiveTranscribe: async () => {
          connectCalls += 1;
          return { sendRealtimeInput: () => {}, close: () => {} };
        },
      }),
      verifyWsAuth: createTokenAuthVerifier('secret-token'),
    });

    const server = app.listen({ port: 0, hostname: '127.0.0.1' });
    const port = server.server?.port!;

    try {
      const unauthHttp = await app.handle(
        new Request(`http://127.0.0.1:${port}/ws/live-interview?memberName=Marcus`, {
          headers: {
            upgrade: 'websocket',
            connection: 'Upgrade',
            'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
            'sec-websocket-version': '13',
            host: `127.0.0.1:${port}`,
          },
        })
      );
      expect(unauthHttp.status).toBe(401);

      const unauthTranscribe = await app.handle(
        new Request(`http://127.0.0.1:${port}/ws/live-transcribe`, {
          headers: {
            upgrade: 'websocket',
            connection: 'Upgrade',
            'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
            'sec-websocket-version': '13',
            host: `127.0.0.1:${port}`,
          },
        })
      );
      expect(unauthTranscribe.status).toBe(401);

      const crossOriginHttp = await app.handle(
        new Request(`http://127.0.0.1:${port}/ws/live-interview?token=secret-token`, {
          headers: {
            upgrade: 'websocket',
            connection: 'Upgrade',
            'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
            'sec-websocket-version': '13',
            origin: 'https://evil.example',
            host: `127.0.0.1:${port}`,
          },
        })
      );
      expect(crossOriginHttp.status).toBe(403);

      // Native WebSocket client without token should fail to open against real server
      await new Promise<void>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/live-interview`);
        ws.onerror = () => resolve();
        ws.onclose = () => resolve();
      });

      await new Promise<void>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/live-transcribe`);
        ws.onerror = () => resolve();
        ws.onclose = () => resolve();
      });

      expect(connectCalls).toBe(0);
      expect(getLiveSessionTracker(app)!.activeCount()).toBe(0);
    } finally {
      server.stop(true);
    }
  });

  for (const route of [
    {
      name: 'live-interview',
      buildUrl: (port: number) =>
        `ws://127.0.0.1:${port}/ws/live-interview?token=valid-firebase-jwt&memberName=Marcus&divisionName=Engineering&voice=Zephyr&language=en`,
    },
    {
      name: 'live-transcribe',
      buildUrl: (port: number) =>
        `ws://127.0.0.1:${port}/ws/live-transcribe?token=valid-firebase-jwt`,
    },
  ]) {
    test(`${route.name}: handles disconnect before ready, during streaming, and reconnect with zero zombie sessions`, async () => {
      let openCount = 0;
      let closeCount = 0;
      const receivedInputs: Array<{ audio?: unknown; text?: string }> = [];
      let pendingResolve: ((session: LiveSessionLike) => void) | null = null;
      let holdConnectPromise = true;

      const makeMockSession = (): LiveSessionLike => {
        let closed = false;
        return {
          sendRealtimeInput: (payload) => {
            receivedInputs.push(payload);
          },
          close: () => {
            if (!closed) {
              closed = true;
              closeCount += 1;
            }
          },
        };
      };

      const connectMock = async () => {
        openCount += 1;
        if (holdConnectPromise) {
          return new Promise<LiveSessionLike>((resolve) => {
            pendingResolve = resolve;
          });
        }
        return makeMockSession();
      };

      const app = createStandBoardApp({
        store: createMemoryWorkspaceStore(),
        gemini: createStubGeminiService({
          connectLiveInterview: connectMock,
          connectLiveTranscribe: connectMock,
        }),
        verifyWsAuth: createTokenAuthVerifier('valid-firebase-jwt'),
      });

      const server = app.listen({ port: 0, hostname: '127.0.0.1' });
      const port = server.server?.port!;
      const tracker = getLiveSessionTracker(app)!;

      try {
        // 1. Disconnect BEFORE upstream Gemini resolves (`ready`)
        const earlyFrames: unknown[] = [];
        const wsEarly = new WebSocket(route.buildUrl(port));
        wsEarly.onmessage = (e) => earlyFrames.push(JSON.parse(String(e.data)));
        await waitForCondition(() => pendingResolve !== null);
        wsEarly.close();
        await waitForCondition(() => wsEarly.readyState === WebSocket.CLOSED);

        // Now upstream resolves after client already disconnected
        pendingResolve!(makeMockSession());
        await waitForCondition(() => closeCount === 1);
        expect(earlyFrames.length).toBe(0);
        expect(tracker.activeCount()).toBe(0);

        // 2. Connect, wait for `ready`, stream audio/text, and disconnect DURING streaming
        holdConnectPromise = false;
        const streamReady = await new Promise<WebSocket>((resolve, reject) => {
          const ws = new WebSocket(route.buildUrl(port));
          ws.onmessage = (e) => {
            const msg = JSON.parse(String(e.data)) as { type?: string };
            if (msg.type === 'ready') resolve(ws);
          };
          ws.onerror = () => reject(new Error('Stream socket error'));
        });

        expect(tracker.activeCount()).toBe(1);
        streamReady.send(JSON.stringify({ audio: 'AQID' }));
        if (route.name === 'live-interview') {
          streamReady.send(JSON.stringify({ text: 'Hello StandBoard AI' }));
        }
        await waitForCondition(
          () => receivedInputs.length >= (route.name === 'live-interview' ? 2 : 1)
        );

        streamReady.close();
        await waitForCondition(() => closeCount === 2);
        expect(tracker.activeCount()).toBe(0);

        // 3. Reconnect immediately — no duplicate/zombie sessions
        const wsReconnect = await new Promise<WebSocket>((resolve, reject) => {
          const ws = new WebSocket(route.buildUrl(port));
          ws.onmessage = (e) => {
            const msg = JSON.parse(String(e.data)) as { type?: string };
            if (msg.type === 'ready') resolve(ws);
          };
          ws.onerror = () => reject(new Error('Reconnect socket error'));
        });

        expect(tracker.activeCount()).toBe(1);
        wsReconnect.close();
        await waitForCondition(() => closeCount === 3);

        expect(openCount).toBe(3);
        expect(closeCount).toBe(3);
        expect(tracker.activeCount()).toBe(0);
      } finally {
        server.stop(true);
      }
    });
  }
});

import fs from 'fs';
import path from 'path';
import { createSeedWorkspace } from '../data/seedWorkspace';
import type { WorkspaceState } from '../types/standup';

export class WorkspaceRecoveryError extends Error {
  readonly status = 503;
  readonly recoveryMode = true;

  constructor(message: string) {
    super(message);
    this.name = 'WorkspaceRecoveryError';
  }
}

export interface WorkspaceRecoveryStatus {
  recoveryMode: boolean;
  reason: string | null;
  filePath: string;
}

export interface WorkspaceStore {
  getState: () => WorkspaceState;
  getRecoveryStatus: () => WorkspaceRecoveryStatus;
  assertWritable: () => void;
  save: (nextState?: WorkspaceState) => void;
}

export function isValidWorkspaceShape(value: unknown): value is WorkspaceState {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<WorkspaceState>;
  return (
    Array.isArray(v.divisions) &&
    Array.isArray(v.members) &&
    Array.isArray(v.entries) &&
    Array.isArray(v.tasks) &&
    Array.isArray(v.reminders) &&
    Array.isArray(v.reminderLogs) &&
    Array.isArray(v.meetSpaces) &&
    Array.isArray(v.liveMessages) &&
    Array.isArray(v.liveDrafts)
  );
}

export function createFileWorkspaceStore(dataFilePath: string): WorkspaceStore {
  const dataDir = path.dirname(dataFilePath);
  let recoveryMode = false;
  let recoveryReason: string | null = null;
  let state: WorkspaceState;

  if (fs.existsSync(dataFilePath)) {
    try {
      const raw = fs.readFileSync(dataFilePath, 'utf-8');
      const parsed = JSON.parse(raw) as unknown;
      if (isValidWorkspaceShape(parsed)) {
        state = parsed;
      } else {
        recoveryMode = true;
        recoveryReason =
          'Workspace storage structure is invalid. Existing file was preserved untouched in recovery mode.';
        state = createSeedWorkspace();
      }
    } catch (err) {
      recoveryMode = true;
      recoveryReason = `Workspace JSON could not be parsed (${
        err instanceof Error ? err.message : 'invalid JSON'
      }). Existing file was preserved untouched in recovery mode.`;
      state = createSeedWorkspace();
    }
  } else {
    state = createSeedWorkspace();
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(dataFilePath, JSON.stringify(state, null, 2), 'utf-8');
  }

  return {
    getState: () => state,
    getRecoveryStatus: () => ({
      recoveryMode,
      reason: recoveryReason,
      filePath: dataFilePath,
    }),
    assertWritable: () => {
      if (recoveryMode) {
        throw new WorkspaceRecoveryError(
          recoveryReason ||
            'Workspace is in read-only recovery mode. Repair or restore .data/workspace.json before saving changes.'
        );
      }
    },
    save: (nextState?: WorkspaceState) => {
      if (recoveryMode) {
        throw new WorkspaceRecoveryError(
          recoveryReason ||
            'Workspace is in read-only recovery mode. Refusing to overwrite existing data file.'
        );
      }
      if (nextState) {
        state = nextState;
      }
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      fs.writeFileSync(dataFilePath, JSON.stringify(state, null, 2), 'utf-8');
    },
  };
}

export function createMemoryWorkspaceStore(
  initialState?: WorkspaceState,
  recoveryReason?: string
): WorkspaceStore {
  let state = initialState ?? createSeedWorkspace();
  const recoveryMode = Boolean(recoveryReason);

  return {
    getState: () => state,
    getRecoveryStatus: () => ({
      recoveryMode,
      reason: recoveryReason ?? null,
      filePath: ':memory:',
    }),
    assertWritable: () => {
      if (recoveryMode) {
        throw new WorkspaceRecoveryError(recoveryReason!);
      }
    },
    save: (nextState?: WorkspaceState) => {
      if (recoveryMode) {
        throw new WorkspaceRecoveryError(recoveryReason!);
      }
      if (nextState) {
        state = nextState;
      }
    },
  };
}

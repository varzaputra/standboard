import crypto from 'crypto';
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

export interface StoreTransactionOutcome<T = unknown> {
  commit: boolean;
  value: T;
}

export interface WorkspaceStore {
  getState: () => WorkspaceState;
  getRecoveryStatus: () => WorkspaceRecoveryStatus;
  assertWritable: () => void;
  save: (nextState?: WorkspaceState) => void;
  transact: <TOutcome extends StoreTransactionOutcome<unknown>>(
    fn: (draft: WorkspaceState) => TOutcome
  ) => TOutcome['value'];
}

export interface WorkspaceFileOps {
  existsSync: (filePath: string) => boolean;
  mkdirSync: (dirPath: string, options: { recursive: boolean }) => void;
  readFileSync: (filePath: string, encoding: BufferEncoding) => string;
  writeFileSync: (filePath: string, data: string, encoding: BufferEncoding) => void;
  renameSync: (oldPath: string, newPath: string) => void;
  unlinkSync: (filePath: string) => void;
}

const defaultFileOps: WorkspaceFileOps = {
  existsSync: (p) => fs.existsSync(p),
  mkdirSync: (p, opts) => fs.mkdirSync(p, opts),
  readFileSync: (p, enc) => fs.readFileSync(p, enc),
  writeFileSync: (p, data, enc) => fs.writeFileSync(p, data, enc),
  renameSync: (oldPath, newPath) => fs.renameSync(oldPath, newPath),
  unlinkSync: (p) => fs.unlinkSync(p),
};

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

export function createFileWorkspaceStore(
  dataFilePath: string,
  customFileOps?: Partial<WorkspaceFileOps>
): WorkspaceStore {
  const fileOps: WorkspaceFileOps = {
    ...defaultFileOps,
    ...customFileOps,
  };
  const dataDir = path.dirname(dataFilePath);
  const baseName = path.basename(dataFilePath);
  let recoveryMode = false;
  let recoveryReason: string | null = null;
  let state: WorkspaceState;

  function writeAtomic(candidate: WorkspaceState): void {
    if (!fileOps.existsSync(dataDir)) {
      fileOps.mkdirSync(dataDir, { recursive: true });
    }
    const serialized = JSON.stringify(candidate, null, 2);
    const tempFilePath = path.join(
      dataDir,
      `.${baseName}.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`
    );

    try {
      fileOps.writeFileSync(tempFilePath, serialized, 'utf-8');
      fileOps.renameSync(tempFilePath, dataFilePath);
    } catch (err) {
      try {
        if (fileOps.existsSync(tempFilePath)) {
          fileOps.unlinkSync(tempFilePath);
        }
      } catch {
        // Ignore best-effort temp cleanup errors so the original storage error surfaces
      }
      throw err;
    }
  }

  if (fileOps.existsSync(dataFilePath)) {
    try {
      const raw = fileOps.readFileSync(dataFilePath, 'utf-8');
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
    const initial = createSeedWorkspace();
    writeAtomic(initial);
    state = initial;
  }

  function assertWritable() {
    if (recoveryMode) {
      throw new WorkspaceRecoveryError(
        recoveryReason ||
          'Workspace is in read-only recovery mode. Repair or restore .data/workspace.json before saving changes.'
      );
    }
  }

  return {
    getState: () => state,
    getRecoveryStatus: () => ({
      recoveryMode,
      reason: recoveryReason,
      filePath: dataFilePath,
    }),
    assertWritable,
    save: (nextState?: WorkspaceState) => {
      assertWritable();
      const candidate = structuredClone(nextState ?? state);
      writeAtomic(candidate);
      state = candidate;
    },
    transact: <TOutcome extends StoreTransactionOutcome<unknown>>(
      fn: (draft: WorkspaceState) => TOutcome
    ): TOutcome['value'] => {
      assertWritable();
      const draft = structuredClone(state);
      const outcome = fn(draft);
      if (!outcome.commit) {
        return outcome.value;
      }
      writeAtomic(draft);
      state = draft;
      return outcome.value;
    },
  };
}

export function createMemoryWorkspaceStore(
  initialState?: WorkspaceState,
  recoveryReason?: string
): WorkspaceStore {
  let state = structuredClone(initialState ?? createSeedWorkspace());
  const recoveryMode = Boolean(recoveryReason);

  function assertWritable() {
    if (recoveryMode) {
      throw new WorkspaceRecoveryError(recoveryReason!);
    }
  }

  return {
    getState: () => state,
    getRecoveryStatus: () => ({
      recoveryMode,
      reason: recoveryReason ?? null,
      filePath: ':memory:',
    }),
    assertWritable,
    save: (nextState?: WorkspaceState) => {
      assertWritable();
      if (nextState) {
        state = structuredClone(nextState);
      }
    },
    transact: <TOutcome extends StoreTransactionOutcome<unknown>>(
      fn: (draft: WorkspaceState) => TOutcome
    ): TOutcome['value'] => {
      assertWritable();
      const draft = structuredClone(state);
      const outcome = fn(draft);
      if (!outcome.commit) {
        return outcome.value;
      }
      state = draft;
      return outcome.value;
    },
  };
}

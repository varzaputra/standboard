import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { GoogleTaskItem } from '../types/standup';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/meetings.space.created',
  'https://www.googleapis.com/auth/meetings.space.readonly',
];

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  provider.addScope(scope);
}

// Strict in-memory access token cache (never stored in localStorage/sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export function initGoogleAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function signInWithGoogleWorkspace(): Promise<{
  user: User;
  accessToken: string;
}> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Workspace access token.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export async function getGoogleIdToken(): Promise<string | null> {
  const currentUser = auth.currentUser;
  if (!currentUser) return null;
  try {
    return await currentUser.getIdToken();
  } catch {
    return null;
  }
}

export async function signOutGoogleWorkspace(): Promise<void> {
  await auth.signOut();
  cachedAccessToken = null;
}

// =========================================================================
// Google Tasks API (Client-side with Bearer token)
// =========================================================================

export async function fetchGoogleTasks(accessToken: string): Promise<{
  lists: Array<{ id: string; title: string }>;
  tasks: GoogleTaskItem[];
}> {
  const listsRes = await fetch(
    'https://tasks.googleapis.com/tasks/v1/users/@me/lists',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!listsRes.ok) {
    const errText = await listsRes.text();
    throw new Error(`Google Tasks error (${listsRes.status}): ${errText}`);
  }
  const listsData = (await listsRes.json()) as {
    items?: Array<{ id: string; title: string }>;
  };
  const lists = listsData.items ?? [];

  const allTasks: GoogleTaskItem[] = [];
  for (const list of lists.slice(0, 4)) {
    const tasksRes = await fetch(
      `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(list.id)}/tasks?showCompleted=true&maxResults=30`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (tasksRes.ok) {
      const data = (await tasksRes.json()) as {
        items?: Array<{
          id: string;
          title: string;
          notes?: string;
          status: 'needsAction' | 'completed';
          due?: string;
          updated?: string;
        }>;
      };
      for (const item of data.items ?? []) {
        if (!item.title) continue;
        allTasks.push({
          id: item.id,
          title: item.title,
          notes: item.notes,
          status: item.status,
          due: item.due,
          updated: item.updated,
          listId: list.id,
          listTitle: list.title,
        });
      }
    }
  }

  return { lists, tasks: allTasks };
}

export async function createGoogleTask(
  accessToken: string,
  listId: string,
  payload: { title: string; notes?: string; due?: string }
): Promise<{ id: string; title: string }> {
  const res = await fetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(listId)}/tasks`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: payload.title,
        notes: payload.notes,
        due: payload.due ? `${payload.due}T00:00:00.000Z` : undefined,
      }),
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to create Google Task (${res.status}): ${errText}`);
  }
  return res.json();
}

export async function updateGoogleTaskStatus(
  accessToken: string,
  listId: string,
  taskId: string,
  status: 'needsAction' | 'completed'
): Promise<void> {
  const res = await fetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status }),
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to update Google Task (${res.status}): ${errText}`);
  }
}

export async function deleteGoogleTask(
  accessToken: string,
  listId: string,
  taskId: string
): Promise<void> {
  const res = await fetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to delete Google Task (${res.status}): ${errText}`);
  }
}

// =========================================================================
// Google Meet API (Client-side with Bearer token)
// =========================================================================

export async function createGoogleMeetSpace(accessToken: string): Promise<{
  name: string;
  meetingUri: string;
  meetingCode: string;
}> {
  const res = await fetch('https://meet.googleapis.com/v2/spaces', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Meet error (${res.status}): ${errText}`);
  }
  const data = (await res.json()) as {
    name?: string;
    meetingUri?: string;
    meetingCode?: string;
  };
  if (!data.meetingUri) {
    throw new Error('Google Meet API did not return a meeting URI.');
  }
  return {
    name: data.name ?? '',
    meetingUri: data.meetingUri,
    meetingCode: data.meetingCode ?? data.meetingUri.split('/').pop() ?? '',
  };
}

export async function listGoogleMeetConferences(accessToken: string): Promise<
  Array<{
    name: string;
    startTime?: string;
    endTime?: string;
    space?: string;
  }>
> {
  const res = await fetch(
    'https://meet.googleapis.com/v2/conferenceRecords?pageSize=10',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Meet history error (${res.status}): ${errText}`);
  }
  const data = (await res.json()) as {
    conferenceRecords?: Array<{
      name: string;
      startTime?: string;
      endTime?: string;
      space?: string;
    }>;
  };
  return data.conferenceRecords ?? [];
}

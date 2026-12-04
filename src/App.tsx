import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { DEFAULT_TODAY } from './data/seedWorkspace';
import type {
  DivisionId,
  GoogleTaskItem,
  LiveDraftActivity,
  LiveSessionMessage,
  LiveSessionRecord,
  ReminderConfig,
  StandupEntry,
  TaskItem,
  TaskPriority,
  TaskStatus,
  WorkspaceState,
} from './types/standup';
import {
  getDailyMetrics,
  getDefaultLiveSessionId,
  getMissingMembers,
} from './utils/standupLogic';
import { WorkspaceApiError, workspaceApi } from './services/workspaceApi';
import {
  createGoogleMeetSpace,
  createGoogleTask,
  deleteGoogleTask,
  fetchGoogleTasks,
  getGoogleAccessToken,
  initGoogleAuth,
  listGoogleMeetConferences,
  signInWithGoogleWorkspace,
  signOutGoogleWorkspace,
  updateGoogleTaskStatus,
} from './services/googleAuth';
import { Sidebar, type NavSection } from './components/Sidebar';
import { StandupView } from './components/StandupView';
import { TasksView } from './components/TasksView';
import { ReportsView } from './components/ReportsView';
import { StandupLiveView } from './components/StandupLiveView';
import { AiCoachView } from './components/AiCoachView';
import { FloatingAiAssistant } from './components/FloatingAiAssistant';
import { RemindersTeamView } from './components/RemindersTeamView';
import { useAiAssistantChat } from './hooks/useAiAssistantChat';
import { useTheme } from './hooks/useTheme';
import {
  ConfirmDialog,
  type ConfirmDialogState,
} from './components/GoogleSignInButton';

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadRecoveryMode, setLoadRecoveryMode] = useState(false);

  const [activeNav, setActiveNav] = useState<NavSection>('standup');
  const [activeDivisionId, setActiveDivisionId] = useState<DivisionId>('engineering');
  const [activeLiveSessionByDivision, setActiveLiveSessionByDivision] = useState<
    Record<DivisionId, string>
  >({
    engineering: getDefaultLiveSessionId('engineering'),
    m2mpd: getDefaultLiveSessionId('m2mpd'),
    design: getDefaultLiveSessionId('design'),
  });
  const [selectedDate, setSelectedDate] = useState<string>(DEFAULT_TODAY);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { theme, toggleTheme } = useTheme();

  // Google Workspace Auth & API states (in-memory token only)
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleAuthBusy, setGoogleAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [googleTaskLists, setGoogleTaskLists] = useState<
    Array<{ id: string; title: string }>
  >([]);
  const [googleTasks, setGoogleTasks] = useState<GoogleTaskItem[]>([]);
  const [googleTasksLoading, setGoogleTasksLoading] = useState(false);
  const [googleTasksError, setGoogleTasksError] = useState<string | null>(null);

  const [meetConferences, setMeetConferences] = useState<
    Array<{ name: string; startTime?: string; endTime?: string; space?: string }>
  >([]);
  const [meetLoading, setMeetLoading] = useState(false);
  const [meetError, setMeetError] = useState<string | null>(null);

  // Explicit confirmation modal for all mutating Google Workspace API operations
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(
    null
  );
  const [confirmBusy, setConfirmBusy] = useState(false);

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setLoadRecoveryMode(false);
    try {
      const data = await workspaceApi.fetchWorkspace();
      setWorkspace(data);
    } catch (err) {
      if (err instanceof WorkspaceApiError && err.recoveryMode) {
        setLoadRecoveryMode(true);
      }
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load workspace data.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const refreshGoogleTasks = useCallback(async (tokenOverride?: string) => {
    const token = tokenOverride ?? getGoogleAccessToken();
    if (!token) return;
    setGoogleTasksLoading(true);
    setGoogleTasksError(null);
    try {
      const result = await fetchGoogleTasks(token);
      setGoogleTaskLists(result.lists);
      setGoogleTasks(result.tasks);
    } catch (err) {
      setGoogleTasksError(
        err instanceof Error ? err.message : 'Could not fetch Google Tasks.'
      );
    } finally {
      setGoogleTasksLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (user, token) => {
        setGoogleUser(user);
        void refreshGoogleTasks(token);
      },
      () => {
        setGoogleUser(null);
        setGoogleTaskLists([]);
        setGoogleTasks([]);
        setMeetConferences([]);
      }
    );
    return unsubscribe;
  }, [refreshGoogleTasks]);

  const handleGoogleSignIn = async () => {
    setGoogleAuthBusy(true);
    setAuthError(null);
    try {
      const res = await signInWithGoogleWorkspace();
      setGoogleUser(res.user);
      await refreshGoogleTasks(res.accessToken);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.'
      );
    } finally {
      setGoogleAuthBusy(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await signOutGoogleWorkspace();
    setGoogleUser(null);
    setGoogleTaskLists([]);
    setGoogleTasks([]);
    setMeetConferences([]);
  };

  // Mutating Google Workspace handlers — all gated by explicit ConfirmDialog
  const handleRequestPushTaskToGoogle = (task: TaskItem, listId: string) => {
    const listTitle =
      googleTaskLists.find((l) => l.id === listId)?.title || 'Default Task List';
    setConfirmDialog({
      open: true,
      title: 'Create task in Google Tasks?',
      description: `This will add "${task.title}" (due ${task.dueDate}) to your Google Tasks list "${listTitle}".`,
      confirmLabel: 'Create in Google Tasks',
      onConfirm: async () => {
        const token = getGoogleAccessToken();
        if (!token) return;
        setConfirmBusy(true);
        try {
          const created = await createGoogleTask(token, listId, {
            title: task.title,
            notes: `${task.project}${task.notes ? ` — ${task.notes}` : ''}`,
            due: task.dueDate,
          });
          const updated = await workspaceApi.updateTask(task.id, {
            googleTaskId: created.id,
            googleTaskListId: listId,
          });
          setWorkspace(updated.workspace);
          await refreshGoogleTasks(token);
          setConfirmDialog(null);
        } catch (err) {
          setGoogleTasksError(
            err instanceof Error ? err.message : 'Failed to push task to Google Tasks.'
          );
          setConfirmDialog(null);
        } finally {
          setConfirmBusy(false);
        }
      },
    });
  };

  const handleRequestToggleGoogleTask = (gt: GoogleTaskItem) => {
    const nextStatus = gt.status === 'completed' ? 'needsAction' : 'completed';
    setConfirmDialog({
      open: true,
      title:
        nextStatus === 'completed'
          ? 'Mark Google Task completed?'
          : 'Reopen Google Task?',
      description: `Update "${gt.title}" in "${gt.listTitle}" to ${
        nextStatus === 'completed' ? 'completed' : 'needs action'
      }?`,
      confirmLabel: 'Confirm Update',
      onConfirm: async () => {
        const token = getGoogleAccessToken();
        if (!token) return;
        setConfirmBusy(true);
        try {
          await updateGoogleTaskStatus(token, gt.listId, gt.id, nextStatus);
          await refreshGoogleTasks(token);
          setConfirmDialog(null);
        } catch (err) {
          setGoogleTasksError(
            err instanceof Error ? err.message : 'Failed to update Google Task.'
          );
          setConfirmDialog(null);
        } finally {
          setConfirmBusy(false);
        }
      },
    });
  };

  const handleRequestDeleteGoogleTask = (gt: GoogleTaskItem) => {
    setConfirmDialog({
      open: true,
      title: 'Delete task from Google Tasks?',
      description: `Permanently delete "${gt.title}" from your Google Tasks list "${gt.listTitle}"? This cannot be undone.`,
      confirmLabel: 'Delete Task',
      destructive: true,
      onConfirm: async () => {
        const token = getGoogleAccessToken();
        if (!token) return;
        setConfirmBusy(true);
        try {
          await deleteGoogleTask(token, gt.listId, gt.id);
          await refreshGoogleTasks(token);
          setConfirmDialog(null);
        } catch (err) {
          setGoogleTasksError(
            err instanceof Error ? err.message : 'Failed to delete Google Task.'
          );
          setConfirmDialog(null);
        } finally {
          setConfirmBusy(false);
        }
      },
    });
  };

  const handleRequestCreateMeet = (title: string) => {
    setConfirmDialog({
      open: true,
      title: 'Create a Google Meet standup room?',
      description: `This will create a new Google Meet conference space titled "${title}" in your Google Workspace account and save the join link to this team room.`,
      confirmLabel: 'Create Meet Room',
      onConfirm: async () => {
        const token = getGoogleAccessToken();
        if (!token) return;
        setConfirmBusy(true);
        setMeetLoading(true);
        setMeetError(null);
        try {
          const created = await createGoogleMeetSpace(token);
          const saved = await workspaceApi.saveMeetSpace({
            name: created.name,
            meetingUri: created.meetingUri,
            meetingCode: created.meetingCode,
            divisionId: activeDivisionId,
            title,
          });
          setWorkspace(saved.workspace);
          setConfirmDialog(null);
        } catch (err) {
          setMeetError(
            err instanceof Error ? err.message : 'Failed to create Google Meet room.'
          );
          setConfirmDialog(null);
        } finally {
          setConfirmBusy(false);
          setMeetLoading(false);
        }
      },
    });
  };

  const handleLoadMeetHistory = async () => {
    const token = getGoogleAccessToken();
    if (!token) return;
    setMeetLoading(true);
    setMeetError(null);
    try {
      const records = await listGoogleMeetConferences(token);
      setMeetConferences(records);
    } catch (err) {
      setMeetError(
        err instanceof Error ? err.message : 'Could not fetch Google Meet conference history.'
      );
    } finally {
      setMeetLoading(false);
    }
  };

  const activeDivision = useMemo(() => {
    if (!workspace) return null;
    return (
      workspace.divisions.find((d) => d.id === activeDivisionId) ??
      workspace.divisions[0]
    );
  }, [workspace, activeDivisionId]);

  const activeDivisionSessions: LiveSessionRecord[] = useMemo(() => {
    const defaultId = getDefaultLiveSessionId(activeDivisionId);
    const matching = (workspace?.liveSessions ?? []).filter(
      (s) => s.divisionId === activeDivisionId
    );
    if (matching.length > 0) {
      return matching;
    }
    return [
      {
        id: defaultId,
        divisionId: activeDivisionId,
        title: `${activeDivision?.name ?? activeDivisionId} Main Session`,
        createdAt: '',
      },
    ];
  }, [workspace?.liveSessions, activeDivisionId, activeDivision?.name]);

  const activeLiveSessionId = useMemo(() => {
    const preferred = activeLiveSessionByDivision[activeDivisionId];
    if (preferred && activeDivisionSessions.some((s) => s.id === preferred)) {
      return preferred;
    }
    return activeDivisionSessions[0]?.id ?? getDefaultLiveSessionId(activeDivisionId);
  }, [activeLiveSessionByDivision, activeDivisionId, activeDivisionSessions]);

  const scopedLiveMessages = useMemo(() => {
    if (!workspace) return [];
    return workspace.liveMessages.filter(
      (m) =>
        m.divisionId === activeDivisionId &&
        m.sessionId === activeLiveSessionId
    );
  }, [workspace, activeDivisionId, activeLiveSessionId]);

  const scopedLiveDrafts = useMemo(() => {
    if (!workspace) return [];
    return workspace.liveDrafts.filter(
      (d) =>
        d.divisionId === activeDivisionId &&
        d.sessionId === activeLiveSessionId
    );
  }, [workspace, activeDivisionId, activeLiveSessionId]);

  const aiChat = useAiAssistantChat(activeDivision);

  const todayMetrics = useMemo(() => {
    if (!workspace) {
      return {
        plansCount: 0,
        completedCount: 0,
        blockersCount: 0,
        checkedInCount: 0,
        missingCount: 0,
        activeMembersCount: 0,
        checkInRate: 0,
      };
    }
    return getDailyMetrics(
      workspace.entries,
      workspace.members,
      activeDivisionId,
      DEFAULT_TODAY
    );
  }, [workspace, activeDivisionId]);

  const missingTodayNames = useMemo(() => {
    if (!workspace) return [];
    return getMissingMembers(
      workspace.entries,
      workspace.members,
      activeDivisionId,
      selectedDate
    ).map((m) => m.name);
  }, [workspace, activeDivisionId, selectedDate]);

  const activeReminderConfig: ReminderConfig = useMemo(() => {
    const found = workspace?.reminders.find(
      (r) => r.divisionId === activeDivisionId
    );
    return (
      found ?? {
        id: `rem-${activeDivisionId}`,
        divisionId: activeDivisionId,
        enabled: true,
        time: '09:00',
        timezone: activeDivision?.timezone ?? 'UTC',
        days: [1, 2, 3, 4, 5],
        channel: 'in-app',
        customPrompt: 'Share your daily standup update.',
      }
    );
  }, [workspace, activeDivisionId, activeDivision]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F5F0] p-6">
        <div className="w-full max-w-md space-y-3 rounded-2xl border border-[#E6E4DD] bg-white p-6">
          <div className="h-5 w-36 animate-pulse rounded bg-[#ECEAE3]" />
          <div className="h-3.5 w-full animate-pulse rounded bg-[#F3F2EC]" />
          <div className="h-3.5 w-2/3 animate-pulse rounded bg-[#F3F2EC]" />
        </div>
      </div>
    );
  }

  if (loadError || !workspace || !activeDivision) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F5F0] p-6">
        <div
          role="alert"
          className={`w-full max-w-md rounded-2xl border bg-white p-6 text-center ${
            loadRecoveryMode ? 'border-amber-300' : 'border-red-200'
          }`}
        >
          <h1 className="text-lg font-bold text-[#17211D]">
            {loadRecoveryMode
              ? 'Workspace Recovery Mode'
              : 'Could not load StandBoard'}
          </h1>
          <p className="mt-2 text-sm text-[#5D6B65]">
            {loadError || 'Workspace state is unavailable.'}
          </p>
          {loadRecoveryMode && (
            <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Your existing <code className="font-mono">.data/workspace.json</code> file was preserved untouched so no team data is lost.
            </p>
          )}
          <button
            type="button"
            onClick={() => void loadWorkspaceData()}
            className="mt-4 rounded-xl bg-[#0B6B53] px-4 py-2 text-sm font-semibold text-white hover:bg-[#085441]"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F5F0] text-[#17211D] lg:flex">
      <Sidebar
        activeNav={activeNav}
        onSelectNav={setActiveNav}
        divisions={workspace.divisions}
        activeDivisionId={activeDivisionId}
        onChangeDivision={setActiveDivisionId}
        todayMetrics={todayMetrics}
        googleUser={googleUser}
        googleAuthBusy={googleAuthBusy}
        onGoogleSignIn={() => void handleGoogleSignIn()}
        onGoogleSignOut={() => void handleGoogleSignOut()}
        mobileOpen={mobileMenuOpen}
        onToggleMobile={setMobileMenuOpen}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      <main className="min-w-0 flex-1 px-3.5 pt-4 pb-32 sm:px-6 sm:pt-5 lg:px-8 lg:pt-7 lg:pb-14">
        <div className="mx-auto max-w-[1220px]">
          {authError && (
            <div
              role="alert"
              className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900"
            >
              <span>{authError}</span>
              <button
                type="button"
                onClick={() => setAuthError(null)}
                className="font-semibold underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeNav === 'standup' && (
            <StandupView
              division={activeDivision}
              today={DEFAULT_TODAY}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              members={workspace.members}
              entries={workspace.entries}
              tasks={workspace.tasks}
              holidays={workspace.holidays}
              onSaveStandup={async (payload) => {
                const res = await workspaceApi.saveStandup({
                  ...payload,
                  divisionId: activeDivisionId,
                  date: selectedDate,
                });
                setWorkspace(res.workspace);
              }}
              onCarryOverTask={async (taskId) => {
                const res = await workspaceApi.carryOverTask(taskId, selectedDate);
                setWorkspace(res.workspace);
              }}
              onSendQuickReminder={async (recipientNames) => {
                const res = await workspaceApi.sendReminderNow(activeDivisionId, {
                  recipientNames,
                  message: activeReminderConfig.customPrompt,
                });
                setWorkspace(res.workspace);
              }}
              onOpenLiveRoom={() => setActiveNav('live')}
              onOpenReports={() => setActiveNav('reports')}
            />
          )}

          {activeNav === 'tasks' && (
            <TasksView
              division={activeDivision}
              today={DEFAULT_TODAY}
              members={workspace.members}
              tasks={workspace.tasks}
              onCreateTask={async (payload: {
                title: string;
                project: string;
                assigneeId: string;
                status: TaskStatus;
                priority: TaskPriority;
                dueDate: string;
                notes: string;
                googleTaskId?: string;
                googleTaskListId?: string;
              }) => {
                const res = await workspaceApi.createTask({
                  ...payload,
                  divisionId: activeDivisionId,
                });
                setWorkspace(res.workspace);
              }}
              onUpdateTask={async (id, payload) => {
                const res = await workspaceApi.updateTask(id, payload);
                setWorkspace(res.workspace);
              }}
              onDeleteTask={async (id) => {
                const res = await workspaceApi.deleteTask(id);
                setWorkspace(res.workspace);
              }}
              googleUser={googleUser}
              googleAuthBusy={googleAuthBusy}
              onGoogleSignIn={() => void handleGoogleSignIn()}
              googleTaskLists={googleTaskLists}
              googleTasks={googleTasks}
              googleTasksLoading={googleTasksLoading}
              googleTasksError={googleTasksError}
              onRefreshGoogleTasks={() => void refreshGoogleTasks()}
              onPushTaskToGoogle={handleRequestPushTaskToGoogle}
              onToggleGoogleTaskComplete={handleRequestToggleGoogleTask}
              onDeleteGoogleTask={handleRequestDeleteGoogleTask}
            />
          )}

          {activeNav === 'reports' && (
            <ReportsView
              division={activeDivision}
              today={DEFAULT_TODAY}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              members={workspace.members}
              entries={workspace.entries}
              tasks={workspace.tasks}
            />
          )}

          {activeNav === 'live' && (
            <StandupLiveView
              division={activeDivision}
              selectedDate={selectedDate}
              members={workspace.members}
              sessions={activeDivisionSessions}
              activeSessionId={activeLiveSessionId}
              onSelectSession={(sessionId) =>
                setActiveLiveSessionByDivision((prev) => ({
                  ...prev,
                  [activeDivisionId]: sessionId,
                }))
              }
              onCreateSession={async (title) => {
                const res = await workspaceApi.createLiveSession({
                  divisionId: activeDivisionId,
                  title,
                });
                setWorkspace(res.workspace);
                setActiveLiveSessionByDivision((prev) => ({
                  ...prev,
                  [activeDivisionId]: res.session.id,
                }));
              }}
              messages={scopedLiveMessages}
              drafts={scopedLiveDrafts}
              meetSpaces={workspace.meetSpaces}
              onPostMessage={async (payload: {
                speakerId: string;
                speakerName: string;
                role: LiveSessionMessage['role'];
                text: string;
              }) => {
                const res = await workspaceApi.postLiveMessage({
                  ...payload,
                  divisionId: activeDivisionId,
                  sessionId: activeLiveSessionId,
                });
                setWorkspace(res.workspace);
              }}
              onAddDraft={async (payload: {
                memberId: string;
                category: LiveDraftActivity['category'];
                text: string;
              }) => {
                const res = await workspaceApi.addLiveDraft({
                  ...payload,
                  divisionId: activeDivisionId,
                  sessionId: activeLiveSessionId,
                });
                setWorkspace(res.workspace);
              }}
              onUpdateDraft={async (id, patch) => {
                const res = await workspaceApi.updateLiveDraft(id, patch);
                setWorkspace(res.workspace);
              }}
              onPublishDrafts={async () => {
                const res = await workspaceApi.publishLiveDrafts(
                  activeDivisionId,
                  selectedDate,
                  activeLiveSessionId
                );
                setWorkspace(res.workspace);
                return res.publishedCount;
              }}
              onWorkspaceUpdate={setWorkspace}
              googleUser={googleUser}
              googleAuthBusy={googleAuthBusy}
              onGoogleSignIn={() => void handleGoogleSignIn()}
              onRequestCreateMeet={handleRequestCreateMeet}
              meetConferences={meetConferences}
              meetLoading={meetLoading}
              meetError={meetError}
              onLoadMeetHistory={() => void handleLoadMeetHistory()}
            />
          )}

          {activeNav === 'coach' && (
            <AiCoachView division={activeDivision} chat={aiChat} />
          )}

          {activeNav === 'reminders' && (
            <RemindersTeamView
              division={activeDivision}
              members={workspace.members}
              missingMemberNames={missingTodayNames}
              reminderConfig={activeReminderConfig}
              reminderLogs={workspace.reminderLogs}
              onSaveReminder={async (payload) => {
                const res = await workspaceApi.saveReminderConfig(
                  activeDivisionId,
                  payload
                );
                setWorkspace(res.workspace);
              }}
              onSendReminderNow={async (recipientNames, message) => {
                const res = await workspaceApi.sendReminderNow(activeDivisionId, {
                  recipientNames,
                  message,
                });
                setWorkspace(res.workspace);
              }}
              onAddMember={async (payload) => {
                const res = await workspaceApi.addMember({
                  ...payload,
                  divisionId: activeDivisionId,
                });
                setWorkspace(res.workspace);
              }}
            />
          )}
        </div>
      </main>

      {activeNav !== 'coach' && (
        <FloatingAiAssistant
          division={activeDivision}
          chat={aiChat}
          onOpenFullPage={() => setActiveNav('coach')}
        />
      )}

      <ConfirmDialog
        dialog={confirmDialog}
        busy={confirmBusy}
        onClose={() => {
          if (!confirmBusy) setConfirmDialog(null);
        }}
      />
    </div>
  );
}

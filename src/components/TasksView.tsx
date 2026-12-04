import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  LayoutGrid,
  List,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  Division,
  GoogleTaskItem,
  TaskItem,
  TaskPriority,
  TaskStatus,
  TeamMember,
} from '../types/standup';
import {
  computeTaskStats,
  formatShortDate,
  getActiveDivisionMembers,
  validateTaskInput,
} from '../utils/standupLogic';
import { GoogleSignInButton } from './GoogleSignInButton';

interface TasksViewProps {
  division: Division;
  today: string;
  members: TeamMember[];
  tasks: TaskItem[];
  onCreateTask: (payload: {
    title: string;
    project: string;
    assigneeId: string;
    status: TaskStatus;
    priority: TaskPriority;
    dueDate: string;
    notes: string;
    googleTaskId?: string;
    googleTaskListId?: string;
  }) => Promise<void>;
  onUpdateTask: (
    id: string,
    payload: Partial<{
      title: string;
      project: string;
      assigneeId: string;
      status: TaskStatus;
      priority: TaskPriority;
      dueDate: string;
      notes: string;
    }>
  ) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
  // Google Tasks Workspace integration
  googleUser: User | null;
  googleAuthBusy: boolean;
  onGoogleSignIn: () => void;
  googleTaskLists: Array<{ id: string; title: string }>;
  googleTasks: GoogleTaskItem[];
  googleTasksLoading: boolean;
  googleTasksError: string | null;
  onRefreshGoogleTasks: () => void;
  onPushTaskToGoogle: (task: TaskItem, listId: string) => void;
  onToggleGoogleTaskComplete: (task: GoogleTaskItem) => void;
  onDeleteGoogleTask: (task: GoogleTaskItem) => void;
}

const STATUS_META: Record<
  TaskStatus,
  { label: string; colorClass: string }
> = {
  todo: { label: 'To Do', colorClass: 'text-[#52605A]' },
  in_progress: { label: 'In Progress', colorClass: 'text-sky-700' },
  blocked: { label: 'Blocked', colorClass: 'text-amber-700' },
  done: { label: 'Done', colorClass: 'text-[#0B6B53]' },
};

export const TasksView: React.FC<TasksViewProps> = ({
  division,
  today,
  members,
  tasks,
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
  googleUser,
  googleAuthBusy,
  onGoogleSignIn,
  googleTaskLists,
  googleTasks,
  googleTasksLoading,
  googleTasksError,
  onRefreshGoogleTasks,
  onPushTaskToGoogle,
  onToggleGoogleTaskComplete,
  onDeleteGoogleTask,
}) => {
  const [search, setSearch] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | TaskStatus>('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'board'>('list');
  const [sortBy, setSortBy] = useState<'dueDate' | 'priority'>('dueDate');
  const [selectedGoogleListId, setSelectedGoogleListId] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [project, setProject] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [dueDate, setDueDate] = useState(today);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activeMembers = useMemo(
    () => getActiveDivisionMembers(members, division.id),
    [members, division.id]
  );

  const divisionTasks = useMemo(
    () => tasks.filter((t) => t.divisionId === division.id),
    [tasks, division.id]
  );

  const stats = useMemo(
    () => computeTaskStats(tasks, division.id, today),
    [tasks, division.id, today]
  );

  const projects = useMemo(
    () => Array.from(new Set(divisionTasks.map((t) => t.project))).sort(),
    [divisionTasks]
  );

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const priorityRank: Record<TaskPriority, number> = { high: 0, medium: 1, low: 2 };
    return divisionTasks
      .filter((t) => {
        if (assigneeFilter !== 'all' && t.assigneeId !== assigneeFilter) return false;
        if (statusFilter !== 'all' && t.status !== statusFilter) return false;
        if (projectFilter !== 'all' && t.project !== projectFilter) return false;
        if (overdueOnly && !(t.status !== 'done' && t.dueDate < today)) return false;
        if (
          q &&
          !t.title.toLowerCase().includes(q) &&
          !t.project.toLowerCase().includes(q) &&
          !t.notes.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) =>
        sortBy === 'priority'
          ? priorityRank[a.priority] - priorityRank[b.priority]
          : a.dueDate.localeCompare(b.dueDate)
      );
  }, [
    divisionTasks,
    search,
    assigneeFilter,
    statusFilter,
    projectFilter,
    overdueOnly,
    sortBy,
    today,
  ]);

  const defaultGoogleListId = selectedGoogleListId || googleTaskLists[0]?.id || '@default';

  const openCreateModal = () => {
    setEditingTaskId(null);
    setTitle('');
    setProject(projects[0] || 'Core Sprint');
    setAssigneeId(activeMembers[0]?.id || '');
    setStatus('todo');
    setPriority('medium');
    setDueDate(today);
    setNotes('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (task: TaskItem) => {
    setEditingTaskId(task.id);
    setTitle(task.title);
    setProject(task.project);
    setAssigneeId(task.assigneeId);
    setStatus(task.status);
    setPriority(task.priority);
    setDueDate(task.dueDate);
    setNotes(task.notes);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmitTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateTaskInput({ title, project, dueDate, assigneeId });
    if (!check.valid) {
      setFormError(check.error || 'Please fill in all required task fields.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      if (editingTaskId) {
        await onUpdateTask(editingTaskId, {
          title: title.trim(),
          project: project.trim(),
          assigneeId,
          status,
          priority,
          dueDate,
          notes: notes.trim(),
        });
      } else {
        await onCreateTask({
          title: title.trim(),
          project: project.trim(),
          assigneeId,
          status,
          priority,
          dueDate,
          notes: notes.trim(),
        });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save task.');
    } finally {
      setSaving(false);
    }
  };

  const handleImportGoogleTask = async (gt: GoogleTaskItem) => {
    await onCreateTask({
      title: gt.title,
      project: gt.listTitle || 'Google Tasks',
      assigneeId: activeMembers[0]?.id || '',
      status: gt.status === 'completed' ? 'done' : 'todo',
      priority: 'medium',
      dueDate: gt.due ? gt.due.slice(0, 10) : today,
      notes: gt.notes || 'Imported from Google Tasks',
      googleTaskId: gt.id,
      googleTaskListId: gt.listId,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-xs font-medium text-[#6B7973]">
            Progress Tracking · {division.name}
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#17211D] sm:text-3xl">
            Tasks
          </h1>
          <p className="mt-1 text-sm text-[#5D6B65]">
            Track sprint deliverables across standups and sync directly with Google Tasks.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0B6B53] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#085441] whitespace-nowrap shrink-0 sm:w-auto"
        >
          <Plus className="h-4 w-4" />
          New Task
        </button>
      </div>

      {/* 4 KPI Summary Cards */}
      <section className="grid grid-cols-2 gap-2.5 sm:gap-3.5 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E6E4DD] bg-white p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#5D6B65]">
            <span>Total Tasks</span>
            <List className="h-4 w-4 text-[#73807B]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#17211D] tabular-nums sm:mt-2 sm:text-3xl">
            {stats.total}
          </div>
          <div className="mt-1 text-xs text-[#73807B] tabular-nums">
            {stats.done} completed
          </div>
        </div>

        <div className="rounded-2xl border border-sky-200/80 bg-sky-50/70 p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-sky-900">
            <span>In Progress</span>
            <Clock className="h-4 w-4 text-sky-700" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-sky-950 tabular-nums sm:mt-2 sm:text-3xl">
            {stats.inProgress}
          </div>
          <div className="mt-1 text-xs text-sky-800/80">Active today</div>
        </div>

        <div className="rounded-2xl border border-amber-200/80 bg-amber-50/70 p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-amber-900">
            <span>Blocked</span>
            <AlertTriangle className="h-4 w-4 text-amber-700" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-amber-950 tabular-nums sm:mt-2 sm:text-3xl">
            {stats.blocked}
          </div>
          <div className="mt-1 text-xs text-amber-800/80">Needs unblocking</div>
        </div>

        <div className="rounded-2xl border border-[#E6E4DD] bg-white p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#5D6B65]">
            <span>Overdue</span>
            <CalendarClock
              className={`h-4 w-4 ${
                stats.overdue > 0 ? 'text-red-600' : 'text-[#73807B]'
              }`}
            />
          </div>
          <div
            className={`mt-1.5 font-mono text-2xl font-bold tabular-nums sm:mt-2 sm:text-3xl ${
              stats.overdue > 0 ? 'text-red-700' : 'text-[#17211D]'
            }`}
          >
            {stats.overdue}
          </div>
          <div className="mt-1 text-xs text-[#73807B]">Past due, open</div>
        </div>
      </section>

      {/* Filter Toolbar */}
      <section className="rounded-2xl border border-[#E6E4DD] bg-white p-3.5 space-y-3 sm:p-4">
        <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A8782]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, project, or notes..."
              aria-label="Search tasks"
              className="w-full rounded-xl border border-[#E2E0D8] bg-[#FAF9F5] py-2 pl-9 pr-3 text-base text-[#17211D] placeholder:text-[#8A9691] focus:border-[#0B6B53] focus:bg-white focus:outline-none sm:text-sm"
            />
          </div>

          <div className="flex items-center justify-between gap-2 sm:justify-start">
            <div className="inline-flex rounded-xl border border-[#E2E0D8] bg-[#FAF9F5] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'list'
                    ? 'bg-[#EAF7F2] text-[#0B6B53]'
                    : 'text-[#5D6B65] hover:text-[#17211D]'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                List
              </button>
              <button
                type="button"
                onClick={() => setViewMode('board')}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'board'
                    ? 'bg-[#EAF7F2] text-[#0B6B53]'
                    : 'text-[#5D6B65] hover:text-[#17211D]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Board
              </button>
            </div>

            <select
              aria-label="Sort tasks"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'dueDate' | 'priority')}
              className="min-h-[38px] rounded-xl border border-[#E2E0D8] bg-white px-3 py-1.5 text-xs font-semibold text-[#37433E] focus:border-[#0B6B53] focus:outline-none"
            >
              <option value="dueDate">Sort: Due Date</option>
              <option value="priority">Sort: Priority</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <select
            aria-label="Filter by assignee"
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            className="min-h-[38px] min-w-0 truncate rounded-xl border border-[#E2E0D8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#37433E] focus:border-[#0B6B53] focus:outline-none sm:px-3"
          >
            <option value="all">Assignee: All</option>
            {activeMembers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | TaskStatus)}
            className="min-h-[38px] min-w-0 truncate rounded-xl border border-[#E2E0D8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#37433E] focus:border-[#0B6B53] focus:outline-none sm:px-3"
          >
            <option value="all">Status: All</option>
            <option value="todo">To Do</option>
            <option value="in_progress">In Progress</option>
            <option value="blocked">Blocked</option>
            <option value="done">Done</option>
          </select>

          <select
            aria-label="Filter by project"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="min-h-[38px] min-w-0 truncate rounded-xl border border-[#E2E0D8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#37433E] focus:border-[#0B6B53] focus:outline-none sm:px-3"
          >
            <option value="all">Project: All</option>
            {projects.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setOverdueOnly((v) => !v)}
            className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              overdueOnly
                ? 'border-red-300 bg-red-50 text-red-700'
                : 'border-[#E2E0D8] bg-white text-[#52605A] hover:bg-[#F6F5F0]'
            }`}
          >
            Overdue only
          </button>

          <span className="col-span-2 text-right text-xs text-[#73807B] tabular-nums sm:ml-auto">
            {filteredTasks.length} shown
          </span>
        </div>
      </section>

      {/* Task List or Board */}
      {filteredTasks.length === 0 ? (
        <div className="rounded-2xl border border-[#E6E4DD] bg-white px-6 py-12 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-[#9AA5A0]" />
          <h3 className="mt-3 text-base font-bold text-[#17211D]">
            No matching tasks
          </h3>
          <p className="mt-1 text-sm text-[#6B7973]">
            Create a task or adjust your filters to view tracked deliverables.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#0B6B53] px-4 py-2 text-sm font-semibold text-white hover:bg-[#085441]"
          >
            <Plus className="h-4 w-4" />
            New Task
          </button>
        </div>
      ) : viewMode === 'list' ? (
        <div className="overflow-hidden rounded-2xl border border-[#E6E4DD] bg-white">
          {/* Mobile Card List (no horizontal table scroll) */}
          <ul className="divide-y divide-[#F0EFEA] md:hidden">
            {filteredTasks.map((task) => {
              const owner = members.find((m) => m.id === task.assigneeId);
              const isOverdue = task.status !== 'done' && task.dueDate < today;
              return (
                <li key={task.id} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold leading-snug text-[#17211D]">
                        {task.title}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#6B7973] tabular-nums">
                        <span>{task.project}</span>
                        <span aria-hidden="true">·</span>
                        <span>{owner?.name ?? 'Unassigned'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{task.priority}</span>
                        <span aria-hidden="true">·</span>
                        <span className={isOverdue ? 'font-semibold text-red-700' : ''}>
                          {formatShortDate(task.dueDate)}
                          {isOverdue ? ' (Overdue)' : ''}
                        </span>
                      </div>
                      {task.notes && (
                        <p className="mt-1 line-clamp-2 text-xs text-[#717F79]">
                          {task.notes}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void onDeleteTask(task.id)}
                      aria-label={`Delete task ${task.title}`}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#7A8782] hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <select
                      aria-label={`Change status for ${task.title}`}
                      value={task.status}
                      onChange={(e) =>
                        void onUpdateTask(task.id, {
                          status: e.target.value as TaskStatus,
                        })
                      }
                      className={`min-h-[38px] rounded-xl border border-[#E2E0D8] bg-[#FAF9F5] px-3 py-1.5 text-xs font-semibold focus:border-[#0B6B53] focus:outline-none ${STATUS_META[task.status].colorClass}`}
                    >
                      <option value="todo">To Do</option>
                      <option value="in_progress">In Progress</option>
                      <option value="blocked">Blocked</option>
                      <option value="done">Done</option>
                    </select>

                    <div className="flex items-center gap-2">
                      {googleUser && !task.googleTaskId && (
                        <button
                          type="button"
                          onClick={() => onPushTaskToGoogle(task, defaultGoogleListId)}
                          className="min-h-[38px] rounded-xl border border-[#DCDAD2] px-3 py-1.5 text-xs font-semibold text-[#0B6B53] hover:bg-[#EAF7F2] whitespace-nowrap"
                        >
                          Push to Google
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditModal(task)}
                        className="min-h-[38px] rounded-xl border border-[#E2E0D8] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#37433E] hover:bg-[#EFECE5]"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Desktop Data Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#ECEAE3] bg-[#FAF9F5] text-xs font-semibold text-[#64726C]">
                <tr>
                  <th className="px-4 py-3">Task & Project</th>
                  <th className="px-4 py-3">Assignee</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3 text-right">Due</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EFEA]">
                {filteredTasks.map((task) => {
                  const owner = members.find((m) => m.id === task.assigneeId);
                  const isOverdue = task.status !== 'done' && task.dueDate < today;
                  return (
                    <tr
                      key={task.id}
                      className="transition-colors hover:bg-[#FAF9F5]"
                    >
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-[#17211D]">
                          {task.title}
                        </div>
                        <div className="mt-0.5 text-xs text-[#6B7973]">
                          {task.project}
                          {task.notes ? ` · ${task.notes}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className="text-xs font-medium text-[#37433E]">
                          {owner?.name ?? 'Unassigned'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <select
                          aria-label={`Change status for ${task.title}`}
                          value={task.status}
                          onChange={(e) =>
                            void onUpdateTask(task.id, {
                              status: e.target.value as TaskStatus,
                            })
                          }
                          className={`rounded-lg border border-[#E2E0D8] bg-white px-2.5 py-1 text-xs font-semibold focus:border-[#0B6B53] focus:outline-none ${STATUS_META[task.status].colorClass}`}
                        >
                          <option value="todo">To Do</option>
                          <option value="in_progress">In Progress</option>
                          <option value="blocked">Blocked</option>
                          <option value="done">Done</option>
                        </select>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-xs font-medium capitalize text-[#52605A]">
                        {task.priority}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-right font-mono text-xs tabular-nums whitespace-nowrap ${
                          isOverdue ? 'font-semibold text-red-700' : 'text-[#52605A]'
                        }`}
                      >
                        {formatShortDate(task.dueDate)}
                        {isOverdue ? ' (Overdue)' : ''}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {googleUser && !task.googleTaskId && (
                            <button
                              type="button"
                              onClick={() => onPushTaskToGoogle(task, defaultGoogleListId)}
                              className="rounded-lg border border-[#DCDAD2] px-2.5 py-1 text-xs font-medium text-[#0B6B53] hover:bg-[#EAF7F2]"
                            >
                              Push to Google
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(task)}
                            className="rounded-lg px-2 py-1 text-xs font-medium text-[#52605A] hover:bg-[#EFECE5] hover:text-[#17211D]"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteTask(task.id)}
                            aria-label={`Delete task ${task.title}`}
                            className="rounded-lg p-1.5 text-[#7A8782] hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {(['todo', 'in_progress', 'blocked', 'done'] as TaskStatus[]).map((col) => {
            const colTasks = filteredTasks.filter((t) => t.status === col);
            return (
              <div
                key={col}
                className="rounded-2xl border border-[#E6E4DD] bg-[#FAF9F5] p-3.5"
              >
                <div className="flex items-center justify-between px-1 pb-3">
                  <h3 className={`text-xs font-bold ${STATUS_META[col].colorClass}`}>
                    {STATUS_META[col].label}
                  </h3>
                  <span className="font-mono text-xs text-[#73807B] tabular-nums">
                    {colTasks.length}
                  </span>
                </div>
                <div className="space-y-2.5">
                  {colTasks.map((task) => {
                    const owner = members.find((m) => m.id === task.assigneeId);
                    return (
                      <div
                        key={task.id}
                        className="rounded-xl border border-[#E6E4DD] bg-white p-3.5"
                      >
                        <div className="text-sm font-semibold text-[#17211D]">
                          {task.title}
                        </div>
                        <div className="mt-1 text-xs text-[#6B7973]">
                          {task.project} · {owner?.name ?? 'Unassigned'}
                        </div>
                        <div className="mt-3 flex items-center justify-between border-t border-[#F0EFEA] pt-2 text-[11px] text-[#73807B] tabular-nums">
                          <span>Due {formatShortDate(task.dueDate)}</span>
                          <button
                            type="button"
                            onClick={() => openEditModal(task)}
                            className="font-semibold text-[#0B6B53] hover:underline"
                          >
                            Edit
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {colTasks.length === 0 && (
                    <div className="rounded-xl border border-dashed border-[#DFDDD5] px-3 py-6 text-center text-xs text-[#8A9691]">
                      No items
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Google Tasks Live Integration Panel */}
      <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-[#17211D]">
              Google Tasks Sync
            </h2>
            <p className="mt-0.5 text-xs text-[#6B7973]">
              Import personal Google Tasks into your team standup board or push standup deliverables to Google Tasks.
            </p>
          </div>

          {googleUser ? (
            <div className="flex flex-wrap items-center gap-2">
              {googleTaskLists.length > 0 && (
                <select
                  aria-label="Target Google Task list"
                  value={defaultGoogleListId}
                  onChange={(e) => setSelectedGoogleListId(e.target.value)}
                  className="rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-1.5 text-xs font-medium text-[#17211D]"
                >
                  {googleTaskLists.map((list) => (
                    <option key={list.id} value={list.id}>
                      List: {list.title}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={onRefreshGoogleTasks}
                disabled={googleTasksLoading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCDAD2] bg-white px-3.5 py-2 text-xs font-semibold text-[#37433E] hover:bg-[#F6F5F0] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${googleTasksLoading ? 'animate-spin' : ''}`}
                />
                {googleTasksLoading ? 'Syncing...' : 'Refresh Tasks'}
              </button>
            </div>
          ) : (
            <GoogleSignInButton
              onClick={onGoogleSignIn}
              disabled={googleAuthBusy}
              label={googleAuthBusy ? 'Connecting...' : 'Sign in with Google'}
            />
          )}
        </div>

        {googleTasksError && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
          >
            {googleTasksError}
          </div>
        )}

        {googleUser && (
          <div className="mt-4">
            {googleTasksLoading && googleTasks.length === 0 ? (
              <div className="space-y-2">
                <div className="h-11 animate-pulse rounded-xl bg-[#F3F2EC]" />
                <div className="h-11 animate-pulse rounded-xl bg-[#F3F2EC]" />
              </div>
            ) : googleTasks.length === 0 ? (
              <p className="rounded-xl bg-[#FAF9F5] px-4 py-3 text-xs text-[#6B7973]">
                No Google Tasks found yet. Use &ldquo;Push to Google&rdquo; on any task above to sync one.
              </p>
            ) : (
              <ul className="divide-y divide-[#F0EFEA] rounded-xl border border-[#ECEAE3]">
                {googleTasks.slice(0, 12).map((gt) => (
                  <li
                    key={`${gt.listId}-${gt.id}`}
                    className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => onToggleGoogleTaskComplete(gt)}
                        aria-label={`Toggle Google Task ${gt.title}`}
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                          gt.status === 'completed'
                            ? 'border-[#0B6B53] bg-[#0B6B53] text-white'
                            : 'border-[#C9C6BC] bg-white text-transparent hover:border-[#0B6B53]'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <div className="min-w-0">
                        <div
                          className={`text-sm font-medium ${
                            gt.status === 'completed'
                              ? 'text-[#8A9691] line-through'
                              : 'text-[#17211D]'
                          }`}
                        >
                          {gt.title}
                        </div>
                        <div className="text-xs text-[#6B7973]">
                          {gt.listTitle}
                          {gt.due ? ` · Due ${formatShortDate(gt.due.slice(0, 10))}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleImportGoogleTask(gt)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#DCDAD2] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0B6B53] hover:bg-[#EAF7F2] whitespace-nowrap"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Add to StandBoard
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteGoogleTask(gt)}
                        aria-label={`Delete Google Task ${gt.title}`}
                        className="rounded-lg p-1.5 text-[#7A8782] hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Create / Edit Task Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="task-modal-title"
        >
          <form
            onSubmit={(e) => void handleSubmitTask(e)}
            className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[#E6E4DD] bg-white p-5 shadow-xl sm:rounded-2xl sm:p-6"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#DCDAD2] sm:hidden" aria-hidden="true" />
            <div className="flex items-start justify-between">
              <h2
                id="task-modal-title"
                className="text-lg font-bold text-[#17211D]"
              >
                {editingTaskId ? 'Edit Task' : 'New Task'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close task dialog"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#687570] hover:bg-[#F3F2EC]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700"
              >
                {formError}
              </div>
            )}

            <div className="mt-4 space-y-3.5">
              <div>
                <label
                  htmlFor="task-title"
                  className="block text-xs font-semibold text-[#37433E]"
                >
                  Task Title
                </label>
                <input
                  id="task-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ship async voice standup reminders"
                  className="mt-1 w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-base text-[#17211D] focus:border-[#0B6B53] focus:bg-white focus:outline-none sm:text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="task-project"
                    className="block text-xs font-semibold text-[#37433E]"
                  >
                    Project
                  </label>
                  <input
                    id="task-project"
                    type="text"
                    value={project}
                    onChange={(e) => setProject(e.target.value)}
                    placeholder="Workspace Web"
                    className="mt-1 w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-base text-[#17211D] focus:border-[#0B6B53] focus:bg-white focus:outline-none sm:text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="task-assignee"
                    className="block text-xs font-semibold text-[#37433E]"
                  >
                    Assignee
                  </label>
                  <select
                    id="task-assignee"
                    value={assigneeId}
                    onChange={(e) => setAssigneeId(e.target.value)}
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-sm text-[#17211D] focus:border-[#0B6B53] focus:bg-white focus:outline-none"
                  >
                    {activeMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="task-status"
                    className="block text-xs font-semibold text-[#37433E]"
                  >
                    Status
                  </label>
                  <select
                    id="task-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as TaskStatus)}
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-2.5 py-2 text-sm text-[#17211D]"
                  >
                    <option value="todo">To Do</option>
                    <option value="in_progress">In Progress</option>
                    <option value="blocked">Blocked</option>
                    <option value="done">Done</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="task-priority"
                    className="block text-xs font-semibold text-[#37433E]"
                  >
                    Priority
                  </label>
                  <select
                    id="task-priority"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as TaskPriority)}
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-2.5 py-2 text-sm text-[#17211D]"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label
                    htmlFor="task-due"
                    className="block text-xs font-semibold text-[#37433E]"
                  >
                    Due Date
                  </label>
                  <input
                    id="task-due"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-2.5 py-2 font-mono text-xs text-[#17211D] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="task-notes"
                  className="block text-xs font-semibold text-[#37433E]"
                >
                  Notes
                </label>
                <textarea
                  id="task-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional delivery details or dependencies..."
                  className="mt-1 w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-base text-[#17211D] focus:border-[#0B6B53] focus:bg-white focus:outline-none sm:text-sm"
                />
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-2.5 sm:flex sm:items-center sm:justify-end">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[44px] rounded-xl border border-[#DCDAD2] bg-white px-4 py-2 text-sm font-medium text-[#37433E] hover:bg-[#F6F5F0]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] rounded-xl bg-[#0B6B53] px-5 py-2 text-sm font-semibold text-white hover:bg-[#085441] disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingTaskId ? 'Update Task' : 'Create Task'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

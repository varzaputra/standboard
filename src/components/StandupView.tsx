import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Copy,
  Download,
  Mic,
  Pencil,
  Plus,
  Users,
  X,
} from 'lucide-react';
import type {
  Division,
  HolidayItem,
  StandupEntry,
  TaskItem,
  TeamMember,
} from '../types/standup';
import {
  addDays,
  formatLongDate,
  formatShortDate,
  formatStandupSummaryText,
  getActiveDivisionMembers,
  getCarryOverTasks,
  getDailyMetrics,
  getMissingMembers,
  getWeekDates,
  isWeekendDate,
  parseIsoDate,
  validateStandupInput,
} from '../utils/standupLogic';

interface StandupViewProps {
  division: Division;
  today: string;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  members: TeamMember[];
  entries: StandupEntry[];
  tasks: TaskItem[];
  holidays: HolidayItem[];
  onSaveStandup: (payload: {
    memberId: string;
    plans: string[];
    completed: string[];
    blockers: string[];
    mood: StandupEntry['mood'];
  }) => Promise<void>;
  onCarryOverTask: (taskId: string) => Promise<void>;
  onSendQuickReminder: (recipientNames: string[]) => Promise<void>;
  onOpenLiveRoom: () => void;
  onOpenReports: () => void;
}

const WEEKDAY_LABELS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export const StandupView: React.FC<StandupViewProps> = ({
  division,
  today,
  selectedDate,
  onSelectDate,
  members,
  entries,
  tasks,
  holidays,
  onSaveStandup,
  onCarryOverTask,
  onSendQuickReminder,
  onOpenLiveRoom,
  onOpenReports,
}) => {
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [plansText, setPlansText] = useState('');
  const [completedText, setCompletedText] = useState('');
  const [blockersText, setBlockersText] = useState('');
  const [mood, setMood] = useState<StandupEntry['mood']>('focused');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [reminderSentNotice, setReminderSentNotice] = useState(false);
  const [carryingTaskId, setCarryingTaskId] = useState<string | null>(null);

  const activeMembers = useMemo(
    () => getActiveDivisionMembers(members, division.id),
    [members, division.id]
  );

  const dayEntries = useMemo(
    () =>
      entries.filter(
        (e) => e.divisionId === division.id && e.date === selectedDate
      ),
    [entries, division.id, selectedDate]
  );

  const entryByMember = useMemo(
    () => new Map(dayEntries.map((e) => [e.memberId, e])),
    [dayEntries]
  );

  const metrics = useMemo(
    () => getDailyMetrics(entries, members, division.id, selectedDate),
    [entries, members, division.id, selectedDate]
  );

  const missingMembers = useMemo(
    () => getMissingMembers(entries, members, division.id, selectedDate),
    [entries, members, division.id, selectedDate]
  );

  const carryOverTasks = useMemo(
    () => getCarryOverTasks(tasks, division.id, selectedDate),
    [tasks, division.id, selectedDate]
  );

  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);

  const openEditor = (memberId: string) => {
    const existing = entryByMember.get(memberId);
    setEditingMemberId(memberId);
    setPlansText(existing ? existing.plans.map((p) => p.text).join('\n') : '');
    setCompletedText(
      existing ? existing.completed.map((c) => c.text).join('\n') : ''
    );
    setBlockersText(
      existing ? existing.blockers.map((b) => b.text).join('\n') : ''
    );
    setMood(existing?.mood ?? 'focused');
    setFormError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMemberId) return;
    const plans = plansText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const completed = completedText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const blockers = blockersText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const check = validateStandupInput({ plans, completed, blockers });
    if (!check.valid) {
      setFormError(check.error || 'Please add at least one standup update.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await onSaveStandup({
        memberId: editingMemberId,
        plans,
        completed,
        blockers,
        mood,
      });
      setEditingMemberId(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save standup.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopySummary = async () => {
    const text = formatStandupSummaryText(
      division.name,
      selectedDate,
      dayEntries,
      members
    );
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard may be restricted in headless browser
    }
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 2400);
  };

  const handleNudgePending = async () => {
    const names = missingMembers.map((m) => m.name);
    if (names.length === 0) return;
    await onSendQuickReminder(names);
    setReminderSentNotice(true);
    setTimeout(() => setReminderSentNotice(false), 2800);
  };

  const handleCarryOver = async (taskId: string) => {
    setCarryingTaskId(taskId);
    try {
      await onCarryOverTask(taskId);
    } finally {
      setCarryingTaskId(null);
    }
  };

  const editingMember = activeMembers.find((m) => m.id === editingMemberId);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-xs font-medium text-[#6B7973]">
            Daily Standup · {division.name} · {division.timezone}
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#17211D] sm:text-3xl">
            Daily Standup
          </h1>
          <p className="mt-1 text-sm text-[#5D6B65]">
            {formatLongDate(selectedDate)}
            {selectedDate === today ? ' · Today' : ''}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
          <button
            type="button"
            onClick={() => openEditor(missingMembers[0]?.id ?? activeMembers[0]?.id ?? '')}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-[#DCDAD2] bg-white px-3.5 py-2 text-sm font-medium text-[#17211D] transition-colors hover:bg-[#F3F2EC] whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4 text-[#0B6B53]" />
            Log Check-in
          </button>
          <button
            type="button"
            onClick={() => void handleCopySummary()}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#0B6B53] px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#085441] whitespace-nowrap shrink-0"
          >
            <Copy className="h-4 w-4" />
            {copiedNotice ? 'Copied' : 'Copy Summary'}
          </button>
        </div>
      </div>

      {/* Hero Forest Emerald Banner */}
      <section className="relative overflow-hidden rounded-2xl bg-[#134E3E] px-4 py-4 text-white sm:px-6 sm:py-5">
        <div
          className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full border border-white/10"
          aria-hidden="true"
        />
        <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3 sm:gap-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/12 text-emerald-100 sm:h-11 sm:w-11">
              <Mic className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-medium text-emerald-200/90">
                Standup Live · Google Meet & AI Voice Interview
              </div>
              <h2 className="mt-1 text-base font-bold tracking-tight text-white sm:text-xl">
                Short sync. Clear direction.
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-emerald-100/85 sm:text-sm">
                Run a quick Google Meet video standup or let the Gemini Live assistant interview each teammate asynchronously.
              </p>
            </div>
          </div>

          <div className="flex flex-col items-stretch gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenLiveRoom}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-[#134E3E] transition-colors hover:bg-emerald-50 whitespace-nowrap shrink-0"
            >
              Start Standup Live
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onOpenReports}
              className="py-1 text-center text-xs font-medium text-emerald-100 hover:text-white hover:underline whitespace-nowrap shrink-0 sm:text-left"
            >
              Manager Velocity Report →
            </button>
          </div>
        </div>
      </section>

      {/* Week Calendar Strip */}
      <section
        aria-label="Weekly standup calendar"
        className="rounded-2xl border border-[#E6E4DD] bg-white p-3.5 sm:p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex w-full items-center gap-1.5 sm:w-auto sm:gap-2">
            <button
              type="button"
              onClick={() => onSelectDate(addDays(selectedDate, -7))}
              aria-label="Previous week"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E2E0D8] text-[#37433E] hover:bg-[#F6F5F0]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <label className="relative min-w-0 flex-1 sm:flex-initial">
              <span className="sr-only">Choose standup date</span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) onSelectDate(e.target.value);
                }}
                className="h-9 w-full rounded-xl border border-[#E2E0D8] bg-[#FAF9F5] px-2.5 py-1.5 font-mono text-xs font-medium text-[#17211D] tabular-nums focus:border-[#0B6B53] focus:outline-none sm:w-auto sm:px-3"
              />
            </label>
            <button
              type="button"
              onClick={() => onSelectDate(addDays(selectedDate, 7))}
              aria-label="Next week"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E2E0D8] text-[#37433E] hover:bg-[#F6F5F0]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onSelectDate(today)}
              className="h-9 rounded-xl bg-[#E8F5F0] px-3 py-1.5 text-xs font-semibold text-[#0B6B53] hover:bg-[#D5ECE4] whitespace-nowrap shrink-0"
            >
              Today
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs text-[#5D6B65] tabular-nums">
            <span>
              {metrics.checkedInCount}/{metrics.activeMembersCount} checked in
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={
                metrics.missingCount === 0
                  ? 'font-semibold text-[#0B6B53]'
                  : 'font-semibold text-amber-700'
              }
            >
              {metrics.missingCount === 0
                ? 'Complete'
                : `${metrics.missingCount} pending`}
            </span>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-7 gap-1 sm:mt-3.5 sm:gap-2">
          {weekDates.map((d) => {
            const parsed = parseIsoDate(d);
            const isSelected = d === selectedDate;
            const weekend = isWeekendDate(d);
            const dayMetric = getDailyMetrics(entries, members, division.id, d);

            return (
              <button
                key={d}
                type="button"
                onClick={() => onSelectDate(d)}
                className={`flex min-h-[58px] flex-col items-center justify-center rounded-xl border px-0.5 py-2 text-center transition-colors sm:px-2 sm:py-2.5 ${
                  isSelected
                    ? 'border-[#0B6B53] bg-[#0B6B53] text-white'
                    : weekend
                    ? 'border-[#F0EFEA] bg-[#FAF9F6] text-[#9AA5A0] hover:border-[#DCDAD2]'
                    : 'border-[#E8E6DF] bg-white text-[#17211D] hover:border-[#C9C6BC]'
                }`}
              >
                <span
                  className={`text-[9px] font-semibold tracking-tight sm:text-[10px] sm:tracking-wider ${
                    isSelected ? 'text-emerald-100' : 'text-[#73807B]'
                  }`}
                >
                  {WEEKDAY_LABELS[parsed.getUTCDay()]}
                </span>
                <span className="mt-0.5 font-mono text-sm font-bold tabular-nums sm:text-base">
                  {parsed.getUTCDate()}
                </span>
                <span
                  className={`mt-0.5 text-[9px] tabular-nums sm:text-[10px] ${
                    isSelected
                      ? 'text-emerald-100'
                      : dayMetric.checkedInCount > 0
                      ? 'text-[#0B6B53]'
                      : 'text-[#9AA5A0]'
                  }`}
                >
                  {weekend
                    ? 'Off'
                    : dayMetric.checkedInCount > 0
                    ? `${dayMetric.checkedInCount}/${dayMetric.activeMembersCount}`
                    : '—'}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4 KPI Summary Cards */}
      <section
        aria-label="Daily standup metrics"
        className="grid grid-cols-2 gap-2.5 sm:gap-3.5 lg:grid-cols-4"
      >
        <div className="rounded-2xl border border-[#CBE7DC] bg-[#EAF7F2] p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#0B6B53]">
            <span>Today&apos;s Plans</span>
            <ClipboardList className="h-4 w-4 opacity-80" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#102A22] tabular-nums sm:mt-2 sm:text-3xl">
            {metrics.plansCount}
          </div>
          <div className="mt-1 text-xs text-[#46635A]">Active focus items</div>
        </div>

        <div className="rounded-2xl border border-[#E6E4DD] bg-white p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#5D6B65]">
            <span>Completed</span>
            <CheckCircle2 className="h-4 w-4 text-[#0B6B53]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#17211D] tabular-nums sm:mt-2 sm:text-3xl">
            {metrics.completedCount}
          </div>
          <div className="mt-1 text-xs text-[#73807B]">Reported shipped</div>
        </div>

        <div className="rounded-2xl border border-[#E6E4DD] bg-white p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#5D6B65]">
            <span>Blockers</span>
            <AlertTriangle
              className={`h-4 w-4 ${
                metrics.blockersCount > 0 ? 'text-amber-600' : 'text-[#8B9792]'
              }`}
            />
          </div>
          <div
            className={`mt-1.5 font-mono text-2xl font-bold tabular-nums sm:mt-2 sm:text-3xl ${
              metrics.blockersCount > 0 ? 'text-amber-700' : 'text-[#17211D]'
            }`}
          >
            {metrics.blockersCount}
          </div>
          <div className="mt-1 text-xs text-[#73807B]">
            {metrics.blockersCount > 0 ? 'Needs manager review' : 'No active blockers'}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E6E4DD] bg-white p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#5D6B65]">
            <span>Pending Check-in</span>
            <Users className="h-4 w-4 text-[#6A7872]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#17211D] tabular-nums sm:mt-2 sm:text-3xl">
            {metrics.missingCount}
          </div>
          <div className="mt-1 text-xs text-[#73807B] tabular-nums">
            of {metrics.activeMembersCount} active members
          </div>
        </div>
      </section>

      {/* Main Content Grid: Team Standup Cards + Right Utility Rail */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Team Members Check-in Grid */}
        <div className="space-y-3.5 xl:col-span-8">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-base font-bold text-[#17211D]">
              Team Members{' '}
              <span className="ml-1 font-mono text-xs font-medium text-[#6B7973] tabular-nums">
                {activeMembers.length} active
              </span>
            </h2>
            <span className="text-xs text-[#717F79]">
              Tap Edit to update plans, completed work, or blockers
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {activeMembers.map((member) => {
              const entry = entryByMember.get(member.id);
              return (
                <article
                  key={member.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#E6E4DD] bg-white p-4 transition-colors hover:border-[#D2CFC5]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                          style={{
                            backgroundColor: member.avatarBg,
                            color: member.avatarText,
                          }}
                        >
                          {member.initials}
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-bold text-[#17211D]">
                            {member.name}
                          </h3>
                          <div className="truncate text-xs text-[#6B7973]">
                            {member.role} · {member.timezone.split('/').pop()?.replace('_', ' ')}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openEditor(member.id)}
                        aria-label={`Edit standup for ${member.name}`}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#52605A] hover:bg-[#F3F2EC] hover:text-[#17211D] whitespace-nowrap shrink-0"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        {entry ? 'Edit' : 'Check in'}
                      </button>
                    </div>

                    {entry ? (
                      <div className="mt-4 space-y-3">
                        {entry.plans.length > 0 && (
                          <div>
                            <div className="text-[11px] font-semibold tracking-wide text-[#0B6B53]">
                              Plan · {entry.plans.length}
                            </div>
                            <ul className="mt-1 space-y-1 text-sm text-[#26322D]">
                              {entry.plans.map((item) => (
                                <li key={item.id} className="flex items-start gap-2">
                                  <span
                                    className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0B6B53]"
                                    aria-hidden="true"
                                  />
                                  <span className="leading-snug">{item.text}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {entry.completed.length > 0 && (
                          <div>
                            <div className="text-[11px] font-semibold tracking-wide text-[#52605A]">
                              Completed · {entry.completed.length}
                            </div>
                            <ul className="mt-1 space-y-1 text-sm text-[#4B5953]">
                              {entry.completed.map((item) => (
                                <li key={item.id} className="flex items-start gap-2">
                                  <span
                                    className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#9AA5A0]"
                                    aria-hidden="true"
                                  />
                                  <span className="leading-snug">{item.text}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {entry.blockers.length > 0 && (
                          <div className="rounded-xl bg-amber-50/80 px-3 py-2">
                            <div className="text-[11px] font-semibold tracking-wide text-amber-800">
                              Blocker · {entry.blockers.length}
                            </div>
                            <ul className="mt-1 space-y-1 text-sm text-amber-950">
                              {entry.blockers.map((item) => (
                                <li key={item.id} className="leading-snug">
                                  {item.text}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="mt-4 rounded-xl border border-dashed border-[#DFDDD5] bg-[#FAF9F5] px-3.5 py-4 text-center">
                        <p className="text-xs text-[#6B7973]">
                          No standup submitted yet for {formatShortDate(selectedDate)}.
                        </p>
                        <button
                          type="button"
                          onClick={() => openEditor(member.id)}
                          className="mt-2 text-xs font-semibold text-[#0B6B53] hover:underline"
                        >
                          + Add {member.name.split(' ')[0]}&apos;s update
                        </button>
                      </div>
                    )}
                  </div>

                  {entry && (
                    <div className="mt-4 flex items-center justify-between border-t border-[#F0EFEA] pt-2.5 text-[11px] text-[#7A8782] tabular-nums">
                      <span>
                        Updated {entry.updatedAt} ·{' '}
                        {entry.source === 'ai-interview'
                          ? 'AI Interview'
                          : entry.source === 'transcript'
                          ? 'Live Transcript'
                          : entry.source === 'import'
                          ? 'Imported'
                          : 'Manual'}
                      </span>
                      <span className="font-mono">
                        {entry.plans.length}P · {entry.completed.length}C · {entry.blockers.length}B
                      </span>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>

        {/* Right Side Rail */}
        <aside className="space-y-4 xl:col-span-4">
          {/* Unfinished Tasks Carry-Over */}
          <div className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#17211D]">
                Unfinished Tasks
              </h3>
              <span className="font-mono text-xs font-semibold text-[#5D6B65] tabular-nums">
                {carryOverTasks.length}
              </span>
            </div>
            <p className="mt-1 text-xs text-[#717F79]">
              Bring overdue or due-today tasks straight into the assignee&apos;s daily plan.
            </p>

            {carryOverTasks.length === 0 ? (
              <div className="mt-3 rounded-xl bg-[#FAF9F5] px-3.5 py-3 text-xs text-[#6B7973]">
                No pending carry-over tasks due on or before {formatShortDate(selectedDate)}.
              </div>
            ) : (
              <ul className="mt-3 space-y-2">
                {carryOverTasks.map((task) => {
                  const owner = members.find((m) => m.id === task.assigneeId);
                  return (
                    <li
                      key={task.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#ECEAE3] bg-[#FCFBF9] px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[#17211D]">
                          {task.title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#6B7973] tabular-nums">
                          {owner?.name ?? 'Unassigned'} · Due {formatShortDate(task.dueDate)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCarryOver(task.id)}
                        disabled={carryingTaskId === task.id}
                        aria-label={`Carry over task ${task.title}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#DCDAD2] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0B6B53] hover:bg-[#EAF7F2] disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3 w-3" />
                        {carryingTaskId === task.id ? 'Adding...' : 'Carry over'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Pending Check-ins + Daily Reminder Nudge */}
          <div className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#17211D]">
                Pending Check-ins
              </h3>
              <span className="font-mono text-xs font-semibold text-[#5D6B65] tabular-nums">
                {missingMembers.length}
              </span>
            </div>

            {missingMembers.length === 0 ? (
              <div className="mt-3 rounded-xl bg-[#EAF7F2] px-3.5 py-3 text-xs font-medium text-[#0B6B53]">
                Everyone on {division.name} has checked in for {formatShortDate(selectedDate)}.
              </div>
            ) : (
              <div className="mt-3 space-y-2.5">
                {missingMembers.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#ECEAE3] px-3 py-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold"
                        style={{ backgroundColor: m.avatarBg, color: m.avatarText }}
                      >
                        {m.initials}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[#17211D]">
                          {m.name}
                        </div>
                        <div className="truncate text-[11px] text-[#717F79]">
                          {m.timezone}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditor(m.id)}
                      className="text-xs font-semibold text-[#0B6B53] hover:underline whitespace-nowrap shrink-0"
                    >
                      Check in
                    </button>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() => void handleNudgePending()}
                  className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl border border-[#0B6B53]/25 bg-[#EAF7F2] px-3.5 py-2 text-xs font-semibold text-[#0B6B53] transition-colors hover:bg-[#D8EFE7]"
                >
                  <BellRing className="h-3.5 w-3.5" />
                  {reminderSentNotice
                    ? 'Reminder Sent & Logged'
                    : `Send Daily Reminder (${missingMembers.length})`}
                </button>
              </div>
            )}
          </div>

          {/* Upcoming Team Holidays */}
          <div className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#17211D]">
                Upcoming Holidays
              </h3>
              <Calendar className="h-4 w-4 text-[#73807B]" />
            </div>
            <p className="mt-1 text-xs text-[#717F79]">
              Weekends are automatically muted from reminder schedules.
            </p>
            <ul className="mt-3 space-y-2">
              {holidays.map((h) => (
                <li
                  key={h.date}
                  className="flex items-center justify-between gap-3 border-t border-[#F0EFEA] pt-2 text-xs first:border-0 first:pt-0"
                >
                  <span className="font-mono font-semibold text-amber-800 tabular-nums">
                    {formatShortDate(h.date)}
                  </span>
                  <span className="truncate text-[#37433E]">{h.label}</span>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      {/* Standup Check-in Editor Modal */}
      {editingMemberId && editingMember && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkin-modal-title"
        >
          <form
            onSubmit={(e) => void handleSave(e)}
            className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[#E6E4DD] bg-white p-5 shadow-xl sm:rounded-2xl sm:p-6"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#DCDAD2] sm:hidden" aria-hidden="true" />
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2
                  id="checkin-modal-title"
                  className="text-base font-bold text-[#17211D] sm:text-lg"
                >
                  Daily Check-in · {editingMember.name}
                </h2>
                <p className="mt-0.5 text-xs text-[#6B7973]">
                  {formatLongDate(selectedDate)} · One item per line
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingMemberId(null)}
                aria-label="Close check-in dialog"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#687570] hover:bg-[#F3F2EC]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
              >
                {formError}
              </div>
            )}

            <div className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="standup-completed"
                  className="block text-xs font-semibold text-[#37433E]"
                >
                  Completed Since Last Standup
                </label>
                <textarea
                  id="standup-completed"
                  rows={2}
                  value={completedText}
                  onChange={(e) => setCompletedText(e.target.value)}
                  placeholder="Shipped webhook retry metrics&#10;Reviewed PR #412"
                  className="mt-1.5 w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-base text-[#17211D] focus:border-[#0B6B53] focus:bg-white focus:outline-none sm:text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="standup-plans"
                  className="block text-xs font-semibold text-[#37433E]"
                >
                  Today&apos;s Focus & Plans
                </label>
                <textarea
                  id="standup-plans"
                  rows={3}
                  value={plansText}
                  onChange={(e) => setPlansText(e.target.value)}
                  placeholder="Deploy failover dry-run in eu-west-1&#10;Pair on Q4 velocity slides"
                  className="mt-1.5 w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-base text-[#17211D] focus:border-[#0B6B53] focus:bg-white focus:outline-none sm:text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="standup-blockers"
                  className="block text-xs font-semibold text-[#37433E]"
                >
                  Blockers or Help Needed (Optional)
                </label>
                <textarea
                  id="standup-blockers"
                  rows={2}
                  value={blockersText}
                  onChange={(e) => setBlockersText(e.target.value)}
                  placeholder="Waiting for staging VPC allowlist sign-off"
                  className="mt-1.5 w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-base text-[#17211D] focus:border-[#0B6B53] focus:bg-white focus:outline-none sm:text-sm"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-[#37433E]">
                  Momentum Signal
                </span>
                <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(['focused', 'energized', 'steady', 'blocked'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMood(m)}
                      className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-semibold capitalize transition-colors ${
                        mood === m
                          ? 'border-[#0B6B53] bg-[#EAF7F2] text-[#0B6B53]'
                          : 'border-[#E2E0D8] bg-white text-[#52605A] hover:bg-[#F6F5F0]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-2.5 sm:flex sm:items-center sm:justify-end">
              <button
                type="button"
                onClick={() => setEditingMemberId(null)}
                className="min-h-[44px] rounded-xl border border-[#DCDAD2] bg-white px-4 py-2 text-sm font-medium text-[#37433E] hover:bg-[#F6F5F0]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] rounded-xl bg-[#0B6B53] px-5 py-2 text-sm font-semibold text-white hover:bg-[#085441] disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Check-in'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

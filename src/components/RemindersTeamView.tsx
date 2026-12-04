import React, { useMemo, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  Plus,
  Send,
  Users,
} from 'lucide-react';
import type {
  Division,
  ReminderConfig,
  ReminderLog,
  TeamMember,
} from '../types/standup';
import { getActiveDivisionMembers } from '../utils/standupLogic';

interface RemindersTeamViewProps {
  division: Division;
  members: TeamMember[];
  missingMemberNames: string[];
  reminderConfig: ReminderConfig;
  reminderLogs: ReminderLog[];
  onSaveReminder: (payload: Partial<ReminderConfig>) => Promise<void>;
  onSendReminderNow: (recipientNames: string[], message: string) => Promise<void>;
  onAddMember: (payload: {
    name: string;
    role: string;
    email: string;
    timezone: string;
  }) => Promise<void>;
}

const DAY_BUTTONS = [
  { id: 1, label: 'Mon' },
  { id: 2, label: 'Tue' },
  { id: 3, label: 'Wed' },
  { id: 4, label: 'Thu' },
  { id: 5, label: 'Fri' },
  { id: 6, label: 'Sat' },
  { id: 0, label: 'Sun' },
];

const TIMEZONES = [
  'America/Los_Angeles',
  'America/New_York',
  'Europe/London',
  'Europe/Warsaw',
  'Asia/Jakarta',
  'Asia/Tokyo',
  'UTC',
];

export const RemindersTeamView: React.FC<RemindersTeamViewProps> = ({
  division,
  members,
  missingMemberNames,
  reminderConfig,
  reminderLogs,
  onSaveReminder,
  onSendReminderNow,
  onAddMember,
}) => {
  const [enabled, setEnabled] = useState(reminderConfig.enabled);
  const [time, setTime] = useState(reminderConfig.time);
  const [timezone, setTimezone] = useState(reminderConfig.timezone);
  const [days, setDays] = useState<number[]>(reminderConfig.days);
  const [channel, setChannel] = useState<ReminderConfig['channel']>(
    reminderConfig.channel
  );
  const [customPrompt, setCustomPrompt] = useState(reminderConfig.customPrompt);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [scheduleSaved, setScheduleSaved] = useState(false);
  const [sendingNow, setSendingNow] = useState(false);
  const [sentNotice, setSentNotice] = useState<string | null>(null);

  // Add Member state
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newTimezone, setNewTimezone] = useState(division.timezone);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [addingMember, setAddingMember] = useState(false);

  // Keep form synced when switching division
  React.useEffect(() => {
    setEnabled(reminderConfig.enabled);
    setTime(reminderConfig.time);
    setTimezone(reminderConfig.timezone);
    setDays(reminderConfig.days);
    setChannel(reminderConfig.channel);
    setCustomPrompt(reminderConfig.customPrompt);
  }, [reminderConfig]);

  const activeMembers = useMemo(
    () => getActiveDivisionMembers(members, division.id),
    [members, division.id]
  );

  const divisionLogs = useMemo(
    () => reminderLogs.filter((l) => l.divisionId === division.id),
    [reminderLogs, division.id]
  );

  const toggleDay = (dayId: number) => {
    setDays((prev) =>
      prev.includes(dayId) ? prev.filter((d) => d !== dayId) : [...prev, dayId]
    );
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSchedule(true);
    try {
      await onSaveReminder({
        enabled,
        time,
        timezone,
        days,
        channel,
        customPrompt,
      });
      setScheduleSaved(true);
      setTimeout(() => setScheduleSaved(false), 2500);
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleSendNow = async () => {
    setSendingNow(true);
    try {
      const targets =
        missingMemberNames.length > 0
          ? missingMemberNames
          : activeMembers.map((m) => m.name);
      await onSendReminderNow(targets, customPrompt);
      setSentNotice(
        `Reminder recorded in audit log for ${targets.length} member(s) (in-app workspace log).`
      );
      setTimeout(() => setSentNotice(null), 4000);
    } finally {
      setSendingNow(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newRole.trim()) {
      setMemberError('Member name and role are required.');
      return;
    }
    setAddingMember(true);
    setMemberError(null);
    try {
      await onAddMember({
        name: newName.trim(),
        role: newRole.trim(),
        email: newEmail.trim(),
        timezone: newTimezone,
      });
      setNewName('');
      setNewRole('');
      setNewEmail('');
    } catch (err) {
      setMemberError(
        err instanceof Error ? err.message : 'Could not add team member.'
      );
    } finally {
      setAddingMember(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <div className="text-xs font-medium text-[#6B7973]">
          Automation & Roster · {division.name}
        </div>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#17211D] sm:text-3xl">
          Daily Reminders & Team
        </h1>
        <p className="mt-1 text-sm text-[#5D6B65]">
          Configure timezone-aware daily standup reminders and manage team roster access.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Daily Reminder Schedule Form */}
        <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5 xl:col-span-7">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#17211D]">
                Daily Standup Reminder Schedule
              </h2>
              <p className="mt-0.5 text-xs text-[#6B7973]">
                Prompt teammates automatically before your daily manager velocity rollup.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              onClick={() => setEnabled((v) => !v)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                enabled
                  ? 'bg-[#EAF7F2] text-[#0B6B53]'
                  : 'bg-[#F3F2EC] text-[#6B7973]'
              }`}
            >
              {enabled ? 'Active' : 'Paused'}
            </button>
          </div>

          <form onSubmit={(e) => void handleSaveSchedule(e)} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="reminder-time"
                  className="block text-xs font-semibold text-[#37433E]"
                >
                  Reminder Time
                </label>
                <div className="relative mt-1">
                  <Clock className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A8782]" />
                  <input
                    id="reminder-time"
                    type="time"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] py-2 pl-9 pr-3 font-mono text-xs font-medium text-[#17211D] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="reminder-tz"
                  className="block text-xs font-semibold text-[#37433E]"
                >
                  Timezone
                </label>
                <select
                  id="reminder-tz"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-xs font-medium text-[#17211D]"
                >
                  {TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="reminder-channel"
                  className="block text-xs font-semibold text-[#37433E]"
                >
                  Delivery Channel
                </label>
                <select
                  id="reminder-channel"
                  value={channel}
                  onChange={(e) =>
                    setChannel(e.target.value as ReminderConfig['channel'])
                  }
                  className="mt-1 w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-xs font-medium text-[#17211D]"
                >
                  <option value="in-app">In-App Workspace Banner</option>
                  <option value="email-digest">Daily Email Digest</option>
                  <option value="slack-webhook">Team Chat Webhook</option>
                </select>
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-[#37433E]">
                Active Days
              </span>
              <div className="mt-1.5 grid grid-cols-7 gap-1 sm:flex sm:flex-wrap sm:gap-2">
                {DAY_BUTTONS.map((d) => {
                  const selected = days.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => toggleDay(d.id)}
                      className={`min-h-[40px] rounded-xl border px-1 py-1.5 text-[11px] font-semibold transition-colors sm:px-3 sm:text-xs ${
                        selected
                          ? 'border-[#0B6B53] bg-[#0B6B53] text-white'
                          : 'border-[#E2E0D8] bg-white text-[#52605A] hover:bg-[#F6F5F0]'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="reminder-prompt"
                className="block text-xs font-semibold text-[#37433E]"
              >
                Check-in Prompt Message
              </label>
              <textarea
                id="reminder-prompt"
                rows={2}
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-base text-[#17211D] focus:border-[#0B6B53] focus:bg-white focus:outline-none sm:text-sm"
              />
            </div>

            {sentNotice && (
              <div
                role="status"
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-[#0B6B53]"
              >
                {sentNotice}
              </div>
            )}

            <div className="flex flex-col-reverse gap-2.5 border-t border-[#F0EFEA] pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => void handleSendNow()}
                disabled={sendingNow}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-[#0B6B53]/30 bg-[#EAF7F2] px-4 py-2 text-xs font-semibold text-[#0B6B53] hover:bg-[#D5ECE4] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                {sendingNow
                  ? 'Logging...'
                  : missingMemberNames.length > 0
                  ? `Log Reminder for Pending (${missingMemberNames.length})`
                  : 'Log Reminder for Team'}
              </button>

              <button
                type="submit"
                disabled={savingSchedule}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#0B6B53] px-5 py-2 text-xs font-semibold text-white hover:bg-[#085441] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {scheduleSaved ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Schedule Saved
                  </>
                ) : savingSchedule ? (
                  'Saving...'
                ) : (
                  'Save Schedule'
                )}
              </button>
            </div>
          </form>
        </section>

        {/* Recent Reminder Delivery Log */}
        <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5 xl:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#17211D]">
              Recent Reminder Log
            </h2>
            <BellRing className="h-4 w-4 text-[#0B6B53]" />
          </div>
          <p className="mt-0.5 text-xs text-[#6B7973]">
            Audit trail of daily standup nudges triggered for {division.name}.
          </p>

          <div className="mt-4 space-y-2.5 max-h-72 overflow-y-auto">
            {divisionLogs.length === 0 ? (
              <p className="rounded-xl bg-[#FAF9F5] px-4 py-5 text-center text-xs text-[#6B7973]">
                No reminders logged yet for this team.
              </p>
            ) : (
              divisionLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-[#ECEAE3] bg-[#FCFBF9] p-3"
                >
                  <div className="flex items-center justify-between text-[11px] text-[#6B7973] tabular-nums">
                    <span className="font-semibold text-[#0B6B53]">
                      {log.channel}
                    </span>
                    <span>
                      {new Date(log.timestamp).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-medium text-[#17211D]">
                    {log.message}
                  </div>
                  <div className="mt-1 text-[11px] text-[#7A8782]">
                    To: {log.recipientNames.join(', ')}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Team Directory + Add Member */}
      <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-[#17211D]">
              Team Directory · {division.name}
            </h2>
            <p className="text-xs text-[#6B7973]">
              {activeMembers.length} active remote teammates across timezones.
            </p>
          </div>
          <Users className="h-5 w-5 text-[#6A7872]" />
        </div>

        {/* Mobile Team Member Cards */}
        <ul className="mt-4 divide-y divide-[#F0EFEA] rounded-xl border border-[#ECEAE3] md:hidden">
          {activeMembers.map((m) => (
            <li key={m.id} className="flex items-start gap-3 p-3.5">
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                style={{ backgroundColor: m.avatarBg, color: m.avatarText }}
              >
                {m.initials}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-[#17211D]">
                    {m.name}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-[#52605A]">
                    {m.timezone.split('/').pop()?.replace('_', ' ')}
                  </span>
                </div>
                <div className="text-xs text-[#52605A]">{m.role}</div>
                {m.email && (
                  <div className="mt-0.5 break-all font-mono text-[11px] text-[#6B7973]">
                    {m.email}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>

        {/* Desktop Team Directory Table */}
        <div className="mt-4 hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#ECEAE3] text-xs font-semibold text-[#64726C]">
              <tr>
                <th className="pb-2.5 pr-4">Member</th>
                <th className="pb-2.5 pr-4">Role</th>
                <th className="pb-2.5 pr-4">Email</th>
                <th className="pb-2.5 text-right">Timezone</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EFEA]">
              {activeMembers.map((m) => (
                <tr key={m.id}>
                  <td className="py-3 pr-4">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                        style={{ backgroundColor: m.avatarBg, color: m.avatarText }}
                      >
                        {m.initials}
                      </span>
                      <span className="font-semibold text-[#17211D]">{m.name}</span>
                    </div>
                  </td>
                  <td className="py-3 pr-4 text-xs text-[#52605A]">{m.role}</td>
                  <td className="py-3 pr-4 font-mono text-xs text-[#6B7973]">
                    {m.email}
                  </td>
                  <td className="py-3 text-right font-mono text-xs text-[#52605A]">
                    {m.timezone}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Inline Add Member Form */}
        <form
          onSubmit={(e) => void handleAddMember(e)}
          className="mt-5 border-t border-[#F0EFEA] pt-4"
        >
          <div className="text-xs font-bold text-[#17211D]">
            Add Teammate to {division.name}
          </div>
          {memberError && (
            <div
              role="alert"
              className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
            >
              {memberError}
            </div>
          )}
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full name"
              aria-label="New member full name"
              className="min-h-[40px] rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-sm text-[#17211D] focus:border-[#0B6B53] focus:bg-white focus:outline-none sm:text-xs"
            />
            <input
              type="text"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              placeholder="Role (e.g. Backend Engineer)"
              aria-label="New member role"
              className="min-h-[40px] rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-sm text-[#17211D] focus:border-[#0B6B53] focus:bg-white focus:outline-none sm:text-xs"
            />
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Email (optional)"
              aria-label="New member email"
              className="min-h-[40px] rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-sm text-[#17211D] focus:border-[#0B6B53] focus:bg-white focus:outline-none sm:text-xs"
            />
            <select
              value={newTimezone}
              onChange={(e) => setNewTimezone(e.target.value)}
              aria-label="New member timezone"
              className="min-h-[40px] rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-xs text-[#17211D]"
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={addingMember}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#0B6B53] px-4 py-2 text-xs font-semibold text-white hover:bg-[#085441] disabled:opacity-50 whitespace-nowrap sm:col-span-2 lg:col-span-1"
            >
              <Plus className="h-3.5 w-3.5" />
              {addingMember ? 'Adding...' : 'Add Member'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};

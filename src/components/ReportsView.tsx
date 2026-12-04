import React, { useMemo, useState } from 'react';
import {
  BrainCircuit,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  TrendingUp,
} from 'lucide-react';
import type {
  Division,
  StandupEntry,
  TaskItem,
  TeamMember,
} from '../types/standup';
import {
  addDays,
  buildStandupCsv,
  computeVelocitySeries,
  computeWeeklyRollups,
  formatLongDate,
  formatShortDate,
  formatStandupSummaryText,
  getActiveDivisionMembers,
  getMondayOfWeek,
} from '../utils/standupLogic';
import { workspaceApi } from '../services/workspaceApi';

interface ReportsViewProps {
  division: Division;
  today: string;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  members: TeamMember[];
  entries: StandupEntry[];
  tasks: TaskItem[];
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  division,
  today,
  selectedDate,
  onSelectDate,
  members,
  entries,
  tasks,
}) => {
  const [granularity, setGranularity] = useState<'daily' | 'weekly'>('daily');
  const [groupBy, setGroupBy] = useState<'member' | 'project'>('member');
  const [selectedWeekStart, setSelectedWeekStart] = useState(() =>
    getMondayOfWeek(selectedDate)
  );
  const [copied, setCopied] = useState(false);

  // High-thinking Gemini 4 Carbon velocity analysis state
  const [analysisText, setAnalysisText] = useState<string | null>(null);
  const [analysisMeta, setAnalysisMeta] = useState<{
    model: string;
    generatedAt: string;
  } | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const activeMembers = useMemo(
    () => getActiveDivisionMembers(members, division.id),
    [members, division.id]
  );

  const dailySeries = useMemo(
    () => computeVelocitySeries(entries, members, division.id, addDays(selectedDate, 3), 10),
    [entries, members, division.id, selectedDate]
  );

  const weeklySeries = useMemo(
    () => computeWeeklyRollups(entries, members, division.id, today, 6),
    [entries, members, division.id, today]
  );

  const scopedEntries = useMemo(() => {
    if (granularity === 'daily') {
      return entries.filter(
        (e) => e.divisionId === division.id && e.date === selectedDate
      );
    }
    const weekEnd = addDays(selectedWeekStart, 6);
    return entries.filter(
      (e) =>
        e.divisionId === division.id &&
        e.date >= selectedWeekStart &&
        e.date <= weekEnd
    );
  }, [entries, division.id, granularity, selectedDate, selectedWeekStart]);

  // Group entries by role (matching screenshots 5, 6, 7)
  const groupedByRole = useMemo(() => {
    const map = new Map<
      string,
      Array<{ member: TeamMember; entries: StandupEntry[] }>
    >();
    for (const member of activeMembers) {
      const mEntries = scopedEntries
        .filter((e) => e.memberId === member.id)
        .sort((a, b) => a.date.localeCompare(b.date));
      if (mEntries.length === 0) continue;
      const list = map.get(member.role) ?? [];
      list.push({ member, entries: mEntries });
      map.set(member.role, list);
    }
    return Array.from(map.entries());
  }, [activeMembers, scopedEntries]);

  // Group tasks by project for "Per Project" view
  const groupedByProject = useMemo(() => {
    const divTasks = tasks.filter((t) => t.divisionId === division.id);
    const map = new Map<string, TaskItem[]>();
    for (const task of divTasks) {
      const list = map.get(task.project) ?? [];
      list.push(task);
      map.set(task.project, list);
    }
    return Array.from(map.entries());
  }, [tasks, division.id]);

  // Aggregate Velocity KPIs
  const velocitySummary = useMemo(() => {
    const weekdays = dailySeries.filter((d) => !d.isWeekend && d.date <= today);
    const avgVelocity =
      weekdays.length === 0
        ? 0
        : Math.round(
            weekdays.reduce((acc, d) => acc + d.velocityScore, 0) / weekdays.length
          );
    const avgCheckIn =
      weekdays.length === 0
        ? 0
        : Math.round(
            weekdays.reduce((acc, d) => acc + d.checkInRate, 0) / weekdays.length
          );
    const totalCompleted = scopedEntries.reduce(
      (acc, e) => acc + e.completed.length,
      0
    );
    const totalBlockers = scopedEntries.reduce(
      (acc, e) => acc + e.blockers.length,
      0
    );
    return { avgVelocity, avgCheckIn, totalCompleted, totalBlockers };
  }, [dailySeries, today, scopedEntries]);

  const handleExportCsv = () => {
    const csv = buildStandupCsv(scopedEntries, members);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `standboard-${division.code.toLowerCase()}-${
      granularity === 'daily' ? selectedDate : selectedWeekStart
    }.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopySummary = async () => {
    const text = formatStandupSummaryText(
      division.name,
      granularity === 'daily' ? selectedDate : selectedWeekStart,
      scopedEntries,
      members
    );
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore headless clipboard limitation
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2400);
  };

  const handleRunDeepAnalysis = async () => {
    setAnalysisLoading(true);
    setAnalysisError(null);
    try {
      const res = await workspaceApi.runVelocityAnalysis(division.id, selectedDate);
      setAnalysisText(res.analysis);
      setAnalysisMeta({ model: res.model, generatedAt: res.generatedAt });
    } catch (err) {
      setAnalysisError(
        err instanceof Error ? err.message : 'Unable to generate velocity analysis.'
      );
    } finally {
      setAnalysisLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-xs font-medium text-[#6B7973]">
            Manager Summary Dashboard · {division.name}
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#17211D] sm:text-3xl">
            Reports & Velocity
          </h1>
          <p className="mt-1 text-sm text-[#5D6B65]">
            Review team check-in cadence, delivery throughput, blockers, and deep execution risks.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#DCDAD2] bg-white px-3.5 py-2 text-xs font-semibold text-[#37433E] hover:bg-[#F3F2EC] whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void handleCopySummary()}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#0B6B53] px-4 py-2 text-xs font-semibold text-white hover:bg-[#085441] whitespace-nowrap shrink-0"
          >
            <Copy className="h-3.5 w-3.5" />
            {copied ? 'Copied' : 'Copy Summary'}
          </button>
        </div>
      </div>

      {/* Daily / Weekly Calendar Strip (Matching Screenshots 5, 6, 7) */}
      <section className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-bold text-[#17211D]">
            {division.code} ·{' '}
            {granularity === 'daily'
              ? formatLongDate(selectedDate)
              : `Week of ${formatShortDate(selectedWeekStart)} – ${formatShortDate(addDays(selectedWeekStart, 6))}`}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-[#E2E0D8] bg-[#FAF9F5] p-0.5">
              <button
                type="button"
                onClick={() => setGranularity('daily')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  granularity === 'daily'
                    ? 'bg-white text-[#17211D] shadow-2xs'
                    : 'text-[#64726C] hover:text-[#17211D]'
                }`}
              >
                <Calendar className="h-3.5 w-3.5" />
                Daily
              </button>
              <button
                type="button"
                onClick={() => {
                  setGranularity('weekly');
                  setSelectedWeekStart(getMondayOfWeek(selectedDate));
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  granularity === 'weekly'
                    ? 'bg-white text-[#17211D] shadow-2xs'
                    : 'text-[#64726C] hover:text-[#17211D]'
                }`}
              >
                Weekly
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onSelectDate(today);
                setSelectedWeekStart(getMondayOfWeek(today));
              }}
              className="rounded-xl px-2.5 py-1.5 text-xs font-semibold text-[#0B6B53] hover:bg-[#EAF7F2] whitespace-nowrap shrink-0"
            >
              Today
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous period"
                onClick={() => {
                  if (granularity === 'daily') onSelectDate(addDays(selectedDate, -1));
                  else setSelectedWeekStart(addDays(selectedWeekStart, -7));
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E0D8] text-[#37433E] hover:bg-[#F6F5F0]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next period"
                onClick={() => {
                  if (granularity === 'daily') onSelectDate(addDays(selectedDate, 1));
                  else setSelectedWeekStart(addDays(selectedWeekStart, 7));
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E0D8] text-[#37433E] hover:bg-[#F6F5F0]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {granularity === 'daily' ? (
          <div className="mt-4 grid grid-cols-5 gap-1.5 sm:grid-cols-10 sm:gap-2">
            {dailySeries.map((day) => {
              const isSelected = day.date === selectedDate;
              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => onSelectDate(day.date)}
                  className={`flex min-h-[60px] flex-col items-center justify-center rounded-xl border px-1 py-2 text-center transition-colors sm:px-2 sm:py-2.5 ${
                    isSelected
                      ? 'border-[#0B6B53] bg-[#0B6B53] text-white'
                      : day.isWeekend
                      ? 'border-[#F0EFEA] bg-[#FAF9F6] text-[#9AA5A0]'
                      : 'border-[#E8E6DF] bg-white text-[#17211D] hover:border-[#C9C6BC]'
                  }`}
                >
                  <span
                    className={`text-[10px] font-medium ${
                      isSelected ? 'text-emerald-100' : 'text-[#73807B]'
                    }`}
                  >
                    {day.shortDay}
                  </span>
                  <span className="mt-0.5 font-mono text-base font-bold tabular-nums">
                    {day.dayNumber}
                  </span>
                  <span
                    className={`mt-1 text-[10px] tabular-nums ${
                      isSelected
                        ? 'text-emerald-100'
                        : day.checkedInCount > 0
                        ? 'text-[#0B6B53]'
                        : 'text-[#9AA5A0]'
                    }`}
                  >
                    {day.isWeekend
                      ? 'Off'
                      : day.checkedInCount > 0
                      ? `${day.checkedInCount} logs`
                      : 'None'}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {weeklySeries.map((wk) => {
              const isSelected = wk.weekStart === selectedWeekStart;
              return (
                <button
                  key={wk.weekStart}
                  type="button"
                  onClick={() => setSelectedWeekStart(wk.weekStart)}
                  className={`flex flex-col items-center rounded-xl border px-3 py-3 text-center transition-colors ${
                    isSelected
                      ? 'border-[#0B6B53] bg-[#0B6B53] text-white'
                      : 'border-[#E8E6DF] bg-white text-[#17211D] hover:border-[#C9C6BC]'
                  }`}
                >
                  <span
                    className={`text-[11px] font-medium ${
                      isSelected ? 'text-emerald-100' : 'text-[#73807B]'
                    }`}
                  >
                    {wk.label.split(' ')[0]}
                  </span>
                  <span className="mt-0.5 font-mono text-base font-bold tabular-nums">
                    {wk.rangeLabel}
                  </span>
                  <span
                    className={`mt-1 text-[11px] tabular-nums ${
                      isSelected ? 'text-emerald-100' : 'text-[#0B6B53]'
                    }`}
                  >
                    {wk.totalEntries} check-ins
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Manager Velocity Analytics Panel + Deep Thinking AI Review */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Velocity Chart & Metrics */}
        <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5 xl:col-span-7">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#17211D]">
                Team Velocity & Cadence
              </h2>
              <p className="text-xs text-[#6B7973]">
                Daily execution momentum combining check-in consistency, shipped work, and blocker drag.
              </p>
            </div>
            <TrendingUp className="h-5 w-5 text-[#0B6B53] shrink-0" />
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 border-b border-[#F0EFEA] pb-4 sm:grid-cols-4">
            <div>
              <div className="text-xs text-[#6B7973]">Avg Velocity</div>
              <div className="mt-1 font-mono text-2xl font-bold text-[#0B6B53] tabular-nums">
                {velocitySummary.avgVelocity}
                <span className="text-xs font-normal text-[#73807B]">/100</span>
              </div>
            </div>
            <div>
              <div className="text-xs text-[#6B7973]">Check-in Rate</div>
              <div className="mt-1 font-mono text-2xl font-bold text-[#17211D] tabular-nums">
                {velocitySummary.avgCheckIn}%
              </div>
            </div>
            <div>
              <div className="text-xs text-[#6B7973]">Shipped Items</div>
              <div className="mt-1 font-mono text-2xl font-bold text-[#17211D] tabular-nums">
                {velocitySummary.totalCompleted}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#6B7973]">Blockers Logged</div>
              <div
                className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                  velocitySummary.totalBlockers > 0
                    ? 'text-amber-700'
                    : 'text-[#17211D]'
                }`}
              >
                {velocitySummary.totalBlockers}
              </div>
            </div>
          </div>

          {/* Crisp Bar Chart */}
          <div className="mt-5">
            <div className="flex h-44 items-end justify-between gap-1 px-0 sm:gap-2 sm:px-1">
              {dailySeries.map((pt) => {
                const hasVelocity = !pt.isWeekend && pt.velocityScore > 0;
                const heightPct = hasVelocity ? Math.max(10, pt.velocityScore) : 3;
                const isSelected = pt.date === selectedDate;
                return (
                  <button
                    key={pt.date}
                    type="button"
                    onClick={() => onSelectDate(pt.date)}
                    title={`${pt.label}: Velocity ${pt.velocityScore}, ${pt.completedCount} completed, ${pt.blockersCount} blockers`}
                    className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5 focus:outline-none"
                  >
                    <span className="font-mono text-[10px] font-medium text-[#6B7973] tabular-nums">
                      {pt.isWeekend ? '' : pt.velocityScore > 0 ? pt.velocityScore : '—'}
                    </span>
                    <div className="relative flex h-28 w-full max-w-[38px] items-end justify-center overflow-hidden rounded-lg bg-[#F4F3EE] sm:h-32">
                      <div
                        className={`w-full rounded-t-md transition-all duration-300 ${
                          !hasVelocity
                            ? 'bg-[#E2E0D8]'
                            : isSelected
                            ? 'bg-[#0B6B53]'
                            : pt.blockersCount > 0
                            ? 'bg-amber-500/80 group-hover:bg-amber-600'
                            : 'bg-[#368F76] group-hover:bg-[#0B6B53]'
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span
                      className={`flex flex-col items-center font-mono text-[9px] leading-tight tabular-nums sm:flex-row sm:gap-0.5 sm:text-[10px] ${
                        isSelected
                          ? 'font-bold text-[#0B6B53]'
                          : 'text-[#73807B]'
                      }`}
                    >
                      <span>{pt.shortDay.slice(0, 2)}</span>
                      <span>{pt.dayNumber}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-[#6B7973]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#0B6B53]" />
                Selected day
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#368F76]" />
                Clear velocity
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-amber-500/80" />
                Day with blockers
              </span>
            </div>
          </div>
        </section>

        {/* Gemini 4 Carbon High-Thinking Executive Analysis */}
        <section className="flex flex-col justify-between rounded-2xl border border-[#E6E4DD] bg-white p-5 xl:col-span-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#0B6B53]">
                  Deep Reasoning · High Thinking
                </div>
                <h2 className="mt-0.5 text-base font-bold text-[#17211D]">
                  Executive Velocity Briefing
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#6B7973]">
                  Runs deep multi-step analysis on standup trends, recurring blockers, overdue tasks, and cross-timezone handoffs.
                </p>
              </div>
              <BrainCircuit className="h-5 w-5 text-[#0B6B53] shrink-0" />
            </div>

            {analysisError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
              >
                {analysisError}
              </div>
            )}

            {analysisLoading ? (
              <div className="mt-4 space-y-2.5 rounded-xl bg-[#FAF9F5] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0B6B53]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Synthesizing team standups and delivery risks with High Thinking...
                </div>
                <div className="h-3 w-4/5 animate-pulse rounded bg-[#E8E6DF]" />
                <div className="h-3 w-full animate-pulse rounded bg-[#E8E6DF]" />
                <div className="h-3 w-3/4 animate-pulse rounded bg-[#E8E6DF]" />
              </div>
            ) : analysisText ? (
              <div className="mt-4 max-h-64 overflow-y-auto rounded-xl border border-[#ECEAE3] bg-[#FAF9F5] p-4 text-xs leading-relaxed text-[#26322D] whitespace-pre-wrap">
                {analysisText}
              </div>
            ) : (
              <div className="mt-4 rounded-xl border border-dashed border-[#DFDDD5] bg-[#FAF9F5] p-4 text-xs leading-relaxed text-[#6B7973]">
                Click below to generate an executive briefing for{' '}
                <strong className="font-semibold text-[#17211D]">{division.name}</strong>{' '}
                covering velocity health, bottleneck root causes, and recommended manager actions.
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-col items-stretch gap-3 border-t border-[#F0EFEA] pt-3.5 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-[11px] text-[#7A8782] tabular-nums">
              {analysisMeta
                ? `Model: ${analysisMeta.model} · High Thinking`
                : 'Powered by Gemini 4 Carbon'}
            </span>
            <button
              type="button"
              onClick={() => void handleRunDeepAnalysis()}
              disabled={analysisLoading}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#134E3E] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0B6B53] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {analysisLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <BrainCircuit className="h-3.5 w-3.5" />
              )}
              {analysisText ? 'Refresh Deep Analysis' : 'Run Deep Analysis'}
            </button>
          </div>
        </section>
      </div>

      {/* Grouped Summary Controls & Cards (Matching Screenshots 5, 6, 7) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-[#17211D]">
            {granularity === 'daily' ? 'Daily Recap' : 'Weekly Rollup'} ·{' '}
            <span className="font-mono text-xs font-medium text-[#6B7973] tabular-nums">
              {scopedEntries.length} entries
            </span>
          </h2>

          <div className="inline-flex rounded-xl border border-[#E2E0D8] bg-[#FAF9F5] p-0.5">
            <button
              type="button"
              onClick={() => setGroupBy('member')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                groupBy === 'member'
                  ? 'bg-white text-[#17211D] shadow-2xs'
                  : 'text-[#64726C] hover:text-[#17211D]'
              }`}
            >
              Per Member
            </button>
            <button
              type="button"
              onClick={() => setGroupBy('project')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                groupBy === 'project'
                  ? 'bg-white text-[#17211D] shadow-2xs'
                  : 'text-[#64726C] hover:text-[#17211D]'
              }`}
            >
              Per Project
            </button>
          </div>
        </div>

        {groupBy === 'member' ? (
          groupedByRole.length === 0 ? (
            <div className="rounded-2xl border border-[#E6E4DD] bg-white px-6 py-10 text-center text-sm text-[#6B7973]">
              No standup records logged for this period yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {groupedByRole.map(([role, group]) => {
                const rolePlans = group.reduce(
                  (sum, g) => sum + g.entries.reduce((s, e) => s + e.plans.length, 0),
                  0
                );
                const roleCompleted = group.reduce(
                  (sum, g) => sum + g.entries.reduce((s, e) => s + e.completed.length, 0),
                  0
                );
                const roleBlockers = group.reduce(
                  (sum, g) => sum + g.entries.reduce((s, e) => s + e.blockers.length, 0),
                  0
                );
                return (
                  <div
                    key={role}
                    className="rounded-2xl border border-[#E6E4DD] bg-white"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[#F0EFEA] px-4 py-3.5 sm:px-5">
                      <h3 className="text-sm font-bold text-[#17211D]">{role}</h3>
                      <span className="font-mono text-xs text-[#6B7973] tabular-nums">
                        {group.length} {group.length === 1 ? 'member' : 'members'} · {rolePlans}P {roleCompleted}C {roleBlockers}B
                      </span>
                    </div>

                    <div className="divide-y divide-[#F0EFEA]">
                      {group.map(({ member, entries: mEntries }) => (
                        <div key={member.id} className="px-4 py-3.5 sm:px-5 sm:py-4">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                                style={{
                                  backgroundColor: member.avatarBg,
                                  color: member.avatarText,
                                }}
                              >
                                {member.initials}
                              </span>
                              <span className="truncate text-sm font-bold text-[#17211D]">
                                {member.name}
                              </span>
                            </div>
                            <span className="shrink-0 font-mono text-[11px] text-[#7A8782] tabular-nums">
                              {mEntries[mEntries.length - 1]?.updatedAt}
                            </span>
                          </div>

                          <div className="mt-3 space-y-2.5 pl-1 sm:pl-10">
                            {mEntries.map((entry) => (
                              <div key={entry.id} className="space-y-1">
                                {granularity === 'weekly' && (
                                  <div className="font-mono text-[11px] font-semibold text-[#6B7973] tabular-nums">
                                    {formatShortDate(entry.date)}
                                  </div>
                                )}
                                {entry.plans.map((p) => (
                                  <div
                                    key={p.id}
                                    className="text-sm text-[#26322D]"
                                  >
                                    <span className="mr-1.5 font-semibold text-[#0B6B53]">
                                      Plan:
                                    </span>
                                    {p.text}
                                  </div>
                                ))}
                                {entry.completed.map((c) => (
                                  <div
                                    key={c.id}
                                    className="text-sm text-[#52605A]"
                                  >
                                    <span className="mr-1.5 font-semibold text-[#64726C]">
                                      Done:
                                    </span>
                                    {c.text}
                                  </div>
                                ))}
                                {entry.blockers.map((b) => (
                                  <div
                                    key={b.id}
                                    className="text-sm text-amber-800"
                                  >
                                    <span className="mr-1.5 font-semibold">
                                      Blocker:
                                    </span>
                                    {b.text}
                                  </div>
                                ))}
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {groupedByProject.map(([projectName, projectTasks]) => (
              <div
                key={projectName}
                className="rounded-2xl border border-[#E6E4DD] bg-white"
              >
                <div className="flex items-center justify-between border-b border-[#F0EFEA] px-5 py-3.5">
                  <h3 className="text-sm font-bold text-[#17211D]">
                    {projectName}
                  </h3>
                  <span className="font-mono text-xs text-[#6B7973] tabular-nums">
                    {projectTasks.length} tasks
                  </span>
                </div>
                <ul className="divide-y divide-[#F0EFEA]">
                  {projectTasks.map((task) => {
                    const owner = members.find((m) => m.id === task.assigneeId);
                    return (
                      <li
                        key={task.id}
                        className="flex items-center justify-between gap-3 px-5 py-3 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[#17211D]">
                            {task.title}
                          </div>
                          <div className="text-xs text-[#6B7973]">
                            {owner?.name ?? 'Unassigned'} · Due {formatShortDate(task.dueDate)}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-semibold capitalize whitespace-nowrap shrink-0 ${
                            task.status === 'done'
                              ? 'text-[#0B6B53]'
                              : task.status === 'blocked'
                              ? 'text-amber-700'
                              : task.status === 'in_progress'
                              ? 'text-sky-700'
                              : 'text-[#64726C]'
                          }`}
                        >
                          {task.status.replace('_', ' ')}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

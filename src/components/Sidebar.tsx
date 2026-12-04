import React from 'react';
import {
  BarChart3,
  BellRing,
  Bot,
  CalendarCheck2,
  CheckSquare,
  LogOut,
  Menu,
  Moon,
  Radio,
  Sun,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { DailyMetrics, Division, DivisionId } from '../types/standup';
import type { ThemeMode } from '../utils/theme';
import { GoogleSignInButton } from './GoogleSignInButton';

export type NavSection =
  | 'standup'
  | 'tasks'
  | 'reports'
  | 'live'
  | 'coach'
  | 'reminders';

interface SidebarProps {
  activeNav: NavSection;
  onSelectNav: (nav: NavSection) => void;
  divisions: Division[];
  activeDivisionId: DivisionId;
  onChangeDivision: (id: DivisionId) => void;
  todayMetrics: DailyMetrics;
  googleUser: User | null;
  googleAuthBusy: boolean;
  onGoogleSignIn: () => void;
  onGoogleSignOut: () => void;
  mobileOpen: boolean;
  onToggleMobile: (open: boolean) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'standup',
    label: 'Standup',
    subtitle: 'Daily check-ins',
    icon: CalendarCheck2,
  },
  {
    id: 'tasks',
    label: 'Tasks',
    subtitle: 'Progress & Google Tasks',
    icon: CheckSquare,
  },
  {
    id: 'reports',
    label: 'Reports',
    subtitle: 'Velocity & recaps',
    icon: BarChart3,
  },
  {
    id: 'live',
    label: 'Standup Live',
    subtitle: 'Video Meet & AI Voice',
    icon: Radio,
  },
  {
    id: 'coach',
    label: 'AI Assistant',
    subtitle: 'Multi-turn Gemini chat',
    icon: Bot,
  },
  {
    id: 'reminders',
    label: 'Reminders & Team',
    subtitle: 'Schedules & roster',
    icon: BellRing,
  },
];

export const BrandMark: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <div className="flex items-center gap-2 whitespace-nowrap shrink-0 sm:gap-2.5">
    <div
      className={`flex items-center justify-center rounded-xl bg-[#0B6B53] text-white shadow-xs ${
        compact ? 'h-8 w-8' : 'h-9 w-9'
      }`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className={compact ? 'h-4 w-4' : 'h-5 w-5'} fill="none">
        <rect x="4" y="6" width="10" height="2.2" rx="1.1" fill="currentColor" />
        <rect x="4" y="10.8" width="7" height="2.2" rx="1.1" fill="currentColor" opacity="0.85" />
        <path
          d="M11.5 16.2L14.2 18.8L20 12.6"
          stroke="currentColor"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
    <span
      className={`font-display font-bold tracking-tight text-[#17211D] ${
        compact ? 'text-base sm:text-lg' : 'text-lg'
      }`}
    >
      StandBoard
    </span>
  </div>
);

export const Sidebar: React.FC<SidebarProps> = ({
  activeNav,
  onSelectNav,
  divisions,
  activeDivisionId,
  onChangeDivision,
  todayMetrics,
  googleUser,
  googleAuthBusy,
  onGoogleSignIn,
  onGoogleSignOut,
  mobileOpen,
  onToggleMobile,
  theme,
  onToggleTheme,
}) => {
  const activeDivision = divisions.find((d) => d.id === activeDivisionId) ?? divisions[0];
  const isDark = theme === 'dark';

  const renderSidebarBody = () => (
    <div className="flex h-full flex-col justify-between bg-[#FBFBF9] px-3.5 py-5">
      <div className="space-y-5 overflow-y-auto pr-0.5">
        <div className="flex items-center justify-between px-1.5">
          <BrandMark />
          <button
            type="button"
            onClick={() => onToggleMobile(false)}
            aria-label="Close navigation menu"
            className="rounded-lg p-2 text-[#5D6B65] hover:bg-[#EFECE5] lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Primary workspace navigation" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectNav(item.id);
                  onToggleMobile(false);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                  isActive
                    ? 'bg-white text-[#0B6B53] shadow-2xs ring-1 ring-[#E4E2DA]'
                    : 'text-[#4B5953] hover:bg-[#F2F0EA] hover:text-[#17211D]'
                }`}
              >
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                    isActive
                      ? 'bg-[#E6F4EF] text-[#0B6B53]'
                      : 'text-[#6A7872] group-hover:text-[#17211D]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold leading-tight">
                    {item.label}
                  </div>
                  <div className="truncate text-xs text-[#73807B]">
                    {item.subtitle}
                  </div>
                </div>
                {isActive && (
                  <span
                    className="h-5 w-1 rounded-full bg-[#0B6B53]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Division Switcher Card */}
        <div className="rounded-2xl border border-[#E6E4DD] bg-white p-3.5">
          <label
            htmlFor="division-select"
            className="block text-[11px] font-semibold tracking-wide text-[#6A7872]"
          >
            Workspace Team
          </label>
          <select
            id="division-select"
            value={activeDivisionId}
            onChange={(e) => onChangeDivision(e.target.value as DivisionId)}
            className="mt-2 w-full rounded-xl border border-[#DDDAD2] bg-[#FAF9F5] px-3 py-2 text-sm font-medium text-[#17211D] focus:border-[#0B6B53] focus:outline-none"
          >
            {divisions.map((div) => (
              <option key={div.id} value={div.id}>
                {div.name}
              </option>
            ))}
          </select>
          <p className="mt-2 text-xs leading-relaxed text-[#717F79]">
            Standups, tasks, reminders, and velocity reports follow this team.
          </p>
        </div>

        {/* Today's Standup Completion Card */}
        <div className="rounded-2xl border border-[#E6E4DD] bg-white p-3.5">
          <div className="flex items-center justify-between text-[11px] font-semibold tracking-wide text-[#6A7872]">
            <span>Today · {activeDivision?.code}</span>
            <span className="font-mono tabular-nums text-[#0B6B53]">
              {todayMetrics.checkInRate}%
            </span>
          </div>
          <div className="mt-1.5 text-sm font-semibold text-[#17211D] tabular-nums">
            {todayMetrics.checkedInCount} of {todayMetrics.activeMembersCount} checked in
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EAE8E1]">
            <div
              className="h-full rounded-full bg-[#0B6B53] transition-all duration-300"
              style={{ width: `${todayMetrics.checkInRate}%` }}
            />
          </div>
          <button
            type="button"
            onClick={() => {
              onSelectNav('standup');
              onToggleMobile(false);
            }}
            className="mt-2.5 text-xs font-semibold text-[#0B6B53] hover:underline"
          >
            Open daily board →
          </button>
        </div>
      </div>

      {/* Appearance Toggle & Google Workspace Account Footer */}
      <div className="mt-4 space-y-3 border-t border-[#E6E4DD] pt-4">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-pressed={isDark}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="flex w-full items-center justify-between rounded-xl border border-[#E6E4DD] bg-white px-3 py-2 text-xs font-semibold text-[#37433E] transition-colors hover:bg-[#F3F2EC]"
        >
          <span className="inline-flex items-center gap-2">
            {isDark ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-[#0B6B53]" />
            )}
            <span>{isDark ? 'Dark Mode' : 'Light Mode'}</span>
          </span>
          <span className="rounded-lg bg-[#F3F2EC] px-2 py-0.5 text-[11px] font-medium text-[#6B7973]">
            {isDark ? 'On' : 'Off'}
          </span>
        </button>

        {googleUser ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E6E4DD] bg-white px-3 py-2.5">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-[#17211D]">
                {googleUser.displayName || 'Google Workspace'}
              </div>
              <div className="truncate text-[11px] text-[#687570]">
                {googleUser.email || 'Tasks & Meet connected'}
              </div>
            </div>
            <button
              type="button"
              onClick={onGoogleSignOut}
              aria-label="Sign out of Google Workspace"
              className="rounded-lg p-2 text-[#687570] hover:bg-[#F3F2EC] hover:text-[#17211D]"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="px-1 text-[11px] leading-snug text-[#687570]">
              Connect Google Workspace for Tasks sync and instant Meet rooms.
            </p>
            <GoogleSignInButton
              onClick={onGoogleSignIn}
              disabled={googleAuthBusy}
              label={googleAuthBusy ? 'Connecting...' : 'Sign in with Google'}
              className="w-full"
            />
          </div>
        )}
      </div>
    </div>
  );

const MOBILE_TABS: Array<{
  id: NavSection;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'standup', label: 'Standup', icon: CalendarCheck2 },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'live', label: 'Live', icon: Radio },
  { id: 'reminders', label: 'Team', icon: BellRing },
];

  return (
    <>
      {/* Mobile Compact Top Header (52px) */}
      <header className="sticky top-0 z-30 flex h-[52px] items-center justify-between gap-2 border-b border-[#E6E4DD] bg-[#FBFBF9]/95 px-2.5 backdrop-blur-md sm:px-3 lg:hidden">
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onToggleMobile(true)}
            aria-label="Open navigation menu"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#17211D] hover:bg-[#EFECE5]"
          >
            <Menu className="h-5 w-5" />
          </button>
          <BrandMark compact />
        </div>

        <div className="flex min-w-0 items-center justify-end gap-1.5">
          <label htmlFor="mobile-division-select" className="sr-only">
            Switch workspace team
          </label>
          <select
            id="mobile-division-select"
            value={activeDivisionId}
            onChange={(e) => onChangeDivision(e.target.value as DivisionId)}
            className="h-9 w-[108px] truncate rounded-xl border border-[#E6E4DD] bg-white px-2 text-xs font-semibold text-[#17211D] focus:border-[#0B6B53] focus:outline-none sm:w-auto sm:max-w-[175px] sm:px-2.5"
          >
            {divisions.map((div) => (
              <option key={div.id} value={div.id}>
                {div.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-pressed={isDark}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E6E4DD] bg-white text-[#37433E] hover:bg-[#F3F2EC]"
          >
            {isDark ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-[#0B6B53]" />
            )}
          </button>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
            onClick={() => onToggleMobile(false)}
            aria-hidden="true"
          />
          <aside
            aria-label="Mobile navigation drawer"
            className="relative z-10 w-72 max-w-[85vw] border-r border-[#E6E4DD] shadow-2xl"
          >
            {renderSidebarBody()}
          </aside>
        </div>
      )}

      {/* Mobile Sticky Bottom Tab Bar (56px, aggregate top+bottom = 108px < 15% of 844px) */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E6E4DD] bg-[#FBFBF9]/95 backdrop-blur-md lg:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="grid h-14 grid-cols-5 items-center px-1">
          {MOBILE_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeNav === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  onSelectNav(tab.id);
                  onToggleMobile(false);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 transition-colors ${
                  isActive
                    ? 'text-[#0B6B53]'
                    : 'text-[#5D6B65] hover:text-[#17211D]'
                }`}
              >
                {isActive && (
                  <span
                    className="absolute top-0.5 h-0.5 w-6 rounded-full bg-[#0B6B53]"
                    aria-hidden="true"
                  />
                )}
                <Icon className="h-[19px] w-[19px] shrink-0" />
                <span className="truncate text-[10px] font-semibold leading-none tracking-tight">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Desktop Fixed Sidebar */}
      <aside className="hidden w-[264px] shrink-0 border-r border-[#E6E4DD] lg:sticky lg:top-0 lg:block lg:h-screen">
        {renderSidebarBody()}
      </aside>
    </>
  );
};

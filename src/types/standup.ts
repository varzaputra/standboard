export type DivisionId = 'engineering' | 'm2mpd' | 'design';

export interface Division {
  id: DivisionId;
  name: string;
  code: string;
  timezone: string;
  description: string;
}

export interface TeamMember {
  id: string;
  name: string;
  initials: string;
  role: string;
  divisionId: DivisionId;
  avatarBg: string;
  avatarText: string;
  email: string;
  timezone: string;
  active: boolean;
}

export type EntrySource = 'manual' | 'ai-interview' | 'transcript' | 'import';

export interface StandupItem {
  id: string;
  text: string;
  linkedTaskId?: string;
  source?: 'manual' | 'ai-interview' | 'transcript' | 'carryover';
}

export interface StandupEntry {
  id: string;
  memberId: string;
  divisionId: DivisionId;
  date: string; // YYYY-MM-DD
  plans: StandupItem[];
  completed: StandupItem[];
  blockers: StandupItem[];
  mood: 'focused' | 'energized' | 'blocked' | 'steady';
  updatedAt: string; // ISO string or display time
  source: EntrySource;
}

export type TaskStatus = 'todo' | 'in_progress' | 'blocked' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high';

export interface TaskItem {
  id: string;
  title: string;
  project: string;
  divisionId: DivisionId;
  assigneeId: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string; // YYYY-MM-DD
  notes: string;
  googleTaskId?: string;
  googleTaskListId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReminderLog {
  id: string;
  timestamp: string;
  divisionId: DivisionId;
  recipientNames: string[];
  channel: 'in-app' | 'email-digest' | 'slack-webhook';
  message: string;
}

export interface ReminderConfig {
  id: string;
  divisionId: DivisionId;
  enabled: boolean;
  time: string; // HH:mm 24h
  timezone: string;
  days: number[]; // 0=Sun..6=Sat
  channel: 'in-app' | 'email-digest' | 'slack-webhook';
  customPrompt: string;
  lastTriggeredAt?: string;
}

export interface HolidayItem {
  date: string; // YYYY-MM-DD
  label: string;
}

export interface MeetSpaceRecord {
  id: string;
  name: string;
  meetingUri: string;
  meetingCode: string;
  createdAt: string;
  divisionId: DivisionId;
  title: string;
}

export interface LiveSessionRecord {
  id: string;
  divisionId: DivisionId;
  title: string;
  createdAt: string;
}

export interface LiveSessionMessage {
  id: string;
  divisionId?: DivisionId;
  sessionId?: string;
  speakerId: string;
  speakerName: string;
  role: 'member' | 'ai-interviewer' | 'transcript';
  text: string;
  timestamp: string;
}

export interface LiveDraftActivity {
  id: string;
  divisionId?: DivisionId;
  sessionId?: string;
  memberId: string | null;
  needsConfirmation?: boolean;
  category: 'plan' | 'completed' | 'blocker';
  text: string;
  selected: boolean;
  source: 'ai-extract' | 'manual';
}

export interface WorkspaceState {
  divisions: Division[];
  members: TeamMember[];
  entries: StandupEntry[];
  tasks: TaskItem[];
  reminders: ReminderConfig[];
  reminderLogs: ReminderLog[];
  holidays: HolidayItem[];
  meetSpaces: MeetSpaceRecord[];
  liveSessions?: LiveSessionRecord[];
  liveMessages: LiveSessionMessage[];
  liveDrafts: LiveDraftActivity[];
}

export interface DailyMetrics {
  plansCount: number;
  completedCount: number;
  blockersCount: number;
  checkedInCount: number;
  missingCount: number;
  activeMembersCount: number;
  checkInRate: number;
}

export interface VelocityDayPoint {
  date: string;
  label: string;
  shortDay: string;
  dayNumber: string;
  isWeekend: boolean;
  checkedInCount: number;
  activeMembersCount: number;
  checkInRate: number;
  plansCount: number;
  completedCount: number;
  blockersCount: number;
  velocityScore: number;
}

export interface VelocityWeekPoint {
  weekStart: string;
  weekEnd: string;
  label: string;
  rangeLabel: string;
  totalEntries: number;
  plansCount: number;
  completedCount: number;
  blockersCount: number;
  avgCheckInRate: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  model?: string;
  thinkingUsed?: boolean;
  timestamp: string;
}

export interface GoogleTaskItem {
  id: string;
  title: string;
  notes?: string;
  status: 'needsAction' | 'completed';
  due?: string;
  updated?: string;
  listId: string;
  listTitle: string;
}

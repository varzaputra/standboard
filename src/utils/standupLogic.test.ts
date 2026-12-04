import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedWorkspace, DEFAULT_TODAY } from '../data/seedWorkspace';
import {
  addDays,
  buildChatHistoryPayload,
  buildInterviewPromptConfig,
  buildLiveGeminiClientOptions,
  buildStandupCsv,
  computeTaskStats,
  computeVelocitySeries,
  computeWeeklyRollups,
  escapeCsvCell,
  extractErrorMessage,
  formatStandupSummaryText,
  getCarryOverTasks,
  getDailyMetrics,
  getDefaultLiveSessionId,
  getMissingMembers,
  getMondayOfWeek,
  getWeekDates,
  isValidIsoDate,
  isValidMeetUrl,
  normalizeInterviewLanguage,
  resolveExtractedDraftOwner,
  selectPublishableLiveDrafts,
  validateStandupInput,
  validateTaskInput,
} from './standupLogic';
import {
  getNextTheme,
  parseStoredTheme,
  resolveInitialTheme,
  THEME_STORAGE_KEY,
} from './theme';

test('week calendar helpers anchor Monday through Sunday cleanly', () => {
  assert.equal(getMondayOfWeek('2026-12-03'), '2026-11-30');
  const week = getWeekDates('2026-12-03');
  assert.equal(week.length, 7);
  assert.equal(week[0], '2026-11-30');
  assert.equal(week[6], '2026-12-06');
  assert.equal(addDays('2026-12-03', -1), '2026-12-02');
});

test('daily metrics and missing members reflect active division check-ins accurately', () => {
  const seed = createSeedWorkspace();
  const metrics = getDailyMetrics(seed.entries, seed.members, 'engineering', DEFAULT_TODAY);

  assert.equal(metrics.activeMembersCount, 6);
  assert.equal(metrics.checkedInCount, 5);
  assert.equal(metrics.missingCount, 1);
  assert.equal(metrics.checkInRate, 83);
  assert.equal(metrics.plansCount, 8);
  assert.equal(metrics.completedCount, 7);
  assert.equal(metrics.blockersCount, 2);

  const missing = getMissingMembers(seed.entries, seed.members, 'engineering', DEFAULT_TODAY);
  assert.equal(missing.length, 1);
  assert.equal(missing[0].name, 'Devon Brooks');
});

test('carry-over tasks return only unfinished tasks due on or before reference date', () => {
  const seed = createSeedWorkspace();
  const carryOver = getCarryOverTasks(seed.tasks, 'engineering', DEFAULT_TODAY);
  assert.equal(carryOver.length, 2);
  assert.ok(carryOver.every((t) => t.status !== 'done' && t.dueDate <= DEFAULT_TODAY));
  assert.equal(carryOver[0].dueDate, '2026-12-02');
});

test('velocity series and weekly rollups calculate bounded scores and weekday averages', () => {
  const seed = createSeedWorkspace();
  const daily = computeVelocitySeries(seed.entries, seed.members, 'engineering', DEFAULT_TODAY, 7);
  assert.equal(daily.length, 7);
  assert.equal(daily[daily.length - 1].date, DEFAULT_TODAY);

  for (const point of daily) {
    assert.ok(point.velocityScore >= 0 && point.velocityScore <= 100);
    if (point.isWeekend) {
      assert.equal(point.velocityScore, 0);
    }
  }

  const weekly = computeWeeklyRollups(seed.entries, seed.members, 'engineering', DEFAULT_TODAY, 4);
  assert.equal(weekly.length, 4);
  const currentWeek = weekly[weekly.length - 1];
  assert.equal(currentWeek.weekStart, '2026-11-30');
  assert.ok(currentWeek.totalEntries > 0);
});

test('task stats count overdue, blocked, in-progress, and done accurately', () => {
  const seed = createSeedWorkspace();
  const stats = computeTaskStats(seed.tasks, 'engineering', DEFAULT_TODAY);
  assert.equal(stats.total, 6);
  assert.equal(stats.inProgress, 3);
  assert.equal(stats.blocked, 2);
  assert.equal(stats.overdue, 1);
  assert.equal(stats.done, 0);
});

test('standup and task input validation reject empty or oversized payloads', () => {
  assert.equal(validateStandupInput({ plans: ['  '], completed: [], blockers: [] }).valid, false);
  assert.equal(validateStandupInput({ plans: ['Ship release'], completed: [], blockers: [] }).valid, true);
  assert.equal(validateStandupInput({ plans: ['x'.repeat(401)], completed: [], blockers: [] }).valid, false);

  assert.equal(
    validateTaskInput({ title: '', project: 'Core', dueDate: '2026-12-05', assigneeId: 'm-1' }).valid,
    false
  );
  assert.equal(
    validateTaskInput({ title: 'Valid task', project: 'Core', dueDate: 'invalid', assigneeId: 'm-1' }).valid,
    false
  );
  assert.equal(
    validateTaskInput({ title: 'Valid task', project: 'Core', dueDate: '2026-02-31', assigneeId: 'm-1' }).valid,
    false
  );
  assert.equal(
    validateTaskInput({ title: 'Valid task', project: 'Core', dueDate: '2025-02-29', assigneeId: 'm-1' }).valid,
    false
  );
  assert.equal(
    validateTaskInput({ title: 'Valid task', project: 'Core', dueDate: '2026-12-05', assigneeId: 'm-1' }).valid,
    true
  );

  assert.equal(isValidIsoDate('2026-12-03'), true);
  assert.equal(isValidIsoDate('2024-02-29'), true);
  assert.equal(isValidIsoDate('2025-02-29'), false);
  assert.equal(isValidIsoDate('2026-02-31'), false);
  assert.equal(isValidIsoDate('2026-04-31'), false);
  assert.equal(isValidIsoDate('2026-13-01'), false);
  assert.equal(isValidIsoDate('2026-12-3'), false);
});

test('summary formatter and CSV exporter escape formulas and special characters safely', () => {
  const seed = createSeedWorkspace();
  const engToday = seed.entries.filter((e) => e.divisionId === 'engineering' && e.date === DEFAULT_TODAY);
  const summary = formatStandupSummaryText('Product & Engineering', DEFAULT_TODAY, engToday, seed.members);
  assert.ok(summary.includes('StandBoard Daily Standup'));
  assert.ok(summary.includes('Marcus Chen'));

  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('Hello, "World"'), '"Hello, ""World"""');

  const csv = buildStandupCsv(engToday, seed.members);
  assert.ok(csv.startsWith('Date,Member,Role,Category,Item,Source,Updated'));
  assert.ok(csv.includes('Marcus Chen'));
});

test('Meet URL validator strictly permits only https://meet.google.com links', () => {
  assert.equal(isValidMeetUrl('https://meet.google.com/abc-defg-hij'), true);
  assert.equal(isValidMeetUrl('javascript:alert(1)'), false);
  assert.equal(isValidMeetUrl('https://evil.example.com/meet'), false);
});

test('Live Gemini client options enforce v1beta apiVersion and User-Agent header', () => {
  const opts = buildLiveGeminiClientOptions('test-key');
  assert.equal(opts.apiKey, 'test-key');
  assert.equal(opts.apiVersion, 'v1beta');
  assert.equal(opts.httpOptions.headers['User-Agent'], 'aistudio-build');
});

test('extractErrorMessage reads Error, WebSocket ErrorEvent, and string errors cleanly', () => {
  assert.equal(extractErrorMessage(new Error('Setup failed'), 'fallback'), 'Setup failed');
  assert.equal(
    extractErrorMessage({ error: new Error('Unexpected server response: 404') }, 'fallback'),
    'Unexpected server response: 404'
  );
  assert.equal(
    extractErrorMessage({ message: 'Socket closed unexpectedly' }, 'fallback'),
    'Socket closed unexpectedly'
  );
  assert.equal(extractErrorMessage('Plain failure', 'fallback'), 'Plain failure');
  assert.equal(extractErrorMessage(null, 'fallback'), 'fallback');
});

test('AI voice interview language normalization and Indonesian/English prompt generation work cleanly', () => {
  assert.equal(normalizeInterviewLanguage('id'), 'id');
  assert.equal(normalizeInterviewLanguage('en'), 'en');
  assert.equal(normalizeInterviewLanguage('auto'), 'auto');
  assert.equal(normalizeInterviewLanguage('invalid'), 'en');
  assert.equal(normalizeInterviewLanguage(null), 'en');

  const idPrompt = buildInterviewPromptConfig('Budi', 'Engineering', 'id');
  assert.ok(idPrompt.systemInstruction.includes('Bahasa Indonesia'));
  assert.ok(idPrompt.systemInstruction.includes('Budi'));
  assert.ok(idPrompt.systemInstruction.includes('"kamu"'));
  assert.ok(idPrompt.openingMessage.includes('santai'));

  const autoPrompt = buildInterviewPromptConfig('Budi', 'Engineering', 'auto');
  assert.ok(autoPrompt.systemInstruction.includes('Bahasa Indonesia'));
  assert.ok(autoPrompt.systemInstruction.includes('English'));
  assert.ok(autoPrompt.systemInstruction.includes('casual'));

  const enPrompt = buildInterviewPromptConfig('Elena', 'Design', 'en');
  assert.ok(enPrompt.systemInstruction.includes('Elena'));
  assert.ok(enPrompt.systemInstruction.includes('casual'));
  assert.ok(enPrompt.openingMessage.includes('casual standup'));
});

test('buildChatHistoryPayload strips welcome placeholders and blank messages', () => {
  const payload = buildChatHistoryPayload([
    { id: 'welcome-1', role: 'model', text: 'Welcome!' },
    { id: 'u-1', role: 'user', text: 'Ada blocker apa hari ini?' },
    { id: 'm-1', role: 'model', text: 'Ada 2 blocker aktif.' },
    { id: 'u-2', role: 'user', text: '   ' },
  ]);
  assert.deepEqual(payload, [
    { role: 'user', text: 'Ada blocker apa hari ini?' },
    { role: 'model', text: 'Ada 2 blocker aktif.' },
  ]);
});

test('theme helpers resolve stored preference, system fallback, and toggling safely', () => {
  assert.equal(THEME_STORAGE_KEY, 'standboard-theme');
  assert.equal(parseStoredTheme('dark'), 'dark');
  assert.equal(parseStoredTheme('light'), 'light');
  assert.equal(parseStoredTheme('unknown'), null);
  assert.equal(parseStoredTheme(null), null);

  assert.equal(resolveInitialTheme('dark', false), 'dark');
  assert.equal(resolveInitialTheme('light', true), 'light');
  assert.equal(resolveInitialTheme(null, true), 'dark');
  assert.equal(resolveInitialTheme(null, false), 'light');
  assert.equal(resolveInitialTheme('invalid', true), 'dark');

  assert.equal(getNextTheme('light'), 'dark');
  assert.equal(getNextTheme('dark'), 'light');
});

test('AI extracted owner resolver never guesses unknown, cross-division, or inactive owners', () => {
  const seed = createSeedWorkspace();
  const engActive = seed.members.filter((m) => m.divisionId === 'engineering' && m.active);

  assert.deepEqual(resolveExtractedDraftOwner('m-marcus', engActive), {
    memberId: 'm-marcus',
    needsConfirmation: false,
    selected: true,
  });

  // Unknown, blank, cross-division, inactive, or empty division all require confirmation
  assert.deepEqual(resolveExtractedDraftOwner('m-unknown', engActive), {
    memberId: null,
    needsConfirmation: true,
    selected: false,
  });
  assert.deepEqual(resolveExtractedDraftOwner('', engActive), {
    memberId: null,
    needsConfirmation: true,
    selected: false,
  });
  assert.deepEqual(resolveExtractedDraftOwner('m-isra', engActive), {
    memberId: null,
    needsConfirmation: true,
    selected: false,
  });
  assert.deepEqual(resolveExtractedDraftOwner('m-marcus', []), {
    memberId: null,
    needsConfirmation: true,
    selected: false,
  });
});

test('selectPublishableLiveDrafts strictly isolates by division, session, and confirmed ownership', () => {
  const seed = createSeedWorkspace();
  const defaultEng = getDefaultLiveSessionId('engineering');
  const drafts = [
    {
      id: 'd-eng-ok',
      divisionId: 'engineering' as const,
      sessionId: defaultEng,
      memberId: 'm-marcus',
      needsConfirmation: false,
      selected: true,
    },
    {
      id: 'd-eng-other-session',
      divisionId: 'engineering' as const,
      sessionId: 'session-engineering-sprint2',
      memberId: 'm-hana',
      needsConfirmation: false,
      selected: true,
    },
    {
      id: 'd-ops',
      divisionId: 'm2mpd' as const,
      sessionId: getDefaultLiveSessionId('m2mpd'),
      memberId: 'm-isra',
      needsConfirmation: false,
      selected: true,
    },
    {
      id: 'd-legacy-ambiguous',
      memberId: 'm-marcus',
      selected: true,
    },
    {
      id: 'd-eng-unconfirmed',
      divisionId: 'engineering' as const,
      sessionId: defaultEng,
      memberId: null,
      needsConfirmation: true,
      selected: true,
    },
  ];

  const result = selectPublishableLiveDrafts(
    drafts,
    seed.members,
    'engineering',
    defaultEng
  );
  assert.deepEqual(
    result.matched.map((d) => d.id),
    ['d-eng-ok', 'd-eng-unconfirmed']
  );
  assert.deepEqual(
    result.unconfirmed.map((d) => d.id),
    ['d-eng-unconfirmed']
  );
});






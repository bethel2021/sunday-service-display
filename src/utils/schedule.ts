import {ServiceSession} from '../types/roster';

const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const WEEKDAY_NAMES = ['主日', '周一', '周二', '周三', '周四', '周五', '周六'];

export const AUTO_SWITCH_LEAD_DAYS = 4;

export function formatLocalDateISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatLocalMonthISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function parseLocalDateISO(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const match = ISO_DATE_REGEX.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(year, month - 1, day);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d;
}

export function isValidISODate(dateStr?: string): boolean {
  return parseLocalDateISO(dateStr) !== null;
}

export function daysBetweenLocal(fromDate: Date, toDate: Date): number {
  const fromUtc = Date.UTC(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
  const toUtc = Date.UTC(toDate.getFullYear(), toDate.getMonth(), toDate.getDate());
  return Math.round((toUtc - fromUtc) / 86400000);
}

export function getAutoSwitchDateISO(serviceDate: string, leadDays = AUTO_SWITCH_LEAD_DAYS): string | null {
  const d = parseLocalDateISO(serviceDate);
  if (!d) return null;
  d.setDate(d.getDate() - leadDays);
  return formatLocalDateISO(d);
}

export function formatChineseDateLabel(dateStr: string): string {
  const d = parseLocalDateISO(dateStr);
  if (!d) return '';
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const wk = WEEKDAY_NAMES[d.getDay()];
  return `${y}年${m}月${day}日 · ${wk}`;
}

export function formatShortSessionName(dateStr: string): string {
  const d = parseLocalDateISO(dateStr);
  if (!d) return '';
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const wk = WEEKDAY_NAMES[d.getDay()];
  return `${m}月${day}日${wk}`;
}

export function formatShortMonthDay(dateStr: string): string {
  const d = parseLocalDateISO(dateStr);
  if (!d) return '';
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function formatCompactChipLabel(session: ServiceSession): string {
  const d = parseLocalDateISO(session.serviceDate);
  if (d) {
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }
  return session.name;
}

export function getSundaysOfMonth(year: number, monthIndex0: number): string[] {
  const sundays: string[] = [];
  const d = new Date(year, monthIndex0, 1);
  while (d.getMonth() === monthIndex0) {
    if (d.getDay() === 0) {
      sundays.push(formatLocalDateISO(d));
    }
    d.setDate(d.getDate() + 1);
  }
  return sundays;
}

export interface AllowedMonthOption {
  monthISO: string;
  label: string;
  tag: '本月' | '下月';
  sundays: string[];
}

export function getAllowedGenerationMonths(now = new Date()): AllowedMonthOption[] {
  const year = now.getFullYear();
  const month0 = now.getMonth();
  const nextYear = month0 === 11 ? year + 1 : year;
  const nextMonth0 = (month0 + 1) % 12;

  const current = new Date(year, month0, 1);
  const next = new Date(nextYear, nextMonth0, 1);

  return [
    {
      monthISO: formatLocalMonthISO(current),
      label: `${year}年${month0 + 1}月`,
      tag: '本月',
      sundays: getSundaysOfMonth(year, month0),
    },
    {
      monthISO: formatLocalMonthISO(next),
      label: `${nextYear}年${nextMonth0 + 1}月`,
      tag: '下月',
      sundays: getSundaysOfMonth(nextYear, nextMonth0),
    },
  ];
}

export function isAllowedGenerationMonth(monthISO: string, now = new Date()): boolean {
  const cleaned = monthISO.trim();
  return getAllowedGenerationMonths(now).some((m) => m.monthISO === cleaned);
}

export function getDefaultTargetMonthISO(sessions: ServiceSession[], now = new Date()): string {
  const allowed = getAllowedGenerationMonths(now);
  const existingDates = new Set(sessions.map((s) => s.serviceDate).filter(Boolean));
  const missingInCurrent = allowed[0].sundays.filter((iso) => {
    const d = parseLocalDateISO(iso);
    return d && daysBetweenLocal(now, d) >= 0 && !existingDates.has(iso);
  });
  if (missingInCurrent.length > 0) {
    return allowed[0].monthISO;
  }
  return allowed[1].monthISO;
}

export function sortSessionsChronologically(sessions: ServiceSession[]): ServiceSession[] {
  return [...sessions].sort((a, b) => {
    const da = parseLocalDateISO(a.serviceDate);
    const db = parseLocalDateISO(b.serviceDate);
    if (da && db) return da.getTime() - db.getTime();
    if (da) return -1;
    if (db) return 1;
    return 0;
  });
}

export interface SessionMonthGroup {
  monthKey: string;
  label: string;
  sessions: ServiceSession[];
}

export function groupSessionsByMonth(sessions: ServiceSession[]): SessionMonthGroup[] {
  const sorted = sortSessionsChronologically(sessions);
  const map = new Map<string, SessionMonthGroup>();

  for (const session of sorted) {
    const d = parseLocalDateISO(session.serviceDate);
    const monthKey = d
      ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      : 'unscheduled';
    const label = d ? `${d.getFullYear()}年${d.getMonth() + 1}月` : '未设日期';

    const existing = map.get(monthKey);
    if (existing) {
      existing.sessions.push(session);
    } else {
      map.set(monthKey, {monthKey, label, sessions: [session]});
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.monthKey === 'unscheduled') return 1;
    if (b.monthKey === 'unscheduled') return -1;
    return a.monthKey.localeCompare(b.monthKey);
  });
}

export interface AutoSessionResolution {
  session: ServiceSession | null;
  reason: 'upcoming-window' | 'recent-past' | 'next-future' | 'none';
  daysUntil?: number;
  switchDateISO?: string | null;
  nextUpcoming?: {
    session: ServiceSession;
    daysUntil: number;
    switchDateISO: string;
  } | null;
}

/**
 * Resolves which scheduled session should display automatically on `now`.
 * - Starting `leadDays` (default 3) days before a Sunday (e.g. Thursday 00:00 through Sunday),
 *   switches automatically to that upcoming Sunday's roster.
 * - On days more than `leadDays` before the next Sunday (e.g. Mon–Wed), keeps the most recent
 *   past Sunday visible so the congregation doesn't jump ahead prematurely.
 */
export function resolveAutoSession(
  sessions: ServiceSession[],
  now = new Date(),
  leadDays = AUTO_SWITCH_LEAD_DAYS
): AutoSessionResolution {
  const dated = sessions
    .map((session) => {
      const date = parseLocalDateISO(session.serviceDate);
      if (!date) return null;
      return {
        session,
        date,
        dateISO: formatLocalDateISO(date),
        daysUntil: daysBetweenLocal(now, date),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  if (dated.length === 0) {
    return {session: null, reason: 'none', nextUpcoming: null};
  }

  const nextFutureItem = dated.find((item) => item.daysUntil > leadDays) || null;
  const nextUpcoming = nextFutureItem
    ? {
        session: nextFutureItem.session,
        daysUntil: nextFutureItem.daysUntil,
        switchDateISO: getAutoSwitchDateISO(nextFutureItem.dateISO, leadDays) || nextFutureItem.dateISO,
      }
    : null;

  // 1. Inside the pre-Sunday switch window (0 <= daysUntil <= leadDays, e.g. Thu/Fri/Sat/Sun)
  const inWindow = dated.find((item) => item.daysUntil >= 0 && item.daysUntil <= leadDays);
  if (inWindow) {
    return {
      session: inWindow.session,
      reason: 'upcoming-window',
      daysUntil: inWindow.daysUntil,
      switchDateISO: getAutoSwitchDateISO(inWindow.dateISO, leadDays),
      nextUpcoming,
    };
  }

  // 2. Otherwise keep the most recent past Sunday (Mon/Tue/Wed)
  const past = dated.filter((item) => item.daysUntil < 0);
  if (past.length > 0) {
    const latestPast = past[past.length - 1];
    return {
      session: latestPast.session,
      reason: 'recent-past',
      daysUntil: latestPast.daysUntil,
      switchDateISO: getAutoSwitchDateISO(latestPast.dateISO, leadDays),
      nextUpcoming,
    };
  }

  // 3. Fallback: earliest future scheduled Sunday
  const earliestFuture = dated[0];
  return {
    session: earliestFuture.session,
    reason: 'next-future',
    daysUntil: earliestFuture.daysUntil,
    switchDateISO: getAutoSwitchDateISO(earliestFuture.dateISO, leadDays),
    nextUpcoming: {
      session: earliestFuture.session,
      daysUntil: earliestFuture.daysUntil,
      switchDateISO:
        getAutoSwitchDateISO(earliestFuture.dateISO, leadDays) || earliestFuture.dateISO,
    },
  };
}

export function getSessionScheduleStatus(
  session: ServiceSession,
  autoActiveId: string | null,
  now = new Date(),
  leadDays = AUTO_SWITCH_LEAD_DAYS
): {label: string; tone: 'active' | 'upcoming' | 'past' | 'unset'} {
  const date = parseLocalDateISO(session.serviceDate);
  if (!date) {
    return {label: '未设日期', tone: 'unset'};
  }
  const iso = formatLocalDateISO(date);
  const daysUntil = daysBetweenLocal(now, date);

  if (autoActiveId && session.id === autoActiveId) {
    if (daysUntil === 0) return {label: '今日主日 · 自动展示', tone: 'active'};
    if (daysUntil > 0 && daysUntil <= leadDays) {
      return {label: `距聚会 ${daysUntil} 天 · 自动展示中`, tone: 'active'};
    }
    return {label: '当前自动展示', tone: 'active'};
  }

  if (daysUntil < 0) {
    return {label: `已过 ${Math.abs(daysUntil)} 天`, tone: 'past'};
  }
  if (daysUntil === 0) {
    return {label: '今日主日', tone: 'active'};
  }
  if (daysUntil <= leadDays) {
    return {label: `距聚会 ${daysUntil} 天`, tone: 'upcoming'};
  }
  const switchISO = getAutoSwitchDateISO(iso, leadDays);
  return {
    label: switchISO ? `${formatShortMonthDay(switchISO)}自动切换` : `距聚会 ${daysUntil} 天`,
    tone: 'upcoming',
  };
}

export interface WeeklyCycleInfo {
  cycleKey: string;
  sessionName: string;
  serviceDate: string;
  windowStart: string;
  windowEnd: string;
}

function addDaysToISO(iso: string, delta: number): string {
  const d = parseLocalDateISO(iso);
  if (!d) return '';
  d.setDate(d.getDate() + delta);
  return formatLocalDateISO(d);
}

/**
 * Computes the active weekly visitor counting cycle matching server.ts logic:
 * starts `leadDays` before the active Sunday and ends the day before the next Sunday starts.
 */
export function resolveWeeklyCycleInfo(
  sessions: ServiceSession[],
  activeSessionId: string,
  autoSwitchByDate: boolean,
  today = new Date(),
  leadDays = AUTO_SWITCH_LEAD_DAYS
): WeeklyCycleInfo | null {
  if (!Array.isArray(sessions) || sessions.length === 0) return null;

  if (autoSwitchByDate) {
    const res = resolveAutoSession(sessions, today, leadDays);
    if (res.session && res.session.serviceDate && parseLocalDateISO(res.session.serviceDate)) {
      const sd = res.session.serviceDate;
      const windowStart = addDaysToISO(sd, -leadDays);
      const windowEnd = res.nextUpcoming?.switchDateISO
        ? addDaysToISO(res.nextUpcoming.switchDateISO, -1)
        : addDaysToISO(sd, 6 - leadDays);
      return {
        cycleKey: sd,
        sessionName: res.session.name,
        serviceDate: sd,
        windowStart,
        windowEnd,
      };
    }
  }

  const fallback = sessions.find((s) => s.id === activeSessionId) || sessions[0];
  const rawKey = fallback.serviceDate || fallback.id;
  const cycleKey = /^[a-zA-Z0-9_-]{1,64}$/.test(rawKey) ? rawKey : 'current';
  const validDate = fallback.serviceDate && parseLocalDateISO(fallback.serviceDate) ? fallback.serviceDate : '';
  return {
    cycleKey,
    sessionName: fallback.name,
    serviceDate: validDate,
    windowStart: validDate ? addDaysToISO(validDate, -leadDays) : '',
    windowEnd: validDate ? addDaysToISO(validDate, 6 - leadDays) : '',
  };
}

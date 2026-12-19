import {DEFAULT_APP_STATE, DEFAULT_SETTINGS, SANCTUARY_BACKDROP_URL} from '../data/defaults';
import {AppState, ServiceSession} from '../types/roster';

export const STORAGE_KEY = 'sunday_ministry_display_v4';
export const SYNC_CHANNEL_NAME = 'sunday_ministry_display_sync_v1';

export function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function loadAppState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_APP_STATE;
    const parsed = JSON.parse(raw) as Partial<AppState>;
    if (!parsed || !Array.isArray(parsed.sessions) || parsed.sessions.length === 0) {
      return DEFAULT_APP_STATE;
    }
    const rawBackdrop = parsed.settings?.backdropImageUrl || SANCTUARY_BACKDROP_URL;
    const normalizedBackdrop = rawBackdrop.startsWith('/src/assets/')
      ? `.${rawBackdrop}`
      : rawBackdrop;
    const mergedSettings = {
      ...DEFAULT_SETTINGS,
      ...(parsed.settings || {}),
      backdropImageUrl: normalizedBackdrop,
    };
    const activeExists = parsed.sessions.some((s) => s.id === parsed.activeSessionId);
    return {
      profile: {
        ...DEFAULT_APP_STATE.profile,
        ...(parsed.profile || {}),
        announcements: Array.isArray(parsed.profile?.announcements)
          ? parsed.profile.announcements
          : DEFAULT_APP_STATE.profile.announcements,
      },
      sessions: parsed.sessions,
      activeSessionId: activeExists ? (parsed.activeSessionId as string) : parsed.sessions[0].id,
      settings: mergedSettings,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return DEFAULT_APP_STATE;
  }
}

export function saveAppState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function exportStateAsJson(state: AppState): void {
  const blob = new Blob([JSON.stringify(state, null, 2)], {type: 'application/json;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const dateStr = new Date().toISOString().slice(0, 10);
  link.download = `主日服事表-${dateStr}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export function exportSessionAsCsv(session: ServiceSession): void {
  const header = ['序号', '岗位名称', '服事人员'];
  const escape = (val: string) => `"${(val || '').replace(/"/g, '""')}"`;
  const rows: string[] = [header.map(escape).join(',')];

  let idx = 1;
  for (const group of session.groups) {
    for (const role of group.roles) {
      const staff = [role.leader.trim(), ...role.members.map((m) => m.trim()).filter(Boolean)]
        .filter(Boolean)
        .join('、');
      rows.push(
        [String(idx).padStart(2, '0'), role.title, staff]
          .map(escape)
          .join(',')
      );
      idx += 1;
    }
  }

  const csvContent = '\uFEFF' + rows.join('\n');
  const blob = new Blob([csvContent], {type: 'text/csv;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${session.name}-服事名单.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function parseStatusLabel(raw: string): 'confirmed' | 'pending' | 'needed' {
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === '待确认' || cleaned === 'pending') return 'pending';
  if (cleaned === '待安排' || cleaned === '缺人' || cleaned === '空缺' || cleaned === 'needed') {
    return 'needed';
  }
  return 'confirmed';
}

export function countSessionStats(session: ServiceSession): {
  groupCount: number;
  roleCount: number;
  servingPeopleCount: number;
  pendingCount: number;
  neededCount: number;
} {
  const people = new Set<string>();
  let roleCount = 0;
  let pendingCount = 0;
  let neededCount = 0;

  for (const g of session.groups) {
    for (const r of g.roles) {
      roleCount += 1;
      if (r.leader.trim()) people.add(r.leader.trim());
      for (const m of r.members) {
        if (m.trim()) people.add(m.trim());
      }
      if (r.status === 'pending') pendingCount += 1;
      if (r.status === 'needed' || (!r.leader.trim() && r.members.length === 0)) neededCount += 1;
    }
  }

  return {
    groupCount: session.groups.length,
    roleCount,
    servingPeopleCount: people.size,
    pendingCount,
    neededCount,
  };
}

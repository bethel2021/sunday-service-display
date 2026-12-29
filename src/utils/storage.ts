import {DEFAULT_APP_STATE, DEFAULT_SETTINGS, SANCTUARY_BACKDROP_URL} from '../data/defaults';
import {AppState, ServiceSession} from '../types/roster';

export const STORAGE_KEY = 'sunday_ministry_display_v7';
export const SYNC_CHANNEL_NAME = 'sunday_ministry_display_sync_v1';

export function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const SUNDAY_SCHOOL_TITLES = new Set([
  '小小班',
  '小班',
  '中班',
  '大班',
  '初中班',
  '高中班',
  '以斯拉团契',
  '雅歌团契',
]);

export function normalizeSessionGroups(session: ServiceSession): ServiceSession {
  if (!Array.isArray(session.groups) || session.groups.length === 0) {
    return session;
  }

  // Case 1: Legacy single unified list -> split into 主日事工岗位 & 主日学与团契
  if (session.groups.length === 1) {
    const only = session.groups[0];
    const mainRoles = only.roles.filter((r) => !SUNDAY_SCHOOL_TITLES.has(r.title.trim()));
    const schoolRoles = only.roles.filter((r) => SUNDAY_SCHOOL_TITLES.has(r.title.trim()));
    if (mainRoles.length > 0 && schoolRoles.length > 0) {
      return {
        ...session,
        groups: [
          {
            id: only.id || 'g-main',
            name: '主日事工岗位',
            subtitle: '请按顺序核对各岗位同工安排并提前到岗',
            roles: mainRoles,
          },
          {
            id: 'g-sunday-school',
            name: '主日学与团契',
            subtitle: '各班级及团契服事同工安排',
            roles: schoolRoles,
          },
        ],
      };
    }
    return session;
  }

  // Case 2: Previous 2-group cloud layout where 小小班 remained in 主日事工岗位
  const mainIdx = session.groups.findIndex((g) => g.id === 'g-main' || g.name === '主日事工岗位');
  const schoolIdx = session.groups.findIndex(
    (g) => g.id === 'g-sunday-school' || g.name === '主日学与团契'
  );
  if (mainIdx !== -1 && schoolIdx !== -1 && mainIdx !== schoolIdx) {
    const mainGroup = session.groups[mainIdx];
    const xiaoXiaoBan = mainGroup.roles.filter((r) => r.title.trim() === '小小班');
    if (xiaoXiaoBan.length > 0) {
      const nextGroups = session.groups.map((g, idx) => {
        if (idx === mainIdx) {
          return {...g, roles: g.roles.filter((r) => r.title.trim() !== '小小班')};
        }
        if (idx === schoolIdx) {
          const existingIds = new Set(g.roles.map((r) => r.id));
          const toPrepend = xiaoXiaoBan.filter((r) => !existingIds.has(r.id));
          return {...g, roles: [...toPrepend, ...g.roles]};
        }
        return g;
      });
      return {...session, groups: nextGroups};
    }
  }

  return session;
}

export function loadInitialAppState(): {state: AppState; hasCache: boolean} {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {state: DEFAULT_APP_STATE, hasCache: false};
    const parsed = JSON.parse(raw) as Partial<AppState>;
    if (!parsed || !Array.isArray(parsed.sessions) || parsed.sessions.length === 0) {
      return {state: DEFAULT_APP_STATE, hasCache: false};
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
    const normalizedSessions = parsed.sessions.map(normalizeSessionGroups);
    const activeExists = normalizedSessions.some((s) => s.id === parsed.activeSessionId);
    return {
      hasCache: true,
      state: {
        profile: {
          ...DEFAULT_APP_STATE.profile,
          ...(parsed.profile || {}),
          announcements: Array.isArray(parsed.profile?.announcements)
            ? parsed.profile.announcements
            : DEFAULT_APP_STATE.profile.announcements,
        },
        sessions: normalizedSessions,
        activeSessionId: activeExists
          ? (parsed.activeSessionId as string)
          : normalizedSessions[0].id,
        settings: mergedSettings,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      },
    };
  } catch {
    return {state: DEFAULT_APP_STATE, hasCache: false};
  }
}

export function loadAppState(): AppState {
  return loadInitialAppState().state;
}

export function saveAppState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

const BACKDROP_CACHE_KEY_PREFIX = 'sunday_ministry_backdrop_v1_';

export function loadCachedBackdrop(
  roomId: string
): {version: string; dataUrl: string} | null {
  try {
    const raw = localStorage.getItem(`${BACKDROP_CACHE_KEY_PREFIX}${roomId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {version?: unknown; dataUrl?: unknown};
    if (
      typeof parsed.version === 'string' &&
      typeof parsed.dataUrl === 'string' &&
      parsed.dataUrl.startsWith('data:image/')
    ) {
      return {version: parsed.version, dataUrl: parsed.dataUrl};
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCachedBackdrop(
  roomId: string,
  version: string,
  dataUrl: string
): void {
  try {
    localStorage.setItem(
      `${BACKDROP_CACHE_KEY_PREFIX}${roomId}`,
      JSON.stringify({version, dataUrl})
    );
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

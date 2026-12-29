import {DEFAULT_APP_STATE, DEFAULT_SETTINGS, SANCTUARY_BACKDROP_URL} from '../data/defaults';
import {AppState, DisplaySettings, MinistryGroup, MinistryRole, ServiceSession} from '../types/roster';
import {CLOUD_BACKDROP_REGEX, MAX_BACKDROP_DATA_URL_LENGTH, parseImageDataUrlMime} from './image';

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

export function isSafeBackdropUrl(url: unknown): url is string {
  if (typeof url !== 'string' || !url.trim()) return false;
  const trimmed = url.trim();
  if (CLOUD_BACKDROP_REGEX.test(trimmed)) return true;
  if (/^(\.?\/|https?:\/\/)/.test(trimmed)) return trimmed.length <= 512;
  if (trimmed.length <= MAX_BACKDROP_DATA_URL_LENGTH && parseImageDataUrlMime(trimmed)) return true;
  return false;
}

const VALID_THEME_IDS = new Set(['sanctuary-navy', 'parchment', 'gallery-white', 'quiet-forest']);
const VALID_LAYOUT_MODES = new Set(['grid', 'list', 'spotlight']);
const VALID_SCROLL_MODES = new Set(['continuous', 'paged', 'manual']);
const VALID_FONT_STYLES = new Set(['serif', 'sans']);
const VALID_DENSITIES = new Set(['compact', 'comfortable', 'spacious']);
const VALID_CORNERS = new Set(['sharp', 'soft', 'rounded']);
const VALID_SURFACES = new Set(['bordered', 'elevated', 'minimal']);
const VALID_STATUSES = new Set(['confirmed', 'pending', 'needed']);

function safeStr(val: unknown, fallback = '', maxLen = 200): string {
  return typeof val === 'string' ? val.slice(0, maxLen) : fallback;
}

function safeNum(val: unknown, min: number, max: number, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val)
    ? Math.min(max, Math.max(min, val))
    : fallback;
}

function sanitizeRole(raw: unknown): MinistryRole | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = safeStr(r.title, '', 80);
  if (!title.trim()) return null;
  const status = typeof r.status === 'string' && VALID_STATUSES.has(r.status)
    ? (r.status as MinistryRole['status'])
    : 'confirmed';
  return {
    id: safeStr(r.id, '', 64) || createId('r'),
    title,
    leader: safeStr(r.leader, '', 200),
    members: Array.isArray(r.members)
      ? r.members.filter((m): m is string => typeof m === 'string').map((m) => m.slice(0, 80)).slice(0, 30)
      : [],
    note: safeStr(r.note, '', 160),
    status,
  };
}

function sanitizeGroup(raw: unknown): MinistryGroup | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as Record<string, unknown>;
  const roles = Array.isArray(g.roles)
    ? g.roles.slice(0, 60).map(sanitizeRole).filter((r): r is MinistryRole => r !== null)
    : [];
  return {
    id: safeStr(g.id, '', 64) || createId('g'),
    name: safeStr(g.name, '事工组', 80),
    subtitle: safeStr(g.subtitle, '', 160),
    roles,
  };
}

function sanitizeSession(raw: unknown): ServiceSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  const groups = Array.isArray(s.groups)
    ? s.groups.slice(0, 20).map(sanitizeGroup).filter((g): g is MinistryGroup => g !== null)
    : [];
  if (groups.length === 0) return null;
  const rawDate = safeStr(s.serviceDate, '', 16).trim();
  const base: ServiceSession = {
    id: safeStr(s.id, '', 64) || createId('session'),
    name: safeStr(s.name, '主日崇拜', 80),
    timeRange: safeStr(s.timeRange, '', 80),
    location: safeStr(s.location, '', 80),
    dateLabel: safeStr(s.dateLabel, '', 80),
    serviceDate: /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined,
    sermonTitle: safeStr(s.sermonTitle, '', 120),
    speaker: safeStr(s.speaker, '', 80),
    groups,
  };
  return normalizeSessionGroups(base);
}

/** Validates and normalizes untrusted AppState payloads (localStorage cache or JSON backup import). */
export function sanitizeImportedAppState(raw: unknown): AppState | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<AppState> & Record<string, unknown>;
  if (!Array.isArray(parsed.sessions) || parsed.sessions.length === 0) return null;

  const normalizedSessions = parsed.sessions
    .slice(0, 12)
    .map(sanitizeSession)
    .filter((s): s is ServiceSession => s !== null);
  if (normalizedSessions.length === 0) return null;

  const rawSettings = (parsed.settings && typeof parsed.settings === 'object'
    ? parsed.settings
    : {}) as Record<string, unknown>;
  const rawBackdrop = rawSettings.backdropImageUrl;
  const normalizedBackdrop = isSafeBackdropUrl(rawBackdrop)
    ? rawBackdrop.startsWith('/src/assets/')
      ? `.${rawBackdrop}`
      : rawBackdrop
    : SANCTUARY_BACKDROP_URL;

  const mergedSettings: DisplaySettings = {
    ...DEFAULT_SETTINGS,
    themeId:
      typeof rawSettings.themeId === 'string' && VALID_THEME_IDS.has(rawSettings.themeId)
        ? (rawSettings.themeId as DisplaySettings['themeId'])
        : DEFAULT_SETTINGS.themeId,
    customAccent:
      typeof rawSettings.customAccent === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(rawSettings.customAccent.trim())
        ? rawSettings.customAccent.trim()
        : null,
    useBackdropImage:
      typeof rawSettings.useBackdropImage === 'boolean'
        ? rawSettings.useBackdropImage
        : DEFAULT_SETTINGS.useBackdropImage,
    backdropImageUrl: normalizedBackdrop,
    backdropOpacity: safeNum(rawSettings.backdropOpacity, 0, 0.6, DEFAULT_SETTINGS.backdropOpacity),
    layoutMode:
      typeof rawSettings.layoutMode === 'string' && VALID_LAYOUT_MODES.has(rawSettings.layoutMode)
        ? (rawSettings.layoutMode as DisplaySettings['layoutMode'])
        : DEFAULT_SETTINGS.layoutMode,
    gridColumns: safeNum(rawSettings.gridColumns, 2, 4, DEFAULT_SETTINGS.gridColumns) as 2 | 3 | 4,
    spotlightPerPage: safeNum(rawSettings.spotlightPerPage, 1, 3, DEFAULT_SETTINGS.spotlightPerPage) as 1 | 2 | 3,
    fontStyle:
      typeof rawSettings.fontStyle === 'string' && VALID_FONT_STYLES.has(rawSettings.fontStyle)
        ? (rawSettings.fontStyle as DisplaySettings['fontStyle'])
        : DEFAULT_SETTINGS.fontStyle,
    fontScale: safeNum(rawSettings.fontScale, 0.5, 2.0, DEFAULT_SETTINGS.fontScale),
    density:
      typeof rawSettings.density === 'string' && VALID_DENSITIES.has(rawSettings.density)
        ? (rawSettings.density as DisplaySettings['density'])
        : DEFAULT_SETTINGS.density,
    cardCorner:
      typeof rawSettings.cardCorner === 'string' && VALID_CORNERS.has(rawSettings.cardCorner)
        ? (rawSettings.cardCorner as DisplaySettings['cardCorner'])
        : DEFAULT_SETTINGS.cardCorner,
    cardSurfaceStyle:
      typeof rawSettings.cardSurfaceStyle === 'string' && VALID_SURFACES.has(rawSettings.cardSurfaceStyle)
        ? (rawSettings.cardSurfaceStyle as DisplaySettings['cardSurfaceStyle'])
        : DEFAULT_SETTINGS.cardSurfaceStyle,
    showScripture: typeof rawSettings.showScripture === 'boolean' ? rawSettings.showScripture : DEFAULT_SETTINGS.showScripture,
    showClock: typeof rawSettings.showClock === 'boolean' ? rawSettings.showClock : DEFAULT_SETTINGS.showClock,
    showSermonInfo: typeof rawSettings.showSermonInfo === 'boolean' ? rawSettings.showSermonInfo : DEFAULT_SETTINGS.showSermonInfo,
    showGroupSubtitle: typeof rawSettings.showGroupSubtitle === 'boolean' ? rawSettings.showGroupSubtitle : DEFAULT_SETTINGS.showGroupSubtitle,
    showRoleNotes: typeof rawSettings.showRoleNotes === 'boolean' ? rawSettings.showRoleNotes : DEFAULT_SETTINGS.showRoleNotes,
    showRoleStatus: typeof rawSettings.showRoleStatus === 'boolean' ? rawSettings.showRoleStatus : DEFAULT_SETTINGS.showRoleStatus,
    highlightUnfilled: typeof rawSettings.highlightUnfilled === 'boolean' ? rawSettings.highlightUnfilled : DEFAULT_SETTINGS.highlightUnfilled,
    showScrollFade: typeof rawSettings.showScrollFade === 'boolean' ? rawSettings.showScrollFade : DEFAULT_SETTINGS.showScrollFade,
    showTicker: typeof rawSettings.showTicker === 'boolean' ? rawSettings.showTicker : DEFAULT_SETTINGS.showTicker,
    tickerSpeed: safeNum(rawSettings.tickerSpeed, 10, 180, DEFAULT_SETTINGS.tickerSpeed),
    scrollMode:
      typeof rawSettings.scrollMode === 'string' && VALID_SCROLL_MODES.has(rawSettings.scrollMode)
        ? (rawSettings.scrollMode as DisplaySettings['scrollMode'])
        : DEFAULT_SETTINGS.scrollMode,
    scrollSpeed: safeNum(rawSettings.scrollSpeed, 4, 200, DEFAULT_SETTINGS.scrollSpeed),
    pauseOnHover: typeof rawSettings.pauseOnHover === 'boolean' ? rawSettings.pauseOnHover : DEFAULT_SETTINGS.pauseOnHover,
    pagedIntervalSec: safeNum(rawSettings.pagedIntervalSec, 2, 120, DEFAULT_SETTINGS.pagedIntervalSec),
    isAutoScrollPaused: typeof rawSettings.isAutoScrollPaused === 'boolean' ? rawSettings.isAutoScrollPaused : DEFAULT_SETTINGS.isAutoScrollPaused,
    autoHideControls: typeof rawSettings.autoHideControls === 'boolean' ? rawSettings.autoHideControls : DEFAULT_SETTINGS.autoHideControls,
    showHeaderDivider: typeof rawSettings.showHeaderDivider === 'boolean' ? rawSettings.showHeaderDivider : DEFAULT_SETTINGS.showHeaderDivider,
    autoSwitchByDate: typeof rawSettings.autoSwitchByDate === 'boolean' ? rawSettings.autoSwitchByDate : true,
  };

  const rawProfile = (parsed.profile && typeof parsed.profile === 'object'
    ? parsed.profile
    : {}) as Record<string, unknown>;

  const activeExists = normalizedSessions.some((s) => s.id === parsed.activeSessionId);

  return {
    profile: {
      name: safeStr(rawProfile.name, DEFAULT_APP_STATE.profile.name, 120),
      eventTitle: safeStr(rawProfile.eventTitle, DEFAULT_APP_STATE.profile.eventTitle, 160),
      scripture: safeStr(rawProfile.scripture, DEFAULT_APP_STATE.profile.scripture, 400),
      scriptureRef: safeStr(rawProfile.scriptureRef, DEFAULT_APP_STATE.profile.scriptureRef, 80),
      announcements: Array.isArray(rawProfile.announcements)
        ? rawProfile.announcements
            .filter((a): a is string => typeof a === 'string')
            .map((a) => a.trim().slice(0, 400))
            .filter(Boolean)
            .slice(0, 20)
        : DEFAULT_APP_STATE.profile.announcements,
    },
    sessions: normalizedSessions,
    activeSessionId: activeExists
      ? (parsed.activeSessionId as string)
      : normalizedSessions[0].id,
    settings: mergedSettings,
    updatedAt: typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt) ? parsed.updatedAt : Date.now(),
  };
}

export function loadInitialAppState(): {state: AppState; hasCache: boolean} {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {state: DEFAULT_APP_STATE, hasCache: false};
    const sanitized = sanitizeImportedAppState(JSON.parse(raw));
    if (!sanitized) return {state: DEFAULT_APP_STATE, hasCache: false};
    return {hasCache: true, state: sanitized};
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
      parsed.dataUrl.length <= MAX_BACKDROP_DATA_URL_LENGTH &&
      parseImageDataUrlMime(parsed.dataUrl)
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
  // Prefix leading spreadsheet formula characters to prevent CSV formula injection
  const escape = (val: string) => {
    const raw = val || '';
    const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };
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

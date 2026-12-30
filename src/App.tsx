/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {User} from 'firebase/auth';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  Users,
  VolumeX,
  X,
} from 'lucide-react';
import {BroadcastListHeader, BroadcastListView} from './components/BroadcastListView';
import {DisplayHeader} from './components/DisplayHeader';
import {MinistryGroupCard} from './components/MinistryGroupCard';
import {VisitorWelcomeModal, type VisitorTrackResult} from './components/VisitorWelcomeModal';

const RosterEditorDrawer = lazy(() =>
  import('./components/RosterEditorDrawer').then((m) => ({default: m.RosterEditorDrawer}))
);
const SettingsDrawer = lazy(() =>
  import('./components/SettingsDrawer').then((m) => ({default: m.SettingsDrawer}))
);
import {THEMES} from './data/defaults';
import {
  buildGroupsFromParsedRoles,
  buildSessionFromParsedColumn,
  type ParsedRosterColumn,
} from './data/presets';
import {
  checkUserIsAdmin,
  fetchCloudBackdrop,
  getActiveRoomId,
  isOwnerAdmin,
  saveCloudRoster,
  signInWithGoogle,
  signOutUser,
  subscribeAuth,
  subscribeCloudRoster,
  testConnection,
  trackWeeklyVisitViaFirestore,
} from './firebase';
import {
  AppState,
  ChurchProfile,
  DisplaySettings,
  ServiceSession,
} from './types/roster';
import {extractCloudBackdropVersion} from './utils/image';
import {
  createId,
  isSafeBackdropUrl,
  loadAppState,
  loadCachedBackdrop,
  loadInitialAppState,
  sanitizeImportedAppState,
  saveAppState,
  saveCachedBackdrop,
  STORAGE_KEY,
  SYNC_CHANNEL_NAME,
} from './utils/storage';
import {
  AUTO_SWITCH_LEAD_DAYS,
  formatChineseDateLabel,
  formatLocalDateISO,
  formatShortMonthDay,
  formatShortSessionName,
  getSundaysOfMonth,
  isAllowedGenerationMonth,
  parseLocalDateISO,
  resolveAutoSession,
  resolveWeeklyCycleInfo,
  sortSessionsChronologically,
} from './utils/schedule';

const MAX_SCHEDULED_SESSIONS = 12;
const UNSYNCED_FLAG_KEY = 'sunday_ministry_unsynced_v1';

function loadUnsyncedFlag(): boolean {
  try {
    return localStorage.getItem(UNSYNCED_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

function saveUnsyncedFlag(value: boolean): void {
  try {
    if (value) {
      localStorage.setItem(UNSYNCED_FLAG_KEY, '1');
    } else {
      localStorage.removeItem(UNSYNCED_FLAG_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export default function App() {
  const initialRef = useRef<{state: AppState; hasCache: boolean} | null>(null);
  if (!initialRef.current) {
    initialRef.current = loadInitialAppState();
  }
  const [state, setState] = useState<AppState>(() => initialRef.current!.state);
  const [awaitingCloudData, setAwaitingCloudData] = useState<boolean>(
    () => !initialRef.current!.hasCache
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [settingsMounted, setSettingsMounted] = useState(false);
  const [editorMounted, setEditorMounted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isHoveringMain, setIsHoveringMain] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [spotlightPage, setSpotlightPage] = useState(0);
  const [pagedProgress, setPagedProgress] = useState(0);
  const [canAutoScroll, setCanAutoScroll] = useState(false);
  const [isPureScreenMode] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('mode') === 'screen';
    } catch {
      return false;
    }
  });
  const [isPortraitPhone, setIsPortraitPhone] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth <= 639 && window.innerHeight > window.innerWidth;
  });
  const [portraitGroupIdx, setPortraitGroupIdx] = useState(0);
  const [visitorInfo, setVisitorInfo] = useState<VisitorTrackResult | null>(null);
  const [visitorModalOpen, setVisitorModalOpen] = useState(false);
  const visitorTrackedRef = useRef(false);
  const [portraitExitDir, setPortraitExitDir] = useState<'next' | 'prev' | null>(null);
  const [portraitEnterDir, setPortraitEnterDir] = useState<'next' | 'prev'>('next');
  const portraitProgressBarRef = useRef<HTMLSpanElement | null>(null);
  const portraitSwitchTimerRef = useRef<number | null>(null);
  const isPortraitSwitchingRef = useRef(false);
  const [isIOS] = useState<boolean>(() => {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    const isClassicIOS = /iPhone|iPad|iPod/i.test(ua);
    const isIPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
    return isClassicIOS || isIPadOS;
  });

  const [roomId] = useState<string>(() => getActiveRoomId());
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'connecting' | 'synced' | 'saving' | 'offline' | 'error'>('connecting');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [hasUnsyncedChanges, setHasUnsyncedChanges] = useState<boolean>(() => loadUnsyncedFlag());

  const channelRef = useRef<BroadcastChannel | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const firstTrackRef = useRef<HTMLDivElement>(null);
  const scrollPosRef = useRef<number>(0);
  const idleTimerRef = useRef<number | null>(null);
  const isUserInteractingRef = useRef(false);
  const interactionTimeoutRef = useRef<number | null>(null);
  const latestStateRef = useRef<AppState>(state);
  const latestCloudStateRef = useRef<AppState | null>(null);
  const authUserRef = useRef<User | null>(null);
  const isAdminRef = useRef<boolean>(false);
  const hasUnsyncedRef = useRef<boolean>(hasUnsyncedChanges);
  const connectionCheckedRef = useRef<boolean>(false);

  latestStateRef.current = state;
  authUserRef.current = authUser;
  isAdminRef.current = isAdmin;
  hasUnsyncedRef.current = hasUnsyncedChanges;

  const [nowDateKey, setNowDateKey] = useState<string>(() => formatLocalDateISO(new Date()));
  const [editorSessionId, setEditorSessionId] = useState<string>(state.activeSessionId);

  const {settings, profile, sessions, activeSessionId} = state;
  const theme = THEMES[settings.themeId] || THEMES['sanctuary-navy'];
  const accent = settings.customAccent || theme.defaultAccent;

  const [resolvedBackdropUrl, setResolvedBackdropUrl] = useState<string>(() => {
    const raw = state.settings.backdropImageUrl;
    const version = extractCloudBackdropVersion(raw);
    if (!version) return isSafeBackdropUrl(raw) ? raw : '';
    const cached = loadCachedBackdrop(roomId);
    return cached?.version === version && isSafeBackdropUrl(cached.dataUrl)
      ? cached.dataUrl
      : '';
  });

  useEffect(() => {
    const raw = settings.backdropImageUrl;
    const version = extractCloudBackdropVersion(raw);
    if (!version) {
      setResolvedBackdropUrl(isSafeBackdropUrl(raw) ? raw : '');
      return;
    }
    const cached = loadCachedBackdrop(roomId);
    if (cached?.version === version && isSafeBackdropUrl(cached.dataUrl)) {
      setResolvedBackdropUrl(cached.dataUrl);
      return;
    }
    let cancelled = false;
    fetchCloudBackdrop(roomId).then((dataUrl) => {
      if (cancelled || !dataUrl || !isSafeBackdropUrl(dataUrl)) return;
      saveCachedBackdrop(roomId, version, dataUrl);
      setResolvedBackdropUrl(dataUrl);
    });
    return () => {
      cancelled = true;
    };
  }, [roomId, settings.backdropImageUrl]);

  // Lightweight date rollover watcher (checks once per minute and on tab wake, re-renders only when day changes)
  useEffect(() => {
    const checkDate = () => {
      const nextKey = formatLocalDateISO(new Date());
      setNowDateKey((prev) => (prev === nextKey ? prev : nextKey));
    };
    const timer = window.setInterval(checkDate, 60000);
    window.addEventListener('focus', checkDate);
    document.addEventListener('visibilitychange', checkDate);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', checkDate);
      document.removeEventListener('visibilitychange', checkDate);
    };
  }, []);

  const [needsVisitorFallback, setNeedsVisitorFallback] = useState(false);

  // Track unique weekly homepage visitor:
  // 1) Prefer server-side `/api/visit` (true HMAC-hashed IP deduplication) with a 4s timeout.
  // 2) If `/api/visit` is unavailable, slow, or returns non-JSON (static hosting / older shared build),
  //    fall back automatically to direct Firestore batch persistence once cloud data is ready.
  const applyVisitorTrackResult = useCallback(
    (data: {
      visitorNumber: number;
      totalCount: number;
      isNewVisitor: boolean;
      cycleKey?: string;
      sessionName?: string;
      serviceDate?: string;
      windowStart?: string;
      windowEnd?: string;
    }) => {
      if (visitorTrackedRef.current) return;
      visitorTrackedRef.current = true;
      setNeedsVisitorFallback(false);
      setVisitorInfo({
        visitorNumber: data.visitorNumber,
        totalCount: Number(data.totalCount) || data.visitorNumber,
        isNewVisitor: Boolean(data.isNewVisitor),
        cycleKey: typeof data.cycleKey === 'string' ? data.cycleKey : '',
        sessionName: typeof data.sessionName === 'string' ? data.sessionName : '',
        serviceDate: typeof data.serviceDate === 'string' ? data.serviceDate : '',
        windowStart: typeof data.windowStart === 'string' ? data.windowStart : '',
        windowEnd: typeof data.windowEnd === 'string' ? data.windowEnd : '',
      });
      setVisitorModalOpen(true);
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | null = null;
    let activeAbort: AbortController | null = null;

    const runTrack = async (attempt: number) => {
      if (cancelled || visitorTrackedRef.current) return;
      let shouldFallbackImmediately = false;
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      activeAbort = controller;
      const timeoutId = controller ? window.setTimeout(() => controller.abort(), 4000) : null;
      try {
        const res = await fetch('/api/visit', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          cache: 'no-store',
          body: JSON.stringify({roomId, todayISO: nowDateKey}),
          signal: controller?.signal,
        });
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
          shouldFallbackImmediately = true;
        } else if (res.ok) {
          const data = await res.json().catch(() => null);
          if (cancelled) return;
          if (
            data &&
            data.tracked &&
            typeof data.visitorNumber === 'number' &&
            data.visitorNumber >= 1
          ) {
            applyVisitorTrackResult(data);
            return;
          }
        }
      } catch (err) {
        if (controller?.signal.aborted) {
          shouldFallbackImmediately = true;
        }
        if (shouldFallbackImmediately || attempt >= 1) {
          console.warn(
            'Visitor /api/visit unavailable, falling back to Firestore:',
            err instanceof Error ? err.message : String(err)
          );
        }
      } finally {
        if (timeoutId !== null) window.clearTimeout(timeoutId);
        if (activeAbort === controller) activeAbort = null;
      }
      if (cancelled || visitorTrackedRef.current) return;
      if (shouldFallbackImmediately || attempt >= 1) {
        setNeedsVisitorFallback(true);
        return;
      }
      retryTimer = window.setTimeout(() => {
        void runTrack(attempt + 1);
      }, 400);
    };

    void runTrack(0);

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted && !cancelled) {
        visitorTrackedRef.current = false;
        setNeedsVisitorFallback(false);
        void runTrack(0);
      }
    };
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (activeAbort) activeAbort.abort();
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [roomId, nowDateKey, applyVisitorTrackResult]);

  useEffect(() => {
    if (!needsVisitorFallback || awaitingCloudData || visitorTrackedRef.current) return;
    let cancelled = false;

    const runFallback = async () => {
      try {
        const snap = latestStateRef.current;
        const today = parseLocalDateISO(nowDateKey) || new Date();
        const cycle = resolveWeeklyCycleInfo(
          snap.sessions,
          snap.activeSessionId,
          snap.settings.autoSwitchByDate !== false,
          today,
          AUTO_SWITCH_LEAD_DAYS
        );
        if (!cycle) return;
        const fallbackRes = await trackWeeklyVisitViaFirestore(roomId, cycle);
        if (cancelled || visitorTrackedRef.current) return;
        if (fallbackRes && fallbackRes.visitorNumber >= 1) {
          applyVisitorTrackResult(fallbackRes);
        }
      } catch (err) {
        console.warn(
          'Visitor fallback execution error:',
          err instanceof Error ? err.message : String(err)
        );
      }
    };

    void runFallback();
    return () => {
      cancelled = true;
    };
  }, [needsVisitorFallback, awaitingCloudData, roomId, nowDateKey, applyVisitorTrackResult]);

  const handleCloseVisitorModal = useCallback(() => {
    setVisitorModalOpen(false);
  }, []);

  const autoResolution = useMemo(() => {
    const today = parseLocalDateISO(nowDateKey) || new Date();
    return resolveAutoSession(sessions, today, AUTO_SWITCH_LEAD_DAYS);
  }, [sessions, nowDateKey]);

  const editorSession = useMemo(
    () =>
      sessions.find((s) => s.id === editorSessionId) ||
      sessions.find((s) => s.id === activeSessionId) ||
      sessions[0],
    [sessions, editorSessionId, activeSessionId]
  );

  // Public display automatically shows the resolved Sunday roster when enabled and editor is closed
  const activeSession = useMemo(() => {
    if (settings.autoSwitchByDate !== false && !editorOpen && autoResolution.session) {
      return autoResolution.session;
    }
    if (editorOpen) {
      return editorSession;
    }
    return sessions.find((s) => s.id === activeSessionId) || sessions[0];
  }, [settings.autoSwitchByDate, editorOpen, autoResolution.session, editorSession, sessions, activeSessionId]);

  const autoSwitchSummary = useMemo(() => {
    if (settings.autoSwitchByDate === false) {
      return '已关闭自动切换，大屏固定展示当前选中的场次。';
    }
    if (autoResolution.reason === 'none' || !autoResolution.session) {
      return `尚未设置聚会日期。点击「生成整月主日」或下方填写日期后，将在主日前 ${AUTO_SWITCH_LEAD_DAYS} 天自动切换。`;
    }
    const currentName = autoResolution.session.name;
    const nextHint = autoResolution.nextUpcoming
      ? `下次将于 ${formatShortMonthDay(autoResolution.nextUpcoming.switchDateISO)} 自动切换为「${autoResolution.nextUpcoming.session.name}」。`
      : '后续暂无更多排班，可点击「生成整月主日」提前录入。';

    if (autoResolution.reason === 'upcoming-window') {
      const d = autoResolution.daysUntil ?? 0;
      const winText = d === 0 ? '今日主日' : `距聚会 ${d} 天，已进入切换窗口`;
      return `当前自动展示「${currentName}」（${winText}）。${nextHint}`;
    }
    if (autoResolution.reason === 'recent-past') {
      return `当前保留上一场「${currentName}」。${nextHint}`;
    }
    const switchLabel = autoResolution.switchDateISO
      ? formatShortMonthDay(autoResolution.switchDateISO)
      : '';
    return switchLabel
      ? `当前暂显最近一场「${currentName}」，将于 ${switchLabel} 进入主日前 ${AUTO_SWITCH_LEAD_DAYS} 天切换窗口。`
      : `当前暂显最近一场「${currentName}」。`;
  }, [settings.autoSwitchByDate, autoResolution]);

  // Manual-only cloud push (triggered strictly when admin clicks「立即同步」)
  const handleForceSync = useCallback(async () => {
    const user = authUserRef.current;
    if (!user || !isAdminRef.current) return;
    setSyncStatus('saving');
    setSyncError(null);
    try {
      const currentSnapshot = latestStateRef.current;
      const savedBackdropUrl = await saveCloudRoster(roomId, currentSnapshot, user);
      const syncedState: AppState =
        savedBackdropUrl !== currentSnapshot.settings.backdropImageUrl
          ? {
              ...currentSnapshot,
              settings: {
                ...currentSnapshot.settings,
                backdropImageUrl: savedBackdropUrl,
              },
            }
          : currentSnapshot;
      latestCloudStateRef.current = syncedState;
      if (syncedState !== currentSnapshot) {
        saveAppState(syncedState);
        setState(syncedState);
        try {
          channelRef.current?.postMessage(syncedState);
        } catch {
          // Ignore broadcast errors
        }
      }
      hasUnsyncedRef.current = false;
      setHasUnsyncedChanges(false);
      saveUnsyncedFlag(false);
      setSyncStatus('synced');
      setLastSyncedAt(Date.now());
    } catch (err) {
      setSyncStatus('error');
      const msg = err instanceof Error ? err.message : String(err);
      setSyncError(
        msg.includes('Quota exceeded')
          ? '今日云端写入配额已达上限，将于明日重置'
          : msg.includes('背景图')
            ? msg
            : '云端同步失败，请检查权限或网络'
      );
      throw err;
    }
  }, [roomId]);

  const handleDiscardUnsynced = useCallback(() => {
    const cloud = latestCloudStateRef.current;
    hasUnsyncedRef.current = false;
    setHasUnsyncedChanges(false);
    saveUnsyncedFlag(false);
    setSyncError(null);
    if (cloud) {
      saveAppState(cloud);
      setState(cloud);
      try {
        channelRef.current?.postMessage(cloud);
      } catch {
        // Ignore broadcast errors
      }
    }
    setSyncStatus('synced');
  }, []);

  const handleSignIn = useCallback(async () => {
    const user = await signInWithGoogle();
    setAuthUser(user);
    const admin = await checkUserIsAdmin(user);
    setIsAdmin(admin);
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutUser();
    setAuthUser(null);
    setIsAdmin(false);
  }, []);

  // Apply state updates locally (localStorage + same-browser tabs); never auto-writes to Firestore
  const commitState = useCallback(
    (updater: (prev: AppState) => AppState, skipCloud = false) => {
      setState((prev) => {
        const next = {
          ...updater(prev),
          updatedAt: Date.now(),
        };
        saveAppState(next);
        try {
          channelRef.current?.postMessage(next);
        } catch {
          // Ignore broadcast errors
        }
        return next;
      });
      if (!skipCloud && authUserRef.current && isAdminRef.current) {
        hasUnsyncedRef.current = true;
        setHasUnsyncedChanges(true);
        saveUnsyncedFlag(true);
      }
    },
    []
  );

  const updateSettings = useCallback(
    (partial: Partial<DisplaySettings>) => {
      commitState((prev) => ({
        ...prev,
        settings: {...prev.settings, ...partial},
      }));
    },
    [commitState]
  );

  const updateProfile = useCallback(
    (partial: Partial<ChurchProfile>) => {
      if (!authUserRef.current || !isAdminRef.current) return;
      commitState((prev) => ({
        ...prev,
        profile: {...prev.profile, ...partial},
      }));
    },
    [commitState]
  );

  // Local-only session selection inside the editor drawer (zero Firestore writes)
  const selectEditorSession = useCallback((id: string) => {
    setEditorSessionId(id);
    setSpotlightPage(0);
    setPagedProgress(0);
    scrollPosRef.current = 0;
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, []);

  const selectSession = useCallback(
    (id: string) => {
      const skipCloud =
        !authUserRef.current ||
        !isAdminRef.current ||
        latestStateRef.current.settings.autoSwitchByDate !== false;
      setEditorSessionId(id);
      commitState((prev) => ({...prev, activeSessionId: id}), skipCloud);
      setSpotlightPage(0);
      setPagedProgress(0);
      scrollPosRef.current = 0;
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
    },
    [commitState]
  );

  const updateSession = useCallback(
    (sessionId: string, updater: (s: ServiceSession) => ServiceSession) => {
      if (!authUserRef.current || !isAdminRef.current) return;
      commitState((prev) => {
        let dateChanged = false;
        const nextSessions = prev.sessions.map((s) => {
          if (s.id !== sessionId) return s;
          const updated = updater(s);
          if (updated.serviceDate !== s.serviceDate) dateChanged = true;
          return updated;
        });
        return {
          ...prev,
          sessions: dateChanged ? sortSessionsChronologically(nextSessions) : nextSessions,
        };
      });
    },
    [commitState]
  );

  const addSession = useCallback(
    (name: string) => {
      if (!authUserRef.current || !isAdminRef.current) return;
      const id = createId('session');
      const newSession: ServiceSession = {
        id,
        name,
        timeRange: '19:00 – 20:30',
        location: '主堂',
        dateLabel: '本主日',
        sermonTitle: '',
        speaker: '',
        groups: [
          {
            id: createId('g'),
            name: '讲台与崇拜',
            subtitle: '开场前 30 分钟预备',
            roles: [
              {
                id: createId('r'),
                title: '证道讲员',
                leader: '',
                members: [],
                note: '',
                status: 'needed',
              },
            ],
          },
        ],
      };
      setEditorSessionId(id);
      commitState((prev) => ({
        ...prev,
        sessions: [...prev.sessions, newSession],
      }));
    },
    [commitState]
  );

  const duplicateSession = useCallback(
    (sessionId: string) => {
      if (!authUserRef.current || !isAdminRef.current) return;
      if (latestStateRef.current.sessions.length >= MAX_SCHEDULED_SESSIONS) return;
      const source = sessions.find((s) => s.id === sessionId);
      if (!source) return;
      const copy: ServiceSession = {
        ...JSON.parse(JSON.stringify(source)),
        id: createId('session'),
        name: `${source.name} (副本)`,
      };
      setEditorSessionId(copy.id);
      commitState((prev) => {
        if (prev.sessions.length >= MAX_SCHEDULED_SESSIONS) return prev;
        return {
          ...prev,
          sessions: [...prev.sessions, copy],
        };
      });
    },
    [commitState, sessions]
  );

  const deleteSession = useCallback(
    (sessionId: string) => {
      if (!authUserRef.current || !isAdminRef.current) return;
      const curr = latestStateRef.current;
      if (curr.sessions.length <= 1) return;
      const remaining = curr.sessions.filter((s) => s.id !== sessionId);
      if (editorSessionId === sessionId) {
        setEditorSessionId(remaining[0].id);
      }
      commitState((prev) => {
        if (prev.sessions.length <= 1) return prev;
        const nextRemaining = prev.sessions.filter((s) => s.id !== sessionId);
        return {
          ...prev,
          sessions: nextRemaining,
          activeSessionId:
            prev.activeSessionId === sessionId ? nextRemaining[0].id : prev.activeSessionId,
        };
      });
    },
    [commitState, editorSessionId]
  );

  const toggleAutoSwitch = useCallback(
    (enabled: boolean) => {
      if (!authUserRef.current || !isAdminRef.current) return;
      commitState((prev) => ({
        ...prev,
        settings: {...prev.settings, autoSwitchByDate: enabled},
      }));
    },
    [commitState]
  );

  const generateMonthSessions = useCallback(
    (
      monthISO: string,
      keepStaffNames: boolean
    ): {created: number; skipped: number; capped: boolean; notAllowed?: boolean} => {
      if (!authUserRef.current || !isAdminRef.current) {
        return {created: 0, skipped: 0, capped: false};
      }
      const match = /^(\d{4})-(\d{2})$/.exec(monthISO.trim());
      if (!match) return {created: 0, skipped: 0, capped: false, notAllowed: true};
      const today = parseLocalDateISO(nowDateKey) || new Date();
      if (!isAllowedGenerationMonth(monthISO, today)) {
        return {created: 0, skipped: 0, capped: false, notAllowed: true};
      }
      const year = Number(match[1]);
      const monthIdx = Number(match[2]) - 1;
      if (!Number.isInteger(year) || monthIdx < 0 || monthIdx > 11) {
        return {created: 0, skipped: 0, capped: false, notAllowed: true};
      }

      const prev = latestStateRef.current;
      const source = prev.sessions.find((s) => s.id === prev.activeSessionId) || prev.sessions[0];
      if (!source) return {created: 0, skipped: 0, capped: false};

      const sundays = getSundaysOfMonth(year, monthIdx);
      const existingDates = new Set(prev.sessions.map((s) => s.serviceDate).filter(Boolean));
      const newDates = sundays.filter((iso) => !existingDates.has(iso));
      const skipped = sundays.length - newDates.length;
      const slots = Math.max(0, MAX_SCHEDULED_SESSIONS - prev.sessions.length);
      const toCreate = newDates.slice(0, slots);
      const capped = newDates.length > slots;

      if (toCreate.length === 0) {
        return {created: 0, skipped, capped};
      }

      const generated: ServiceSession[] = toCreate.map((dateISO) => ({
        id: createId('session'),
        name: formatShortSessionName(dateISO),
        timeRange: source.timeRange,
        location: source.location,
        dateLabel: formatChineseDateLabel(dateISO),
        serviceDate: dateISO,
        sermonTitle: '',
        speaker: '',
        groups: source.groups.map((g) => ({
          ...g,
          id: createId('g'),
          roles: g.roles.map((r) => ({
            ...r,
            id: createId('r'),
            leader: keepStaffNames ? r.leader : '',
            members: keepStaffNames ? [...r.members] : [],
          })),
        })),
      }));

      setEditorSessionId(generated[0].id);
      commitState((curr) => ({
        ...curr,
        sessions: sortSessionsChronologically([...curr.sessions, ...generated]),
      }));

      return {created: generated.length, skipped, capped};
    },
    [commitState, nowDateKey]
  );

  const importParsedColumns = useCallback(
    (
      columns: ParsedRosterColumn[],
      mode: 'by-date' | 'replace-current',
      targetSessionId: string,
      meta?: {churchName?: string; scripture?: string; scriptureRef?: string}
    ): {created: number; updated: number; capped: boolean} => {
      if (!authUserRef.current || !isAdminRef.current || columns.length === 0) {
        return {created: 0, updated: 0, capped: false};
      }

      const prev = latestStateRef.current;
      let nextSessions = [...prev.sessions];
      let created = 0;
      let updated = 0;
      let capped = false;
      let focusSessionId = targetSessionId;

      if (mode === 'replace-current') {
        const col = columns[0];
        const targetIdx = nextSessions.findIndex((s) => s.id === targetSessionId);
        if (targetIdx !== -1) {
          const existing = nextSessions[targetIdx];
          const nextGroups = buildGroupsFromParsedRoles(col.roles);
          nextSessions[targetIdx] = {
            ...existing,
            speaker:
              col.speaker || col.roles.find((r) => r.title === '证道')?.leader || existing.speaker,
            sermonTitle: col.note ? `备注：${col.note}` : existing.sermonTitle,
            groups: nextGroups.length > 0 ? nextGroups : existing.groups,
          };
          updated = 1;
          focusSessionId = existing.id;
        }
      } else {
        const template =
          nextSessions.find((s) => s.id === targetSessionId) || nextSessions[0];
        for (const col of columns) {
          const hasIso = /^\d{4}-\d{2}-\d{2}$/.test(col.serviceDate);
          const matchIdx = hasIso
            ? nextSessions.findIndex((s) => s.serviceDate === col.serviceDate)
            : -1;
          if (matchIdx !== -1) {
            const existing = nextSessions[matchIdx];
            const nextGroups = buildGroupsFromParsedRoles(col.roles);
            nextSessions[matchIdx] = {
              ...existing,
              speaker:
                col.speaker ||
                col.roles.find((r) => r.title === '证道')?.leader ||
                existing.speaker,
              sermonTitle: col.note ? `备注：${col.note}` : existing.sermonTitle,
              groups: nextGroups.length > 0 ? nextGroups : existing.groups,
            };
            updated += 1;
            focusSessionId = existing.id;
          } else if (nextSessions.length < MAX_SCHEDULED_SESSIONS && template) {
            const newSession = buildSessionFromParsedColumn(col, template);
            nextSessions.push(newSession);
            created += 1;
            focusSessionId = newSession.id;
          } else {
            capped = true;
          }
        }
        nextSessions = sortSessionsChronologically(nextSessions);
      }

      if (created > 0 || updated > 0 || meta) {
        setEditorSessionId(focusSessionId);
        commitState((curr) => ({
          ...curr,
          profile: meta
            ? {
                ...curr.profile,
                ...(meta.churchName ? {name: meta.churchName} : {}),
                ...(meta.scripture ? {scripture: meta.scripture} : {}),
                ...(meta.scriptureRef ? {scriptureRef: meta.scriptureRef} : {}),
              }
            : curr.profile,
          sessions: nextSessions,
        }));
      }

      return {created, updated, capped};
    },
    [commitState]
  );

  // Auth subscription (kept lightweight; testConnection deferred until after initial roster fetch)
  useEffect(() => {
    const unsubAuth = subscribeAuth(async (user) => {
      setAuthUser(user);
      const admin = await checkUserIsAdmin(user);
      setIsAdmin(admin);
    });
    const fallbackConnTimer = window.setTimeout(() => {
      if (!connectionCheckedRef.current) {
        connectionCheckedRef.current = true;
        testConnection();
      }
    }, 3500);
    return () => {
      window.clearTimeout(fallbackConnTimer);
      unsubAuth();
    };
  }, []);

  // Lazily mount drawers only once opened so initial JS bundle parses & fetches faster
  useEffect(() => {
    if (settingsOpen) setSettingsMounted(true);
  }, [settingsOpen]);

  useEffect(() => {
    if (editorOpen) setEditorMounted(true);
  }, [editorOpen]);

  // Safety timeout so a blocked/slow network never leaves first-time visitors stuck on skeleton
  useEffect(() => {
    if (!awaitingCloudData) return;
    const timer = window.setTimeout(() => {
      setAwaitingCloudData(false);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [awaitingCloudData]);

  // Real-time Firestore cloud subscription (public read so display TVs sync without login)
  useEffect(() => {
    setSyncStatus('connecting');
    const runDeferredConnectionCheck = () => {
      if (!connectionCheckedRef.current) {
        connectionCheckedRef.current = true;
        testConnection();
      }
    };
    const unsub = subscribeCloudRoster(
      roomId,
      (payload) => {
        runDeferredConnectionCheck();
        if (!payload) {
          setAwaitingCloudData(false);
          setSyncStatus('synced');
          return;
        }
        latestCloudStateRef.current = payload.state;
        setLastSyncedAt(payload.updatedAtMs);
        setSyncStatus('synced');
        setSyncError(null);

        // Preserve unsaved local admin drafts until explicitly synced or discarded
        if (hasUnsyncedRef.current && authUserRef.current && isAdminRef.current) {
          setAwaitingCloudData(false);
          return;
        }

        saveAppState(payload.state);
        setState(payload.state);
        try {
          channelRef.current?.postMessage(payload.state);
        } catch {
          // Ignore broadcast errors
        }
        setEditorSessionId((prevId) =>
          payload.state.sessions.some((s) => s.id === prevId)
            ? prevId
            : payload.state.activeSessionId
        );
        setAwaitingCloudData(false);
      },
      (err) => {
        runDeferredConnectionCheck();
        setAwaitingCloudData(false);
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('offline')) {
          setSyncStatus('offline');
          setSyncError('当前离线，显示本地缓存');
        } else {
          setSyncStatus('error');
          setSyncError('云端读取受限，请稍后重试');
        }
      }
    );
    return () => unsub();
  }, [roomId]);

  // Real-time cross-tab sync via BroadcastChannel & storage event
  useEffect(() => {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channelRef.current = ch;
      ch.onmessage = (event) => {
        const incoming = event.data as AppState;
        if (incoming && Array.isArray(incoming.sessions) && incoming.sessions.length > 0) {
          setState(incoming);
        }
      };
    }

    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        setState(loadAppState());
      }
    };
    window.addEventListener('storage', handleStorage);

    return () => {
      channelRef.current?.close();
      channelRef.current = null;
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  // Fullscreen state listener
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Track portrait phone viewport so landscape tip shows only on vertical small screens
  useEffect(() => {
    const checkViewport = () => {
      setIsPortraitPhone(window.innerWidth <= 639 && window.innerHeight > window.innerWidth);
    };
    checkViewport();
    window.addEventListener('resize', checkViewport);
    window.addEventListener('orientationchange', checkViewport);
    return () => {
      window.removeEventListener('resize', checkViewport);
      window.removeEventListener('orientationchange', checkViewport);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore if iframe/browser blocks fullscreen API
    }
  }, []);

  // Idle auto-hide floating toolbar
  const wakeControls = useCallback(() => {
    setControlsVisible(true);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    if (settings.autoHideControls && !settingsOpen && !editorOpen) {
      idleTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 3200);
    }
  }, [settings.autoHideControls, settingsOpen, editorOpen]);

  useEffect(() => {
    wakeControls();
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [wakeControls, settings.autoHideControls, settingsOpen, editorOpen]);

  // Measure whether roster overflows viewport height (for seamless continuous loop)
  useEffect(() => {
    const measure = () => {
      const container = scrollContainerRef.current;
      const track = firstTrackRef.current;
      if (!container || !track) {
        setCanAutoScroll(false);
        return;
      }
      setCanAutoScroll(track.offsetHeight > container.clientHeight + 24);
    };

    let rafId = 0;
    const scheduleMeasure = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        measure();
      });
    };

    measure();
    const ro = new ResizeObserver(scheduleMeasure);
    if (scrollContainerRef.current) ro.observe(scrollContainerRef.current);
    if (firstTrackRef.current) ro.observe(firstTrackRef.current);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [activeSession, settings.layoutMode, settings.gridColumns, settings.fontScale, settings.density, settings.showRoleNotes, settings.showGroupSubtitle, settings.showTicker, settings.showScripture]);

  const isPortraitSplitCarousel = isPortraitPhone && activeSession.groups.length >= 2;
  const safePortraitGroupIdx =
    activeSession.groups.length > 0 ? portraitGroupIdx % activeSession.groups.length : 0;
  const isPortraitAutoRotating =
    isPortraitSplitCarousel &&
    settings.layoutMode !== 'spotlight' &&
    settings.scrollMode !== 'manual';

  const displayGroups = useMemo(
    () =>
      isPortraitSplitCarousel
        ? [activeSession.groups[safePortraitGroupIdx]]
        : activeSession.groups,
    [isPortraitSplitCarousel, activeSession.groups, safePortraitGroupIdx]
  );

  const setPortraitProgressBar = useCallback((val: number) => {
    const el = portraitProgressBarRef.current;
    if (!el) return;
    const clamped = Math.min(1, Math.max(0, val));
    el.style.transform = `scaleX(${clamped.toFixed(4)})`;
  }, []);

  const clearPortraitSwitchTimer = useCallback(() => {
    if (portraitSwitchTimerRef.current !== null) {
      window.clearTimeout(portraitSwitchTimerRef.current);
      portraitSwitchTimerRef.current = null;
    }
    isPortraitSwitchingRef.current = false;
  }, []);

  const transitionToPortraitGroup = useCallback(
    (targetIdx: number, dir?: 'next' | 'prev') => {
      const groupCount = activeSession.groups.length;
      if (groupCount < 2) return;
      const nextIdx = ((targetIdx % groupCount) + groupCount) % groupCount;
      if (nextIdx === safePortraitGroupIdx || isPortraitSwitchingRef.current) return;

      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const direction: 'next' | 'prev' =
        dir ?? (nextIdx > safePortraitGroupIdx ? 'next' : 'prev');

      if (prefersReduced) {
        scrollPosRef.current = 0;
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = 0;
        }
        setPortraitProgressBar(0);
        setPortraitEnterDir(direction);
        setPortraitGroupIdx(nextIdx);
        setPortraitExitDir(null);
        return;
      }

      isPortraitSwitchingRef.current = true;
      setPortraitExitDir(direction);

      if (portraitSwitchTimerRef.current !== null) {
        window.clearTimeout(portraitSwitchTimerRef.current);
      }

      portraitSwitchTimerRef.current = window.setTimeout(() => {
        portraitSwitchTimerRef.current = null;
        scrollPosRef.current = 0;
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = 0;
        }
        setPortraitProgressBar(0);
        setPortraitEnterDir(direction);
        setPortraitGroupIdx(nextIdx);
        setPortraitExitDir(null);
        isPortraitSwitchingRef.current = false;
      }, 260);
    },
    [activeSession.groups.length, safePortraitGroupIdx, setPortraitProgressBar]
  );

  const selectPortraitGroup = useCallback(
    (idx: number) => {
      transitionToPortraitGroup(idx);
    },
    [transitionToPortraitGroup]
  );

  // Clean up any pending transition timer on unmount or session/viewport change
  useEffect(() => {
    return () => {
      clearPortraitSwitchTimer();
    };
  }, [clearPortraitSwitchTimer]);

  // Reset scroll offset and transition state when switching session or leaving portrait carousel
  useEffect(() => {
    clearPortraitSwitchTimer();
    setPortraitExitDir(null);
    if (!isPortraitSplitCarousel) return;
    scrollPosRef.current = 0;
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
    setPortraitProgressBar(isPortraitAutoRotating ? 0 : 1);
  }, [activeSession.id, isPortraitSplitCarousel, isPortraitAutoRotating, clearPortraitSwitchTimer, setPortraitProgressBar]);

  // Keep progress bar solid when auto-rotation is turned off (manual mode)
  useEffect(() => {
    if (!isPortraitSplitCarousel) return;
    if (!isPortraitAutoRotating) {
      setPortraitProgressBar(1);
    }
  }, [isPortraitSplitCarousel, isPortraitAutoRotating, safePortraitGroupIdx, setPortraitProgressBar]);

  // Portrait phone single-group rotation: ease scroll down (if overflowing) or hold, then fade/slide to next group
  useEffect(() => {
    if (!isPortraitAutoRotating || portraitExitDir !== null) {
      return;
    }

    const groupCount = activeSession.groups.length;
    if (groupCount < 2) {
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();
    let elapsedAtTopMs = 0;
    let elapsedAtBottomMs = 0;
    let holdElapsedMs = 0;
    const holdDurationMs = Math.max(6, settings.pagedIntervalSec) * 1000;
    const topPauseMs = 1800;
    const bottomPauseMs = 2200;
    const easeDistancePx = 60;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const step = (time: number) => {
      const dtMs = Math.min(time - lastTime, 100);
      lastTime = time;

      const container = scrollContainerRef.current;
      const paused =
        prefersReduced ||
        settings.isAutoScrollPaused ||
        settingsOpen ||
        editorOpen ||
        isUserInteractingRef.current ||
        isPortraitSwitchingRef.current;

      if (container && !paused) {
        const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
        if (maxScroll <= 16) {
          holdElapsedMs += dtMs;
          setPortraitProgressBar(Math.min(holdElapsedMs / holdDurationMs, 1));
          if (holdElapsedMs >= holdDurationMs) {
            transitionToPortraitGroup((safePortraitGroupIdx + 1) % groupCount, 'next');
            return;
          }
        } else if (settings.scrollMode === 'continuous') {
          if (scrollPosRef.current <= 1 && elapsedAtTopMs < topPauseMs) {
            elapsedAtTopMs += dtMs;
            setPortraitProgressBar(0);
          } else if (scrollPosRef.current < maxScroll - 1) {
            // Smoothstep ramp near top and bottom so start/stop feels gentle instead of abrupt
            const distFromStart = Math.min(1, scrollPosRef.current / easeDistancePx);
            const distFromEnd = Math.min(1, (maxScroll - scrollPosRef.current) / easeDistancePx);
            const edgeT = Math.min(distFromStart, distFromEnd);
            const smoothEdge = edgeT * edgeT * (3 - 2 * edgeT);
            const speedFactor = 0.35 + 0.65 * smoothEdge;

            scrollPosRef.current = Math.min(
              maxScroll,
              scrollPosRef.current + (settings.scrollSpeed * speedFactor * dtMs) / 1000
            );
            container.scrollTop = scrollPosRef.current;
            setPortraitProgressBar(Math.min(scrollPosRef.current / maxScroll, 1));
          } else {
            elapsedAtBottomMs += dtMs;
            setPortraitProgressBar(1);
            if (elapsedAtBottomMs >= bottomPauseMs) {
              transitionToPortraitGroup((safePortraitGroupIdx + 1) % groupCount, 'next');
              return;
            }
          }
        } else {
          holdElapsedMs += dtMs;
          setPortraitProgressBar(Math.min(holdElapsedMs / holdDurationMs, 1));
          if (holdElapsedMs >= holdDurationMs) {
            holdElapsedMs = 0;
            if (container.scrollTop >= maxScroll - 24) {
              transitionToPortraitGroup((safePortraitGroupIdx + 1) % groupCount, 'next');
              return;
            }
            const stepY = Math.max(container.clientHeight * 0.82, 220);
            container.scrollTo({
              top: Math.min(container.scrollTop + stepY, maxScroll),
              behavior: 'smooth',
            });
          }
        }
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [
    isPortraitAutoRotating,
    portraitExitDir,
    safePortraitGroupIdx,
    activeSession.groups.length,
    settings.scrollMode,
    settings.pagedIntervalSec,
    settings.scrollSpeed,
    settings.isAutoScrollPaused,
    settingsOpen,
    editorOpen,
    setPortraitProgressBar,
    transitionToPortraitGroup,
  ]);

  // Continuous seamless sub-pixel auto-scroll engine (desktop / landscape)
  const shouldLoopContinuous =
    !isPortraitSplitCarousel &&
    settings.layoutMode !== 'spotlight' &&
    settings.scrollMode === 'continuous' &&
    canAutoScroll;

  useEffect(() => {
    if (!shouldLoopContinuous) return;

    let rafId = 0;
    let lastTime = performance.now();

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const step = (time: number) => {
      const dt = Math.min((time - lastTime) / 1000, 0.1);
      lastTime = time;

      const container = scrollContainerRef.current;
      const track = firstTrackRef.current;
      const paused =
        prefersReduced ||
        settings.isAutoScrollPaused ||
        (settings.pauseOnHover && isHoveringMain) ||
        settingsOpen ||
        editorOpen ||
        isUserInteractingRef.current;

      if (container && track && !paused) {
        const trackHeight = track.offsetHeight;
        if (trackHeight > 0) {
          scrollPosRef.current += settings.scrollSpeed * dt;
          if (scrollPosRef.current >= trackHeight) {
            scrollPosRef.current -= trackHeight;
          }
          container.scrollTop = scrollPosRef.current;
        }
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [
    shouldLoopContinuous,
    settings.scrollSpeed,
    settings.isAutoScrollPaused,
    settings.pauseOnHover,
    isHoveringMain,
    settingsOpen,
    editorOpen,
  ]);

  // Keep accumulator synced when user scrolls manually with mouse wheel/touch
  const handleManualScroll = () => {
    const container = scrollContainerRef.current;
    if (!container) return;
    scrollPosRef.current = container.scrollTop;
  };

  const handleWheelOrTouch = () => {
    isUserInteractingRef.current = true;
    if (interactionTimeoutRef.current) window.clearTimeout(interactionTimeoutRef.current);
    interactionTimeoutRef.current = window.setTimeout(() => {
      isUserInteractingRef.current = false;
    }, 1800);
  };

  // Build display slices when a session uses a single unified ordered list
  const gridDisplayItems = useMemo(() => {
    if (activeSession.groups.length === 1 && activeSession.groups[0].roles.length > 6) {
      const only = activeSession.groups[0];
      const cols = settings.gridColumns;
      const chunkSize = Math.ceil(only.roles.length / cols);
      const result: {group: typeof only; startRoleIndex: number; hideGroupNumber: boolean}[] = [];
      for (let i = 0; i < only.roles.length; i += chunkSize) {
        const slice = only.roles.slice(i, i + chunkSize);
        const start = i;
        const end = i + slice.length;
        result.push({
          group: {
            id: `${only.id}-col-${i}`,
            name: `${only.name} (${String(start + 1).padStart(2, '0')}–${String(end).padStart(2, '0')})`,
            subtitle: i === 0 ? only.subtitle : undefined,
            roles: slice,
          },
          startRoleIndex: start,
          hideGroupNumber: true,
        });
      }
      return result;
    }
    return displayGroups.map((g) => ({
      group: g,
      startRoleIndex: 0,
      hideGroupNumber: false,
    }));
  }, [activeSession.groups, displayGroups, settings.gridColumns]);

  // Spotlight & paged auto-rotation
  const spotlightPages = useMemo(() => {
    if (activeSession.groups.length === 1 && activeSession.groups[0].roles.length > 6) {
      const only = activeSession.groups[0];
      const perCard = 6;
      const cards: {group: typeof only; startRoleIndex: number; hideGroupNumber: boolean}[] = [];
      for (let i = 0; i < only.roles.length; i += perCard) {
        const slice = only.roles.slice(i, i + perCard);
        const end = i + slice.length;
        cards.push({
          group: {
            id: `${only.id}-sp-${i}`,
            name: `${only.name} (${String(i + 1).padStart(2, '0')}–${String(end).padStart(2, '0')})`,
            subtitle: undefined,
            roles: slice,
          },
          startRoleIndex: i,
          hideGroupNumber: true,
        });
      }
      const pages: typeof cards[] = [];
      const size = settings.spotlightPerPage;
      for (let i = 0; i < cards.length; i += size) {
        pages.push(cards.slice(i, i + size));
      }
      return pages;
    }

    const size = isPortraitPhone ? 1 : settings.spotlightPerPage;
    const chunks: {group: (typeof activeSession.groups)[number]; startRoleIndex: number; hideGroupNumber: boolean}[][] = [];
    for (let i = 0; i < activeSession.groups.length; i += size) {
      chunks.push(
        activeSession.groups.slice(i, i + size).map((g) => ({
          group: g,
          startRoleIndex: 0,
          hideGroupNumber: false,
        }))
      );
    }
    return chunks;
  }, [activeSession.groups, isPortraitPhone, settings.spotlightPerPage]);

  const safeSpotlightPage = spotlightPage % Math.max(spotlightPages.length, 1);

  // Paged mode for grid/list (smooth scroll by viewport page) OR spotlight slide cycling
  useEffect(() => {
    if (settings.scrollMode !== 'paged' || (isPortraitSplitCarousel && settings.layoutMode !== 'spotlight')) {
      setPagedProgress(0);
      return;
    }

    const isPaused =
      settings.isAutoScrollPaused ||
      (settings.pauseOnHover && isHoveringMain) ||
      settingsOpen ||
      editorOpen;

    if (isPaused) return;

    const intervalMs = settings.pagedIntervalSec * 1000;
    const tickMs = 100;
    let elapsed = 0;

    const id = window.setInterval(() => {
      elapsed += tickMs;
      setPagedProgress(Math.min(elapsed / intervalMs, 1));
      if (elapsed >= intervalMs) {
        elapsed = 0;
        setPagedProgress(0);

        if (settings.layoutMode === 'spotlight') {
          setSpotlightPage((p) => (p + 1) % Math.max(spotlightPages.length, 1));
        } else {
          const container = scrollContainerRef.current;
          if (!container) return;
          const maxScroll = container.scrollHeight - container.clientHeight;
          if (maxScroll <= 16) return;
          const stepY = Math.max(container.clientHeight * 0.82, 260);
          const nextTop = container.scrollTop + stepY;
          if (container.scrollTop >= maxScroll - 24) {
            container.scrollTo({top: 0, behavior: 'smooth'});
          } else {
            container.scrollTo({top: Math.min(nextTop, maxScroll), behavior: 'smooth'});
          }
        }
      }
    }, tickMs);

    return () => window.clearInterval(id);
  }, [
    settings.scrollMode,
    settings.pagedIntervalSec,
    settings.isAutoScrollPaused,
    settings.pauseOnHover,
    settings.layoutMode,
    isHoveringMain,
    settingsOpen,
    editorOpen,
    spotlightPages.length,
    isPortraitSplitCarousel,
  ]);

  // Keyboard shortcuts for church AV operator convenience
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        setSettingsOpen(false);
        setEditorOpen(false);
        return;
      }

      if (inInput || editorOpen || settingsOpen) return;

      if (e.code === 'Space') {
        e.preventDefault();
        updateSettings({isAutoScrollPaused: !settings.isAutoScrollPaused});
        wakeControls();
      } else if (e.key === 's' || e.key === 'S') {
        setEditorOpen(false);
        setSettingsOpen((v) => !v);
      } else if (e.key === 'e' || e.key === 'E') {
        setSettingsOpen(false);
        setEditorOpen((v) => !v);
      } else if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
      } else if (e.key === 'ArrowUp' && settings.scrollMode === 'continuous') {
        e.preventDefault();
        updateSettings({scrollSpeed: Math.min(110, settings.scrollSpeed + 4)});
        wakeControls();
      } else if (e.key === 'ArrowDown' && settings.scrollMode === 'continuous') {
        e.preventDefault();
        updateSettings({scrollSpeed: Math.max(8, settings.scrollSpeed - 4)});
        wakeControls();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editorOpen, settingsOpen, settings.isAutoScrollPaused, settings.scrollMode, settings.scrollSpeed, toggleFullscreen, updateSettings, wakeControls]);

  const gridColsClass = isPortraitSplitCarousel
    ? 'grid-cols-1'
    : activeSession.groups.length === 2
      ? 'grid-cols-2'
      : settings.gridColumns === 2
        ? 'grid-cols-2'
        : settings.gridColumns === 4
          ? 'grid-cols-2 xl:grid-cols-4'
          : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3';

  const gapClass =
    settings.density === 'compact'
      ? 'gap-4'
      : settings.density === 'spacious'
        ? 'gap-7'
        : 'gap-5 md:gap-6';

  const renderScriptureDivider = () => {
    if (!settings.showScripture || !profile.scripture) return null;
    return (
      <div className="py-7 sm:py-9 flex items-center justify-center gap-4 sm:gap-6">
        <span
          className="hidden sm:block h-px flex-1 max-w-[140px]"
          style={{backgroundColor: theme.border}}
          aria-hidden="true"
        />
        <p
          className={`${
            settings.fontStyle === 'serif' ? 'font-display-serif' : 'font-display-sans'
          } tracking-wide whitespace-nowrap truncate text-center max-w-full`}
          style={{
            color: theme.textSecondary,
            fontSize: `clamp(${(0.8 * settings.fontScale).toFixed(2)}rem, ${(1.12 * settings.fontScale).toFixed(2)}vw, ${(1.22 * settings.fontScale).toFixed(2)}rem)`,
          }}
        >
          「{profile.scripture}」
          {profile.scriptureRef && (
            <span className="ml-2.5" style={{color: accent}}>
              — {profile.scriptureRef}
            </span>
          )}
        </p>
        <span
          className="hidden sm:block h-px flex-1 max-w-[140px]"
          style={{backgroundColor: theme.border}}
          aria-hidden="true"
        />
      </div>
    );
  };

  const renderRosterBlock = (keySuffix: string) => {
    const hasScripture = settings.showScripture && Boolean(profile.scripture);
    const portraitStageClass = isPortraitSplitCarousel
      ? `portrait-group-stage ${
          portraitExitDir === 'next'
            ? 'is-exiting-next'
            : portraitExitDir === 'prev'
              ? 'is-exiting-prev'
              : portraitEnterDir === 'next'
                ? 'portrait-enter-next'
                : 'portrait-enter-prev'
        }`
      : '';

    if (settings.layoutMode === 'list') {
      const animKey = isPortraitSplitCarousel
        ? `${keySuffix}-${displayGroups[0]?.id || 'group'}`
        : keySuffix;
      return (
        <div
          key={animKey}
          className={`${hasScripture ? 'pb-1' : 'pb-12'} ${portraitStageClass}`}
        >
          <BroadcastListView
            groups={displayGroups}
            theme={theme}
            accent={accent}
            settings={settings}
            hideHeader
          />
          {renderScriptureDivider()}
        </div>
      );
    }

    return (
      <div
        key={`${keySuffix}-${isPortraitSplitCarousel ? displayGroups[0]?.id || 'group' : 'all'}`}
        className={`${hasScripture ? 'pb-1' : 'pb-8'} ${portraitStageClass}`}
      >
        <div className={`grid ${gridColsClass} ${gapClass} items-start`}>
          {gridDisplayItems.map((item, idx) => (
            <MinistryGroupCard
              key={`${item.group.id}-${keySuffix}`}
              group={item.group}
              index={isPortraitSplitCarousel ? safePortraitGroupIdx : idx}
              theme={theme}
              accent={accent}
              settings={settings}
              startRoleIndex={item.startRoleIndex}
              hideGroupNumber={item.hideGroupNumber}
            />
          ))}
        </div>
        {renderScriptureDivider()}
      </div>
    );
  };

  const tickerPaused =
    settings.isAutoScrollPaused ||
    (settings.pauseOnHover && isHoveringMain);

  const showToolbar = !settings.autoHideControls || controlsVisible || settingsOpen || editorOpen;

  if (awaitingCloudData) {
    return (
      <div
        className="relative w-full h-screen flex flex-col overflow-hidden select-none"
        style={{backgroundColor: theme.bg, color: theme.textPrimary}}
        aria-busy="true"
        aria-label="正在加载主日事工安排"
      >
        <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 sm:px-10 md:px-16 text-center">
          <div className="max-w-3xl mx-auto flex flex-col items-center gap-5 sm:gap-6">
            <div className="flex items-center justify-center gap-3.5 sm:gap-5 w-full max-w-xs sm:max-w-sm">
              <span
                className="h-px flex-1"
                style={{backgroundColor: accent, opacity: 0.45}}
                aria-hidden="true"
              />
              <span
                className="text-xs sm:text-sm font-medium tracking-[0.28em] whitespace-nowrap"
                style={{color: accent}}
              >
                主日经文
              </span>
              <span
                className="h-px flex-1"
                style={{backgroundColor: accent, opacity: 0.45}}
                aria-hidden="true"
              />
            </div>

            <blockquote
              className="font-display-serif font-medium tracking-wide leading-relaxed sm:leading-loose"
              style={{
                color: theme.textPrimary,
                fontSize: 'clamp(1.2rem, 2.3vw, 2.1rem)',
              }}
            >
              「{profile.scripture}」
            </blockquote>

            {profile.scriptureRef && (
              <p
                className="text-sm sm:text-base tracking-widest"
                style={{color: accent}}
              >
                — {profile.scriptureRef}
              </p>
            )}

            <p
              className="mt-4 text-xs sm:text-sm tracking-wider animate-skeleton"
              style={{color: theme.textMuted}}
            >
              正在加载最新主日事工安排…
            </p>
          </div>
        </main>

        <footer
          className="relative z-20 shrink-0 w-full px-3 sm:px-6 md:px-8 lg:px-12 pt-2.5 sm:pt-3 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
          style={{borderTop: `1px solid ${theme.border}`, backgroundColor: theme.surface}}
        >
          <div className="max-w-[1920px] mx-auto flex items-center justify-center gap-2 text-center">
            <VolumeX
              className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0"
              style={{color: accent}}
              aria-hidden="true"
            />
            <p
              className="font-normal tracking-wide leading-snug"
              style={{color: theme.textPrimary, fontSize: 'clamp(0.78rem, 1.08vw, 1.18rem)'}}
            >
              聚会期间请将手机模式调为静音或震动，谢谢！
            </p>
          </div>
        </footer>
      </div>
    );
  }

  return (
    <div
      className="relative w-full h-screen flex flex-col overflow-hidden select-none"
      style={{
        backgroundColor: theme.bg,
        color: theme.textPrimary,
      }}
      onMouseMove={wakeControls}
      onTouchStart={wakeControls}
    >
      {/* Optional sanctuary architectural background photo with measured scrim */}
      {settings.useBackdropImage && resolvedBackdropUrl && (
        <div className="absolute inset-0 z-0 pointer-events-none overflow-hidden">
          <img
            src={resolvedBackdropUrl}
            alt="圣殿背景纹理"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
            style={{opacity: settings.backdropOpacity}}
          />
          <div
            className="absolute inset-0"
            style={{
              background: `linear-gradient(180deg, rgba(${theme.scrimBase}, 0.85) 0%, rgba(${theme.scrimBase}, 0.65) 45%, rgba(${theme.scrimBase}, 0.88) 100%)`,
            }}
          />
        </div>
      )}

      {/* Dignified top header (with inline announcement ticker between title and sermon) */}
      <DisplayHeader
        profile={profile}
        sessions={sessions}
        activeSession={activeSession}
        onSelectSession={selectSession}
        theme={theme}
        accent={accent}
        settings={settings}
        tickerPaused={tickerPaused}
      />

      {/* Locked category & column headers above the scroll container in list mode */}
      {settings.layoutMode === 'list' && (
        <BroadcastListHeader
          groups={displayGroups}
          theme={theme}
          accent={accent}
          settings={settings}
          groupTabs={
            isPortraitSplitCarousel
              ? {
                  groups: activeSession.groups,
                  activeIndex: safePortraitGroupIdx,
                  onSelect: selectPortraitGroup,
                  progressRef: portraitProgressBarRef,
                  showProgress: isPortraitAutoRotating,
                }
              : undefined
          }
        />
      )}

      {/* Portrait phone group switcher bar for grid card mode */}
      {settings.layoutMode === 'grid' && isPortraitSplitCarousel && (
        <div
          className="relative z-20 shrink-0 px-3 pt-2"
          style={{
            backgroundColor: settings.useBackdropImage
              ? `rgba(${theme.scrimBase}, 0.78)`
              : theme.bg,
          }}
        >
          <div
            className="flex items-stretch gap-3 overflow-x-auto no-scrollbar whitespace-nowrap"
            style={{borderBottom: `1px solid ${theme.border}`}}
            role="tablist"
            aria-label="事工组别切换"
          >
            {activeSession.groups.map((tabGroup, idx) => {
              const isActive = idx === safePortraitGroupIdx;
              return (
                <button
                  key={tabGroup.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => selectPortraitGroup(idx)}
                  className="relative flex-1 min-w-0 pb-1.5 pt-0.5 flex items-baseline justify-center gap-1.5 cursor-pointer transition-opacity duration-300 whitespace-nowrap"
                  style={{opacity: isActive ? 1 : 0.52}}
                >
                  <span
                    className="tabular-nums text-xs font-medium transition-colors duration-300"
                    style={{color: isActive ? accent : theme.textMuted}}
                  >
                    {String(idx + 1).padStart(2, '0')}.
                  </span>
                  <span
                    className={`${settings.fontStyle === 'serif' ? 'font-display-serif' : 'font-display-sans'} text-sm font-bold truncate transition-colors duration-300`}
                    style={{color: isActive ? theme.textPrimary : theme.textSecondary}}
                  >
                    {tabGroup.name}
                  </span>
                  {isActive && (
                    <span
                      className="absolute left-0 right-0 bottom-0 h-[2px] rounded-full overflow-hidden"
                      style={{backgroundColor: theme.border}}
                      aria-hidden="true"
                    >
                      <span
                        ref={portraitProgressBarRef}
                        className="block h-full w-full"
                        style={{
                          backgroundColor: accent,
                          transformOrigin: 'left center',
                          transform: isPortraitAutoRotating ? 'scaleX(0)' : 'scaleX(1)',
                          willChange: 'transform',
                        }}
                      />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main scrolling / spotlight stage */}
      <main
        ref={scrollContainerRef}
        onScroll={handleManualScroll}
        onWheel={handleWheelOrTouch}
        onTouchMove={handleWheelOrTouch}
        onMouseEnter={() => setIsHoveringMain(true)}
        onMouseLeave={() => setIsHoveringMain(false)}
        className={`relative z-10 flex-1 overflow-y-auto px-3 sm:px-6 md:px-8 lg:px-12 ${
          settings.layoutMode !== 'spotlight' && settings.scrollMode === 'continuous'
            ? 'no-scrollbar'
            : 'roster-scroll'
        } ${
          settings.showScrollFade && settings.layoutMode !== 'spotlight' && canAutoScroll
            ? settings.layoutMode === 'list'
              ? 'scroll-fade-bottom-mask'
              : 'scroll-fade-mask'
            : ''
        }`}
      >
        <div className="max-w-[1920px] mx-auto min-h-full">
          {settings.layoutMode === 'spotlight' ? (
            <div className="min-h-full py-8 flex flex-col justify-center gap-6">
              <div
                key={`spotlight-${activeSession.id}-${safeSpotlightPage}`}
                className={`animate-spotlight-enter grid gap-4 sm:gap-6 items-stretch ${
                  isPortraitPhone || settings.spotlightPerPage === 1
                    ? 'grid-cols-1 max-w-3xl mx-auto w-full'
                    : settings.spotlightPerPage === 2
                      ? 'grid-cols-2'
                      : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
                }`}
              >
                {(spotlightPages[safeSpotlightPage] || []).map((item) => {
                  const realIndex = activeSession.groups.findIndex((g) => g.id === item.group.id);
                  return (
                    <MinistryGroupCard
                      key={item.group.id}
                      group={item.group}
                      index={realIndex >= 0 ? realIndex : 0}
                      theme={theme}
                      accent={accent}
                      settings={settings}
                      isSpotlight
                      startRoleIndex={item.startRoleIndex}
                      hideGroupNumber={item.hideGroupNumber}
                    />
                  );
                })}
              </div>

              {/* Clean spotlight page navigation */}
              {spotlightPages.length > 1 && (
                <div className="flex items-center justify-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSpotlightPage(
                        (p) => (p - 1 + spotlightPages.length) % spotlightPages.length
                      );
                      setPagedProgress(0);
                    }}
                    className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors"
                    style={{
                      backgroundColor: theme.surface,
                      border: `1px solid ${theme.border}`,
                      color: theme.textSecondary,
                    }}
                    aria-label="上一页"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <div className="flex items-center gap-2">
                    {spotlightPages.map((_, idx) => {
                      const active = idx === safeSpotlightPage;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setSpotlightPage(idx);
                            setPagedProgress(0);
                          }}
                          className="h-1.5 rounded-full transition-all cursor-pointer overflow-hidden"
                          style={{
                            width: active ? '40px' : '12px',
                            backgroundColor: theme.border,
                          }}
                          aria-label={`切换到第 ${idx + 1} 页`}
                        >
                          {active && (
                            <span
                              className="block h-full rounded-full"
                              style={{
                                backgroundColor: accent,
                                width:
                                  settings.scrollMode === 'paged' && !settings.isAutoScrollPaused
                                    ? `${Math.max(12, Math.round(pagedProgress * 100))}%`
                                    : '100%',
                              }}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <span
                    className="tabular-nums text-xs"
                    style={{color: theme.textMuted}}
                  >
                    {safeSpotlightPage + 1} / {spotlightPages.length}
                  </span>

                  <button
                    type="button"
                    onClick={() => {
                      setSpotlightPage((p) => (p + 1) % spotlightPages.length);
                      setPagedProgress(0);
                    }}
                    className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors"
                    style={{
                      backgroundColor: theme.surface,
                      border: `1px solid ${theme.border}`,
                      color: theme.textSecondary,
                    }}
                    aria-label="下一页"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
              {renderScriptureDivider()}
            </div>
          ) : (
            <div className={settings.layoutMode === 'list' ? 'pt-0 pb-7' : 'py-7 md:py-8'}>
              <div ref={firstTrackRef}>{renderRosterBlock('primary')}</div>
              {shouldLoopContinuous && <div aria-hidden="true">{renderRosterBlock('clone')}</div>}
            </div>
          )}
        </div>
      </main>

      {/* Optional subtle progress rail when paged mode runs in grid/list */}
      {settings.scrollMode === 'paged' &&
        settings.layoutMode !== 'spotlight' &&
        !settings.isAutoScrollPaused && (
          <div className="relative z-20 h-[2px] w-full shrink-0" style={{backgroundColor: theme.border}}>
            <div
              className="h-full transition-all duration-100 ease-linear"
              style={{backgroundColor: accent, width: `${Math.round(pagedProgress * 100)}%`}}
            />
          </div>
        )}

      {/* Fixed bottom etiquette reminder bar */}
      <footer
        className="relative z-20 shrink-0 w-full px-3 sm:px-6 md:px-8 lg:px-12 pt-2.5 sm:pt-3 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
        style={{
          borderTop: `1px solid ${theme.border}`,
          backgroundColor: settings.useBackdropImage
            ? `rgba(${theme.scrimBase}, 0.82)`
            : theme.surface,
          backdropFilter: settings.useBackdropImage ? 'blur(8px)' : 'none',
        }}
      >
        <div className="max-w-[1920px] mx-auto flex items-center justify-center gap-2 text-center">
          <VolumeX
            className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0"
            style={{color: accent}}
            aria-hidden="true"
          />
          <p
            className="font-normal tracking-wide leading-snug"
            style={{
              color: theme.textPrimary,
              fontSize: `clamp(${(0.78 * Math.min(settings.fontScale, 1.25)).toFixed(2)}rem, ${(1.08 * settings.fontScale).toFixed(2)}vw, ${(1.18 * settings.fontScale).toFixed(2)}rem)`,
            }}
          >
            聚会期间请将手机模式调为静音或震动，谢谢！
          </p>
        </div>
      </footer>

      {/* Floating sleek control dock (auto-hides on idle) */}
      {isPureScreenMode ? (
        !isIOS && (
          <div
            className={`fixed z-40 right-3 sm:right-6 bottom-14 sm:bottom-16 transition-all duration-300 ${
              !isFullscreen || showToolbar
                ? 'opacity-100 translate-y-0'
                : 'opacity-0 translate-y-2 pointer-events-none'
            }`}
          >
            <button
              type="button"
              onClick={toggleFullscreen}
              className="h-9 sm:h-10 px-3 sm:px-3.5 rounded-xl shadow-2xl backdrop-blur-md text-xs sm:text-sm font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-opacity hover:opacity-90"
              style={{
                backgroundColor: theme.isDark ? 'rgba(15, 23, 42, 0.86)' : 'rgba(255, 255, 255, 0.92)',
                border: `1px solid ${theme.border}`,
                color: theme.textPrimary,
              }}
              title={isFullscreen ? '退出全屏 (F)' : '全屏展示 (F)'}
              aria-label={isFullscreen ? '退出全屏' : '全屏展示'}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" style={{color: accent}} />
                  <span>退出全屏</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" style={{color: accent}} />
                  <span>全屏展示</span>
                </>
              )}
            </button>
          </div>
        )
      ) : (
        <div
          className={`fixed z-40 left-3 right-3 sm:left-auto sm:right-6 flex justify-center sm:justify-end bottom-14 sm:bottom-16 transition-all duration-300 ${
            showToolbar ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2 pointer-events-none'
          }`}
        >
          <div
            className="flex items-center gap-0.5 sm:gap-1 p-1 sm:p-1.5 rounded-xl shadow-2xl backdrop-blur-md max-w-full overflow-x-auto no-scrollbar"
            style={{
              backgroundColor: theme.isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)',
              border: `1px solid ${theme.border}`,
              color: theme.textPrimary,
            }}
          >
            {/* Play / Pause */}
            {settings.scrollMode !== 'manual' && (
              <button
                type="button"
                onClick={() => updateSettings({isAutoScrollPaused: !settings.isAutoScrollPaused})}
                className="h-8 sm:h-9 px-2 sm:px-3 rounded-lg text-xs font-medium flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                style={{
                  backgroundColor: settings.isAutoScrollPaused ? accent : 'transparent',
                  color: settings.isAutoScrollPaused ? theme.accentTextOnFill : theme.textPrimary,
                }}
                title="暂停 / 继续滚动 (Space)"
              >
                {settings.isAutoScrollPaused ? (
                  <>
                    <Play className="w-3.5 h-3.5 shrink-0" />
                    <span>继续</span>
                  </>
                ) : (
                  <>
                    <Pause className="w-3.5 h-3.5 shrink-0" />
                    <span>暂停</span>
                  </>
                )}
              </button>
            )}

            {/* Quick speed adjuster when continuous scrolling */}
            {settings.scrollMode === 'continuous' && settings.layoutMode !== 'spotlight' && (
              <div
                className="flex items-center gap-0.5 px-0.5 sm:px-1 shrink-0"
                style={{
                  borderLeft: `1px solid ${theme.border}`,
                  borderRight: `1px solid ${theme.border}`,
                }}
              >
                <button
                  type="button"
                  onClick={() => updateSettings({scrollSpeed: Math.max(8, settings.scrollSpeed - 6)})}
                  className="w-7 h-8 sm:w-8 rounded-md flex items-center justify-center cursor-pointer hover:opacity-75 shrink-0"
                  title="减慢滚动 (↓)"
                  aria-label="减慢滚动"
                  style={{color: theme.textSecondary}}
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span
                  className="tabular-nums text-[11px] sm:text-xs font-medium min-w-[34px] sm:min-w-[42px] text-center whitespace-nowrap"
                  style={{color: theme.textSecondary}}
                  title="当前滚动速度"
                >
                  {settings.scrollSpeed}px
                </span>
                <button
                  type="button"
                  onClick={() => updateSettings({scrollSpeed: Math.min(110, settings.scrollSpeed + 6)})}
                  className="w-7 h-8 sm:w-8 rounded-md flex items-center justify-center cursor-pointer hover:opacity-75 shrink-0"
                  title="加快滚动 (↑)"
                  aria-label="加快滚动"
                  style={{color: theme.textSecondary}}
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Roster Editor button */}
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setEditorOpen(true);
              }}
              className="h-8 sm:h-9 px-2 sm:px-3 rounded-lg text-xs font-medium flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              style={{color: theme.textPrimary}}
              title="管理服事人员 (E)"
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span className="flex items-center gap-1">
                <span>
                  名单<span className="hidden sm:inline">管理</span>
                </span>
                {authUser && isAdmin && hasUnsyncedChanges && (
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{backgroundColor: accent}}
                    title="有未同步更改，请点击立即同步"
                    aria-label="有未同步更改"
                  />
                )}
              </span>
            </button>

            {/* Style & Speed Settings button */}
            <button
              type="button"
              onClick={() => {
                setEditorOpen(false);
                setSettingsOpen(true);
              }}
              className="h-8 sm:h-9 px-2 sm:px-3 rounded-lg text-xs font-medium flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              style={{backgroundColor: accent, color: theme.accentTextOnFill}}
              title="自定义显示样式与速度 (S)"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>
                样式<span className="hidden sm:inline">与速度</span>
              </span>
            </button>

            {/* Fullscreen toggle (hidden on iOS where Web Fullscreen API is unsupported) */}
            {!isIOS && (
              <button
                type="button"
                onClick={toggleFullscreen}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center cursor-pointer transition-colors shrink-0"
                style={{color: theme.textSecondary}}
                title={isFullscreen ? '退出全屏 (F)' : '全屏大屏展示 (F)'}
                aria-label={isFullscreen ? '退出全屏' : '全屏大屏展示'}
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Weekly unique visitor welcome modal (3s auto-close in both normal and pure screen modes) */}
      {visitorModalOpen && visitorInfo && !editorOpen && !settingsOpen && (
        <VisitorWelcomeModal
          info={visitorInfo}
          theme={theme}
          accent={accent}
          pauseOnHover={!isPureScreenMode}
          onClose={handleCloseVisitorModal}
        />
      )}

      {/* Drawers (lazy-loaded on first open to speed up initial page load) */}
      <Suspense fallback={null}>
        {settingsMounted && (
          <SettingsDrawer
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            settings={settings}
            onUpdate={updateSettings}
            theme={theme}
            accent={accent}
          />
        )}

        {editorMounted && (
          <RosterEditorDrawer
            open={editorOpen}
            onClose={() => setEditorOpen(false)}
            state={state}
            activeSession={editorSession}
            autoSwitchSessionId={autoResolution.session?.id || null}
            autoSwitchSummary={autoSwitchSummary}
            nowDateKey={nowDateKey}
            onUpdateProfile={updateProfile}
            onSelectSession={selectEditorSession}
            onUpdateSession={updateSession}
            onAddSession={addSession}
            onDuplicateSession={duplicateSession}
            onDeleteSession={deleteSession}
            onToggleAutoSwitch={toggleAutoSwitch}
            onUpdateSettings={(partial) => {
              if (!authUserRef.current || !isAdminRef.current) return;
              updateSettings(partial);
            }}
            onGenerateMonthSessions={generateMonthSessions}
            onImportState={(next) => {
              if (!authUserRef.current || !isAdminRef.current) return;
              const sanitized = sanitizeImportedAppState(next);
              if (!sanitized) return;
              commitState(() => sanitized);
            }}
            onImportParsedColumns={importParsedColumns}
            theme={theme}
            accent={accent}
            roomId={roomId}
            authUser={authUser}
            isAdmin={isAdmin}
            isOwnerAdmin={isOwnerAdmin(authUser)}
            syncStatus={syncStatus}
            syncError={syncError}
            lastSyncedAt={lastSyncedAt}
            hasUnsyncedChanges={hasUnsyncedChanges}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            onForceSync={handleForceSync}
            onDiscardUnsynced={handleDiscardUnsynced}
          />
        )}
      </Suspense>
    </div>
  );
}

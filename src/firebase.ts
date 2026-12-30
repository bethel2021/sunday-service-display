import {initializeApp} from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {SANCTUARY_BACKDROP_URL} from './data/defaults';
import {AppState} from './types/roster';
import {
  CLOUD_BACKDROP_REGEX,
  makeCloudBackdropMarker,
  MAX_BACKDROP_DATA_URL_LENGTH,
  parseImageDataUrlMime,
} from './utils/image';
import {sanitizeImportedAppState, saveCachedBackdrop} from './utils/storage';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const BOOTSTRAPPED_ADMIN_EMAIL = 'chinarenzhian@gmail.com';
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Startup connectivity verification
export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function getActiveRoomId(): string {
  try {
    const raw = new URLSearchParams(window.location.search).get('room')?.trim();
    if (raw && VALID_ID_REGEX.test(raw)) return raw;
  } catch {
    // Fallback to default
  }
  return 'main';
}

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({prompt: 'select_account'});
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export interface AuthErrorDetails {
  code: string;
  message: string;
  isUnauthorizedDomain: boolean;
  isPopupBlocked: boolean;
  hostname: string;
}

export function formatAuthErrorMessage(err: unknown): AuthErrorDetails {
  const rawCode =
    typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string'
      ? err.code
      : '';
  const rawMsg = err instanceof Error ? err.message : String(err);
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';

  if (rawCode === 'auth/unauthorized-domain' || rawMsg.includes('unauthorized-domain')) {
    return {
      code: 'auth/unauthorized-domain',
      message: `当前域名（${hostname || '当前网址'}）尚未加入 Firebase 登录白名单。请打开 Firebase 控制台（项目：${firebaseConfig.projectId}）→ Authentication → Settings → Authorized domains → Add domain，添加该域名后重试。`,
      isUnauthorizedDomain: true,
      isPopupBlocked: false,
      hostname,
    };
  }
  if (rawCode === 'auth/popup-blocked' || rawMsg.includes('popup-blocked')) {
    return {
      code: 'auth/popup-blocked',
      message: '浏览器拦截了 Google 登录弹窗。请允许本网站弹出窗口，或改用系统浏览器（Chrome / Edge / Safari）打开后重试。',
      isUnauthorizedDomain: false,
      isPopupBlocked: true,
      hostname,
    };
  }
  if (rawCode === 'auth/popup-closed-by-user' || rawCode === 'auth/cancelled-popup-request') {
    return {
      code: rawCode,
      message: '登录窗口已关闭，如需管理云端名单请重新点击「管理员登录」。',
      isUnauthorizedDomain: false,
      isPopupBlocked: false,
      hostname,
    };
  }
  if (rawCode === 'auth/network-request-failed') {
    return {
      code: rawCode,
      message: '网络连接失败，无法连接 Google 登录服务。请检查网络后重试。',
      isUnauthorizedDomain: false,
      isPopupBlocked: false,
      hostname,
    };
  }
  if (
    rawCode === 'auth/operation-not-supported-in-this-environment' ||
    rawCode === 'auth/web-storage-unsupported'
  ) {
    return {
      code: rawCode,
      message: '当前内置浏览器不支持弹窗登录，请复制网址到 Chrome、Edge 或 Safari 浏览器中打开。',
      isUnauthorizedDomain: false,
      isPopupBlocked: true,
      hostname,
    };
  }
  if (rawCode === 'auth/operation-not-allowed') {
    return {
      code: rawCode,
      message: `Firebase 项目（${firebaseConfig.projectId}）尚未启用 Google 登录方式，请在 Authentication → Sign-in method 中开启 Google。`,
      isUnauthorizedDomain: false,
      isPopupBlocked: false,
      hostname,
    };
  }

  return {
    code: rawCode || 'unknown',
    message: `登录未完成（${rawCode || rawMsg || '未知错误'}）。`,
    isUnauthorizedDomain: false,
    isPopupBlocked: false,
    hostname,
  };
}

function isGoogleVerifiedUser(user: User | null): user is User {
  if (!user || !user.emailVerified) return false;
  return user.providerData.some((p) => p.providerId === 'google.com');
}

export function isOwnerAdmin(user: User | null): boolean {
  if (!isGoogleVerifiedUser(user)) return false;
  return user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
}

export async function checkUserIsAdmin(user: User | null): Promise<boolean> {
  if (!isGoogleVerifiedUser(user)) return false;
  if (isOwnerAdmin(user)) {
    return true;
  }
  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

function clampString(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.slice(0, maxLen) : '';
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : fallback;
  return Math.min(max, Math.max(min, n));
}

// Sanitize payload strictly matching firebase-blueprint.json & firestore.rules constraints
export function sanitizeStateForCloud(state: AppState, user: User) {
  const rawBackdrop = state.settings.backdropImageUrl || SANCTUARY_BACKDROP_URL;
  const isSafeBackdrop =
    (CLOUD_BACKDROP_REGEX.test(rawBackdrop) || /^(\.?\/|https?:\/\/)/.test(rawBackdrop)) &&
    !rawBackdrop.startsWith('data:');
  const safeBackdropUrl = isSafeBackdrop
    ? clampString(rawBackdrop, 512)
    : SANCTUARY_BACKDROP_URL;

  const safeAnnouncements = state.profile.announcements
    .map((a) => clampString(a.trim(), 400))
    .filter(Boolean)
    .slice(0, 20);

  const safeSessions = state.sessions.slice(0, 12).map((session) => ({
    id: VALID_ID_REGEX.test(session.id) ? session.id : 'session-main',
    name: clampString(session.name, 80),
    timeRange: clampString(session.timeRange, 80),
    location: clampString(session.location, 80),
    dateLabel: clampString(session.dateLabel, 80),
    serviceDate:
      typeof session.serviceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(session.serviceDate)
        ? session.serviceDate
        : '',
    sermonTitle: clampString(session.sermonTitle || '', 120),
    speaker: clampString(session.speaker || '', 80),
    groups: session.groups.slice(0, 20).map((group) => ({
      id: VALID_ID_REGEX.test(group.id) ? group.id : 'g-main',
      name: clampString(group.name, 80),
      subtitle: clampString(group.subtitle || '', 160),
      roles: group.roles.slice(0, 60).map((role) => ({
        id: VALID_ID_REGEX.test(role.id) ? role.id : 'r-item',
        title: clampString(role.title, 80),
        leader: clampString(role.leader, 200),
        members: [],
        note: '',
        status: 'confirmed' as const,
      })),
    })),
  }));

  const safeActiveId =
    safeSessions.some((s) => s.id === state.activeSessionId)
      ? state.activeSessionId
      : safeSessions[0]?.id || 'session-sunday';

  return {
    profile: {
      name: clampString(state.profile.name, 120),
      eventTitle: clampString(state.profile.eventTitle, 160),
      scripture: clampString(state.profile.scripture, 400),
      scriptureRef: clampString(state.profile.scriptureRef, 80),
      announcements: safeAnnouncements,
    },
    sessions: safeSessions,
    activeSessionId: safeActiveId,
    settings: {
      themeId: state.settings.themeId,
      customAccent: state.settings.customAccent
        ? clampString(state.settings.customAccent, 32)
        : null,
      useBackdropImage: Boolean(state.settings.useBackdropImage),
      backdropImageUrl: safeBackdropUrl,
      backdropOpacity: clampNumber(state.settings.backdropOpacity, 0, 0.6, 0.14),
      layoutMode: state.settings.layoutMode,
      gridColumns: clampNumber(state.settings.gridColumns, 1, 4, 2) as 2 | 3 | 4,
      spotlightPerPage: clampNumber(state.settings.spotlightPerPage, 1, 4, 2) as 1 | 2 | 3,
      fontStyle: state.settings.fontStyle,
      fontScale: clampNumber(state.settings.fontScale, 0.5, 2.0, 1),
      density: state.settings.density,
      cardCorner: state.settings.cardCorner,
      cardSurfaceStyle: state.settings.cardSurfaceStyle,
      showScripture: Boolean(state.settings.showScripture),
      showClock: Boolean(state.settings.showClock),
      showSermonInfo: Boolean(state.settings.showSermonInfo),
      showGroupSubtitle: Boolean(state.settings.showGroupSubtitle),
      showRoleNotes: Boolean(state.settings.showRoleNotes),
      showRoleStatus: Boolean(state.settings.showRoleStatus),
      highlightUnfilled: Boolean(state.settings.highlightUnfilled),
      showScrollFade: Boolean(state.settings.showScrollFade),
      showTicker: Boolean(state.settings.showTicker),
      tickerSpeed: clampNumber(state.settings.tickerSpeed, 10, 180, 54),
      scrollMode: state.settings.scrollMode,
      scrollSpeed: clampNumber(state.settings.scrollSpeed, 4, 200, 26),
      pauseOnHover: Boolean(state.settings.pauseOnHover),
      pagedIntervalSec: clampNumber(state.settings.pagedIntervalSec, 2, 120, 10),
      isAutoScrollPaused: Boolean(state.settings.isAutoScrollPaused),
      autoHideControls: Boolean(state.settings.autoHideControls),
      showHeaderDivider: Boolean(state.settings.showHeaderDivider),
      autoSwitchByDate: state.settings.autoSwitchByDate !== false,
    },
    updatedAt: serverTimestamp(),
    updatedByUid: user.uid,
    updatedByName: clampString(user.displayName || '同工管理员', 120),
  };
}

export interface CloudRosterPayload {
  state: AppState;
  updatedByName: string;
  updatedAtMs: number;
}

export function subscribeCloudRoster(
  roomId: string,
  onData: (payload: CloudRosterPayload | null) => void,
  onError: (err: unknown) => void
): () => void {
  const path = `rosters/${roomId}`;
  const docRef = doc(db, 'rosters', roomId);
  return onSnapshot(
    docRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      const data = snapshot.data();
      if (!data || !Array.isArray(data.sessions) || data.sessions.length === 0) {
        onData(null);
        return;
      }
      const ts = data.updatedAt as Timestamp | undefined;
      const updatedAtMs = ts && typeof ts.toMillis === 'function' ? ts.toMillis() : Date.now();
      const rawBackdrop =
        typeof data.settings?.backdropImageUrl === 'string'
          ? data.settings.backdropImageUrl
          : SANCTUARY_BACKDROP_URL;
      const normalizedBackdrop = rawBackdrop.startsWith('/src/assets/')
        ? `.${rawBackdrop}`
        : rawBackdrop;
      const sanitized = sanitizeImportedAppState({
        profile: data.profile,
        sessions: data.sessions,
        activeSessionId: data.activeSessionId,
        settings: {
          ...(data.settings && typeof data.settings === 'object' ? data.settings : {}),
          backdropImageUrl: normalizedBackdrop,
          autoSwitchByDate:
            typeof data.settings?.autoSwitchByDate === 'boolean'
              ? data.settings.autoSwitchByDate
              : true,
        },
        updatedAt: updatedAtMs,
      });
      if (!sanitized) {
        onData(null);
        return;
      }
      onData({
        state: sanitized,
        updatedByName: typeof data.updatedByName === 'string' ? data.updatedByName : '',
        updatedAtMs,
      });
    },
    (error) => {
      console.error('Roster snapshot error:', path, error);
      onError(error);
    }
  );
}

export async function fetchCloudBackdrop(roomId: string): Promise<string | null> {
  const path = `rosters/${roomId}/assets/backdrop`;
  try {
    const snap = await getDoc(doc(db, 'rosters', roomId, 'assets', 'backdrop'));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (
      typeof data?.dataUrl === 'string' &&
      data.dataUrl.length <= MAX_BACKDROP_DATA_URL_LENGTH &&
      parseImageDataUrlMime(data.dataUrl)
    ) {
      return data.dataUrl;
    }
    return null;
  } catch (error) {
    console.error('Backdrop fetch error:', path, error);
    return null;
  }
}

export async function saveCloudRoster(
  roomId: string,
  state: AppState,
  user: User
): Promise<string> {
  const path = `rosters/${roomId}`;
  const docRef = doc(db, 'rosters', roomId);
  const rawBackdrop = state.settings.backdropImageUrl || SANCTUARY_BACKDROP_URL;
  const isLocalDataImage = rawBackdrop.startsWith('data:');

  if (isLocalDataImage) {
    const mimeType = parseImageDataUrlMime(rawBackdrop);
    if (!mimeType || rawBackdrop.length > MAX_BACKDROP_DATA_URL_LENGTH) {
      throw new Error('自定义背景图格式不受支持或体积超过限制，请重新上传压缩');
    }
    const version = String(Date.now());
    const marker = makeCloudBackdropMarker(version);
    const payload = sanitizeStateForCloud(
      {
        ...state,
        settings: {
          ...state.settings,
          backdropImageUrl: marker,
        },
      },
      user
    );
    const assetRef = doc(db, 'rosters', roomId, 'assets', 'backdrop');
    try {
      const batch = writeBatch(db);
      batch.set(docRef, payload);
      batch.set(assetRef, {
        dataUrl: rawBackdrop,
        mimeType,
        updatedAt: serverTimestamp(),
        updatedByUid: user.uid,
      });
      await batch.commit();
      saveCachedBackdrop(roomId, version, rawBackdrop);
      return marker;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${path} (+ assets/backdrop)`);
    }
  }

  const payload = sanitizeStateForCloud(state, user);
  try {
    await setDoc(docRef, payload);
    return payload.settings.backdropImageUrl;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function grantAdminAccess(
  targetUid: string,
  displayName: string,
  currentUser: User
): Promise<void> {
  if (!isOwnerAdmin(currentUser)) {
    throw new Error('仅唯一主管理员账号可授予协同编辑权限');
  }
  const cleanUid = targetUid.trim();
  if (!VALID_ID_REGEX.test(cleanUid)) {
    throw new Error('无效的用户 UID 格式');
  }
  if (cleanUid === currentUser.uid) {
    throw new Error('主管理员账号已拥有最高权限，无需重复添加');
  }
  const path = `admins/${cleanUid}`;
  try {
    await setDoc(doc(db, 'admins', cleanUid), {
      displayName: clampString(displayName.trim() || '授权同工', 100),
      addedAt: serverTimestamp(),
      addedByUid: currentUser.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

const VISITOR_DEVICE_ID_KEY = 'sunday_visitor_device_id_v1';

function createFallbackRandomSeed(): string {
  const parts = [
    Date.now().toString(36),
    Math.random().toString(36).slice(2, 12),
    Math.random().toString(36).slice(2, 12),
  ];
  return parts.join('').replace(/[^a-zA-Z0-9]/g, '').slice(0, 32).padEnd(24, '0');
}

function fallbackHex32(input: string): string {
  // Deterministic 128-bit (32 lowercase hex) mix for environments without crypto.subtle
  const seeds = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
  const primes = [0x01000193, 0x27d4eb2f, 0x165667b1, 0x9e3779b1];
  const lanes = [...seeds];
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    for (let j = 0; j < 4; j++) {
      let h = lanes[j] ^ (ch + j * 31 + i);
      h = Math.imul(h, primes[j]);
      lanes[j] = (h ^ (h >>> 15)) >>> 0;
    }
  }
  return lanes
    .map((lane) => {
      let h = lane;
      h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
      h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
      return ((h ^ (h >>> 16)) >>> 0).toString(16).padStart(8, '0');
    })
    .join('');
}

async function getOrCreateVisitorDeviceHash(scope: string): Promise<string> {
  const generateSeed = (): string => {
    try {
      if (typeof globalThis.crypto?.getRandomValues === 'function') {
        const buf = new Uint8Array(16);
        globalThis.crypto.getRandomValues(buf);
        return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch {
      // Fall through to non-crypto seed
    }
    return createFallbackRandomSeed();
  };

  let seed = '';
  try {
    seed = localStorage.getItem(VISITOR_DEVICE_ID_KEY) || '';
    if (!/^[a-zA-Z0-9_-]{16,64}$/.test(seed)) {
      seed = generateSeed();
      localStorage.setItem(VISITOR_DEVICE_ID_KEY, seed);
    }
  } catch {
    seed = generateSeed();
  }

  const raw = `${scope}|${seed}`;
  try {
    if (
      typeof globalThis.crypto?.subtle?.digest === 'function' &&
      typeof TextEncoder === 'function'
    ) {
      const encoded = new TextEncoder().encode(raw);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 32);
    }
  } catch {
    // Fall through to pure-JS 32-hex hash (non-HTTPS or older WebViews)
  }
  return fallbackHex32(raw);
}

/**
 * Fallback visitor counter used when the Express `/api/visit` endpoint is unavailable
 * (e.g., static hosting or an un-republished preview). Persists directly to Firestore
 * using an atomic writeBatch matching `firestore.rules`.
 */
export async function trackWeeklyVisitViaFirestore(
  roomId: string,
  cycle: {
    cycleKey: string;
    sessionName: string;
    serviceDate: string;
    windowStart: string;
    windowEnd: string;
  }
): Promise<{
  visitorNumber: number;
  totalCount: number;
  isNewVisitor: boolean;
  cycleKey: string;
  sessionName: string;
  serviceDate: string;
  windowStart: string;
  windowEnd: string;
} | null> {
  if (!VALID_ID_REGEX.test(roomId) || !VALID_ID_REGEX.test(cycle.cycleKey)) {
    return null;
  }

  const safeWindowStart = /^\d{4}-\d{2}-\d{2}$/.test(cycle.windowStart) ? cycle.windowStart : '';
  const safeWindowEnd = /^\d{4}-\d{2}-\d{2}$/.test(cycle.windowEnd) ? cycle.windowEnd : '';

  let visitorHash: string;
  try {
    visitorHash = await getOrCreateVisitorDeviceHash(`${roomId}|${cycle.cycleKey}`);
  } catch (err) {
    console.warn('Visitor hash generation failed:', err instanceof Error ? err.message : String(err));
    return null;
  }

  const cycleRef = doc(db, 'rosters', roomId, 'visitorStats', cycle.cycleKey);
  const visitorRef = doc(
    db,
    'rosters',
    roomId,
    'visitorStats',
    cycle.cycleKey,
    'visitors',
    visitorHash
  );

  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const [visitorSnap, cycleSnap] = await Promise.all([getDoc(visitorRef), getDoc(cycleRef)]);
      if (visitorSnap.exists()) {
        const num = Math.max(1, Math.floor(Number(visitorSnap.data()?.number) || 1));
        const total = Math.max(
          num,
          cycleSnap.exists() ? Math.floor(Number(cycleSnap.data()?.count) || num) : num
        );
        return {
          visitorNumber: num,
          totalCount: total,
          isNewVisitor: false,
          ...cycle,
          windowStart: safeWindowStart,
          windowEnd: safeWindowEnd,
        };
      }

      const currentCount = cycleSnap.exists()
        ? Math.max(0, Math.floor(Number(cycleSnap.data()?.count) || 0))
        : 0;
      const nextCount = currentCount + 1;

      const batch = writeBatch(db);
      batch.set(cycleRef, {
        count: nextCount,
        windowStart: safeWindowStart,
        windowEnd: safeWindowEnd,
        updatedAt: serverTimestamp(),
      });
      batch.set(visitorRef, {
        number: nextCount,
        createdAt: serverTimestamp(),
      });
      await batch.commit();

      return {
        visitorNumber: nextCount,
        totalCount: nextCount,
        isNewVisitor: true,
        ...cycle,
        windowStart: safeWindowStart,
        windowEnd: safeWindowEnd,
      };
    } catch (err) {
      if (attempt === 3) {
        console.warn(
          'Visitor Firestore fallback failed:',
          err instanceof Error ? err.message : String(err)
        );
        return null;
      }
      await new Promise((r) => setTimeout(r, 80 * (attempt + 1)));
    }
  }
  return null;
}

import 'dotenv/config';
import express, {type NextFunction, type Request, type Response} from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {GoogleGenAI} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseAppletConfig {
  apiKey: string;
  projectId: string;
  firestoreDatabaseId: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf-8');
  return JSON.parse(raw) as FirebaseAppletConfig;
}

const firebaseConfig = loadFirebaseConfig();
const OWNER_ADMIN_EMAIL = 'chinarenzhian@gmail.com';
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const VALID_UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const PARSE_RATE_WINDOW_MS = 60_000;
const PARSE_RATE_MAX_REQUESTS = 10;
const VISIT_RATE_WINDOW_MS = 60_000;
const VISIT_RATE_MAX_REQUESTS = 120;
const FIRESTORE_FETCH_TIMEOUT_MS = 5_000;
const AUTO_SWITCH_LEAD_DAYS = 4;
const VALID_ROOM_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const GEMINI_TIMEOUT_MS = 60_000;

const parseRateBuckets = new Map<string, number[]>();
const visitRateBuckets = new Map<string, number[]>();

const VISITOR_HMAC_SECRET =
  process.env.VISITOR_HASH_SECRET?.trim() ||
  `sunday-roster-visitor-v1:${firebaseConfig.projectId}:${firebaseConfig.firestoreDatabaseId || '(default)'}`;

function extractClientIp(req: Request): string {
  const raw = req.ip || req.socket.remoteAddress || '';
  return raw.replace(/^::ffff:/i, '').trim().slice(0, 64);
}

function hashVisitorToken(scope: string, ip: string): string {
  return crypto
    .createHmac('sha256', VISITOR_HMAC_SECRET)
    .update(`${scope}|${ip || 'unknown'}`)
    .digest('hex')
    .slice(0, 32);
}

function checkVisitRateLimit(ipHash: string): boolean {
  const now = Date.now();
  const cutoff = now - VISIT_RATE_WINDOW_MS;
  const history = (visitRateBuckets.get(ipHash) ?? []).filter((ts) => ts > cutoff);
  if (history.length >= VISIT_RATE_MAX_REQUESTS) {
    visitRateBuckets.set(ipHash, history);
    return false;
  }
  history.push(now);
  visitRateBuckets.set(ipHash, history);
  if (visitRateBuckets.size > 500) {
    for (const [key, timestamps] of visitRateBuckets.entries()) {
      const alive = timestamps.filter((ts) => ts > cutoff);
      if (alive.length === 0) visitRateBuckets.delete(key);
      else visitRateBuckets.set(key, alive);
    }
  }
  return true;
}

function parseUtcMidnight(iso: string): Date | null {
  const m = ISO_DATE_REGEX.exec(iso.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return dt;
}

function formatUtcISO(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysISO(iso: string, delta: number): string {
  const dt = parseUtcMidnight(iso);
  if (!dt) return '';
  dt.setUTCDate(dt.getUTCDate() + delta);
  return formatUtcISO(dt);
}

function diffDaysISO(fromISO: string, toISO: string): number {
  const a = parseUtcMidnight(fromISO);
  const b = parseUtcMidnight(toISO);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

function resolveTrustedTodayISO(clientTodayRaw: unknown): string {
  const nowUtc = new Date();
  const serverToday = formatUtcISO(nowUtc);
  if (typeof clientTodayRaw !== 'string') return serverToday;
  const candidate = clientTodayRaw.trim();
  if (!parseUtcMidnight(candidate)) return serverToday;
  const delta = Math.abs(diffDaysISO(serverToday, candidate));
  return delta <= 1 ? candidate : serverToday;
}

interface FirestoreFieldValue {
  stringValue?: string;
  integerValue?: string;
  booleanValue?: boolean;
  mapValue?: {fields?: Record<string, FirestoreFieldValue>};
  arrayValue?: {values?: FirestoreFieldValue[]};
}

interface FirestoreDoc {
  name?: string;
  fields?: Record<string, FirestoreFieldValue>;
  updateTime?: string;
}

interface ResolvedCycle {
  cycleKey: string;
  sessionName: string;
  serviceDate: string;
  windowStart: string;
  windowEnd: string;
}

function getFirestoreBaseUrl(): string {
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents`;
}

function getFirestoreDocPath(relativePath: string): string {
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `projects/${firebaseConfig.projectId}/databases/${dbId}/documents/${relativePath}`;
}

function resolveWeeklyCycleFromRosterDoc(
  docData: FirestoreDoc,
  todayISO: string
): ResolvedCycle | null {
  const fields = docData.fields;
  if (!fields) return null;

  const autoSwitchVal = fields.settings?.mapValue?.fields?.autoSwitchByDate;
  const autoSwitchByDate = autoSwitchVal?.booleanValue !== false;
  const activeSessionId = fields.activeSessionId?.stringValue || '';

  const rawSessions = fields.sessions?.arrayValue?.values ?? [];
  const sessions = rawSessions
    .map((v) => {
      const f = v.mapValue?.fields;
      if (!f) return null;
      const id = f.id?.stringValue?.trim() || '';
      const name = f.name?.stringValue?.trim() || '主日崇拜';
      const serviceDate = f.serviceDate?.stringValue?.trim() || '';
      if (!id) return null;
      return {id, name, serviceDate: parseUtcMidnight(serviceDate) ? serviceDate : ''};
    })
    .filter((s): s is {id: string; name: string; serviceDate: string} => s !== null);

  if (sessions.length === 0) return null;

  if (autoSwitchByDate) {
    const dated = sessions
      .filter((s) => Boolean(s.serviceDate))
      .map((s) => ({...s, daysUntil: diffDaysISO(todayISO, s.serviceDate)}))
      .sort((a, b) => a.serviceDate.localeCompare(b.serviceDate));

    if (dated.length > 0) {
      const nextFuture = dated.find((item) => item.daysUntil > AUTO_SWITCH_LEAD_DAYS) || null;
      const inWindow = dated.find(
        (item) => item.daysUntil >= 0 && item.daysUntil <= AUTO_SWITCH_LEAD_DAYS
      );
      const past = dated.filter((item) => item.daysUntil < 0);
      const chosen = inWindow || (past.length > 0 ? past[past.length - 1] : dated[0]);
      const windowStart = addDaysISO(chosen.serviceDate, -AUTO_SWITCH_LEAD_DAYS);
      const windowEnd = nextFuture
        ? addDaysISO(nextFuture.serviceDate, -(AUTO_SWITCH_LEAD_DAYS + 1))
        : addDaysISO(chosen.serviceDate, 6 - AUTO_SWITCH_LEAD_DAYS);

      return {
        cycleKey: chosen.serviceDate,
        sessionName: chosen.name,
        serviceDate: chosen.serviceDate,
        windowStart,
        windowEnd,
      };
    }
  }

  const fallback = sessions.find((s) => s.id === activeSessionId) || sessions[0];
  const rawKey = fallback.serviceDate || fallback.id;
  const cycleKey = VALID_ROOM_ID_REGEX.test(rawKey) ? rawKey : 'current';
  return {
    cycleKey,
    sessionName: fallback.name,
    serviceDate: fallback.serviceDate,
    windowStart: fallback.serviceDate ? addDaysISO(fallback.serviceDate, -AUTO_SWITCH_LEAD_DAYS) : '',
    windowEnd: fallback.serviceDate
      ? addDaysISO(fallback.serviceDate, 6 - AUTO_SWITCH_LEAD_DAYS)
      : '',
  };
}

async function fetchFirestoreDoc(
  relativePath: string,
  transaction?: string
): Promise<{doc: FirestoreDoc | null; status: number}> {
  const url = new URL(`${getFirestoreBaseUrl()}/${relativePath}`);
  if (transaction) url.searchParams.set('transaction', transaction);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url.toString(), {
        method: 'GET',
        signal: AbortSignal.timeout(FIRESTORE_FETCH_TIMEOUT_MS),
      });
      if (res.status === 404) return {doc: null, status: 404};
      if (res.ok) return {doc: (await res.json()) as FirestoreDoc, status: res.status};
      if (attempt === 0 && res.status >= 500) {
        await new Promise((r) => setTimeout(r, 150));
        continue;
      }
      return {doc: null, status: res.status};
    } catch (err) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 150));
        continue;
      }
      console.warn('fetchFirestoreDoc failed:', err instanceof Error ? err.message : String(err));
      return {doc: null, status: 0};
    }
  }
  return {doc: null, status: 0};
}

async function recordUniqueWeeklyVisit(
  roomId: string,
  cycle: ResolvedCycle,
  visitorHash: string
): Promise<{visitorNumber: number; totalCount: number; isNewVisitor: boolean} | null> {
  const baseUrl = getFirestoreBaseUrl();
  const cycleRel = `rosters/${encodeURIComponent(roomId)}/visitorStats/${encodeURIComponent(cycle.cycleKey)}`;
  const visitorRel = `${cycleRel}/visitors/${encodeURIComponent(visitorHash)}`;

  const cycleName = getFirestoreDocPath(`rosters/${roomId}/visitorStats/${cycle.cycleKey}`);
  const visitorName = getFirestoreDocPath(
    `rosters/${roomId}/visitorStats/${cycle.cycleKey}/visitors/${visitorHash}`
  );

  // Optimistic atomic commit loop (Firestore :beginTransaction requires auth, while :commit
  // with currentDocument exists/updateTime preconditions enforces full atomicity via rules).
  for (let attempt = 0; attempt < 6; attempt++) {
    const [curVisitor, curCycle] = await Promise.all([
      fetchFirestoreDoc(visitorRel),
      fetchFirestoreDoc(cycleRel),
    ]);

    if (curVisitor.doc) {
      const num = Number(curVisitor.doc.fields?.number?.integerValue || '1');
      const total = Math.max(num, Number(curCycle.doc?.fields?.count?.integerValue || String(num)));
      return {visitorNumber: num, totalCount: total, isNewVisitor: false};
    }
    if (curVisitor.status !== 404 && curVisitor.status !== 200) {
      await new Promise((r) => setTimeout(r, 120 * (attempt + 1)));
      continue;
    }
    if (curCycle.status !== 404 && curCycle.status !== 200) {
      await new Promise((r) => setTimeout(r, 120 * (attempt + 1)));
      continue;
    }

    const currentCount = curCycle.doc
      ? Math.max(0, Number(curCycle.doc.fields?.count?.integerValue || '0'))
      : 0;
    const nextCount = currentCount + 1;

    const cycleWrite: Record<string, unknown> = {
      update: {
        name: cycleName,
        fields: {
          count: {integerValue: String(nextCount)},
          windowStart: {stringValue: cycle.windowStart},
          windowEnd: {stringValue: cycle.windowEnd},
        },
      },
      updateTransforms: [{fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME'}],
    };
    if (!curCycle.doc) {
      cycleWrite.currentDocument = {exists: false};
    } else if (curCycle.doc.updateTime) {
      cycleWrite.currentDocument = {updateTime: curCycle.doc.updateTime};
    }

    const visitorWrite = {
      update: {
        name: visitorName,
        fields: {
          number: {integerValue: String(nextCount)},
        },
      },
      currentDocument: {exists: false},
      updateTransforms: [{fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME'}],
    };

    let commitRes: globalThis.Response;
    try {
      commitRes = await fetch(`${baseUrl}:commit`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({writes: [cycleWrite, visitorWrite]}),
        signal: AbortSignal.timeout(FIRESTORE_FETCH_TIMEOUT_MS),
      });
    } catch (err) {
      if (attempt === 5) {
        console.warn('recordUniqueWeeklyVisit fetch error:', err instanceof Error ? err.message : String(err));
        return null;
      }
      await new Promise((r) => setTimeout(r, 100 * (attempt + 1)));
      continue;
    }

    if (commitRes.ok) {
      return {visitorNumber: nextCount, totalCount: nextCount, isNewVisitor: true};
    }

    const errText = attempt === 5 ? await commitRes.text().catch(() => '') : '';
    if (
      commitRes.status !== 409 &&
      commitRes.status !== 400 &&
      commitRes.status !== 412 &&
      commitRes.status < 500
    ) {
      console.warn('recordUniqueWeeklyVisit commit status:', commitRes.status, errText.slice(0, 200));
      return null;
    }
    if (attempt === 5) {
      console.warn('recordUniqueWeeklyVisit exhausted retries:', commitRes.status, errText.slice(0, 200));
      return null;
    }
    await new Promise((r) => setTimeout(r, 70 * (attempt + 1) + Math.floor(Math.random() * 70)));
  }

  return null;
}

function checkParseRateLimit(uid: string): boolean {
  const now = Date.now();
  const cutoff = now - PARSE_RATE_WINDOW_MS;
  const history = (parseRateBuckets.get(uid) ?? []).filter((ts) => ts > cutoff);
  if (history.length >= PARSE_RATE_MAX_REQUESTS) {
    parseRateBuckets.set(uid, history);
    return false;
  }
  history.push(now);
  parseRateBuckets.set(uid, history);
  // Periodically prune stale buckets to keep memory bounded
  if (parseRateBuckets.size > 200) {
    for (const [key, timestamps] of parseRateBuckets.entries()) {
      const alive = timestamps.filter((ts) => ts > cutoff);
      if (alive.length === 0) parseRateBuckets.delete(key);
      else parseRateBuckets.set(key, alive);
    }
  }
  return true;
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
});

interface VerifiedAdmin {
  uid: string;
  email: string;
}

async function verifyAdminRequest(req: Request): Promise<VerifiedAdmin | null> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    console.warn('verifyAdminRequest: missing Bearer header');
    return null;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 8192) {
    console.warn('verifyAdminRequest: invalid token length');
    return null;
  }

  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({idToken}),
      }
    );
    if (!lookupRes.ok) {
      console.warn('verifyAdminRequest: accounts:lookup status', lookupRes.status);
      return null;
    }

    const lookupData = (await lookupRes.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        providerUserInfo?: Array<{providerId?: string}>;
      }>;
    };

    const user = lookupData.users?.[0];
    if (!user?.localId || !user.email || !user.emailVerified) {
      console.warn('verifyAdminRequest: missing/unverified user');
      return null;
    }
    const isGoogleProvider = Array.isArray(user.providerUserInfo)
      ? user.providerUserInfo.some((p) => p.providerId === 'google.com')
      : false;
    if (!isGoogleProvider) {
      console.warn('verifyAdminRequest: non-google provider');
      return null;
    }

    if (user.email.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase()) {
      return {uid: user.localId, email: user.email};
    }

    if (!VALID_UID_REGEX.test(user.localId)) return null;
    const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
    const adminDocUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(dbId)}/documents/admins/${encodeURIComponent(user.localId)}`;

    const adminRes = await fetch(adminDocUrl, {
      method: 'GET',
      headers: {Authorization: `Bearer ${idToken}`},
    });
    if (!adminRes.ok) {
      console.warn('verifyAdminRequest: admin doc check status', adminRes.status);
      return null;
    }

    return {uid: user.localId, email: user.email};
  } catch (err) {
    console.error('Admin verification failed:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = unfenced.indexOf('{');
  const end = unfenced.lastIndexOf('}');
  if (start !== -1 && end > start) {
    return unfenced.slice(start, end + 1);
  }
  return unfenced;
}

function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.replace(/\s+/g, ' ').trim();
  if (/^[-—–―/\\]+$/.test(trimmed) || trimmed === '无') return '';
  return trimmed.slice(0, maxLen);
}

const SCHOOL_TITLE_SET = new Set([
  '小小班',
  '小班',
  '中班',
  '大班',
  '初中班',
  '高中班',
  '以斯拉团契',
  '雅歌团契',
]);

function classifyRoleGroup(title: string, modelGroup: unknown): 'main' | 'school' {
  const clean = title.trim();
  if (clean === '外派同工' || clean === '献诗' || clean === '证道' || clean === '司会' || clean === '领唱' || clean === '司琴' || clean === '司鼓' || clean === '读经' || clean === '音控' || clean === '接待') {
    return 'main';
  }
  if (SCHOOL_TITLE_SET.has(clean) || /团契|主日学|[大小初中高]班$/.test(clean)) {
    return 'school';
  }
  return modelGroup === 'school' ? 'school' : 'main';
}

const ROSTER_MATRIX_SCHEMA = {
  type: 'object',
  properties: {
    churchName: {type: 'string'},
    title: {type: 'string'},
    year: {type: 'integer'},
    month: {type: 'integer'},
    scripture: {type: 'string'},
    scriptureRef: {type: 'string'},
    dates: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          dateLabel: {type: 'string'},
          serviceDate: {type: 'string'},
          note: {type: 'string'},
        },
        required: ['dateLabel', 'serviceDate', 'note'],
      },
    },
    rows: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          group: {type: 'string', enum: ['main', 'school']},
          title: {type: 'string'},
          values: {type: 'array', items: {type: 'string'}},
        },
        required: ['group', 'title', 'values'],
      },
    },
  },
  required: ['churchName', 'title', 'year', 'month', 'scripture', 'scriptureRef', 'dates', 'rows'],
};

const SYSTEM_INSTRUCTION = `严谨识别中文教会主日事工排班表图片，按矩阵JSON输出：
1. dates列出表中全部日期列（含推断的YYYY-MM-DD格式serviceDate，以及备注行对应内容note，无备注填空字符串）。若无法推断年份，serviceDate填空字符串。
2. rows按原表从上到下的顺序（不含备注行）列出每个岗位。
3. group分类：小小班、小班、中班、大班、初中班、高中班、以斯拉团契、雅歌团契及其他主日学班级/团契归为"school"，其余岗位（含外派同工）归为"main"。
4. 每行values数组长度必须严格等于dates长度，按列顺序逐字读取中文姓名；单元格多行姓名用中文顿号「、」合并成一行；保留括弧说明（如"王恩哲 (赛39)"）；横杠、斜杠、"无"或空单元格填空字符串""。
5. 只输出合法JSON，不要编造图片中不存在的内容。`;

function sanitizeParsedRoster(raw: unknown) {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const year = typeof obj.year === 'number' && obj.year > 2000 && obj.year < 2100 ? Math.floor(obj.year) : 0;
  const month = typeof obj.month === 'number' && obj.month >= 1 && obj.month <= 12 ? Math.floor(obj.month) : 0;

  let columns: Array<{
    dateLabel: string;
    serviceDate: string;
    note: string;
    speaker: string;
    roles: Array<{group: 'main' | 'school'; title: string; leader: string}>;
  }> = [];

  if (Array.isArray(obj.dates) && Array.isArray(obj.rows)) {
    const rawDates = obj.dates.slice(0, 12);
    const rawRows = obj.rows.slice(0, 60);

    columns = rawDates
      .map((d, colIdx) => {
        const dc = d && typeof d === 'object' ? (d as Record<string, unknown>) : {};
        const rawDate = typeof dc.serviceDate === 'string' ? dc.serviceDate.trim() : '';
        const serviceDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : '';
        const note = cleanText(dc.note, 120);

        const roles = rawRows
          .map((row) => {
            const r = row && typeof row === 'object' ? (row as Record<string, unknown>) : {};
            const title = cleanText(r.title, 80);
            if (!title || title === '备注') return null;
            const values = Array.isArray(r.values) ? r.values : [];
            const leader = cleanText(values[colIdx], 200);
            const group = classifyRoleGroup(title, r.group);
            return {group, title, leader} as const;
          })
          .filter((item): item is {group: 'main' | 'school'; title: string; leader: string} => item !== null);

        const speaker = roles.find((r) => r.title === '证道')?.leader || '';

        return {
          dateLabel: cleanText(dc.dateLabel, 40) || serviceDate || '主日安排',
          serviceDate,
          note,
          speaker,
          roles,
        };
      })
      .filter((col) => col.roles.length > 0);
  } else if (Array.isArray(obj.columns)) {
    columns = obj.columns
      .slice(0, 12)
      .map((col) => {
        const c = col && typeof col === 'object' ? (col as Record<string, unknown>) : {};
        const rawDate = typeof c.serviceDate === 'string' ? c.serviceDate.trim() : '';
        const serviceDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : '';
        const rawRoles = Array.isArray(c.roles) ? c.roles : [];

        const roles = rawRoles
          .slice(0, 60)
          .map((role) => {
            const r = role && typeof role === 'object' ? (role as Record<string, unknown>) : {};
            const title = cleanText(r.title, 80);
            if (!title || title === '备注') return null;
            const group = classifyRoleGroup(title, r.group);
            const leader = cleanText(r.leader, 200);
            return {group, title, leader} as const;
          })
          .filter((item): item is {group: 'main' | 'school'; title: string; leader: string} => item !== null);

        const speaker = cleanText(c.speaker, 80) || roles.find((r) => r.title === '证道')?.leader || '';

        return {
          dateLabel: cleanText(c.dateLabel, 40) || serviceDate || '主日安排',
          serviceDate,
          note: cleanText(c.note, 120),
          speaker,
          roles,
        };
      })
      .filter((col) => col.roles.length > 0);
  }

  return {
    churchName: cleanText(obj.churchName, 120),
    title: cleanText(obj.title, 160),
    year,
    month,
    scripture: cleanText(obj.scripture, 400),
    scriptureRef: cleanText(obj.scriptureRef, 80),
    columns,
  };
}

async function callGeminiWithRetry(mimeType: string, base64Data: string) {
  const maxAttempts = 2;
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: SYSTEM_INSTRUCTION,
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: base64Data,
          },
          {
            type: 'text',
            text: '识别整张排班表并返回矩阵 JSON。',
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: ROSTER_MATRIX_SCHEMA,
        },
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });
      if (interaction.output_text?.trim()) {
        return interaction.output_text.trim();
      }
      // Fallback: inspect trailing model_output steps if output_text convenience property is absent
      const stepText = (interaction.steps ?? [])
        .filter((s) => s.type === 'model_output')
        .flatMap((s) => ('content' in s && Array.isArray(s.content) ? s.content : []))
        .filter((c): c is {type: 'text'; text: string} => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join('')
        .trim();
      return stepText;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /500|502|503|504|ETIMEDOUT|ECONNRESET|fetch failed/i.test(msg);
      if (!isTransient || attempt === maxAttempts) break;
      await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline security headers (omitting X-Frame-Options so preview embedding works)
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.post(
    '/api/visit',
    express.json({limit: '4kb'}),
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const clientIp = extractClientIp(req);
      const rateKey = hashVisitorToken('rate', clientIp);
      if (!checkVisitRateLimit(rateKey)) {
        res.status(429).json({tracked: false, error: '请求过于频繁'});
        return;
      }

      const body = req.body as {roomId?: unknown; todayISO?: unknown} | undefined;
      const roomId =
        typeof body?.roomId === 'string' && VALID_ROOM_ID_REGEX.test(body.roomId.trim())
          ? body.roomId.trim()
          : 'main';
      const todayISO = resolveTrustedTodayISO(body?.todayISO);

      try {
        const rosterResult = await fetchFirestoreDoc(`rosters/${encodeURIComponent(roomId)}`);
        if (!rosterResult.doc) {
          res.json({tracked: false});
          return;
        }
        const cycle = resolveWeeklyCycleFromRosterDoc(rosterResult.doc, todayISO);
        if (!cycle) {
          res.json({tracked: false});
          return;
        }
        const visitorHash = hashVisitorToken(`${roomId}|${cycle.cycleKey}`, clientIp);
        const result = await recordUniqueWeeklyVisit(roomId, cycle, visitorHash);
        if (!result) {
          res.json({tracked: false});
          return;
        }
        res.json({
          tracked: true,
          visitorNumber: result.visitorNumber,
          totalCount: result.totalCount,
          isNewVisitor: result.isNewVisitor,
          cycleKey: cycle.cycleKey,
          sessionName: cycle.sessionName,
          serviceDate: cycle.serviceDate,
          windowStart: cycle.windowStart,
          windowEnd: cycle.windowEnd,
        });
      } catch (err) {
        console.error('Visitor tracking error:', err instanceof Error ? err.message : String(err));
        res.json({tracked: false});
      }
    }
  );

  app.post(
    '/api/parse-roster-image',
    express.json({limit: '8mb'}),
    async (req: Request, res: Response) => {
      const admin = await verifyAdminRequest(req);
      if (!admin) {
        res.status(401).json({error: '管理员登录状态已过期或无权限，请重新登录后再试'});
        return;
      }

      if (!checkParseRateLimit(admin.uid)) {
        res.status(429).json({error: '操作过于频繁，请等待一分钟后再上传识别'});
        return;
      }

      if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
        res.status(500).json({error: '识别服务尚未配置密钥，请在环境设置中检查 GEMINI_API_KEY'});
        return;
      }

      const body = req.body as {mimeType?: unknown; base64?: unknown} | undefined;
      const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
      const rawBase64 =
        typeof body?.base64 === 'string' ? body.base64.replace(/\s+/g, '') : '';

      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        res.status(400).json({error: '仅支持 JPG、PNG 或 WebP 格式的排班表图片'});
        return;
      }

      if (!rawBase64 || !/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
        res.status(400).json({error: '图片数据格式无效，请重新选择图片'});
        return;
      }

      const padding = rawBase64.endsWith('==') ? 2 : rawBase64.endsWith('=') ? 1 : 0;
      const decodedBytes = Math.floor((rawBase64.length * 3) / 4) - padding;
      if (decodedBytes <= 0 || decodedBytes > MAX_IMAGE_BYTES) {
        res.status(413).json({error: '图片体积过大，请上传小于 6MB 的图片'});
        return;
      }

      const wantsStream = (req.headers.accept || '').includes('text/event-stream');
      let heartbeat: ReturnType<typeof setInterval> | null = null;

      const sendError = (status: number, error: string) => {
        if (res.writableEnded || res.destroyed) return;
        if (wantsStream && res.headersSent) {
          res.write(`event: error\ndata: ${JSON.stringify({status, error})}\n\n`);
          res.end();
        } else if (!res.headersSent) {
          res.status(status).json({error});
        }
      };

      if (wantsStream) {
        res.status(200);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();
        res.write(': connected\n\n');
        heartbeat = setInterval(() => {
          if (!res.writableEnded && !res.destroyed) {
            res.write(': ping\n\n');
          }
        }, 3000);
      }

      const cleanup = () => {
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
      };

      res.on('close', cleanup);

      try {
        let timeoutId: ReturnType<typeof setTimeout> | null = null;
        const jsonText = await Promise.race([
          callGeminiWithRetry(mimeType, rawBase64),
          new Promise<never>((_resolve, reject) => {
            timeoutId = setTimeout(() => reject(new Error('UPSTREAM_TIMEOUT')), GEMINI_TIMEOUT_MS);
          }),
        ]).finally(() => {
          if (timeoutId) clearTimeout(timeoutId);
        });
        if (res.writableEnded || res.destroyed) return;
        if (!jsonText) {
          sendError(502, '未能从图片中识别出表格内容，请确保图片清晰完整');
          return;
        }
        const cleanedJson = extractJsonObject(jsonText);
        const parsedRaw = JSON.parse(cleanedJson) as unknown;
        const result = sanitizeParsedRoster(parsedRaw);
        if (result.columns.length === 0) {
          sendError(422, '未识别到有效的排班岗位行，请更换更清晰的排班表图片');
          return;
        }
        if (wantsStream) {
          res.write(`event: result\ndata: ${JSON.stringify(result)}\n\n`);
          res.end();
        } else {
          res.json(result);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('Roster image parse error:', msg);
        if (/403|PERMISSION_DENIED|API_KEY_INVALID/i.test(msg)) {
          sendError(403, '识别服务密钥无效或无权限，请在 Settings > Secrets 中核对');
          return;
        }
        if (/429|RESOURCE_EXHAUSTED/i.test(msg)) {
          sendError(429, '识别请求过于频繁或额度已满，请稍后再试');
          return;
        }
        if (msg === 'UPSTREAM_TIMEOUT') {
          sendError(504, '识别超时，请裁剪至单周或单月清晰表格后重试');
          return;
        }
        if (err instanceof SyntaxError) {
          sendError(502, '识别结果格式异常，请尝试裁剪至清晰表格区域后重试');
          return;
        }
        sendError(502, '图片识别暂时失败，请稍后重试');
      } finally {
        cleanup();
      }
    }
  );

  // Express JSON parse error guard
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as {type?: string}).type === 'entity.too.large') {
      res.status(413).json({error: '上传的图片体积过大，请裁剪或压缩后再试'});
      return;
    }
    next(err);
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    // Vite 8 still calls transport.connect() on :24678 in middleware mode even with hmr/ws disabled.
    app.get('/@vite/client', async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed?.code) {
          next();
          return;
        }
        const patched = transformed.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled in middleware mode */'
        );
        res.setHeader('Cache-Control', 'no-store');
        res.type('application/javascript').send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({error: '接口不存在'});
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${port} (${isProd ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

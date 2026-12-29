import 'dotenv/config';
import express, {type NextFunction, type Request, type Response} from 'express';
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
const GEMINI_TIMEOUT_MS = 60_000;

const parseRateBuckets = new Map<string, number[]>();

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

  // Baseline security headers (omitting X-Frame-Options so preview embedding works)
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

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
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({error: '接口不存在'});
        return;
      }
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

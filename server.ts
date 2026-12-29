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
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 8192) return null;

  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({idToken}),
      }
    );
    if (!lookupRes.ok) return null;

    const lookupData = (await lookupRes.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        providerUserInfo?: Array<{providerId?: string}>;
      }>;
    };

    const user = lookupData.users?.[0];
    if (!user?.localId || !user.email || !user.emailVerified) return null;
    const isGoogleProvider = Array.isArray(user.providerUserInfo)
      ? user.providerUserInfo.some((p) => p.providerId === 'google.com')
      : false;
    if (!isGoogleProvider) return null;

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
    if (!adminRes.ok) return null;

    return {uid: user.localId, email: user.email};
  } catch (err) {
    console.error('Admin verification failed:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.replace(/\s+/g, ' ').trim();
  if (/^[-—–―/\\]+$/.test(trimmed) || trimmed === '无') return '';
  return trimmed.slice(0, maxLen);
}

const ROSTER_SCHEMA = {
  type: 'object',
  properties: {
    churchName: {type: 'string', description: '教会名称，如 伯特利教会；没有则为空字符串'},
    title: {type: 'string', description: '表格标题，如 2027年1月份主日事工汇总表'},
    year: {type: 'integer', description: '年份，如 2027；无法判断填 0'},
    month: {type: 'integer', description: '月份 1-12；无法判断填 0'},
    scripture: {type: 'string', description: '表格底部经文内容（不含引号和出处）；没有则为空字符串'},
    scriptureRef: {type: 'string', description: '经文出处，如 约书亚记 24:15；没有则为空字符串'},
    columns: {
      type: 'array',
      description: '表格中每一个日期列对应的数据（单日表格则只有 1 项）',
      items: {
        type: 'object',
        properties: {
          dateLabel: {type: 'string', description: '表头日期文字，如 1月31日'},
          serviceDate: {type: 'string', description: '推断出的 YYYY-MM-DD 日期，如 2027-01-31；无法推断则为空字符串'},
          note: {type: 'string', description: '备注行文字，如 圣餐；若为横杠或空则为空字符串'},
          speaker: {type: 'string', description: '该日期证道人姓名；没有则为空字符串'},
          roles: {
            type: 'array',
            description: '按原表从上到下的顺序提取的所有岗位（不含备注行）',
            items: {
              type: 'object',
              properties: {
                group: {
                  type: 'string',
                  enum: ['main', 'school'],
                  description: '主日学班级和团契（如小小班、小班、中班、大班、初中班、高中班、以斯拉团契、雅歌团契）归为 school，其余所有岗位归为 main',
                },
                title: {type: 'string', description: '岗位名称，如 证道、司会、领唱、直播/投影、小小班'},
                leader: {type: 'string', description: '服事人员姓名，多人及多行请全部保留并用中文顿号「、」连接；横杠或空单元格请填空字符串'},
              },
              required: ['group', 'title', 'leader'],
            },
          },
        },
        required: ['dateLabel', 'serviceDate', 'note', 'speaker', 'roles'],
      },
    },
  },
  required: ['churchName', 'title', 'year', 'month', 'scripture', 'scriptureRef', 'columns'],
};

const SYSTEM_INSTRUCTION = `你是一位严谨的中文教会主日事工排班表识别助手。请仔细识别上传的排班表图片，并严格按 JSON schema 输出：
1. 必须逐列提取表格中所有日期列（例如 1月3日、1月10日、1月17日、1月24日、1月31日；若只有一列或单日表格，则只输出 1 列）。
2. 每个单元格里的中文姓名必须逐字核对，宁慢勿错；若一个单元格内有两行或多行姓名（例如领唱、接待、会场卫生），必须完整读取并用中文顿号「、」合并成一行（如 "李信实、蒋宣恩、周妹、陈思思"）。
3. 保留括弧说明（例如读经单元格 "王恩哲 (赛39)" 应完整保留）。
4. 若单元格为空或仅为 "—"、"——"、"-"、"无"、"/"，leader 必须输出空字符串 ""。
5. "备注" 行不要放进 roles，而是放进对应日期列的 note 字段。
6. 把 "证道" 行的姓名同步填入对应日期列的 speaker 字段。
7. group 分类规则：小小班、小班、中班、大班、初中班、高中班、以斯拉团契、雅歌团契及其他主日学班级/团契归为 "school"，其余岗位（证道、司会、领唱、司琴、司鼓、敬拜祷告、纪念祷告、献诗、读经、音控、直播/投影、接待、内场执勤、外场执勤、会场卫生、外派同工等）归为 "main"。
8. 根据表格标题里的年份（如 2027年1月份）和表头日期推算出 YYYY-MM-DD 格式的 serviceDate。
9. 只输出合法 JSON，不要编造图片中不存在的内容。`;

function sanitizeParsedRoster(raw: unknown) {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawColumns = Array.isArray(obj.columns) ? obj.columns : [];

  const columns = rawColumns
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
          const group = r.group === 'school' ? 'school' : 'main';
          const leader = cleanText(r.leader, 200);
          return {group, title, leader} as const;
        })
        .filter((item): item is {group: 'main' | 'school'; title: string; leader: string} => item !== null);

      const speaker = cleanText(c.speaker, 80);
      const fallbackSpeaker =
        speaker || roles.find((r) => r.title === '证道')?.leader || '';

      return {
        dateLabel: cleanText(c.dateLabel, 40) || serviceDate || '主日安排',
        serviceDate,
        note: cleanText(c.note, 120),
        speaker: fallbackSpeaker,
        roles,
      };
    })
    .filter((col) => col.roles.length > 0);

  return {
    churchName: cleanText(obj.churchName, 120),
    title: cleanText(obj.title, 160),
    year: typeof obj.year === 'number' && obj.year > 2000 && obj.year < 2100 ? Math.floor(obj.year) : 0,
    month: typeof obj.month === 'number' && obj.month >= 1 && obj.month <= 12 ? Math.floor(obj.month) : 0,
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
            text: '请完整识别这张教会主日事工排班表图片中的所有日期列、岗位和服事人员姓名，并按指定 JSON 结构返回。',
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: ROSTER_SCHEMA,
        },
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });
      return interaction.output_text?.trim() || '';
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

  app.post(
    '/api/parse-roster-image',
    express.json({limit: '8mb'}),
    async (req: Request, res: Response) => {
      const admin = await verifyAdminRequest(req);
      if (!admin) {
        res.status(401).json({error: '请先使用管理员账号登录后再识别排班表图片'});
        return;
      }

      if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
        res.status(500).json({error: '识别服务尚未配置密钥，请在环境设置中检查 GEMINI_API_KEY'});
        return;
      }

      const body = req.body as {mimeType?: unknown; base64?: unknown} | undefined;
      const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
      const rawBase64 = typeof body?.base64 === 'string' ? body.base64.trim() : '';

      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        res.status(400).json({error: '仅支持 JPG、PNG 或 WebP 格式的排班表图片'});
        return;
      }

      if (!rawBase64 || !/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
        res.status(400).json({error: '图片数据格式无效，请重新选择图片'});
        return;
      }

      const decodedBytes = Math.floor((rawBase64.length * 3) / 4);
      if (decodedBytes > MAX_IMAGE_BYTES) {
        res.status(413).json({error: '图片体积过大，请上传小于 6MB 的图片'});
        return;
      }

      try {
        const jsonText = await callGeminiWithRetry(mimeType, rawBase64);
        if (!jsonText) {
          res.status(502).json({error: '未能从图片中识别出表格内容，请确保图片清晰完整'});
          return;
        }
        const parsedRaw = JSON.parse(jsonText) as unknown;
        const result = sanitizeParsedRoster(parsedRaw);
        if (result.columns.length === 0) {
          res.status(422).json({error: '未识别到有效的排班岗位行，请更换更清晰的排班表图片'});
          return;
        }
        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('Roster image parse error:', msg);
        if (/403|PERMISSION_DENIED|API_KEY_INVALID/i.test(msg)) {
          res.status(403).json({error: '识别服务密钥无效或无权限，请在 Settings > Secrets 中核对'});
          return;
        }
        if (/429|RESOURCE_EXHAUSTED/i.test(msg)) {
          res.status(429).json({error: '识别请求过于频繁或额度已满，请稍后再试'});
          return;
        }
        res.status(502).json({error: '图片识别暂时失败，请稍后重试'});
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
      server: {middlewareMode: true},
      appType: 'spa',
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

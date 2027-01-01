import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

app.use(express.json({ limit: '6mb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const parseDataUrl = (dataUrl: string): { mimeType: string; data: string } | null => {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  return { mimeType, data: match[2] };
};

const verifyFaceSchema = z.object({
  employeeName: z.string().min(1).max(120),
  liveImage: z.string().min(50).max(3_500_000),
  referenceImage: z.string().min(50).max(3_500_000).optional(),
});

const inspectFaceSchema = z.object({
  image: z.string().min(50).max(3_500_000),
  employeeName: z.string().min(1).max(120),
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// =====================================================================
// Authentication & Password Security (scrypt + HMAC Bearer Session)
// =====================================================================
const BOOTSTRAPPED_SUPER_ADMIN_EMAIL = 'sardionomistiko36@guru.smk.belajar.id';
const SUPER_ADMIN_EMAILS = [
  'sardionomistiko36@guru.smk.belajar.id',
  'admin@admin.com',
];
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

let firebaseApiKey = '';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsedCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    firebaseApiKey = typeof parsedCfg.apiKey === 'string' ? parsedCfg.apiKey : '';
  }
} catch {
  firebaseApiKey = '';
}

type RoleKey =
  | 'super_admin'
  | 'admin'
  | 'kasir'
  | 'operator'
  | 'teknisi'
  | 'fotografer'
  | 'karyawan'
  | 'viewer';

interface StoredCredential {
  userId: string;
  username: string;
  passwordHash: string;
  displayName: string;
  email: string;
  phone: string;
  position: string;
  role: RoleKey;
  active: boolean;
}

interface SessionPayload {
  uid: string;
  username: string;
  email: string;
  displayName: string;
  role: RoleKey;
  position: string;
  phone: string;
  active: boolean;
  exp: number;
}

const credentialMap = new Map<string, StoredCredential>();
let claimedAdminHash = '';
const getAdminUsername = () => (process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase() || 'admin';
const getEnvAdminPassword = () => (process.env.ADMIN_PASSWORD || '').trim();

const hashPassword = (plain: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(plain, salt, 64, (err, derived) => {
      if (err) reject(err);
      else resolve(`${salt}:${derived.toString('hex')}`);
    });
  });

const verifyPasswordHash = (plain: string, stored: string): Promise<boolean> =>
  new Promise((resolve) => {
    const parts = stored.split(':');
    if (parts.length !== 2) {
      resolve(false);
      return;
    }
    const [salt, keyHex] = parts;
    if (!salt || !keyHex) {
      resolve(false);
      return;
    }
    crypto.scrypt(plain, salt, 64, (err, derived) => {
      if (err) {
        resolve(false);
        return;
      }
      try {
        const expected = Buffer.from(keyHex, 'hex');
        if (expected.length !== derived.length) {
          resolve(false);
          return;
        }
        resolve(crypto.timingSafeEqual(derived, expected));
      } catch {
        resolve(false);
      }
    });
  });

const safeEqualText = (a: string, b: string): boolean => {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
};

const signToken = (payload: Omit<SessionPayload, 'exp'>): string => {
  const full: SessionPayload = { ...payload, exp: Date.now() + SESSION_TTL_MS };
  const body = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
};

const verifyToken = (token: string): SessionPayload | null => {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  if (!safeEqualText(sig, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now() || !parsed.active) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

const extractBearer = (req: express.Request): string => {
  const hdr = req.headers.authorization || '';
  return hdr.startsWith('Bearer ') ? hdr.slice(7).trim() : '';
};

const verifyFirebaseAdminIdToken = async (idToken: string): Promise<SessionPayload | null> => {
  if (!firebaseApiKey || !idToken) return null;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean; displayName?: string }>;
    };
    const u = data.users?.[0];
    if (!u || !u.email) return null;
    const emailLower = u.email.toLowerCase();
    const isAllowedVerified = u.emailVerified && SUPER_ADMIN_EMAILS.includes(emailLower);
    const isAllowedRootEmailPass = emailLower === 'admin@admin.com';
    if (!isAllowedVerified && !isAllowedRootEmailPass) return null;
    return {
      uid: u.localId || 'super_admin_google',
      username: getAdminUsername(),
      email: u.email,
      displayName: u.displayName || 'Super Admin',
      role: 'super_admin',
      position: 'Pemilik Usaha',
      phone: '',
      active: true,
      exp: Date.now() + SESSION_TTL_MS,
    };
  } catch {
    return null;
  }
};

const requireAuth = async (req: express.Request): Promise<SessionPayload | null> => {
  const token = extractBearer(req);
  if (!token) return null;
  const local = verifyToken(token);
  if (local) return local;
  return verifyFirebaseAdminIdToken(token);
};

const isAdminRole = (role: RoleKey): boolean => role === 'super_admin' || role === 'admin';

const ROLE_ENUM = z.enum([
  'super_admin',
  'admin',
  'kasir',
  'operator',
  'teknisi',
  'fotografer',
  'karyawan',
  'viewer',
]);

const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(40)
  .regex(/^[a-z0-9._-]+$/, 'Username hanya boleh huruf kecil, angka, titik, garis bawah, atau tanda hubung.');

const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(128),
});

const setupAdminSchema = z.object({
  username: usernameSchema.optional(),
  password: z.string().min(6, 'Password minimal 6 karakter.').max(128),
});

const hashPasswordSchema = z.object({
  password: z.string().min(6, 'Password minimal 6 karakter.').max(128),
});

const syncCredentialItemSchema = z.object({
  userId: z.string().min(1).max(128),
  username: usernameSchema,
  passwordHash: z.string().min(20).max(256),
  displayName: z.string().min(1).max(120),
  email: z.string().max(160).optional().default(''),
  phone: z.string().max(32).optional().default(''),
  position: z.string().max(80).optional().default(''),
  role: ROLE_ENUM,
  active: z.boolean(),
});

const syncUsersSchema = z.object({
  credentials: z.array(syncCredentialItemSchema).max(200),
});

const changePasswordSchema = z.object({
  username: usernameSchema.optional(),
  currentPassword: z.string().max(128).optional(),
  newPassword: z.string().min(6, 'Password baru minimal 6 karakter.').max(128),
});

app.get('/api/auth/status', (_req, res) => {
  const adminUser = getAdminUsername();
  const envManaged = getEnvAdminPassword().length > 0;
  const adminRecord = credentialMap.get(adminUser);
  const adminConfigured = envManaged || claimedAdminHash.length > 0 || Boolean(adminRecord?.passwordHash);
  res.json({
    adminConfigured,
    adminUsername: adminUser,
    envManaged,
    userCount: credentialMap.size,
  });
});

app.post('/api/auth/setup-admin', async (req, res) => {
  try {
    if (getEnvAdminPassword().length > 0 || claimedAdminHash.length > 0) {
      res.status(409).json({ error: 'Password admin sudah dikonfigurasi. Silakan masuk dengan form login.' });
      return;
    }
    const parsed = setupAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Input setup admin tidak valid.' });
      return;
    }
    const adminUsername = getAdminUsername();
    const chosenUsername = parsed.data.username || adminUsername;
    if (chosenUsername !== adminUsername) {
      res.status(400).json({ error: `Username admin utama harus "${adminUsername}".` });
      return;
    }
    const passwordHash = await hashPassword(parsed.data.password);
    claimedAdminHash = passwordHash;
    const userPayload = {
      uid: `usr_${adminUsername}`,
      username: adminUsername,
      email: BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
      displayName: 'Administrator Utama',
      role: 'super_admin' as RoleKey,
      position: 'Super Admin',
      phone: '',
      active: true,
    };
    const token = signToken(userPayload);
    res.json({
      token,
      user: userPayload,
      passwordHash,
    });
  } catch (err) {
    console.error('setup-admin error:', err);
    res.status(500).json({ error: 'Gagal menyimpan konfigurasi password admin.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Masukkan username dan password.' });
      return;
    }
    const uname = parsed.data.username.trim().toLowerCase();
    const pass = parsed.data.password;
    const adminUsername = getAdminUsername();
    const envAdminPass = getEnvAdminPassword();

    // 1. Check primary admin account (env password always overrides any claimed fallback hash)
    if (uname === adminUsername) {
      const dbAdmin = credentialMap.get(adminUsername);
      let ok = false;
      if (envAdminPass.length > 0) {
        ok = safeEqualText(pass, envAdminPass);
      } else if (claimedAdminHash.length > 0) {
        ok = await verifyPasswordHash(pass, claimedAdminHash);
      } else if (dbAdmin?.passwordHash) {
        ok = await verifyPasswordHash(pass, dbAdmin.passwordHash);
      } else {
        res.status(412).json({
          error: 'Password admin belum diatur. Gunakan form Pengaturan Awal Admin di bawah.',
          needsSetup: true,
        });
        return;
      }

      if (!ok) {
        res.status(401).json({ error: 'Username atau password salah.' });
        return;
      }
      if (dbAdmin && !dbAdmin.active) {
        res.status(403).json({ error: 'Akun ini sedang dinonaktifkan.' });
        return;
      }
      const userPayload = {
        uid: dbAdmin?.userId || `usr_${adminUsername}`,
        username: adminUsername,
        email: dbAdmin?.email || BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
        displayName: dbAdmin?.displayName || 'Administrator Utama',
        role: (dbAdmin?.role || 'super_admin') as RoleKey,
        position: dbAdmin?.position || 'Super Admin',
        phone: dbAdmin?.phone || '',
        active: true,
      };
      const token = signToken(userPayload);
      res.json({ token, user: userPayload });
      return;
    }

    // 2. Check database users synced from Firestore userCredentials
    const record = credentialMap.get(uname);
    if (!record || !record.passwordHash) {
      res.status(401).json({ error: 'Username atau password salah.' });
      return;
    }
    const valid = await verifyPasswordHash(pass, record.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Username atau password salah.' });
      return;
    }
    if (!record.active) {
      res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan. Hubungi Administrator.' });
      return;
    }

    const userPayload = {
      uid: record.userId,
      username: record.username,
      email: record.email || `${record.username}@karyaterpadu.local`,
      displayName: record.displayName,
      role: record.role,
      position: record.position,
      phone: record.phone,
      active: record.active,
    };
    const token = signToken(userPayload);
    res.json({ token, user: userPayload });
  } catch (err) {
    console.error('login error:', err);
    res.status(500).json({ error: 'Terjadi kesalahan saat memproses login.' });
  }
});

app.get('/api/auth/me', async (req, res) => {
  const session = await requireAuth(req);
  if (!session) {
    res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir.' });
    return;
  }
  res.json({ user: session });
});

app.post('/api/auth/logout', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/auth/hash-password', async (req, res) => {
  const session = await requireAuth(req);
  if (!session || !isAdminRole(session.role)) {
    res.status(403).json({ error: 'Hanya Admin atau Super Admin yang dapat mengelola password pengguna.' });
    return;
  }
  const parsed = hashPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Password tidak valid.' });
    return;
  }
  try {
    const passwordHash = await hashPassword(parsed.data.password);
    res.json({ passwordHash });
  } catch {
    res.status(500).json({ error: 'Gagal mengenkripsi password.' });
  }
});

app.post('/api/auth/sync-users', async (req, res) => {
  const session = await requireAuth(req);
  if (!session || !isAdminRole(session.role)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  const parsed = syncUsersSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Data sinkronisasi pengguna tidak valid.' });
    return;
  }
  credentialMap.clear();
  for (const c of parsed.data.credentials) {
    const uname = c.username.toLowerCase();
    credentialMap.set(uname, {
      userId: c.userId,
      username: uname,
      passwordHash: c.passwordHash,
      displayName: c.displayName,
      email: c.email || '',
      phone: c.phone || '',
      position: c.position || '',
      role: c.role,
      active: c.active,
    });
    if (uname === getAdminUsername() && !claimedAdminHash && getEnvAdminPassword().length === 0) {
      claimedAdminHash = c.passwordHash;
    }
  }
  res.json({ ok: true, count: credentialMap.size });
});

app.post('/api/auth/change-password', async (req, res) => {
  const session = await requireAuth(req);
  if (!session) {
    res.status(401).json({ error: 'Silakan masuk terlebih dahulu.' });
    return;
  }
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Input ganti password tidak valid.' });
    return;
  }
  const targetUsername = (parsed.data.username || session.username).toLowerCase();
  const isSelf = targetUsername === session.username.toLowerCase();
  if (!isSelf && !isAdminRole(session.role)) {
    res.status(403).json({ error: 'Tidak memiliki izin mengubah password pengguna lain.' });
    return;
  }
  try {
    if (isSelf && !isAdminRole(session.role)) {
      const current = credentialMap.get(targetUsername);
      if (!current || !parsed.data.currentPassword) {
        res.status(400).json({ error: 'Masukkan password saat ini.' });
        return;
      }
      const match = await verifyPasswordHash(parsed.data.currentPassword, current.passwordHash);
      if (!match) {
        res.status(401).json({ error: 'Password saat ini salah.' });
        return;
      }
    }
    const newHash = await hashPassword(parsed.data.newPassword);
    const existing = credentialMap.get(targetUsername);
    if (existing) {
      credentialMap.set(targetUsername, { ...existing, passwordHash: newHash });
    }
    if (targetUsername === getAdminUsername() && getEnvAdminPassword().length === 0) {
      claimedAdminHash = newHash;
    }
    res.json({ ok: true, passwordHash: newHash });
  } catch {
    res.status(500).json({ error: 'Gagal memperbarui password.' });
  }
});

app.post('/api/ai/inspect-face', async (req, res) => {
  try {
    const parsed = inspectFaceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Format data foto wajah tidak valid.' });
      return;
    }

    const img = parseDataUrl(parsed.data.image);
    if (!img) {
      res.status(400).json({ error: 'Gunakan foto format JPEG, PNG, atau WebP.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'Layanan AI belum dikonfigurasi pada server.' });
      return;
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'Anda adalah sistem pemeriksaan kualitas foto registrasi wajah absensi karyawan. Nilai apakah foto menampilkan tepat satu wajah manusia asli dengan jelas, pencahayaan memadai, tidak terhalang, dan bukan foto dari layar atau cetakan kertas. Balas hanya JSON sesuai skema dalam Bahasa Indonesia singkat.',
      input: [
        { type: 'image', mime_type: img.mimeType, data: img.data },
        {
          type: 'text',
          text: `Periksa kelayakan foto registrasi wajah untuk karyawan ${parsed.data.employeeName}. Berikan deskripsi singkat ciri visual non-sensitif (seperti bentuk wajah, posisi kacamata bila ada, pencahayaan) untuk catatan kualitas registrasi.`,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            suitable: { type: 'boolean' },
            faceCount: { type: 'integer' },
            livenessLikely: { type: 'boolean' },
            qualityScore: { type: 'number' },
            descriptorNote: { type: 'string' },
            feedback: { type: 'string' },
          },
          required: ['suitable', 'faceCount', 'livenessLikely', 'qualityScore', 'descriptorNote', 'feedback'],
        },
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const rawText = (interaction.output_text || '{}').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const result = JSON.parse(rawText);
    res.json(result);
  } catch (err) {
    console.error('AI inspect-face error:', err);
    res.status(502).json({
      error: 'Gagal menganalisis foto wajah menggunakan AI. Silakan coba kembali.',
    });
  }
});

app.post('/api/ai/verify-face', async (req, res) => {
  try {
    const parsed = verifyFaceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Data verifikasi wajah tidak lengkap atau tidak valid.' });
      return;
    }

    const live = parseDataUrl(parsed.data.liveImage);
    if (!live) {
      res.status(400).json({ error: 'Format foto kamera tidak valid.' });
      return;
    }

    const ref = parsed.data.referenceImage ? parseDataUrl(parsed.data.referenceImage) : null;

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'Layanan AI belum dikonfigurasi pada server.' });
      return;
    }

    const inputBlocks: Array<
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    > = [];

    if (ref) {
      inputBlocks.push(
        { type: 'text', text: 'GAMBAR 1 (Referensi wajah terdaftar karyawan):' },
        { type: 'image', mime_type: ref.mimeType, data: ref.data },
        { type: 'text', text: 'GAMBAR 2 (Tangkapan kamera langsung saat absensi):' },
        { type: 'image', mime_type: live.mimeType, data: live.data },
        {
          type: 'text',
          text: `Bandingkan wajah pada GAMBAR 2 terhadap GAMBAR 1 untuk karyawan bernama "${parsed.data.employeeName}". Periksa: (1) apakah ada tepat satu wajah manusia asli di kamera langsung, (2) apakah terlihat indikasi pemalsuan seperti foto di layar HP/monitor/kertas (liveness), (3) apakah kedua gambar adalah orang yang sama. Berikan skor kepercayaan 0-100 dan ringkasan Bahasa Indonesia singkat.`,
        }
      );
    } else {
      inputBlocks.push(
        { type: 'image', mime_type: live.mimeType, data: live.data },
        {
          type: 'text',
          text: `Periksa tangkapan kamera absensi untuk karyawan "${parsed.data.employeeName}". Pastikan ada tepat satu wajah manusia asli (bukan foto layar/kertas). Karena belum ada referensi pembanding pada sesi ini, set isMatch=false dan jelaskan dalam ringkasan agar diverifikasi admin atau didaftarkan wajahnya terlebih dahulu.`,
        }
      );
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'Anda adalah verifikator biometrik absensi wajah yang ketat dan objektif. Tolak jika tampak wajah tidak jelas, lebih dari satu orang, atau indikasi spoofing layar/kertas cetak. Balas hanya JSON sesuai skema.',
      input: inputBlocks,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            faceDetected: { type: 'boolean' },
            livenessOk: { type: 'boolean' },
            isMatch: { type: 'boolean' },
            confidence: { type: 'number' },
            summary: { type: 'string' },
            warning: { type: 'string' },
          },
          required: ['faceDetected', 'livenessOk', 'isMatch', 'confidence', 'summary', 'warning'],
        },
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const rawText = (interaction.output_text || '{}').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const result = JSON.parse(rawText);
    res.json(result);
  } catch (err) {
    console.error('AI verify-face error:', err);
    res.status(502).json({
      error: 'Gagal menjalankan verifikasi wajah AI. Gunakan opsi absensi manual jika diperlukan.',
    });
  }
});

const identifyFaceSchema = z.object({
  liveImage: z.string().min(50).max(3_500_000),
  candidates: z
    .array(
      z.object({
        employeeId: z.string().min(1).max(128),
        employeeName: z.string().min(1).max(120),
        image: z.string().min(50).max(1_000_000),
      })
    )
    .min(1)
    .max(10),
});

app.post('/api/ai/identify-face', async (req, res) => {
  try {
    const parsed = identifyFaceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Data pemindaian wajah tidak valid atau terlalu banyak kandidat (maks. 10).' });
      return;
    }

    const live = parseDataUrl(parsed.data.liveImage);
    if (!live) {
      res.status(400).json({ error: 'Format foto kamera tidak valid.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'Layanan AI belum dikonfigurasi pada server.' });
      return;
    }

    const inputBlocks: Array<
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    > = [];

    const validCandidates: Array<{ employeeId: string; employeeName: string }> = [];
    parsed.data.candidates.forEach((c, idx) => {
      const parsedImg = parseDataUrl(c.image);
      if (!parsedImg) return;
      validCandidates.push({ employeeId: c.employeeId, employeeName: c.employeeName });
      inputBlocks.push(
        { type: 'text', text: `KANDIDAT ${idx + 1} | employeeId: "${c.employeeId}" | nama: "${c.employeeName}"` },
        { type: 'image', mime_type: parsedImg.mimeType, data: parsedImg.data }
      );
    });

    if (validCandidates.length === 0) {
      res.status(400).json({ error: 'Tidak ada gambar referensi wajah kandidat yang valid.' });
      return;
    }

    inputBlocks.push(
      { type: 'text', text: 'KAMERA LANGSUNG (Tangkapan presensi saat ini):' },
      { type: 'image', mime_type: live.mimeType, data: live.data },
      {
        type: 'text',
        text: `Identifikasi siapa orang pada KAMERA LANGSUNG dengan membandingkannya terhadap seluruh KANDIDAT di atas. Periksa secara ketat: (1) pastikan ada tepat satu wajah manusia asli di kamera langsung (faceDetected), (2) pastikan bukan foto dari layar HP/monitor/kertas cetak (livenessOk), (3) jika cocok jelas dengan salah satu kandidat, kembalikan employeeId dan nama persis kandidat tersebut dengan isMatch=true dan skor confidence 0-100; jika tidak ada yang cocok jelas, set isMatch=false dan matchedEmployeeId="". Tulis summary dan warning singkat dalam Bahasa Indonesia.`,
      }
    );

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'Anda adalah sistem identifikasi wajah otomatis untuk presensi karyawan. Bandingkan wajah langsung dengan daftar kandidat secara objektif dan ketat. Jangan menebak jika wajah tidak jelas, lebih dari satu orang, atau tampak indikasi spoofing layar/kertas. Balas hanya JSON sesuai skema.',
      input: inputBlocks,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            faceDetected: { type: 'boolean' },
            livenessOk: { type: 'boolean' },
            isMatch: { type: 'boolean' },
            matchedEmployeeId: { type: 'string' },
            matchedEmployeeName: { type: 'string' },
            confidence: { type: 'number' },
            summary: { type: 'string' },
            warning: { type: 'string' },
          },
          required: [
            'faceDetected',
            'livenessOk',
            'isMatch',
            'matchedEmployeeId',
            'matchedEmployeeName',
            'confidence',
            'summary',
            'warning',
          ],
        },
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const rawText = (interaction.output_text || '{}').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const result = JSON.parse(rawText) as {
      faceDetected?: boolean;
      livenessOk?: boolean;
      isMatch?: boolean;
      matchedEmployeeId?: string;
      matchedEmployeeName?: string;
      confidence?: number;
      summary?: string;
      warning?: string;
    };

    const matched = validCandidates.find((c) => c.employeeId === result.matchedEmployeeId);
    if (!result.isMatch || !matched) {
      res.json({
        faceDetected: Boolean(result.faceDetected),
        livenessOk: Boolean(result.livenessOk),
        isMatch: false,
        matchedEmployeeId: '',
        matchedEmployeeName: '',
        confidence: Number(result.confidence || 0),
        summary: String(result.summary || 'Wajah tidak cocok dengan kandidat terdaftar.'),
        warning: String(result.warning || ''),
      });
      return;
    }

    res.json({
      faceDetected: Boolean(result.faceDetected),
      livenessOk: Boolean(result.livenessOk),
      isMatch: true,
      matchedEmployeeId: matched.employeeId,
      matchedEmployeeName: matched.employeeName,
      confidence: Number(result.confidence || 0),
      summary: String(result.summary || `Wajah cocok dengan ${matched.employeeName}.`),
      warning: String(result.warning || ''),
    });
  } catch (err) {
    console.error('AI identify-face error:', err);
    res.status(502).json({
      error: 'Gagal menjalankan identifikasi wajah otomatis AI. Gunakan pilihan karyawan manual jika diperlukan.',
    });
  }
});

const analyzeProofSchema = z.object({
  image: z.string().min(50).max(3_500_000),
  context: z.string().max(120).optional(),
});

app.post('/api/ai/analyze-proof', async (req, res) => {
  try {
    const parsed = analyzeProofSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Data foto bukti tidak valid.' });
      return;
    }
    const img = parseDataUrl(parsed.data.image);
    if (!img) {
      res.status(400).json({ error: 'Format foto bukti tidak didukung.' });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'Layanan AI belum dikonfigurasi pada server.' });
      return;
    }

    const ctxLabel = parsed.data.context || 'bukti transaksi atau dokumentasi pekerjaan';
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'Anda adalah asisten verifikasi dokumentasi usaha (percetakan, toko, servis elektronik, studio foto, keuangan). Periksa kejelasan foto bukti, rangkum isi foto secara singkat dan faktual dalam Bahasa Indonesia, dan jika terlihat nota/struk/transfer sebutkan nominal total yang terbaca sebagai angka bulat (0 jika tidak terlihat nominal). Balas hanya JSON sesuai skema.',
      input: [
        { type: 'image', mime_type: img.mimeType, data: img.data },
        {
          type: 'text',
          text: `Analisis foto bukti ini untuk konteks: "${ctxLabel}". Berikan ringkasan 1 kalimat yang jelas untuk catatan dokumentasi.`,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            qualityOk: { type: 'boolean' },
            category: { type: 'string' },
            detectedAmount: { type: 'number' },
            summary: { type: 'string' },
          },
          required: ['qualityOk', 'category', 'detectedAmount', 'summary'],
        },
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const rawText = interaction.output_text?.trim() || '{}';
    const result = JSON.parse(rawText);
    res.json(result);
  } catch (err) {
    console.error('AI analyze-proof error:', err);
    res.status(502).json({
      error: 'Gagal menganalisis foto bukti menggunakan AI.',
    });
  }
});

async function startServer() {
  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((req, res, next) => {
        if (req.path.startsWith('/api/')) {
          next();
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KaryaTerpadu server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

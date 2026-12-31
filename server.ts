import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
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

    const rawText = interaction.output_text?.trim() || '{}';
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

    const rawText = interaction.output_text?.trim() || '{}';
    const result = JSON.parse(rawText);
    res.json(result);
  } catch (err) {
    console.error('AI verify-face error:', err);
    res.status(502).json({
      error: 'Gagal menjalankan verifikasi wajah AI. Gunakan opsi absensi manual jika diperlukan.',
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

export function formatRp(value: number | undefined | null): string {
  const num = Number(value ?? 0);
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number.isFinite(num) ? num : 0);
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function nowTimeLabel(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function currentMonthISO(): string {
  return todayISO().slice(0, 7);
}

export function formatDateID(iso?: string): string {
  if (!iso) return '-';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function genDocNo(prefix: string): string {
  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${ymd}-${rand}`;
}

export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return `62${digits}`;
}

export function fillTemplate(
  template: string,
  vars: Record<string, string | number | undefined>
): string {
  return template.replace(/\[([^\]]+)\]/g, (_, key: string) => {
    const val = vars[key.trim()];
    return val !== undefined ? String(val) : '';
  });
}

export function buildWaUrl(phone: string, message: string): string {
  const normalized = normalizePhone(phone);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function exportToCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '').replace(/"/g, '""');
    return `"${str}"`;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function compressImageFile(file: File, maxDim = 720, quality = 0.62): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak valid.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas tidak tersedia.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function captureVideoFrame(video: HTMLVideoElement, maxDim = 560, quality = 0.62): string {
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 480;
  const scale = Math.min(1, maxDim / Math.max(vw, vh));
  const w = Math.max(1, Math.round(vw * scale));
  const h = Math.max(1, Math.round(vh * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(video, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

export function captureSafeVideoFrame(video: HTMLVideoElement, maxChars = 170000): string {
  const attempts: Array<[number, number]> = [
    [480, 0.58],
    [420, 0.5],
    [360, 0.44],
    [300, 0.38],
  ];
  let last = '';
  for (const [dim, q] of attempts) {
    last = captureVideoFrame(video, dim, q);
    if (last && last.length <= maxChars) return last;
  }
  return last.length <= maxChars ? last : '';
}

export function safeId(prefix = 'doc'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function isTimeLate(clockTime: string, workStart: string, toleranceMin: number): boolean {
  const [ch, cm] = clockTime.split(':').map(Number);
  const [wh, wm] = workStart.split(':').map(Number);
  if ([ch, cm, wh, wm].some((n) => Number.isNaN(n))) return false;
  return ch * 60 + cm > wh * 60 + wm + toleranceMin;
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function calcOvertimeHours(clockOutTime: string, workEnd: string): number {
  const [ch, cm] = clockOutTime.split(':').map(Number);
  const [eh, em] = workEnd.split(':').map(Number);
  if ([ch, cm, eh, em].some((n) => Number.isNaN(n))) return 0;
  const extraMin = ch * 60 + cm - (eh * 60 + em);
  if (extraMin < 30) return 0;
  return Math.round((extraMin / 60) * 2) / 2;
}

export function generateEan13Barcode(existingBarcodes: string[] = []): string {
  const taken = new Set(existingBarcodes.map((b) => b.trim()));
  for (let attempt = 0; attempt < 25; attempt++) {
    let base = '899';
    for (let i = 0; i < 9; i++) {
      base += String(Math.floor(Math.random() * 10));
    }
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      const digit = Number(base[i]);
      sum += i % 2 === 0 ? digit : digit * 3;
    }
    const check = (10 - (sum % 10)) % 10;
    const candidate = `${base}${check}`;
    if (!taken.has(candidate)) return candidate;
  }
  const fallback = `899${String(Date.now()).slice(-9)}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = Number(fallback[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  return `${fallback}${(10 - (sum % 10)) % 10}`;
}

export function mergeOptionsWithCustom(
  defaults: readonly string[],
  existingValues: Array<string | undefined | null>,
  customLabel = 'Lainnya'
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (val?: string | null) => {
    const trimmed = (val || '').trim();
    if (!trimmed) return;
    if (trimmed.toLowerCase() === customLabel.toLowerCase()) return;
    if (seen.has(trimmed.toLowerCase())) return;
    seen.add(trimmed.toLowerCase());
    out.push(trimmed);
  };
  for (const d of defaults) add(d);
  for (const v of existingValues) add(v);
  out.push(customLabel);
  return out;
}

/**
 * Pure SVG barcode renderer supporting exact GS1 EAN-13 (13 numeric digits)
 * and Code 39 fallback for manual alphanumeric barcodes.
 */

const EAN_L = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
];

const EAN_G = [
  '0100111',
  '0110011',
  '0011011',
  '0100001',
  '0011101',
  '0111001',
  '0000101',
  '0010001',
  '0001001',
  '0010111',
];

const EAN_R = [
  '1110010',
  '1100110',
  '1101100',
  '1000010',
  '1011100',
  '1001110',
  '1010000',
  '1000100',
  '1001000',
  '1110100',
];

const EAN_PARITY = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
];

const CODE39_MAP: Record<string, string> = {
  '0': 'nnnwwnwnn',
  '1': 'wnnwnnnnw',
  '2': 'nnwwnnnnw',
  '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn',
  '6': 'nnwwwnnnn',
  '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn',
  '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw',
  B: 'nnwnnwnnw',
  C: 'wnwnnwnnn',
  D: 'nnnnwwnnw',
  E: 'wnnnwwnnn',
  F: 'nnwnwwnnn',
  G: 'nnnnnwwnw',
  H: 'wnnnnwwnn',
  I: 'nnwnnwwnn',
  J: 'nnnnwwwnn',
  K: 'wnnnnnnww',
  L: 'nnwnnnnww',
  M: 'wnwnnnnwn',
  N: 'nnnnwnnww',
  O: 'wnnnwnnwn',
  P: 'nnwnwnnwn',
  Q: 'nnnnnnwww',
  R: 'wnnnnnwwn',
  S: 'nnwnnnwwn',
  T: 'nnnnwnwwn',
  U: 'wwnnnnnnw',
  V: 'nwwnnnnnw',
  W: 'wwwnnnnnn',
  X: 'nwnnwnnnw',
  Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw',
  '.': 'wwnnnnwnn',
  ' ': 'nwwnnnwnn',
  $: 'nwnwnwnnn',
  '/': 'nwnwnnnwn',
  '+': 'nwnnnwnwn',
  '%': 'nnnwnwnwn',
  '*': 'nwnnwnwnn',
};

function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(code[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(code[12]);
}

function encodeEan13Bits(code: string): string {
  const first = Number(code[0]);
  const pattern = EAN_PARITY[first];
  let bits = '101';
  for (let i = 1; i <= 6; i++) {
    const d = Number(code[i]);
    bits += pattern[i - 1] === 'L' ? EAN_L[d] : EAN_G[d];
  }
  bits += '01010';
  for (let i = 7; i <= 12; i++) {
    bits += EAN_R[Number(code[i])];
  }
  bits += '101';
  return bits;
}

function encodeCode39Bits(raw: string): string {
  const safe = raw
    .toUpperCase()
    .split('')
    .filter((ch) => ch in CODE39_MAP && ch !== '*')
    .join('');
  const wrapped = `*${safe}*`;
  let bits = '';
  for (let i = 0; i < wrapped.length; i++) {
    const spec = CODE39_MAP[wrapped[i]];
    for (let j = 0; j < spec.length; j++) {
      const isBar = j % 2 === 0;
      const width = spec[j] === 'w' ? 2 : 1;
      bits += (isBar ? '1' : '0').repeat(width);
    }
    if (i < wrapped.length - 1) bits += '0';
  }
  return bits;
}

export function BarcodeSvg({
  value,
  height = 48,
  showText = true,
  className = '',
}: {
  value: string;
  height?: number;
  showText?: boolean;
  className?: string;
}) {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const isEan = isValidEan13(trimmed);
  const bits = isEan ? encodeEan13Bits(trimmed) : encodeCode39Bits(trimmed);
  if (!bits) return null;

  const quietZone = 8;
  const barWidth = isEan ? 2 : 1.6;
  const totalWidth = quietZone * 2 + bits.length * barWidth;
  const textHeight = showText ? 16 : 0;
  const totalHeight = height + textHeight;

  const bars: Array<{ x: number; w: number; h: number }> = [];
  let i = 0;
  while (i < bits.length) {
    if (bits[i] === '1') {
      const start = i;
      while (i < bits.length && bits[i] === '1') i++;
      const isGuard =
        isEan &&
        (start < 3 || start >= bits.length - 3 || (start >= 45 && start < 50));
      bars.push({
        x: quietZone + start * barWidth,
        w: (i - start) * barWidth,
        h: isGuard && showText ? height + 4 : height,
      });
    } else {
      i++;
    }
  }

  return (
    <div className={`inline-flex flex-col items-center bg-white rounded-md border border-slate-200 px-3 py-2 ${className}`}>
      <svg
        width="100%"
        height={totalHeight}
        viewBox={`0 0 ${totalWidth} ${totalHeight}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Barcode ${trimmed}`}
        className="max-w-full"
      >
        <rect x={0} y={0} width={totalWidth} height={totalHeight} fill="#FFFFFF" />
        {bars.map((b, idx) => (
          <rect key={idx} x={b.x} y={0} width={b.w} height={b.h} fill="#0F172A" />
        ))}
        {showText && (
          <text
            x={totalWidth / 2}
            y={totalHeight - 2}
            textAnchor="middle"
            fill="#0F172A"
            fontSize="11"
            fontFamily="JetBrains Mono, ui-monospace, SFMono-Regular, monospace"
            letterSpacing={isEan ? '1.2' : '0.8'}
          >
            {trimmed}
          </text>
        )}
      </svg>
    </div>
  );
}

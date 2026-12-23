/**
 * Colour handling. Patterns refer to colours by letter ("color B"), by
 * main/contrast colour ("MC", "CC2"), or by name ("white"). Letter A / MC is the
 * panel's own colour; everything else maps to a fixed palette.
 */

export const NAMED_COLORS: Record<string, string> = {
  white: '#f5f3ee',
  cream: '#f3ead2',
  ivory: '#f6f0dc',
  beige: '#d9c3a0',
  tan: '#c9a77c',
  brown: '#7a5035',
  black: '#2b2b2b',
  grey: '#8f8f8f',
  gray: '#8f8f8f',
  silver: '#c4c4c4',
  red: '#d6453d',
  pink: '#f2a6b8',
  rose: '#e57f98',
  coral: '#f0806a',
  orange: '#ef8a3a',
  peach: '#f6bf9a',
  yellow: '#f4d35e',
  gold: '#d9a93c',
  mustard: '#d1a32b',
  green: '#5aa05a',
  mint: '#a8dcc0',
  sage: '#9bb48f',
  olive: '#7f8a3a',
  teal: '#2d8a8a',
  turquoise: '#3cc0c0',
  blue: '#4a78c4',
  navy: '#2a3a68',
  sky: '#8cc4ec',
  purple: '#8a5cb8',
  lilac: '#c8a8e0',
  lavender: '#b8a8e0',
  violet: '#7a4cb0',
  magenta: '#c83c96',
};

const SHADE_PREFIXES = new Set(['light', 'dark', 'pale', 'bright', 'hot', 'baby', 'deep', 'soft']);

/** Palette used for letters B, C, D… and unknown names. */
export const PALETTE = ['#e07a5f', '#3d405b', '#81b29a', '#f2cc8f', '#f5f3ee', '#2b2b2b', '#c8a8e0', '#8cc4ec', '#d6453d', '#7a5035'];

export function isColorName(word: string): boolean {
  return word in NAMED_COLORS;
}

export function isShadePrefix(word: string): boolean {
  return SHADE_PREFIXES.has(word);
}

function hashIndex(s: string, mod: number): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % mod;
}

function adjust(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) =>
    Math.round(amount > 0 ? v + (255 - v) * amount : v * (1 + amount)),
  );
  return '#' + ch.map((v) => v.toString(16).padStart(2, '0')).join('');
}

/** Turns a colour key from the parser into a CSS hex colour. */
export function resolveColor(key: string, baseColor: string): string {
  if (key === 'A') return baseColor;
  if (/^[A-Z]$/.test(key)) return PALETTE[(key.charCodeAt(0) - 66) % PALETTE.length];
  const parts = key.split(' ');
  const name = parts[parts.length - 1];
  let hex = NAMED_COLORS[name] ?? PALETTE[hashIndex(key, PALETTE.length)];
  if (parts.length > 1) {
    const shade = parts[0];
    if (shade === 'light' || shade === 'pale' || shade === 'baby' || shade === 'soft') hex = adjust(hex, 0.45);
    else if (shade === 'dark' || shade === 'deep') hex = adjust(hex, -0.4);
    else if (shade === 'bright' || shade === 'hot') hex = adjust(hex, 0.1);
  }
  return hex;
}

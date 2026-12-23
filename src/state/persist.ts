import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';
import type { PieceTypeSetting } from '../pattern/types';

export interface PanelData {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  type: PieceTypeSetting;
  stuffed: boolean;
  text: string;
}

export interface Settings {
  /** Show the model relaxing instead of only the final result. */
  animate: boolean;
  /** Draw the stitch grid on the models. */
  grid: boolean;
}

export const DEFAULT_SETTINGS: Settings = { animate: false, grid: false };

const STORAGE_KEY = 'crochet3d:v1';
const HASH_PREFIX = '#p=';

export function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}

const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

function sanitizePanel(x: unknown): PanelData | null {
  if (!x || typeof x !== 'object') return null;
  const p = x as Record<string, unknown>;
  if (typeof p.text !== 'string') return null;
  return {
    id: typeof p.id === 'string' && p.id ? p.id : newId(),
    name: typeof p.name === 'string' ? p.name.slice(0, 80) : 'Piece',
    color: isHex(p.color) ? p.color : '#e8a0b4',
    visible: p.visible !== false,
    type: p.type === 'rounds' || p.type === 'rows' ? p.type : 'auto',
    stuffed: p.stuffed !== false,
    text: p.text.slice(0, 50000),
  };
}

function sanitizePanels(x: unknown): PanelData[] | null {
  if (!Array.isArray(x)) return null;
  const panels = x.map(sanitizePanel).filter((p): p is PanelData => p !== null);
  // Keep ids unique (shared links may contain duplicates).
  const seen = new Set<string>();
  for (const p of panels) {
    if (seen.has(p.id)) p.id = newId();
    seen.add(p.id);
  }
  return panels;
}

export function loadLocal(): { panels: PanelData[]; settings: Settings } | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    const panels = sanitizePanels(data.panels);
    if (!panels) return null;
    const s = data.settings ?? {};
    return { panels, settings: { animate: s.animate === true, grid: s.grid === true } };
  } catch {
    return null;
  }
}

export function saveLocal(panels: PanelData[], settings: Settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ panels, settings }));
  } catch {
    // Storage full or disabled: nothing we can do.
  }
}

/** Keeps a copy of the user's own panels when a shared link replaces them. */
export function saveBackup(panels: PanelData[]) {
  try {
    localStorage.setItem(STORAGE_KEY + ':backup', JSON.stringify({ panels, savedAt: Date.now() }));
  } catch {
    // ignore
  }
}

/** Compact form for URLs: short keys, no ids. */
export function encodeShare(panels: PanelData[]): string {
  const compact = panels.map((p) => ({ n: p.name, c: p.color, v: p.visible ? undefined : 0, t: p.type === 'auto' ? undefined : p.type, s: p.stuffed ? undefined : 0, x: p.text }));
  return HASH_PREFIX + compressToEncodedURIComponent(JSON.stringify(compact));
}

export function decodeShare(hash: string): PanelData[] | null {
  if (!hash.startsWith(HASH_PREFIX)) return null;
  try {
    const json = decompressFromEncodedURIComponent(hash.slice(HASH_PREFIX.length));
    if (!json) return null;
    const data = JSON.parse(json);
    if (!Array.isArray(data)) return null;
    return sanitizePanels(
      data.map((d: Record<string, unknown>) => ({ name: d.n, color: d.c, visible: d.v !== 0, type: d.t, stuffed: d.s !== 0, text: d.x })),
    );
  } catch {
    return null;
  }
}

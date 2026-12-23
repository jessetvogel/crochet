import { analyze, type Analysis, type Expanded } from '../pattern';
import { BALL, SWATCH } from '../pattern/examples';
import { DEFAULT_SETTINGS, decodeShare, encodeShare, loadLocal, newId, saveBackup, saveLocal, type PanelData, type Settings } from './persist';

const PANEL_COLORS = ['#e8a0b4', '#8fc1d4', '#f2c46d', '#9ccc8a', '#c3a6e0', '#f08f6e', '#d9cbb3'];
const DEBOUNCE_MS = 150;

function defaultPanels(): PanelData[] {
  return [
    { id: newId(), name: 'Ball', color: '#e8a0b4', visible: true, type: 'auto', stuffed: true, text: BALL },
    { id: newId(), name: 'Swatch', color: '#8fc1d4', visible: true, type: 'auto', stuffed: true, text: SWATCH },
  ];
}

class AppState {
  panels = $state<PanelData[]>([]);
  settings = $state<Settings>({ ...DEFAULT_SETTINGS });
  /** Latest analysis per panel (not deeply reactive: these objects are big). */
  analyses = $state.raw<Record<string, Analysis>>({});
  /** Last model without errors, per panel. */
  lastValid = $state.raw<Record<string, Expanded | null>>({});
  /** Text the analysis belongs to, so editors only show matching diagnostics. */
  analyzedText = $state.raw<Record<string, string>>({});

  /** The user's own panels, kept while a shared link is shown instead. */
  backup = $state.raw<PanelData[] | null>(null);

  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  init() {
    const shared = decodeShare(location.hash);
    const local = loadLocal();
    if (shared && shared.length) {
      this.panels = shared;
      this.settings = local?.settings ?? { ...DEFAULT_SETTINGS };
      history.replaceState(null, '', location.pathname + location.search);
      const sameAsShared = local && JSON.stringify(local.panels.map((p) => p.text)) === JSON.stringify(shared.map((p) => p.text));
      if (local?.panels.length && !sameAsShared) {
        this.backup = local.panels;
        saveBackup(local.panels);
      }
    } else if (local && local.panels.length) {
      this.panels = local.panels;
      this.settings = local.settings;
    } else {
      this.panels = defaultPanels();
    }
    for (const p of this.panels) this.runAnalysis(p.id);
  }

  /** Go back to the panels that were there before opening a shared link. */
  restoreBackup() {
    if (!this.backup) return;
    for (const id of Object.keys(this.analyses)) this.removePanel(id);
    this.panels = this.backup;
    this.backup = null;
    for (const p of this.panels) this.runAnalysis(p.id);
  }

  save() {
    saveLocal($state.snapshot(this.panels), $state.snapshot(this.settings));
  }

  shareUrl(): string {
    return location.origin + location.pathname + location.search + encodeShare($state.snapshot(this.panels));
  }

  panel(id: string): PanelData | undefined {
    return this.panels.find((p) => p.id === id);
  }

  addPanel(): PanelData {
    const used = new Set(this.panels.map((p) => p.color));
    const color = PANEL_COLORS.find((c) => !used.has(c)) ?? PANEL_COLORS[this.panels.length % PANEL_COLORS.length];
    const p: PanelData = {
      id: newId(),
      name: `Piece ${this.panels.length + 1}`,
      color,
      visible: true,
      type: 'auto',
      stuffed: true,
      text: 'R1: MR, 6 sc (6)\nR2: inc x6 (12)\n',
    };
    this.panels.push(p);
    this.runAnalysis(p.id);
    return this.panels[this.panels.length - 1];
  }

  removePanel(id: string) {
    this.panels = this.panels.filter((p) => p.id !== id);
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    const { [id]: _a, ...analyses } = this.analyses;
    const { [id]: _b, ...valid } = this.lastValid;
    this.analyses = analyses;
    this.lastValid = valid;
  }

  setText(id: string, text: string) {
    const p = this.panel(id);
    if (!p || p.text === text) return;
    p.text = text;
    this.scheduleAnalysis(id);
  }

  setType(id: string, type: PanelData['type']) {
    const p = this.panel(id);
    if (!p) return;
    p.type = type;
    this.runAnalysis(id);
  }

  private scheduleAnalysis(id: string) {
    clearTimeout(this.timers.get(id));
    this.timers.set(
      id,
      setTimeout(() => {
        this.timers.delete(id);
        this.runAnalysis(id);
      }, DEBOUNCE_MS),
    );
  }

  runAnalysis(id: string) {
    const p = this.panel(id);
    if (!p) return;
    const a = analyze(p.text, p.type);
    this.analyses = { ...this.analyses, [id]: a };
    this.analyzedText = { ...this.analyzedText, [id]: p.text };
    if (!a.hasErrors) this.lastValid = { ...this.lastValid, [id]: a.model };
  }
}

export const app = new AppState();

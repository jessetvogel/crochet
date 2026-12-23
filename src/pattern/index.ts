import { parse } from './parser';
import { detectType, expand, type Expanded } from './expand';
import type { Diagnostic, PieceType, PieceTypeSetting } from './types';

export * from './types';
export type { Expanded, Stitch, Round } from './expand';

export interface Analysis {
  diagnostics: Diagnostic[];
  /** Null when the pattern has errors (or is empty). */
  model: Expanded | null;
  detected: PieceType;
  type: PieceType;
  hasErrors: boolean;
}

export function analyze(text: string, setting: PieceTypeSetting = 'auto'): Analysis {
  const parsed = parse(text);
  const detected = detectType(parsed.statements);
  const type = setting === 'auto' ? detected : setting;
  const diagnostics = [...parsed.diagnostics];
  let model: Expanded | null = null;
  if (!diagnostics.some((d) => d.severity === 'error')) {
    const ex = expand(parsed.statements, type);
    diagnostics.push(...ex.diagnostics);
    if (!ex.diagnostics.some((d) => d.severity === 'error') && ex.model.stitches.length > 0) model = ex.model;
  }
  diagnostics.sort((a, b) => a.from - b.from || a.to - b.to);
  const hasErrors = diagnostics.some((d) => d.severity === 'error');
  return { diagnostics, model, detected, type, hasErrors };
}

export type TokenType = 'word' | 'num' | 'ord' | 'punct' | 'other';

export interface Token {
  type: TokenType;
  /** Lower-cased text (for ordinals: the number, e.g. "2" for "2nd"). */
  text: string;
  from: number;
  to: number;
}

const PUNCT = new Set([',', ';', '.', ':', '(', ')', '[', ']', '{', '}', '*', '-', '/', '=', '+', '~', '<', '>']);

/**
 * Splits one line of a pattern into tokens. `offset` is the position of the
 * line in the whole document, so tokens carry absolute positions.
 * Returns the tokens and the start of a trailing comment, if any.
 */
export function tokenizeLine(line: string, offset: number): { tokens: Token[]; commentFrom: number | null } {
  const tokens: Token[] = [];
  let i = 0;
  const push = (type: TokenType, text: string, from: number, to: number) =>
    tokens.push({ type, text, from: offset + from, to: offset + to });

  while (i < line.length) {
    const c = line[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '#' || (c === '/' && line[i + 1] === '/')) {
      return { tokens, commentFrom: offset + i };
    }
    if (/\d/.test(c)) {
      const m = /^(\d+)(st|nd|rd|th)?(?![a-z])/i.exec(line.slice(i));
      if (m && m[2]) {
        push('ord', m[1], i, i + m[0].length);
        i += m[0].length;
        continue;
      }
      const n = /^\d+/.exec(line.slice(i))![0];
      push('num', n, i, i + n.length);
      i += n.length;
      continue;
    }
    if (/[a-z]/i.test(c)) {
      const w = /^[a-z][a-z0-9']*/i.exec(line.slice(i))![0].replace(/'+$/, '');
      const lw = w.toLowerCase();
      // "x6", "R1", "rnd12", "cc2", "sc6" → word + number. "sc2tog" stays whole.
      const split = /^([a-z]+?)(\d+)$/.exec(lw);
      if (split) {
        push('word', split[1], i, i + split[1].length);
        push('num', split[2], i + split[1].length, i + w.length);
      } else {
        push('word', lw, i, i + w.length);
      }
      i += w.length;
      continue;
    }
    if (c === '×') {
      push('word', 'x', i, i + 1);
      i++;
      continue;
    }
    if (c === '–' || c === '—') {
      push('punct', '-', i, i + 1);
      i++;
      continue;
    }
    if (PUNCT.has(c)) {
      push('punct', c, i, i + 1);
      i++;
      continue;
    }
    push('other', c, i, i + 1);
    i++;
  }
  return { tokens, commentFrom: null };
}

import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { NAMED_COLORS } from '../pattern/colors';

const STITCH = /^(?:sc|hdc|dc|tr|trc|slst|sl\s*st|slip\s+stitch|ch|chain|chs|inc|incr|increase|dec|decrease|invdec|inv\s+dec|(?:sc|hdc|dc|tr)\d?tog|mr|magic\s+(?:ring|circle)|single\s+crochet|half\s+double\s+crochet|double\s+crochet|treble(?:\s+crochet)?|sk|skip)\b/i;
const HEADER = /^(?:r|rd|rds|rnd|rnds|round|rounds|row|rows)\s*\d+(?:\s*(?:-|–|to)\s*(?:r|rnd|row)?\s*\d+)?\s*[:.)]?/i;
const BARE_HEADER = /^\d+(?:\s*-\s*\d+)?\s*[:.)]/;
const COUNT = /^[([{]\s*\d+\s*(?:sts?|stitch(?:es)?|total|sc|dc|hdc)?\s*[)\]}]/i;
const REPEAT = /^(?:x\s*\d+|×\s*\d+|\*|rep(?:eat)?|times|more|around|across|twice|once|join|turn)\b|^\*/i;
const COLOR_NAMES = Object.keys(NAMED_COLORS).join('|');
const COLOR = new RegExp(
  `^(?:(?:change|switch)(?:\\s+colou?r)?\\s+to(?:\\s+colou?r)?\\s+[a-z0-9]+|(?:with|using)\\s+(?:colou?r\\s+[a-z0-9]+|(?:light|dark|pale|bright)?\\s*(?:${COLOR_NAMES})\\b|(?:[a-z]|mc|cc\\d*)\\b(?!\\s*(?:st|sl|hook|right|wrong)\\b))|colou?r\\s+[a-z0-9]+)`,
  'i',
);

interface State {
  lineStart: boolean;
}

/** Lightweight highlighter for crochet notation (the real parser runs separately). */
export const crochetLanguage = StreamLanguage.define<State>({
  name: 'crochet',
  startState: () => ({ lineStart: true }),
  token(stream, state) {
    if (stream.sol()) state.lineStart = true;
    if (stream.eatSpace()) return null;
    if (stream.match('//') || stream.match('#')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (state.lineStart) {
      state.lineStart = false;
      if (stream.match(HEADER) || stream.match(BARE_HEADER)) return 'heading';
    }
    if (stream.match(COUNT)) return 'atom';
    if (stream.match(COLOR)) return 'typeName';
    if (stream.match(STITCH)) return 'keyword';
    if (stream.match(REPEAT)) return 'operator';
    if (stream.match(/^\d+(?:st|nd|rd|th)?/i)) return 'number';
    if (stream.match(/^[a-z']+/i)) return null;
    stream.next();
    return null;
  },
});

export const crochetHighlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.heading, color: '#7b4fa0', fontWeight: '600' },
    { tag: tags.keyword, color: '#1f6f8b' },
    { tag: tags.number, color: '#b35c1e' },
    { tag: tags.atom, color: '#2f7d32', fontWeight: '600' },
    { tag: tags.operator, color: '#a23e6e' },
    { tag: tags.typeName, color: '#b8860b', fontStyle: 'italic' },
    { tag: tags.comment, color: '#8a8a8a', fontStyle: 'italic' },
  ]),
);

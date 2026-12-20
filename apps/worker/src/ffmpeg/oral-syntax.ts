// ASS visual themes, Bezier vector shape paths, and syntax-highlighted code tokenizer for oral-edit.
import type { OralEditStyle } from '@yusan/shared';
import { escapeAssText } from './subtitles.js';

export interface OralAssTheme {
  cardBg: string;
  cardBgAlpha: string;
  cardBorder: string;
  headerBg: string;
  surfaceBg: string;
  accent: string;
  textPrimary: string;
  textMuted: string;
  positive: string;
  negative: string;
  highlightRowBg: string;
  scrimBg: string;
  codeKeyword: string;
  codeString: string;
  codeNumber: string;
  codeComment: string;
  codePlain: string;
}

export const ORAL_ASS_THEMES: Readonly<Record<OralEditStyle, OralAssTheme>> = {
  TECH_DARK: {
    cardBg: '&H1B130F&', cardBgAlpha: '&H12&', cardBorder: '&HF6823B&', headerBg: '&H291C16&',
    surfaceBg: '&H30211A&', accent: '&HF8BD38&', textPrimary: '&HFAFAF8&', textMuted: '&HB8A394&',
    positive: '&H81B910&', negative: '&H7171F8&', highlightRowBg: '&H523720&', scrimBg: '&H120C08&',
    codeKeyword: '&HFA8BC4&', codeString: '&H89E7A5&', codeNumber: '&H5EC9FB&',
    codeComment: '&H9E8674&', codePlain: '&HF5ECE6&',
  },
  BUSINESS_GOLD: {
    cardBg: '&H14161D&', cardBgAlpha: '&H12&', cardBorder: '&H37AFD4&', headerBg: '&H1E222B&',
    surfaceBg: '&H252A36&', accent: '&H4EC6F0&', textPrimary: '&HF2F6FA&', textMuted: '&H9EB2C4&',
    positive: '&H7ECC52&', negative: '&H6B6BF0&', highlightRowBg: '&H2A3B4A&', scrimBg: '&H0D0F14&',
    codeKeyword: '&H64D2FA&', codeString: '&H88DB8A&', codeNumber: '&H84B8F8&',
    codeComment: '&H8D9BA8&', codePlain: '&HF2F6FA&',
  },
  CLEAN_LIGHT: {
    cardBg: '&HFCF9F8&', cardBgAlpha: '&H0E&', cardBorder: '&HE8D5CB&', headerBg: '&HF5EEEA&',
    surfaceBg: '&HEFE6E1&', accent: '&HE5464F&', textPrimary: '&H2A170F&', textMuted: '&H8B7464&',
    positive: '&H699605&', negative: '&H4444DC&', highlightRowBg: '&HFAE8E0&', scrimBg: '&HF7F3F0&',
    codeKeyword: '&HC83A6D&', codeString: '&H577804&', codeNumber: '&H0C58C2&',
    codeComment: '&H9E8E80&', codePlain: '&H2A170F&',
  },
  WHITEBOARD: {
    cardBg: '&HF2F7FA&', cardBgAlpha: '&H0A&', cardBorder: '&H3B332C&', headerBg: '&HE4EDF2&',
    surfaceBg: '&HDAE6EE&', accent: '&HD8631D&', textPrimary: '&H29231E&', textMuted: '&H736A61&',
    positive: '&H5B8A16&', negative: '&H3838D9&', highlightRowBg: '&HA6F0FE&', scrimBg: '&HEEF4F8&',
    codeKeyword: '&HB83D22&', codeString: '&H4D7A12&', codeNumber: '&H1959C9&',
    codeComment: '&H8A8076&', codePlain: '&H29231E&',
  },
  VIBRANT_POP: {
    cardBg: '&H2B141E&', cardBgAlpha: '&H10&', cardBorder: '&H8A48EC&', headerBg: '&H3E1D2B&',
    surfaceBg: '&H4A2334&', accent: '&H24D4FA&', textPrimary: '&HFFFFFF&', textMuted: '&HD9B8C8&',
    positive: '&H7EE834&', negative: '&H6D5CFF&', highlightRowBg: '&H6B2D52&', scrimBg: '&H1E0D15&',
    codeKeyword: '&H9F6BFF&', codeString: '&H8BF266&', codeNumber: '&H24D4FA&',
    codeComment: '&HB893A8&', codePlain: '&HFFFFFF&',
  },
};

const CODE_KEYWORDS = new Set([
  'const', 'let', 'var', 'function', 'async', 'await', 'return', 'if', 'else', 'for', 'while',
  'import', 'export', 'from', 'type', 'interface', 'class', 'new', 'try', 'catch', 'throw',
  'default', 'switch', 'case', 'break', 'continue', 'def', 'elif', 'in', 'not', 'and', 'or',
  'True', 'False', 'None', 'SELECT', 'FROM', 'WHERE', 'JOIN', 'GROUP', 'ORDER', 'INSERT',
  'UPDATE', 'DELETE', 'pub', 'fn', 'struct', 'impl', 'match', 'go', 'func', 'package',
  'true', 'false', 'null', 'undefined', 'public', 'private', 'readonly', 'extends', 'implements',
]);

const CODE_TOKEN_RE =
  /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\/\/.*$|--\s.*$|#.*$|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

export function buildRoundedRectPath(width: number, height: number, radius: number): string {
  const w = Math.max(2, Math.round(width));
  const h = Math.max(2, Math.round(height));
  const r = Math.max(0, Math.min(Math.round(radius), Math.floor(Math.min(w, h) / 2)));
  if (r <= 0) {
    return `m 0 0 l ${w} 0 ${w} ${h} 0 ${h}`;
  }
  const k = Math.round(r * 0.5523);
  return [
    `m ${r} 0 l ${w - r} 0`,
    `b ${w - r + k} 0 ${w} ${r - k} ${w} ${r}`,
    `l ${w} ${h - r}`,
    `b ${w} ${h - r + k} ${w - r + k} ${h} ${w - r} ${h}`,
    `l ${r} ${h}`,
    `b ${r - k} ${h} 0 ${h - r + k} 0 ${h - r}`,
    `l 0 ${r}`,
    `b 0 ${r - k} ${r - k} 0 ${r} 0`,
  ].join(' ');
}

export function buildCirclePath(diameter: number): string {
  const d = Math.max(2, Math.round(diameter));
  return buildRoundedRectPath(d, d, Math.round(d / 2));
}

function resolveTokenColor(token: string, theme: OralAssTheme): string {
  if (token.startsWith('//') || token.startsWith('#') || token.startsWith('--')) return theme.codeComment;
  if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`')) return theme.codeString;
  if (/^\d/.test(token)) return theme.codeNumber;
  if (CODE_KEYWORDS.has(token)) return theme.codeKeyword;
  return theme.codePlain;
}

export function highlightCodeLineAss(rawLine: string, theme: OralAssTheme): string {
  const clean = rawLine.replace(/[\r\n]+/g, ' ');
  const leadMatch = /^ +/.exec(clean);
  const leadCount = leadMatch ? leadMatch[0].length : 0;
  const rest = clean.slice(leadCount);
  const parts: string[] = leadCount > 0 ? ['\\h'.repeat(leadCount)] : [];
  let cursor = 0;
  CODE_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null = CODE_TOKEN_RE.exec(rest);
  while (match !== null) {
    if (match.index > cursor) {
      parts.push(`{\\c${theme.codePlain}}${escapeAssText(rest.slice(cursor, match.index))}`);
    }
    const token = match[0];
    parts.push(`{\\c${resolveTokenColor(token, theme)}}${escapeAssText(token)}`);
    cursor = match.index + token.length;
    match = CODE_TOKEN_RE.exec(rest);
  }
  if (cursor < rest.length) {
    parts.push(`{\\c${theme.codePlain}}${escapeAssText(rest.slice(cursor))}`);
  }
  return parts.length > 0 ? parts.join('') : '\\h';
}

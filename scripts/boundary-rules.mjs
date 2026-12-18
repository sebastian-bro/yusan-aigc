// TypeScript AST, directive-aware comment, deferred-marker, Ad-Law copy, shell, CSS, and theme rules.
import fs from 'node:fs';
import ts from 'typescript';

const FILE_DIRECTIVE_REGEX = /^(?:['"]use (?:client|strict|server)['"];?|#!\/usr\/bin\/env\s+\S+)$/;

const FORBIDDEN_DIRECTIVES = [
  ['@ts', 'ignore'].join('-'),
  ['@ts', 'expect', 'error'].join('-'),
  ['@ts', 'nocheck'].join('-'),
  ['eslint', 'disable'].join('-'),
];

const TODO_MARKER_REGEX = new RegExp(
  `\\b(?:${['TO' + 'DO', 'FIX' + 'ME', 'HA' + 'CK', 'XX' + 'X'].join('|')})\\b`,
);

const COMPAT_ANTI_PATTERNS = [
  new RegExp('\\bif\\s*\\([^)]*' + 'leg' + 'acy', 'i'),
  new RegExp('\\b' + 'leg' + 'acy_[a-z0-9_]+', 'i'),
  new RegExp('\\bis' + 'Leg' + 'acy\\b'),
  new RegExp('\u62bd\u5361\u53f0[^\\n]*\\.html', 'i'),
];

const AD_LAW_TERMS = [
  '\u5168\u7f51\u7b2c\u4e00',
  '\u5168\u7f51\u6700',
  '\u56fd\u5bb6\u7ea7',
  '\u6700\u9ad8\u7ea7',
  '\u6700\u4f73',
  '\u738b\u70b8',
  '\u7b2c\u4e00\u54c1\u724c',
  '\u7edd\u65e0\u4ec5\u6709',
  '\u4e07\u80fd',
  '\u9876\u7ea7',
  '\u6c38\u4e45\u514d\u8d39',
  '\u6c38\u4e45\u6709\u6548',
  '\u6c38\u4e0d\u5c01\u53f7',
  '\u5305\u7206',
  '\u5fc5\u7206',
  '\u7edd\u5bf9',
];

const AD_LAW_REGEX = new RegExp(
  `(?:${AD_LAW_TERMS.join('|')}|(?:^|[\\s"'\`\u201c\u300c\uff0c\u3002\uff01\uff1f\uff1a])100%(?=[\\s"'\`\u201d\u300d\uff0c\u3002\uff01\uff1f\\u4e00-\\u9fff]|$))`,
);

const HEX_COLOR_REGEX = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![0-9a-fA-F])/;

function collectCommentRanges(sf, content) {
  const byPos = new Map();
  const record = (ranges) => {
    if (!ranges) {
      return;
    }
    for (const r of ranges) {
      byPos.set(r.pos, r);
    }
  };
  const visit = (node) => {
    record(ts.getLeadingCommentRanges(content, node.pos));
    record(ts.getTrailingCommentRanges(content, node.end));
    ts.forEachChild(node, visit);
  };
  visit(sf);
  record(ts.getLeadingCommentRanges(content, sf.endOfFileToken.pos));
  return Array.from(byPos.values());
}

function checkCommentsAndDirectives(sf, content, relPath, violations) {
  const lines = content.split(/\r?\n/);
  const line1 = (lines[0] ?? '').replace(/^\uFEFF/, '');
  const headerLine = FILE_DIRECTIVE_REGEX.test(line1.trim()) ? 2 : 1;
  const headerText = lines[headerLine - 1] ?? '';
  if (!/^\/\/\s+\S/.test(headerText) || headerText.length > 120) {
    violations.push({
      file: relPath,
      line: headerLine,
      rule: 'TOP_COMMENT_SINGLE_LINE',
      detail: `Line ${headerLine} must be a single // <responsibility> comment (<=120 chars)`,
    });
  }
  for (const range of collectCommentRanges(sf, content)) {
    const line = sf.getLineAndCharacterOfPosition(range.pos).line + 1;
    const rawComment = content.slice(range.pos, range.end);
    if (TODO_MARKER_REGEX.test(rawComment)) {
      violations.push({ file: relPath, line, rule: 'NO_TODO_COMMENT', detail: 'Deferred marker forbidden' });
    }
    if (range.kind === ts.SyntaxKind.MultiLineCommentTrivia) {
      violations.push({ file: relPath, line, rule: 'NO_BLOCK_COMMENT', detail: 'Multi-line comment forbidden' });
    } else if (line > headerLine) {
      violations.push({ file: relPath, line, rule: 'NO_INLINE_COMMENT', detail: `Comments below line ${headerLine} forbidden` });
    }
  }
  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i] ?? '';
    for (const needle of FORBIDDEN_DIRECTIVES) {
      if (text.includes(needle)) {
        violations.push({ file: relPath, line: i + 1, rule: 'FORBIDDEN_DIRECTIVE', detail: needle });
      }
    }
  }
}

function isUserFacingCopyPath(normRel) {
  if (normRel.includes('.test.') || normRel.includes('.spec.')) {
    return false;
  }
  return (
    normRel.startsWith('apps/web/src/') ||
    normRel.startsWith('apps/api/src/seed/') ||
    normRel.startsWith('packages/shared/src/')
  );
}

function checkTextCopyRules(lines, relPath, isSrcFile, checkAdLaw, violations) {
  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i] ?? '';
    if (isSrcFile) {
      for (const regex of COMPAT_ANTI_PATTERNS) {
        if (regex.test(text)) {
          violations.push({ file: relPath, line: i + 1, rule: 'NO_LEGACY_PATCH', detail: regex.source });
        }
      }
    }
    if (checkAdLaw) {
      const adHit = text.match(AD_LAW_REGEX);
      if (adHit) {
        violations.push({ file: relPath, line: i + 1, rule: 'NO_PROHIBITED_AD_COPY', detail: adHit[0].trim() });
      }
    }
  }
}

function checkAstNodeRules(sf, relPath, isUiView, enforceFnCap, violations) {
  const visit = (node) => {
    const startLine = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      violations.push({ file: relPath, line: startLine, rule: 'NO_EXPLICIT_ANY', detail: 'Explicit any forbidden' });
    }
    if (
      enforceFnCap &&
      (ts.isFunctionDeclaration(node) ||
        ts.isArrowFunction(node) ||
        ts.isFunctionExpression(node) ||
        ts.isMethodDeclaration(node))
    ) {
      const endLine = sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
      const span = endLine - startLine + 1;
      if (span > 50) {
        violations.push({ file: relPath, line: startLine, rule: 'FUNCTION_LINE_CAP', detail: `${span} lines (>50)` });
      }
    }
    if (
      isUiView &&
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node))
    ) {
      const hit = node.text.match(HEX_COLOR_REGEX);
      if (hit) {
        violations.push({ file: relPath, line: startLine, rule: 'NO_HARDCODED_HEX', detail: hit[0] });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

export function auditCodeFile(filePath, relPath, violations) {
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);
  const normRel = relPath.replace(/\\/g, '/');
  const isTsx = normRel.endsWith('.tsx');
  const maxLines = isTsx ? 250 : 300;
  if (lines.length > maxLines) {
    violations.push({ file: relPath, line: lines.length, rule: 'FILE_LINE_CAP', detail: `${lines.length} lines (>${maxLines})` });
  }
  const scriptKind = isTsx ? ts.ScriptKind.TSX : normRel.endsWith('.mjs') ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, scriptKind);
  checkCommentsAndDirectives(sf, content, relPath, violations);
  const isUiView =
    normRel.startsWith('apps/web/src/components/') || normRel.startsWith('apps/web/src/pages/');
  const isSrcFile = normRel.includes('/src/') || normRel.startsWith('scripts/');
  checkAstNodeRules(sf, relPath, isUiView, isSrcFile, violations);
  checkTextCopyRules(lines, relPath, isSrcFile, isUserFacingCopyPath(normRel), violations);
}

export function auditShellFile(filePath, relPath, violations) {
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);
  if (lines.length > 300) {
    violations.push({ file: relPath, line: lines.length, rule: 'FILE_LINE_CAP', detail: `${lines.length} lines (>300)` });
  }
  if (!(lines[0] ?? '').startsWith('#!')) {
    violations.push({ file: relPath, line: 1, rule: 'SH_SHEBANG', detail: 'Line 1 must be a shebang' });
  }
  const line2 = lines[1] ?? '';
  if (!/^#\s+\S/.test(line2) || line2.length > 120) {
    violations.push({ file: relPath, line: 2, rule: 'SH_HEADER_COMMENT', detail: 'Line 2 must be single `# ...` (<=120 chars)' });
  }
  if (TODO_MARKER_REGEX.test(line2)) {
    violations.push({ file: relPath, line: 2, rule: 'NO_TODO_COMMENT', detail: 'Deferred marker forbidden' });
  }
  let heredocEnd = null;
  for (let i = 2; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (heredocEnd) {
      if (line.trim() === heredocEnd) {
        heredocEnd = null;
      }
      continue;
    }
    const hd = line.match(/<<-?\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/);
    if (hd) {
      heredocEnd = hd[1];
      continue;
    }
    if (/^\s*#/.test(line)) {
      violations.push({ file: relPath, line: i + 1, rule: 'SH_NO_INLINE_COMMENT', detail: 'Shell comments below line 2 forbidden' });
    }
  }
}

export function auditCssFile(filePath, relPath, violations) {
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  const first = lines[0] ?? '';
  if (!/^\/\*\s+.+\s+\*\/$/.test(first) || first.length > 120) {
    violations.push({ file: relPath, line: 1, rule: 'CSS_HEADER_COMMENT', detail: 'Line 1 must be single `/* ... */` (<=120 chars)' });
  }
  for (let i = 1; i < lines.length; i += 1) {
    if ((lines[i] ?? '').includes('/*')) {
      violations.push({ file: relPath, line: i + 1, rule: 'CSS_NO_EXTRA_COMMENT', detail: 'CSS comments below line 1 forbidden' });
    }
  }
}

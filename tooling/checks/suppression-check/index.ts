// suppression-check: リンターと型チェックの抑制コメントを列挙する。
// 使い方: node tooling/checks/suppression-check/index.ts [--report] [--files] [file...]
// 仕組み: コメントの指令を走査し、tooling/config/suppression-check.json の allow と直前の // Reason: で判定する。
// .pi のようなドットで始まるディレクトリは、** が当たらない。設定に書くときは .pi/** と明示する。
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectFiles, resolveTargets } from '../code-targets/index.ts';

/** 抑制指令を出すツールである。 */
export type SuppressionTool = 'oxlint' | 'eslint' | 'biome' | 'tsc';

/** 抑制が及ぶ範囲である。 */
export type SuppressionScope = 'line' | 'next-line' | 'block' | 'file';

/** 検出した抑制コメントである。 */
export interface Suppression {
  readonly file: string;
  readonly line: number;
  readonly tool: SuppressionTool;
  readonly directive: string;
  readonly scope: SuppressionScope;
  readonly rules: readonly string[];
  readonly before: string;
}

/** allow の 1 項目である。 */
export interface AllowEntry {
  readonly path: string;
  readonly rules: readonly string[];
}

/** 許可判定の結果である。 */
export interface Judgement {
  readonly kind: 'allowed' | 'no-reason' | 'not-listed';
  readonly suppression: Suppression;
}

/** コマンドライン引数の解析結果である。 */
export interface SuppressionArgs {
  readonly report: boolean;
  readonly explicit: boolean;
  readonly paths: readonly string[];
}

/** 抑制コメント検査の結果である。 */
export type SuppressionResult =
  | { readonly kind: 'skipped'; readonly output: string }
  | { readonly kind: 'passed'; readonly output: string }
  | { readonly kind: 'violated'; readonly output: string };

const DIRECTIVES: readonly (readonly [string, SuppressionTool, SuppressionScope | null])[] = [
  ['oxlint-disable-next-line', 'oxlint', 'next-line'],
  ['oxlint-disable-line', 'oxlint', 'line'],
  ['oxlint-disable', 'oxlint', 'block'],
  ['oxlint-enable', 'oxlint', null],
  ['eslint-disable-next-line', 'eslint', 'next-line'],
  ['eslint-disable-line', 'eslint', 'line'],
  ['eslint-disable', 'eslint', 'block'],
  ['eslint-enable', 'eslint', null],
  ['biome-ignore-all', 'biome', 'file'],
  ['biome-ignore-start', 'biome', 'block'],
  ['biome-ignore-end', 'biome', null],
  ['biome-ignore', 'biome', 'next-line'],
  ['@ts-nocheck', 'tsc', 'file'],
  ['@ts-ignore', 'tsc', 'next-line'],
  ['@ts-expect-error', 'tsc', 'next-line'],
];
// コメント本文の最初の語を、この表と完全一致で照合する。
// null の範囲は、抑制ではなく解除を表す。読むが報告しない。

interface ParsedDirective {
  readonly directive: string;
  readonly tool: SuppressionTool;
  readonly scope: SuppressionScope;
  readonly rules: readonly string[];
}

interface Comment {
  readonly body: string;
  readonly line: number;
}

interface StateBase {
  readonly line: number;
  readonly startLine: number;
  readonly body: string;
  readonly comments: readonly Comment[];
}

type ScanState =
  | (StateBase & { readonly kind: 'code' })
  | (StateBase & { readonly kind: 'line' })
  | (StateBase & { readonly kind: 'block' })
  | (StateBase & { readonly kind: 'single' })
  | (StateBase & { readonly kind: 'double' })
  | (StateBase & { readonly kind: 'template' });

const INITIAL_STATE: ScanState = {
  kind: 'code',
  line: 1,
  startLine: 0,
  body: '',
  comments: [],
};

/** 最初の語と残りに分ける。 */
function splitFirstWord(body: string): { readonly first: string; readonly rest: string } | null {
  const m = body.match(/^\s*(\S+)([\s\S]*)$/);
  if (!m) {
    return null;
  }
  const first = m[1];
  if (first === undefined) {
    return null;
  }
  return { first, rest: m[2] ?? '' };
}

/** oxlint / eslint のルール一覧を取り出す。 */
function parseOxEslintRules(rest: string): readonly string[] {
  const at = rest.search(/\s--+\s/);
  const rulePart = at === -1 ? rest : rest.slice(0, at);
  return rulePart
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');
}

/** biome のルール名を取り出す。 */
function parseBiomeRules(rest: string): readonly string[] {
  const colon = rest.indexOf(':');
  const targetPart = colon === -1 ? rest : rest.slice(0, colon);
  const trimmed = targetPart.trim();
  if (trimmed === '') {
    return [];
  }
  const m = trimmed.match(/^(.*?)\s*\([^)]*\)\s*$/);
  const name = m ? (m[1] ?? '').trim() : trimmed;
  if (name === '') {
    return [];
  }
  return [name];
}

/** コメント本文から抑制指令を読む。 */
function parseDirective(body: string): ParsedDirective | null {
  const split = splitFirstWord(body);
  if (!split) {
    return null;
  }
  const entry = DIRECTIVES.find((d) => d[0] === split.first);
  if (!entry) {
    return null;
  }
  if (entry[2] === null) {
    return null;
  }
  if (entry[1] === 'tsc') {
    return { directive: entry[0], tool: entry[1], scope: entry[2], rules: [] };
  }
  if (entry[1] === 'biome') {
    return {
      directive: entry[0],
      tool: entry[1],
      scope: entry[2],
      rules: parseBiomeRules(split.rest),
    };
  }
  return {
    directive: entry[0],
    tool: entry[1],
    scope: entry[2],
    rules: parseOxEslintRules(split.rest),
  };
}

/** 改行時の状態遷移を新しい状態として返す。 */
function advanceLine(state: ScanState): ScanState {
  if (state.kind === 'line') {
    return {
      ...state,
      kind: 'code',
      line: state.line + 1,
      startLine: 0,
      body: '',
      comments: [...state.comments, { body: state.body, line: state.startLine }],
    };
  }
  if (state.kind === 'block') {
    return { ...state, line: state.line + 1, body: `${state.body}\n` };
  }
  if (state.kind === 'single' || state.kind === 'double') {
    return { ...state, kind: 'code', line: state.line + 1 };
  }
  return { ...state, line: state.line + 1 };
}

/** 文字列状態へ遷移する。 */
function enterString(state: ScanState, kind: 'single' | 'double' | 'template'): ScanState {
  return { ...state, kind };
}

/** コメントを走査する。 */
function scanComments(text: string): readonly Comment[] {
  let state: ScanState = INITIAL_STATE;
  let i = 0;
  while (i < text.length) {
    const c = text[i] ?? '';
    const next = i + 1 < text.length ? (text[i + 1] ?? '') : '';
    if (c === '\n') {
      state = advanceLine(state);
      i += 1;
      continue;
    }
    if (state.kind === 'code') {
      if (c === '/' && next === '/') {
        state = { ...state, kind: 'line', startLine: state.line, body: '' };
        i += 2;
        continue;
      }
      if (c === '/' && next === '*') {
        state = { ...state, kind: 'block', startLine: state.line, body: '' };
        i += 2;
        continue;
      }
      if (c === "'") {
        state = enterString(state, 'single');
      } else if (c === '"') {
        state = enterString(state, 'double');
      } else if (c === '`') {
        state = enterString(state, 'template');
      }
      i += 1;
      continue;
    }
    if (state.kind === 'line') {
      state = { ...state, body: state.body + c };
      i += 1;
      continue;
    }
    if (state.kind === 'block') {
      if (c === '*' && next === '/') {
        state = {
          ...state,
          kind: 'code',
          startLine: 0,
          body: '',
          comments: [...state.comments, { body: state.body, line: state.startLine }],
        };
        i += 2;
        continue;
      }
      state = { ...state, body: state.body + c };
      i += 1;
      continue;
    }
    if (state.kind === 'single' || state.kind === 'double' || state.kind === 'template') {
      if (c === '\\') {
        if (next === '\n') {
          state = { ...state, line: state.line + 1 };
        }
        i += 2;
        continue;
      }
      const closer = state.kind === 'single' ? "'" : state.kind === 'double' ? '"' : '`';
      if (c === closer) {
        state = { ...state, kind: 'code' };
      }
      i += 1;
      continue;
    }
    i += 1;
  }
  if (state.kind === 'line' || state.kind === 'block') {
    return [...state.comments, { body: state.body, line: state.startLine }];
  }
  return state.comments;
}

/** ファイルの抑制コメントを検出する。 */
export function findSuppressions(file: string, text: string): readonly Suppression[] {
  const lines = text.split('\n');
  const out: Suppression[] = [];
  for (const comment of scanComments(text)) {
    const parsed = parseDirective(comment.body);
    if (!parsed) {
      continue;
    }
    const before = comment.line > 1 ? (lines[comment.line - 2] ?? '') : '';
    out.push({
      file,
      line: comment.line,
      tool: parsed.tool,
      directive: parsed.directive,
      scope: parsed.scope,
      rules: parsed.rules,
      before,
    });
  }
  return out;
}

/** オブジェクトか判定する。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** allow の設定を読む。 */
export function loadAllow(root: string): readonly AllowEntry[] {
  const configPath = path.join(root, 'tooling', 'config', 'suppression-check.json');
  let text: string;
  try {
    text = fs.readFileSync(configPath, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('suppression-check.json is not valid JSON');
  }
  if (!isRecord(data)) {
    throw new Error('suppression-check.json must have only allow');
  }
  const keys = Object.keys(data);
  if (keys.length !== 1 || keys[0] !== 'allow') {
    throw new Error('suppression-check.json must have only allow');
  }
  const rawAllow = data['allow'];
  if (!Array.isArray(rawAllow)) {
    throw new Error('suppression-check.json allow must be an array');
  }
  const allow: AllowEntry[] = [];
  for (const entry of rawAllow) {
    if (!isRecord(entry)) {
      throw new Error('suppression-check.json entry must have path and rules');
    }
    const entryPath = entry['path'];
    if (typeof entryPath !== 'string') {
      throw new Error('suppression-check.json entry path must be a string');
    }
    const entryRules = entry['rules'];
    if (!Array.isArray(entryRules) || entryRules.length === 0) {
      throw new Error('suppression-check.json entry rules must be a non-empty array of strings');
    }
    const rules: string[] = [];
    for (const rule of entryRules) {
      if (typeof rule !== 'string') {
        throw new Error('suppression-check.json entry rules must be a non-empty array of strings');
      }
      rules.push(rule);
    }
    allow.push({ path: entryPath, rules });
  }
  return allow;
}

/** 直前の行に Reason があるか判定する。 */
export function hasReason(before: string): boolean {
  const trimmed = before.trimStart();
  const prefix = '// Reason: ';
  if (!trimmed.startsWith(prefix)) {
    return false;
  }
  return /\S/.test(trimmed.slice(prefix.length));
}

/** 抑制コメントを許可設定と照合する。 */
export function judge(record: Suppression, allow: readonly AllowEntry[]): Judgement {
  const keys = record.rules.length === 0 ? [record.directive] : record.rules;
  for (const entry of allow) {
    if (!path.matchesGlob(record.file, entry.path)) {
      continue;
    }
    if (!keys.every((k) => entry.rules.includes(k))) {
      continue;
    }
    if (hasReason(record.before)) {
      return { kind: 'allowed', suppression: record };
    }
    return { kind: 'no-reason', suppression: record };
  }
  return { kind: 'not-listed', suppression: record };
}

/** コマンドライン引数を解析する。 */
export function parseArgs(argv: readonly string[]): SuppressionArgs {
  let report = false;
  let explicit = false;
  const paths: string[] = [];
  for (const arg of argv) {
    if (arg === '--report') {
      report = true;
      continue;
    }
    if (arg === '--files') {
      explicit = true;
      continue;
    }
    if (arg.startsWith('--')) {
      throw new Error(`unknown argument: ${arg}`);
    }
    paths.push(arg);
  }
  return { report, explicit, paths };
}

/** 1 件の判定結果を表示用に組み立てる。 */
function formatRecord(record: Suppression, kind: Judgement['kind']): string {
  const rules = record.rules.length === 0 ? 'all' : record.rules.join(', ');
  const verdict =
    kind === 'allowed'
      ? 'allowed'
      : kind === 'not-listed'
        ? 'not allowed'
        : "no Reason line: add // Reason: above in Japanese (owner's approval needed)";
  return `${record.file}:${record.line}: ${record.directive} [${record.tool}] ${rules} ${verdict}`;
}

/**
 * 抑制コメントを検査する。
 * @param root 検査するルートの絶対パス
 * @param targets 全体なら 'all'、指定ファイルならそのパスの一覧
 * @param options 表示の指定
 * @returns 検査結果と表示用の出力
 */
export function runSuppressionCheck(
  root: string,
  targets: 'all' | readonly string[],
  options: { readonly report: boolean },
): SuppressionResult {
  const allow = loadAllow(root);
  const rels = targets === 'all' ? collectFiles(root) : resolveTargets(root, targets);
  const found: Suppression[] = [];
  for (const rel of rels) {
    const text = fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
    for (const item of findSuppressions(rel, text)) {
      found.push(item);
    }
  }
  found.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
  const verdicts = found.map((s) => judge(s, allow));
  const allowed = verdicts.filter((v) => v.kind === 'allowed');
  const violations = verdicts.filter((v) => v.kind !== 'allowed');
  const lines = [
    'suppression-check: Report to the owner. A suppressed rule is a bypass unless the whitelist and the Reason line allow it.',
    'suppression-check: Fix the code, or ask the owner to allow it.',
  ];
  const shown = options.report ? verdicts : violations;
  for (const v of shown) {
    lines.push(formatRecord(v.suppression, v.kind));
  }
  if (shown.length === 0) {
    lines.push('No findings.');
  }
  lines.push(
    `suppression-check: ${rels.length} files, ${violations.length} violations, ${allowed.length} allowed.`,
  );
  const output = lines.join('\n');
  if (rels.length === 0) {
    return { kind: 'skipped', output };
  }
  return { kind: violations.length > 0 ? 'violated' : 'passed', output };
}

/** コマンドライン引数から検査を実行する。 */
export function run(root: string, options: SuppressionArgs): number {
  const targets = options.explicit || options.paths.length > 0 ? options.paths : 'all';
  const result = runSuppressionCheck(root, targets, { report: options.report });
  console.log(result.output);
  return result.kind === 'violated' ? 1 : 0;
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    const options = parseArgs(process.argv.slice(2));
    process.exit(run(process.cwd(), options));
  } catch (error) {
    console.error(`suppression-check: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

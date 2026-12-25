/**
 * 移行の対象判定と、テンプレートによる文書の差し替え内容を組み立てる。
 *
 * 記録の有無は Issue 管理の公開入口に聞き、保存先の構造は扱わない。
 * テンプレートからは `## Skeleton` のフェンス付きブロックを取り出す。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hasRecords, initializeRecords } from '../../issue/management/index.ts';

/** 初期化対象を絞る値 */
export type Only = 'issues' | 'replace';

/** 指定できる `--only` の値 */
export const ONLY_VALUES: readonly Only[] = ['issues', 'replace'];

/** 移行許可ファイルのルートからの相対パス */
export const STARTER_FILE = 'starter/product-ready/.starter';

/** テンプレートの出所 */
export interface Skeleton {
  readonly file: string;
  readonly heading: string;
}

/** 記録の削除対象 */
export interface RemoveTarget {
  readonly action: 'remove';
  readonly label: 'issues';
}

/** テンプレートに差し替える対象 */
export interface ReplaceTarget {
  readonly action: 'replace';
  readonly label: 'replace';
  readonly at: string;
}

/** 見つけた対象 */
export type FoundEntry = RemoveTarget | (ReplaceTarget & { readonly path: string });

/** 表示する見出し */
export interface Label {
  readonly label: string;
  readonly verb: 'remove' | 'replace';
  readonly detail?: string;
}

/** テンプレートに差し替える文書 */
const REPLACE_TARGETS: readonly ReplaceTarget[] = [
  { action: 'replace', label: 'replace', at: 'ROADMAP.md' },
  { action: 'replace', label: 'replace', at: 'README.md' },
  { action: 'replace', label: 'replace', at: 'README.ja.md' },
];

/** 表示する並び */
const LABELS: readonly Label[] = [
  {
    label: 'issues',
    verb: 'remove',
    detail: 'the whole issue records will be removed.',
  },
  {
    label: 'replace',
    verb: 'replace',
    detail: 'these files will be replaced from rules/ templates.',
  },
];

/**
 * テンプレートを組み立てる。`file` か `heading` が空なら投げる。
 * @param file テンプレートを持つファイル（ルートからのパス）
 * @param heading その中の見出し
 * @returns テンプレートの出所
 */
function skeleton(file: string, heading: string): Skeleton {
  if (file === '' || heading === '') {
    throw new Error(`a skeleton needs a file and a heading: ${file} / ${heading}`);
  }
  return { file, heading };
}

/** 差し替える対象ごとのテンプレート */
const SKELETONS: ReadonlyMap<string, Skeleton> = new Map([
  ['ROADMAP.md', skeleton('rules/roadmap.md', '## Skeleton')],
  ['README.md', skeleton('rules/readme.format.md', '## Skeleton')],
  ['README.ja.md', skeleton('rules/readme.format.md', '## Skeleton')],
]);

/**
 * `at` のテンプレートを返す。表に無ければ投げ、テンプレートのファイルが `root` の下に無ければそのパスを入れて投げる。
 * @param root リポジトリのルート
 * @param at 差し替える対象
 * @returns テンプレートの出所
 */
export function skeletonFor(root: string, at: string): Skeleton {
  const found = SKELETONS.get(at);
  if (found === undefined) {
    throw new Error(`no skeleton for: ${at}`);
  }
  const path = join(root, found.file);
  if (!existsSync(path)) {
    throw new Error(`no skeleton file: ${path}`);
  }
  return found;
}

/** 指定した値が `--only` の値か */
export function isOnly(value: string): value is Only {
  return ONLY_VALUES.some((known) => known === value);
}

/** `--only` の値を確かめる */
function parseOnly(only: string | undefined): Only | undefined {
  if (only === undefined) {
    return undefined;
  }
  if (isOnly(only)) {
    return only;
  }
  throw new Error(`invalid value for --only: ${only}`);
}

/**
 * 消す物と差し替える物を集める。記録の初期化は管理側に記録専用領域の有無だけを聞き、保存先を探索しない。
 * @param root リポジトリのルート
 * @param only 絞る対象（undefined なら記録と文書の両方）
 * @returns 見つけた物
 */
export function plan(root: string, only?: string): readonly FoundEntry[] {
  const selected = parseOnly(only);
  if (!existsSync(root)) {
    throw new Error(`no such directory: ${root}`);
  }
  const out: FoundEntry[] = [];
  if ((selected === undefined || selected === 'issues') && hasRecords(root)) {
    out.push({ action: 'remove', label: 'issues' });
  }
  if (selected === undefined || selected === 'replace') {
    for (const row of REPLACE_TARGETS) {
      const path = join(root, row.at);
      if (existsSync(path)) {
        out.push({ action: 'replace', label: 'replace', at: row.at, path });
      }
    }
  }
  return out;
}

/**
 * 表示する見出しを返す。`only` があればその1つだけにする。
 * @param only 絞る対象
 * @returns 表示する見出し
 */
export function labels(only?: string): readonly Label[] {
  const selected = parseOnly(only);
  return LABELS.filter((label) => selected === undefined || label.label === selected);
}

/** テンプレートのフェンス付きブロックを抜き出す記号 */
const FENCE = /^(`{3,}|~{3,})/;

/**
 * 見出しの後ろにある最初のフェンス付きブロックの中身を返す。無ければ null。
 * @param text 読んだファイル
 * @param heading 見出しの行
 * @returns ブロックの中身
 */
function blockUnder(text: string, heading: string): string | null {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) {
    return null;
  }
  let mark = '';
  let open = -1;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === undefined) {
      continue;
    }
    const trimmed = line.trim();
    if (open === -1) {
      const found = FENCE.exec(trimmed);
      if (found) {
        mark = found[1] ?? '';
        open = index;
      }
      continue;
    }
    if (trimmed === mark) {
      return lines.slice(open + 1, index).join('\n');
    }
  }
  return null;
}

/** 置き換える前の README の `###` 1つ分 */
interface DefaultLine {
  readonly heading: string;
  readonly paragraph: string;
}

/**
 * `##` 範囲の中にある `###` の行位置を返す。
 * @param lines 行の並び
 * @param from 範囲の先頭
 * @param to 範囲の末尾
 * @returns `### ` で始まる行の位置
 */
function h3Indices(lines: readonly string[], from: number, to: number): readonly number[] {
  const found: number[] = [];
  for (let index = from; index < to; index += 1) {
    const line = lines[index];
    if (line !== undefined && line.startsWith('### ')) {
      found.push(index);
    }
  }
  return found;
}

/** `##` までの見出し（`#` と `##`）に一致する */
const H2 = /^#{1,2} /;

/**
 * `##` 見出しの直後の本文の範囲を返す。`###` では切らず、次の `##` までを含む。見出しが無ければ null。
 * @param lines 行の並び
 * @param heading `##` 見出しの行
 * @returns 範囲
 */
function h2Range(
  lines: readonly string[],
  heading: string,
): { readonly from: number; readonly to: number } | null {
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) {
    return null;
  }
  let to = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line !== undefined && H2.test(line)) {
      to = index;
      break;
    }
  }
  return { from: start + 1, to };
}

/**
 * `###` の直後の段落を返す。段落が無ければ null。
 * @param lines 行の並び
 * @param index `###` の行位置
 * @param end 範囲の末尾
 * @returns 空行までの本文を空白でつないだ物
 */
function paragraphAfter(lines: readonly string[], index: number, end: number): string | null {
  const parts: string[] = [];
  for (let at = index + 1; at < end; at += 1) {
    const line = lines[at];
    if (line === undefined) {
      continue;
    }
    if (line.trim() === '') {
      if (parts.length > 0) {
        break;
      }
      continue;
    }
    if (line.startsWith('#')) {
      break;
    }
    parts.push(line.trim());
  }
  if (parts.length === 0) {
    return null;
  }
  return parts.join(' ');
}

/**
 * 置き換える前の README の同じ `##` 見出しから各 `###` の段落を集める。見出しや段落がなければ投げる。
 * @param sourceLines 置き換える前の README の行
 * @param heading `##` 見出しの行
 * @returns `###` の並び
 */
function collectUnder(sourceLines: readonly string[], heading: string): readonly DefaultLine[] {
  const range = h2Range(sourceLines, heading);
  if (range === null) {
    throw new Error(`no such heading: ${heading}`);
  }
  const targets = h3Indices(sourceLines, range.from, range.to);
  if (targets.length < 2) {
    throw new Error(`not enough headings under ${heading}`);
  }
  return targets.map((at) => {
    const line = sourceLines[at];
    const name = line === undefined ? '' : line.slice('### '.length).trim();
    if (name === '') {
      throw new Error(`no heading name under ${heading}`);
    }
    const paragraph = paragraphAfter(sourceLines, at, range.to);
    if (paragraph === null || paragraph === '') {
      throw new Error(`no paragraph under ### ${name}`);
    }
    return { heading: name, paragraph };
  });
}

/**
 * `##` 見出しの下の `###` が2つ以上あるとき、後ろの `###` の本文を `- <見出しの名前>: <段落>` の箇条書きで置き換える。`###` が2つ未満なら `block` をそのまま返す。
 * @param block テンプレートのブロック
 * @param source 置き換え前の README
 * @returns 置き換えた本文と、箇条書きで埋めた `###` の見出し名
 */
export function fillDefaults(
  block: string,
  source: string,
): { readonly text: string; readonly filled: readonly string[] } {
  const sourceLines = source.split('\n');
  let out = block.split('\n');
  const headings: string[] = [];
  for (const line of out) {
    if (line.startsWith('## ') && !headings.includes(line)) {
      headings.push(line);
    }
  }
  const groups: string[][] = [];
  for (let h = headings.length - 1; h >= 0; h -= 1) {
    const heading = headings[h];
    if (heading === undefined) {
      continue;
    }
    const range = h2Range(out, heading);
    if (range === null) {
      continue;
    }
    const h3 = h3Indices(out, range.from, range.to);
    const second = h3[1];
    if (second === undefined) {
      continue;
    }
    const lines = collectUnder(sourceLines, heading);
    const bullets = lines.map((entry) => `- ${entry.heading}: ${entry.paragraph}`);
    groups.push(lines.map((entry) => entry.heading));
    out = [...out.slice(0, second + 1), '', ...bullets, '', ...out.slice(range.to)];
  }
  return { text: out.join('\n'), filled: groups.toReversed().flat() };
}

/** 差し替えの仕事 */
export interface Job {
  readonly at: string;
  readonly path: string;
  readonly text: string;
  readonly filled: readonly string[];
}

/**
 * 差し替えの仕事を作る。テンプレートを読み、書く中身を決める。読めなければ投げる。
 * @param root リポジトリのルート
 * @param entries 見つけた物
 * @returns 差し替えの仕事
 */
export function jobsFor(root: string, entries: readonly FoundEntry[]): readonly Job[] {
  const jobs: Job[] = [];
  for (const entry of entries) {
    if (entry.action !== 'replace') {
      continue;
    }
    const template = skeletonFor(root, entry.at);
    const source = readFileSync(join(root, template.file), 'utf8');
    const block = blockUnder(source, template.heading);
    if (block === null) {
      throw new Error(`no block under ${template.heading}: ${template.file}`);
    }
    const current = readFileSync(entry.path, 'utf8');
    const { text, filled } = fillDefaults(block, current);
    jobs.push({ at: entry.at, path: entry.path, text: `${text}\n`, filled });
  }
  return jobs;
}

/**
 * 表示の見出しを、仕事の `filled` から重複なく順に並べる。
 * @param jobs 仕事
 * @returns 見出しの並び
 */
export function headingsOf(jobs: readonly Job[]): readonly string[] {
  const seen = new Set<string>();
  const headings: string[] = [];
  for (const job of jobs) {
    for (const name of job.filled) {
      if (!seen.has(name)) {
        seen.add(name);
        headings.push(name);
      }
    }
  }
  return headings;
}

/** 記録専用領域全体の初期化を管理側に依頼する */
export function removeRecords(root: string): void {
  initializeRecords(root);
}

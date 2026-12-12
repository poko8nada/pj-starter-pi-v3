/**
 * issue の記録から、今回の変更の範囲を決める。
 *
 * `## Todos` と `## Mutation check` の `Commit:` を読み、最初の Todo コミットの親を比較起点にする。
 * 記録が欠けている、履歴に別作業のコミットが混ざる、issue の記録以外の変更がある、の
 * いずれかなら実行しない理由を返す。部分的な差分にすり替えて実行しない。
 */

/** 変更後の行の範囲。 */
export interface ChangedLines {
  readonly first: number;
  readonly last: number;
}

/** コンテキストなしの Git 差分から、変更後の行だけを取り出す。 */
export function changedLines(patch: string): readonly ChangedLines[] {
  const ranges: ChangedLines[] = [];
  for (const match of patch.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const first = Number(match[1]);
    const count = Number(match[2] ?? 1);
    if (count > 0) ranges.push({ first, last: first + count - 1 });
  }
  return ranges;
}

/** Todos の 1 件 */
export interface Todo {
  readonly index: number;
  /** `Commit:` の値。まだ記録されていなければ null */
  readonly commit: string | null;
}

/** 記録されたコミットの取り出し結果 */
export type Recorded =
  | { readonly kind: 'ready'; readonly commits: readonly string[] }
  | { readonly kind: 'notRun'; readonly reason: string };

/** 範囲を確かめる材料 */
export interface JudgeInput {
  /** 記録された Todo と Runs のコミット。古い順 */
  readonly recorded: readonly string[];
  /** 最初の Todo コミットの親 */
  readonly parent: string;
  /** 親から HEAD までのコミット。新しい順 */
  readonly history: readonly string[];
  /** 作業ツリーの変更。ルートからのパス */
  readonly changes: readonly string[];
  /** 記録だけを変えたコミット。記録に無くても実行を止めない */
  readonly recordOnly?: readonly string[];
  /** この issue のファイル。ルートからのパス */
  readonly issueFile: string;
}

/** 実行してよいかの判定 */
export type Range =
  | { readonly kind: 'ready'; readonly since: string }
  | { readonly kind: 'notRun'; readonly reason: string };

/** Todo の行の形。`Commit:` の値はプレースホルダなら空白を含む */
const TODO_LINE = /^(\d+)\.\s+.*\s+Commit:\s*(.+?)\s*$/;

/** 記録がまだ無いことを表す値の始まり */
const PLACEHOLDER = '<';

/**
 * 未コミットでも実行を止めない文書。テストが読まないので、測った状態は変わらない。
 * `ROADMAP.md` と `DEFINITION.md` はオーナーと work の記録で、レビューまでコミットしない。
 */
const WORK_DOCS = new Set([
  'ROADMAP.md',
  'DEFINITION.md',
  'SPEC.md',
  'DESIGN.md',
  'IMPLEMENTATION.md',
]);

/**
 * issue の本文から Todos を読む。
 * @param body issue の本文
 * @returns Todos。`Commit:` がまだプレースホルダなら commit は null
 */
export function todosOf(body: string): readonly Todo[] {
  const lines = body.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === '## Todos');
  if (start === -1) {
    throw new Error('the issue has no ## Todos');
  }
  const todos: Todo[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) {
      break;
    }
    const found = TODO_LINE.exec(line);
    if (found === null) {
      continue;
    }
    const value = found[2];
    todos.push({ index: Number(found[1]), commit: value.startsWith(PLACEHOLDER) ? null : value });
  }
  return todos;
}

/**
 * `## Mutation check` に記録された対応コミットを読む。
 * @param body issue の本文
 * @returns 対応コミット。無ければ空
 */
export function mutationCommitsOf(body: string): readonly string[] {
  const lines = body.split('\n');
  const start = lines.findIndex((line) => line.trim() === '## Mutation check');
  if (start === -1) return [];
  const commits: string[] = [];
  let inRuns = false;
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) break;
    if (line.startsWith('### ')) {
      inRuns = line.trim() === '### Runs';
      continue;
    }
    if (!inRuns || !line.trimStart().startsWith('|')) continue;
    const cells = line.split('|').map((cell) => cell.trim());
    if (cells[1] === 'Round' || /^-+$/.test(cells[1])) continue;
    const hash = cells[5];
    const hashes = hash === '-' ? [] : hash.split(',').map((value) => value.trim());
    if (
      cells.length !== 7 ||
      !/^\d+$/.test(cells[1]) ||
      !hashes.every((value) => /^[a-f0-9]{4,64}$/.test(value))
    ) {
      throw new Error('invalid Commit in Mutation check Runs');
    }
    commits.push(...hashes);
  }
  return commits;
}

/**
 * 記録された Todo コミットを取り出す。
 * @param todos Todos
 * @returns 古い順のコミット。欠けていれば理由
 */
export function recordedCommits(todos: readonly Todo[]): Recorded {
  if (todos.length === 0) {
    return { kind: 'notRun', reason: 'the issue has no todo' };
  }
  const commits: string[] = [];
  for (const todo of todos) {
    if (todo.commit === null) {
      return { kind: 'notRun', reason: `todo ${todo.index} has no commit` };
    }
    commits.push(todo.commit);
  }
  return { kind: 'ready', commits };
}

/**
 * 同じコミットか返す。記録は短いハッシュ、履歴は full のハッシュである。
 * @param full 履歴のハッシュ
 * @param short 記録のハッシュ
 * @returns 同じコミットなら true
 */
function sameCommit(full: string, short: string): boolean {
  return full.startsWith(short);
}

/**
 * 記録と履歴と作業ツリーから、実行してよいか決める。
 * @param input 確かめる材料
 * @returns 比較起点、または実行しない理由
 */
export function judgeRange(input: JudgeInput): Range {
  const history = input.history.toReversed();
  const recordOnly = new Set(input.recordOnly ?? []);
  const recorded = history.filter((commit) =>
    input.recorded.some((short) => sameCommit(commit, short)),
  );
  const extra = history.find((commit) => !recorded.includes(commit) && !recordOnly.has(commit));
  if (extra !== undefined) {
    return { kind: 'notRun', reason: `the history has a commit that is not recorded: ${extra}` };
  }
  const missing = input.recorded.find(
    (short) => !recorded.some((commit) => sameCommit(commit, short)),
  );
  if (missing !== undefined) {
    return { kind: 'notRun', reason: `the recorded commit is not in the history: ${missing}` };
  }
  if (input.recorded.some((short, at) => !sameCommit(recorded[at] ?? '', short))) {
    return { kind: 'notRun', reason: 'the recorded commits are in a different order' };
  }
  const others = input.changes.filter((path) => !isRecord(path, input.issueFile));
  if (others.length > 0) {
    return { kind: 'notRun', reason: `the working tree has changes: ${others.join(', ')}` };
  }
  return { kind: 'ready', since: input.parent };
}

/**
 * その変更が issue の記録か返す。
 * @param path 変更されたパス
 * @param issueFile この issue のファイル
 * @returns issue のファイルか、未コミットを許す文書なら true
 */
export function isRecord(path: string, issueFile: string): boolean {
  return path === issueFile || WORK_DOCS.has(path.split('/').pop() ?? path);
}

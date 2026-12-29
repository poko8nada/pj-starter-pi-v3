/**
 * issue の本文を組み立てる。`--add` が書く骨組みと、`--set` が差し込む塊。
 *
 * 通常 issue では見出しをタイトルのすぐ後に差し込む。`in_review` で Review が Files と Todos の上に来る。
 * upgrade 専用 issue は種別マーカーを保ち、共通の塊に専用の記録欄を加える。既存の記録は消さない。
 */

import type { IssueKind, Priority } from '../types.ts';
import { hasHeading } from './heading.ts';
import {
  isUpgradeIssue,
  UPGRADE_CONFIRMATION,
  UPGRADE_RESEARCH,
  UPGRADE_SCOPE,
  UPGRADE_TITLE_SUFFIX,
  upgradeHeaderLength,
} from './upgrade.ts';

export {
  addUpgradeAudit,
  addUpgradeExecution,
  addUpgradePending,
  isUpgradeIssue,
} from './upgrade.ts';

/** Affected の Code が持つ 1 件 */
export type AffectedPath = {
  readonly path: string;
  readonly dir: boolean;
};

/** ツリーの 1 ノード */
type Node = {
  readonly name: string;
  readonly dir: boolean;
  readonly children: Map<string, Node>;
};

/** レビューのタイプと、その観点 */
const REVIEW_TYPES = [
  { key: 'A', title: 'Structure', viewpoints: [['Structure', '構造のルール違反、またはなし']] },
  {
    key: 'B',
    title: 'Responsibility',
    viewpoints: [['Responsibility', '責務の分離・公開操作・共通化のルール違反、またはなし']],
  },
  {
    key: 'C',
    title: 'Dependencies',
    viewpoints: [['Dependencies', '参照経路・依存方向・依存注入のルール違反、またはなし']],
  },
  {
    key: 'D',
    title: 'Coding and code comments',
    viewpoints: [
      ['Coding', 'コーディングのルール違反、またはなし'],
      ['Code comments', 'コードコメントのルール違反、またはなし'],
    ],
  },
  {
    key: 'E',
    title: 'Test and test comments',
    viewpoints: [
      ['Test', 'テストのルール違反、またはなし'],
      ['Test comments', 'テストコメントのルール違反、またはなし'],
    ],
  },
  { key: 'F', title: 'Docs', viewpoints: [['Docs', 'ドキュメントのルール違反、またはなし']] },
] as const;

/** レビューのタイプ */
type ReviewType = (typeof REVIEW_TYPES)[number];

/** レビューのラウンド数 */
const ROUNDS = [1, 2] as const;

/** `## Files` の変更のバッジ */
const BADGE = /\s+(add|update|drop)$/;

/** Todos に置くテンプレートの数 */
const TODOS = [1, 2] as const;

/**
 * 各テスト種別に共通するケース記入欄を作る。
 * @param given 前提や入力条件の記入例
 * @returns テストケースと削除理由の記入欄
 */
function testCase(given: string): string {
  return `1. <Add|Update|Keep|Remove>: <${given} → 期待する結果> \`ファイルパス（Add は想定パス）\`
     - Reason: <Remove のみ。削除理由と、重複なら代わりに保証するケース>`;
}

/**
 * `--add` が書く骨組みを作る。
 * @param title issue のタイトル
 * @param priority 優先度
 * @param kind issue の種別
 * @returns issue の本文
 */
export function scaffold(title: string, priority: Priority, kind: IssueKind = 'normal'): string {
  const upgrade = kind === 'upgrade';
  const marker = upgrade ? UPGRADE_TITLE_SUFFIX : '';
  const inScopePrompt = '<調査結果に基づくアプローチ> [<対応する成果条件の番号>]';
  const scope = upgrade
    ? UPGRADE_SCOPE
    : `- In:
  - <kind>:
    - ${inScopePrompt}
    - ${inScopePrompt}
  - <kind>:
    - ${inScopePrompt}
- Out:
  - <kind>: <Outである理由>`;
  return `# ${title}:${priority}${marker}

## Purpose & Description

- Purpose: <誰のどんな問題を解決するか、なぜ必要か>
- Description: <変更の概要>
  - Outcomes:
    - O1: <変更後に成り立つこと。比較する場合は、比較元・揃える点・異なってよい点も記入する>
  - Out of scope: <変えないこと、別途扱うこと、またはなし>

### Research & Trial

- Outside(from official, knowledge, and web source)
  - <知見や事実>
    - [出典名](url)
- Inside(from code, log, and etc)
  - <知見や事実>
    - [ファイルパス](path)
- Trial(from worktree)
  - <試行の要否は未判定>${upgrade ? `\n\n${UPGRADE_RESEARCH}` : ''}

## Scope

${scope}

## Definition

- \`<セクションから対象項目までを > でつないだパス。Feature・Capability は ID で指定>\`(<added|updated|dropped|kept>): <追加・更新は新しい内容、削除は空欄、維持は理由>

## Capability Acceptance

### <Capability ID>

- Integration
  ${testCase('前提・操作')}
- E2E
  ${testCase('前提・操作')}
- Unit
  ${testCase('入力条件')}

## Affected

### Keywords

\`<キーワード>\`,\`<キーワード>\`,...

### Code

- Path: \`<パス>\`
  - Kind: \`module\` | \`test\` | \`doc\` | \`config\` | \`artifact\` | \`dir\`
  - Edge: \`needs\` | \`names\` | \`mentions\` | \`checks\` | \`contains\` | \`defines\` \`<パス>\`

### External

- Name: \`<外のもの>\`
  - Kind: \`env\` | \`contract\` | \`event\` | \`data\` | \`path\` | \`limit\`
  - Used by: \`<それを使うパス>\`
`;
}

/**
 * `## Affected` の直下の `### Code` から、パスを取り出す。
 * @param body issue の本文
 * @returns パスと、それがフォルダかどうか
 */
export function affectedPaths(body: string): readonly AffectedPath[] {
  const lines = body.split('\n');
  const affected = lines.findIndex((line) => line.trimEnd() === '## Affected');
  if (affected === -1) {
    throw new Error('issue has no ## Affected');
  }
  const afterAffected = lines.slice(affected + 1);
  const affectedEnd = afterAffected.findIndex((line) => line.startsWith('## '));
  const affectedLines = affectedEnd === -1 ? afterAffected : afterAffected.slice(0, affectedEnd);
  const codeAt = affectedLines.findIndex((line) => line.trimEnd() === '### Code');
  if (codeAt === -1) {
    throw new Error('issue has no ### Code');
  }
  const rest = affectedLines.slice(codeAt + 1);
  const end = rest.findIndex((line) => line.startsWith('#'));
  const section = end === -1 ? rest : rest.slice(0, end);
  return section.flatMap((line, at): readonly AffectedPath[] => {
    const path = /^- Path: `(.+)`$/.exec(line);
    if (path === null) {
      return [];
    }
    const value = path[1];
    if (value === undefined) {
      throw new Error('Affected path is missing');
    }
    if (value.includes('<') || value.includes('>')) {
      throw new Error(`Affected path is a placeholder: ${value}`);
    }
    return [{ path: value, dir: readsDir(section, at) }];
  });
}

/**
 * Affected のパスから、`## Files` のツリーを作る。
 * @param entries Affected のパス
 * @returns フォルダを先に、同じ深さは名前順に並べたツリー。1 件もなければ `なし`
 */
export function filesTree(entries: readonly AffectedPath[]): string {
  const dirs = directoriesOf(entries);
  const lines = renderTree(buildTree(entries, dirs), 0);
  return lines.length === 0 ? 'なし' : lines.join('\n');
}

/**
 * Affected のパスから、フォルダになるパスを集める。
 * @param entries Affected のパス
 * @returns フォルダのパス
 */
function directoriesOf(entries: readonly AffectedPath[]): ReadonlySet<string> {
  const dirs = new Set<string>();
  for (const entry of entries) {
    const segments = splitPath(entry.path);
    const last = entry.dir ? segments.length : segments.length - 1;
    for (let i = 1; i <= last; i++) {
      dirs.add(segments.slice(0, i).join('/'));
    }
  }
  return dirs;
}

/**
 * フォルダかどうかを先に決めてから、ツリーを組む（ノードを後から書き換えない）。
 * @param entries Affected のパス
 * @param dirs フォルダのパス
 * @returns ツリーのルート
 */
function buildTree(entries: readonly AffectedPath[], dirs: ReadonlySet<string>): Node {
  const root = makeNode('', true);
  for (const entry of entries) {
    const segments = splitPath(entry.path);
    let node = root;
    for (const [index, segment] of segments.entries()) {
      const known = node.children.get(segment);
      if (known !== undefined) {
        node = known;
        continue;
      }
      const created = makeNode(segment, dirs.has(segments.slice(0, index + 1).join('/')));
      node.children.set(segment, created);
      node = created;
    }
  }
  return root;
}

/**
 * ノードを 1 つ作る。
 * @param name 名前
 * @param dir フォルダか
 * @returns ノード
 */
function makeNode(name: string, dir: boolean): Node {
  return { name, dir, children: new Map() };
}

/**
 * パスを区切りで分ける。
 * @param path パス
 * @returns 区切りを除いた部分
 */
function splitPath(path: string): readonly string[] {
  return path.split('/').filter((part) => part !== '');
}

/**
 * 確認の 2 観点を作る。review の Confirmation と work の Pre-review Confirmation で同じ書式を使う。
 * @param verification 検証結果の書き方
 * @param finding 見つかった不具合の書き方
 * @returns 番号付きの観点
 */
function confirmationViewpoints(verification: string, finding: string): readonly string[] {
  return [
    '1. Verification:',
    `   - ${verification}`,
    `   - ${verification}`,
    '2. Findings:',
    `   - ${finding}`,
    `   - ${finding}`,
  ];
}

/** 判断の分類。Fixed は内訳を必須にする。 */
const MUTATION_CLASSES =
  'Fixed / Test | Fixed / Implementation | Fixed / Simplification | Equivalent | Excluded | Deferred';

/** Check と Verify の結果を1つの表にまとめる。 */
const MUTATION_TABLE = [
  '| Run | Since | Score | Actionable | Reference |',
  '| ----- | --------- | ----- | ---------- | --------- |',
  '| Check | <ref> | <score> | <actionable> | <reference> |',
];
const MUTATION_CHECK = [
  '## Mutation check',
  '',
  ...MUTATION_TABLE,
  '',
  '### Decisions',
  '',
  `- <D01: ${MUTATION_CLASSES} — Targets: <候補 ID> — <Location>>`,
  '  - Analysis: <変異の要点と根拠>',
  '  - Proposal: <対応案と検証方法>',
].join('\n');

/** 検査対象がある場合だけ、通常 issue のレビュー前確認欄の直前に記録欄を用意する。 */
export function addMutationCheck(body: string): string {
  if (isUpgradeIssue(body)) throw new Error('mutation check requires a normal issue');
  if (hasHeading(body, '## Mutation check')) return body;
  const separator = body.includes('\r\n') ? '\r\n' : '\n';
  const lines = body.split(separator);
  const at = lines.findIndex((line) => line.trimEnd() === '## Pre-review Confirmation');
  if (at === -1) throw new Error('missing Pre-review Confirmation');
  lines.splice(at, 0, ...MUTATION_CHECK.split('\n'), '');
  return lines.join(separator);
}

/** 達成条件と機能の確認に同じ記録形式を使う。 */
function preReviewChecks(id: string): readonly string[] {
  return confirmationViewpoints(
    `<${id}>: <条件ごとの確認方法と結果。代替手段なら、その理由も>`,
    '<見つかった不具合、またはなし>: <Fixed|Rejected> <修正と再確認の結果、または却下理由>',
  );
}

/** `--set wip` が通常 issue に差し込む、レビュー前の確認欄。 */
const PRE_REVIEW = [
  '## Pre-review Confirmation',
  '',
  '### Outcomes',
  '',
  ...preReviewChecks('Outcome ID'),
  '',
  '### Capabilities',
  '',
  ...preReviewChecks('Capability ID'),
].join('\n');

/**
 * `--set wip` が差し込む塊（Files と Todos、通常 issue は Pre-review Confirmation）を入れる。
 * @param body issue の本文
 * @returns 塊を入れた本文。すでに入っていれば、そのまま
 */
export function addWip(body: string): string {
  if (hasHeading(body, '## Files')) {
    return body;
  }
  const tree = filesTree(affectedPaths(body));
  const upgrade = isUpgradeIssue(body);
  const todos = TODOS.map((index) => todoShape(index, upgrade)).join('\n');
  const work = ['## Files', '', '```text', tree, '```', '', '## Todos', '', todos];
  // 確認欄は通常 issue だけが持つ。upgrade 専用 issue は独自の完了判断を保つ。
  const parts = upgrade ? work : work.concat('', PRE_REVIEW);
  return afterTitle(body, parts.join('\n'));
}

/**
 * `--set in_review` が差し込む塊（Review）を入れる。タイプは `## Files` のバッジで決まる。
 * @param body issue の本文
 * @returns 塊を入れた本文。すでに入っていれば、そのまま
 */
export function addReview(body: string): string {
  if (hasHeading(body, '## Review')) {
    return body;
  }
  return afterTitle(body, reviewBlock(body));
}

/**
 * フォルダを先に、同じ深さは名前順に並べて描く。
 * @param node 描くノード
 * @param depth 深さ
 * @returns 描いた行
 */
function renderTree(node: Node, depth: number): readonly string[] {
  return [...node.children.values()].toSorted(compareNodes).flatMap((child) => {
    const line = `${'  '.repeat(depth)}${child.name}${child.dir ? '/' : ''}`;
    return child.dir ? [line].concat(renderTree(child, depth + 1)) : [line];
  });
}

/**
 * フォルダを先に、同じ深さは名前順に並べる。
 * @param a 比べるノード
 * @param b 比べるノード
 * @returns 並び順
 */
function compareNodes(a: Node, b: Node): number {
  if (a.dir !== b.dir) {
    return a.dir ? -1 : 1;
  }
  return a.name.localeCompare(b.name);
}

/**
 * `Path` の次の行に `Kind: \`dir\`` があるか返す。
 * @param lines 本文の行
 * @param at `- Path:` の行
 * @returns フォルダなら true
 */
function readsDir(lines: readonly string[], at: number): boolean {
  for (const line of lines.slice(at + 1)) {
    if (line.startsWith('#') || line.startsWith('- ')) {
      return false;
    }
    if (/^\s+- Kind: `dir`$/.test(line)) {
      return true;
    }
  }
  return false;
}

/**
 * Todos の 1 件分のテンプレートを作る。
 * @param index 何件目か
 * @param upgrade 依存更新 issue かどうか
 * @returns 1 件分のテンプレート
 */
function todoShape(index: number, upgrade: boolean): string {
  return [
    `${index}. <Todo タイトル> <_w/owner_> Commit: <short commit hash>`,
    '   - description:',
    '     - <Todo の説明。3 行まで>',
    '     - ...',
    '   - Unplanned:',
    '     - <Todoの当初の計画になかったが、実装に必要だった変更、またはなし>',
    '     - ...',
    '   - Findings:',
    upgrade
      ? '     - <予定になく実装にも無関係だが、見つけた不整合やバグ要因になり得るもの、ルール外の実装などの発見orなし>'
      : '     - <見つけたが今回は修正しない事実、またはなし>',
    '     - ...',
    '   - OutOfScope:',
    upgrade
      ? '     - <issueの関心外もしくは、スコープ外でかつ変更強度が大きいものに遭遇したときに記入（スタックの変更、Files外かつ他Moduleのファイル変更）orなし> : <Approved|Stopped>'
      : '     - <必要になった合意範囲外の変更（規模不問）と判断理由、またはなし> : <Approved|Stopped>',
    '     - ...',
  ].join('\n');
}

/**
 * レビューの塊を作る。
 * @param body issue の本文
 * @returns `## Review` から始まる塊。タイプは `## Files` のバッジで決まる。末尾に確認の塊を足す
 */
function reviewBlock(body: string): string {
  const wanted = reviewTypes(body);
  const blocks = REVIEW_TYPES.filter((type) => wanted.includes(type.key)).map((type) =>
    typeBlock(type),
  );
  return ['## Review', '', blocks.join('\n\n'), '', confirmationBlock(isUpgradeIssue(body))].join(
    '\n',
  );
}

/**
 * 確認の塊を作る。確認した方法と、見つかった不具合を分けて書く。
 * @param upgrade upgrade 専用の完了承認欄を付けるか
 * @returns `### Confirmation` から始まる塊
 */
function confirmationBlock(upgrade: boolean): string {
  const lines = [
    '### Confirmation',
    '',
    ...confirmationViewpoints(
      upgrade
        ? '<確認項目>: <更新または見送りの結果、検証の根拠と未確認事項>'
        : '<Capability ID>: <条件ごとの実演方法、観察結果、オーナーの判定>',
      upgrade
        ? '<見つかった不具合、またはなし>: <Fixed|Rejected>'
        : '<指摘、またはなし>: <Fixed|Rejected> <対応内容>',
    ),
  ];
  if (upgrade) {
    lines.push(...UPGRADE_CONFIRMATION);
  }
  return lines.join('\n');
}

/**
 * 1 つのタイプの塊を作る。
 * @param type レビューのタイプ
 * @returns そのタイプの見出しと、2 回分
 */
function typeBlock(type: ReviewType): string {
  const rounds = ROUNDS.map((round) => roundBlock(type, round));
  return [`### ${type.key}. ${type.title}`, '', rounds.join('\n\n')].join('\n');
}

/**
 * 1 つのラウンドの塊を作る。
 * @param type レビューのタイプ
 * @param round 何回目か
 * @returns そのラウンドの見出しと観点
 */
function roundBlock(type: ReviewType, round: number): string {
  const items = type.viewpoints.map((viewpoint, index) => {
    const head = `${index + 1}. ${viewpoint[0]}:`;
    const line = `   - <${viewpoint[1]}>: <Fixed|Rejected>`;
    // 先頭の観点だけ 2 行にして、指摘が 1 つに限らないことを形で示す
    return (index === 0 ? [head, line, line] : [head, line]).join('\n');
  });
  return [`#### Round ${round}`, '', items.join('\n')].join('\n');
}

/**
 * レビューのタイプを決める。
 * @param body issue の本文
 * @returns 常に行う構造レビューと、変更の種類に応じたレビュー（各種別につき1回）
 */
export function reviewTypes(body: string): readonly ReviewType['key'][] {
  const kinds = changedKinds(body);
  const types: ReviewType['key'][] = ['A'];
  if (kinds.has('code') || kinds.has('test')) {
    types.push('B', 'C');
  }
  if (kinds.has('code')) {
    types.push('D');
  }
  if (kinds.has('test')) {
    types.push('E');
  }
  if (kinds.has('doc')) {
    types.push('F');
  }
  return types;
}

/**
 * `## Files` のバッジから、変更の種類を集める。
 * @param body issue の本文
 * @returns 変更のある種類
 */
function changedKinds(body: string): ReadonlySet<'code' | 'test' | 'doc'> {
  const lines = body.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === '## Files');
  if (start === -1) {
    throw new Error('issue has no ## Files');
  }
  const kinds = new Set<'code' | 'test' | 'doc'>();
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('#')) {
      break;
    }
    if (BADGE.exec(line) === null) {
      continue;
    }
    kinds.add(kindOf(line.trim().replace(BADGE, '')));
  }
  return kinds;
}

/**
 * バッジが付いたパスの種類を返す。
 * @param name `## Files` の 1 行からバッジを除いたパス
 * @returns コード・テスト・doc のどれか
 */
function kindOf(name: string): 'code' | 'test' | 'doc' {
  if (name.endsWith('.md') || name.endsWith('.mdx')) {
    return 'doc';
  }
  if (/\.(test|spec|fixture)\./.test(name)) {
    return 'test';
  }
  return 'code';
}

/**
 * タイトルの後に塊を差し込む。専用 issue では種別マーカーを先に保つ。
 * @param body issue の本文
 * @param block 差し込む塊
 * @returns 差し込んだ本文
 */
function afterTitle(body: string, block: string): string {
  const lines = body.split('\n');
  const title = lines.findIndex((line) => line.startsWith('# '));
  if (title === -1) {
    throw new Error('issue has no title');
  }
  const firstBodyLine = upgradeHeaderLength(body) || title + 1;
  const head = lines.slice(0, firstBodyLine).join('\n');
  const rest = lines.slice(firstBodyLine).join('\n').replace(/^\n+/, '');
  return rest === '' ? `${head}\n\n${block}\n` : `${head}\n\n${block}\n\n${rest}`;
}

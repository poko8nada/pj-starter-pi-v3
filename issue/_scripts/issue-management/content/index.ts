/**
 * issue の本文を組み立てる。`--add` が書く骨組みと、`--set` が差し込む塊。
 *
 * 差し込みはいつも「タイトルのすぐ後」で、一度入った塊は消さず、二度は入れない。
 * そのため `--set wip` の次に `--set in_review` を実行すると、Review が Files と Todos の上に来る。
 */

/** タイトルの後ろに付く優先度 */
export type Priority = 'high' | 'mid' | 'low';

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

/** レビューの 5 つの観点と、その欄に書く案内 */
const VIEWPOINTS = [
  ['Purpose', '目的の達成を満たしていない抜け漏れ、またはなし'],
  ['Rules.Structure', 'ストラクチャ配下のルール違反、またはなし'],
  ['Rules.Coding', 'コーディグ配下のルール違反、またはなし'],
  ['Rules.Test', 'テスト配下のルール違反、またはなし'],
  ['Rules.Docs', 'ドック配下のルール違反、またはなし'],
] as const;

/** レビューのラウンド数 */
const ROUNDS = [1, 2, 3] as const;

/** Todos に置くテンプレートの数 */
const TODOS = [1, 2] as const;

/**
 * `--add` が書く骨組みを作る。
 * @param title issue のタイトル
 * @param priority 優先度
 * @returns issue の本文
 */
export function scaffold(title: string, priority: Priority): string {
  return `# ${title}:${priority}

## Purpose & Description

- Purpose: <目的>
- Description: <簡潔な説明>

### Research & Trial

- Outside(from official, knowledge, and web source)
  - <知見や事実>
    - [出典名](url)
- Inside(from code, log, and etc)
  - <知見や事実>
    - [ファイルパス](path)
- Trial(from worktree)
  - <知見や事実>

## Scope

- In:
  - <kind>:
    - <スコープに対する要件、もしくはアプローチ>
    - <スコープに対する要件、もしくはアプローチ>
  - <kind>:
    - <スコープに対する要件、もしくはアプローチ>
- Out:
  - <kind>: <Outである理由>

## Feature Acceptance

1. <Add|Update|Keep>: <テストの説明。※目的を達成したことを保証するテストでなく、issue実装後も機能の仕様を保証するテスト> \`ファイルパス(Addであれば想定パス)\`
   - Given: <前提条件>
   - When: <何をしたら>
   - Then: <どうなるか>
2. <Add|Update|Keep>: <テストの説明。※目的を達成したことを保証するテストでなく、issue実装後も機能の仕様を保証するテスト> \`ファイルパス(Addであれば想定パス)\`
   - Given: <前提条件>
   - When: <何をしたら>
   - Then: <どうなるか>

## Definition

- \`Unit.<name>\`(updated): <新しい説明>
- \`Unit.<name>\`(kept): <その説明が変わらない理由>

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
 * `## Affected` の `### Code` から、パスを取り出す。
 * @param body issue の本文
 * @returns パスと、それがフォルダかどうか
 */
export function affectedPaths(body: string): readonly AffectedPath[] {
  const lines = body.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === '### Code');
  if (start === -1) {
    throw new Error('issue has no ### Code');
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('#'));
  const section = end === -1 ? rest : rest.slice(0, end);
  return section.flatMap((line, at): readonly AffectedPath[] => {
    const path = /^- Path: `(.+)`$/.exec(line);
    if (path === null) {
      return [];
    }
    if (path[1].includes('<') || path[1].includes('>')) {
      throw new Error(`Affected path is a placeholder: ${path[1]}`);
    }
    return [{ path: path[1], dir: readsDir(section, at) }];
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
    for (let i = 0; i < segments.length; i++) {
      const known = node.children.get(segments[i]);
      if (known !== undefined) {
        node = known;
        continue;
      }
      const created = makeNode(segments[i], dirs.has(segments.slice(0, i + 1).join('/')));
      node.children.set(segments[i], created);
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
 * `--set wip` が差し込む塊（Files と Todos）を入れる。
 * @param body issue の本文
 * @returns 塊を入れた本文。すでに入っていれば、そのまま
 */
export function addWip(body: string): string {
  if (hasHeading(body, '## Files')) {
    return body;
  }
  const tree = filesTree(affectedPaths(body));
  const todos = TODOS.map((index) => todoShape(index)).join('\n');
  const block = ['## Files', '', '```text', tree, '```', '', '## Todos', '', todos].join('\n');
  return afterTitle(body, block);
}

/**
 * `--set in_review` が差し込む塊（Review）を入れる。
 * @param body issue の本文
 * @returns 塊を入れた本文。すでに入っていれば、そのまま
 */
export function addReview(body: string): string {
  if (hasHeading(body, '## Review')) {
    return body;
  }
  return afterTitle(body, reviewBlock());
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
  for (let i = at + 1; i < lines.length; i++) {
    const line = lines[i];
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
 * @returns 1 件分のテンプレート
 */
function todoShape(index: number): string {
  return [
    `${index}. <Todo タイトル> Commit: <short commit hash>`,
    '   - Unplanned:',
    '     - <スコープ外の変更だが、実装のために必要だったものorなし>',
    '     - ...',
    '   - Findings:',
    '     - <予定になく実装にも無関係だが、見つけた不整合やバグ要因になり得るもの、ルール外の実装などの発見orなし>',
    '     - ...',
    '   - OutOfScope:',
    '     - <issueの関心外もしくは、スコープ外でかつ変更強度が大きいものに遭遇したときに記入（スタックの変更、Files外かつ他機能のファイル変更）orなし> : <Approved|Stopped>',
    '     - ...',
  ].join('\n');
}

/**
 * レビューの塊を作る。
 * @returns `## Review` から始まる塊
 */
function reviewBlock(): string {
  const rounds = ROUNDS.map((round) => {
    const items = VIEWPOINTS.map((viewpoint, index) => {
      const head = `${index + 1}. ${viewpoint[0]}:`;
      const line = `   - <${viewpoint[1]}>: <Fixed|Rejected>`;
      // 先頭の観点だけ 2 行にして、指摘が 1 つに限らないことを形で示す
      return (index === 0 ? [head, line, line] : [head, line]).join('\n');
    });
    return [`### Round ${round}`, '', items.join('\n')].join('\n');
  });
  return ['## Review', '', rounds.join('\n\n')].join('\n');
}

/**
 * タイトルのすぐ後に塊を差し込む。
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
  const head = lines.slice(0, title + 1).join('\n');
  const rest = lines
    .slice(title + 1)
    .join('\n')
    .replace(/^\n+/, '');
  return rest === '' ? `${head}\n\n${block}\n` : `${head}\n\n${block}\n\n${rest}`;
}

/**
 * 見出しがもうあるか返す。
 * @param body issue の本文
 * @param heading 探す見出し
 * @returns あれば true
 */
function hasHeading(body: string, heading: string): boolean {
  return body.split('\n').some((line) => line.trimEnd() === heading);
}

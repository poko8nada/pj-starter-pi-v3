/**
 * `issue/management` の入口を、隔離した記録領域の CLI と公開操作で試す。
 *
 * 通常 issue の作成・移動・削除、依存更新 issue の記録、記録の取得と保存の競合を確認する。
 */

import { chmodSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from './args/index.ts';
import { getIssue, run, saveIssue } from './index.ts';
import { editIssue, foundIssue, issueRoot, placeRecord, wipRoot } from './issue.fixture.ts';

/** テストで固定する日付 */
const TODAY = '261130';

/** テストで使う通常 issue の名 */
const NAME = '261130_CIM_01';

/**
 * 今日の日付を固定して CLI を実行する。
 * @param root issue の保存場所
 * @param argv `--` より後ろの引数
 * @returns 表示するテキスト
 */
function call(root: string, argv: readonly string[]): string {
  return run(root, parse(argv), TODAY);
}

/**
 * Affected の `### Code` を指定したパスだけに書き換える。
 * @param body issue の本文
 * @param paths Affected に入れるパス
 * @returns 書き換えた本文
 */
function withPaths(body: string, paths: readonly string[]): string {
  const entries =
    paths.length === 0
      ? 'なし'
      : paths.map((path) => `- Path: \`${path}\`\n  - Kind: \`module\``).join('\n');
  return body.replace(/### Code\n[\s\S]*?(?=### External)/, `### Code\n\n${entries}\n\n`);
}

/**
 * Affected の `### Code` の 1 件だけを書き換える。
 * @param body issue の本文
 * @param path 入れるパス
 * @returns 書き換えた本文
 */
function withPath(body: string, path: string): string {
  return body
    .replace('- Path: `<パス>`', `- Path: \`${path}\``)
    .replace(
      '- Kind: `module` | `test` | `doc` | `config` | `artifact` | `dir`',
      '- Kind: `module`',
    );
}

describe('通常 issue の作成から完了まで', () => {
  it('同じグループの複数要求を作成して完了まで進める → 名前・種別・タイトルが各段階で一致し、記入した内容を保つ', () => {
    const root = issueRoot();
    const records = join(root, 'issue', 'records');

    const created = call(root, ['--add', 'CIM', '一覧の追加', 'mid', '規則の更新', 'low']);

    expect(created.split('\n')).toEqual([
      `created: ${join(records, '01not_yet', '261130_CIM_01.md')}`,
      `created: ${join(records, '01not_yet', '261130_CIM_02.md')}`,
    ]);
    expect(foundIssue(root, '261130_CIM_01').body.split('\n')[0]).toBe('# 一覧の追加:mid');
    expect(foundIssue(root, '261130_CIM_02').body.split('\n')[0]).toBe('# 規則の更新:low');
    expect(call(root, ['--path', '261130_CIM_01'])).toBe(
      join(records, '01not_yet', '261130_CIM_01.md'),
    );
    expect(call(root, ['--list', 'not_yet'])).toBe(
      ['261130_CIM_01 normal 一覧の追加:mid', '261130_CIM_02 normal 規則の更新:low'].join('\n'),
    );

    const scaffold = foundIssue(root, '261130_CIM_01').body;
    expect(scaffold).toMatch(
      /^## Purpose & Description\n\n- Purpose: .+\n- Description: .+\n  - Outcomes:\n    - O1: .+\n  - Out of scope: .+\n\n### Research & Trial/m,
    );
    expect(scaffold).toMatch(/## Scope\n\n- In:\n[\s\S]*?- Out:\n  - <kind>: .+\n\n## Definition/);
    expect(scaffold).toMatch(
      /## Definition\n\n- `.+`\(<added\|updated\|dropped\|kept>\): .+\n\n## Capability Acceptance/,
    );
    expect(scaffold).toMatch(/## Capability Acceptance\n\n### <Capability ID>\n/);
    for (const type of ['Integration', 'E2E', 'Unit']) {
      const group = scaffold.split(`\n- ${type}\n`)[1]?.split('\n- ')[0];
      expect(group).toContain('1. <Add|Update|Keep|Remove>:');
      expect(group).toContain('- Reason:');
    }
    for (const heading of ['### Keywords', '### Code', '### External']) {
      expect(scaffold).toContain(heading);
    }

    editIssue(root, '261130_CIM_01', (body) =>
      withPaths(body, ['src/a.ts', 'src/a.test.ts', 'README.md']),
    );

    call(root, ['--set', 'wip', '261130_CIM_01']);

    const wip = foundIssue(root, '261130_CIM_01');
    expect(wip.state).toBe('wip');
    expect(call(root, ['--path', '261130_CIM_01'])).toBe(
      join(records, '10wip', '261130_CIM_01.md'),
    );
    expect(call(root, ['--list', 'wip'])).toBe('261130_CIM_01 normal 一覧の追加:mid');
    expect(call(root, ['--list', 'not_yet'])).toBe('261130_CIM_02 normal 規則の更新:low');
    expect(wip.body).toContain('## Files\n\n```text\nsrc/\n  a.test.ts\n  a.ts\nREADME.md\n```');
    expect(wip.body).toContain('## Todos');
    expect(wip.body).toContain(
      '   - Findings:\n     - <見つけたが今回は修正しない事実、またはなし>',
    );
    expect(wip.body).toContain(
      '   - OutOfScope:\n     - <必要になった合意範囲外の変更（規模不問）と判断理由、またはなし> : <Approved|Stopped>',
    );
    const confirmation = wip.body.split('## Pre-review Confirmation\n\n')[1]?.split('\n## ')[0];
    expect(confirmation?.match(/^### .+$/gm)).toEqual(['### Outcomes', '### Capabilities']);
    for (const [heading, id] of [
      ['Outcomes', 'Outcome ID'],
      ['Capabilities', 'Capability ID'],
    ]) {
      const section = confirmation?.split(`### ${heading}\n\n`)[1]?.split('\n### ')[0];
      expect(section).toContain(
        `1. Verification:\n   - <${id}>: <条件ごとの確認方法と結果。代替手段なら、その理由も>`,
      );
      expect(section).toContain(
        '2. Findings:\n   - <見つかった不具合、またはなし>: <Fixed|Rejected> <修正と再確認の結果、または却下理由>',
      );
    }
    expect(wip.body).not.toContain('## Update Execution');
    expect(wip.body).toContain('## Purpose & Description');
    expect(wip.body).toContain('## Scope');
    expect(wip.body).toContain('## Definition');
    expect(wip.body).toContain('## Capability Acceptance');

    editIssue(root, '261130_CIM_01', (body) =>
      body
        .replace(/^  a\.test\.ts$/m, '  a.test.ts          add')
        .replace(/^  a\.ts$/m, '  a.ts                update')
        .replace(/^README\.md$/m, 'README.md           drop'),
    );

    call(root, ['--set', 'in_review', '261130_CIM_01']);

    const inReview = foundIssue(root, '261130_CIM_01');
    expect(inReview.state).toBe('in_review');
    expect(call(root, ['--path', '261130_CIM_01'])).toBe(
      join(records, '20in_review', '261130_CIM_01.md'),
    );
    expect(call(root, ['--list', 'in_review'])).toBe('261130_CIM_01 normal 一覧の追加:mid');
    const lines = inReview.body.split('\n');
    expect(lines.slice(0, 3)).toEqual(['# 一覧の追加:mid', '', '## Review']);
    expect(lines.indexOf('## Review')).toBeLessThan(lines.indexOf('## Files'));
    expect(lines.filter((line) => /^### [A-F]\. /.test(line))).toEqual([
      '### A. Structure',
      '### B. Responsibility',
      '### C. Dependencies',
      '### D. Coding and code comments',
      '### E. Test and test comments',
      '### F. Docs',
    ]);
    expect(lines.filter((line) => line === '#### Round 1')).toHaveLength(6);
    expect(lines.filter((line) => line === '#### Round 2')).toHaveLength(6);
    expect(lines.indexOf('### Confirmation')).toBeGreaterThan(lines.indexOf('### F. Docs'));
    const expectedBlocks = [
      ['A. Structure', ['1. Structure:']],
      ['B. Responsibility', ['1. Responsibility:']],
      ['C. Dependencies', ['1. Dependencies:']],
      ['D. Coding and code comments', ['1. Coding:', '2. Code comments:']],
      ['E. Test and test comments', ['1. Test:', '2. Test comments:']],
      ['F. Docs', ['1. Docs:']],
    ] as const;
    const blocks = lines
      .slice(lines.indexOf('## Review'), lines.indexOf('## Files'))
      .join('\n')
      .split('\n### ')
      .slice(1);
    expect(blocks.map((block) => block.split('\n')[0])).toEqual([
      ...expectedBlocks.map((entry) => entry[0]),
      'Confirmation',
    ]);
    expect(blocks.at(-1)).toContain(
      '1. Verification:\n   - <Capability ID>: <条件ごとの実演方法、観察結果、オーナーの判定>',
    );
    expect(blocks.at(-1)).toContain(
      '2. Findings:\n   - <指摘、またはなし>: <Fixed|Rejected> <対応内容>',
    );
    for (const [index, entry] of expectedBlocks.entries()) {
      const block = blocks[index] ?? '';
      const rounds = block.split('\n#### ').slice(1);
      expect(rounds.map((round) => round.split('\n')[0])).toEqual(['Round 1', 'Round 2']);
      for (const round of rounds) {
        expect(round.match(/^\d+\. .+:$/gm)).toEqual(entry[1]);
        const roundLines = round.split('\n');
        const heads = roundLines
          .map((line, at) => ({ line, at }))
          .filter(({ line }) => /^\d+\. /.test(line));
        for (const [headIndex, head] of heads.entries()) {
          const next = heads[headIndex + 1]?.at ?? roundLines.length;
          const slots = roundLines
            .slice(head.at + 1, next)
            .filter((line) => line.startsWith('   - '));
          expect(slots).toHaveLength(headIndex === 0 ? 2 : 1);
        }
      }
    }
    expect(inReview.body).not.toContain('## Audit');
    expect(inReview.body).not.toContain('3. Owner approval:');

    editIssue(root, '261130_CIM_01', (body) =>
      body.replace('## Review\n', '## Review\n\n1. 指摘と合意: 記入済み\n'),
    );

    call(root, ['--set', 'done', '261130_CIM_01']);

    const done = foundIssue(root, '261130_CIM_01');
    expect(done.state).toBe('done');
    expect(call(root, ['--path', '261130_CIM_01'])).toBe(
      join(records, '30done', '261130_CIM_01.md'),
    );
    expect(call(root, ['--list', 'done'])).toBe('261130_CIM_01 normal 一覧の追加:mid');
    expect(done.body).toContain('1. 指摘と合意: 記入済み');
    expect(done.body).toContain('## Purpose & Description');
    expect(done.body).toContain('## Definition');
    expect(done.body).toContain('## Capability Acceptance');
    expect(done.body).toContain('## Pre-review Confirmation');
  });
});

describe('同じ接頭辞の記録があるときの作成', () => {
  it('別の状態に同じ接頭辞がある → 通常の追加は拒否して記録を残し、--continue は全状態の最大番号の次から振る', () => {
    const root = issueRoot([
      ['done', '261130_CIM_02', '完了の本文'],
      ['archive', '261130_CIM_05', 'アーカイブの本文'],
      ['wip', '261130_FPA_09', '別グループの本文'],
    ]);

    expect(() => call(root, ['--add', 'CIM', '新しい題名', 'mid'])).toThrow(
      /issue prefix already exists: 261130_CIM/,
    );
    expect(call(root, ['--list', 'not_yet'])).toBe('');
    expect(foundIssue(root, '261130_CIM_02').body).toBe('完了の本文');
    expect(foundIssue(root, '261130_CIM_05').body).toBe('アーカイブの本文');

    expect(
      call(root, ['--add', '--continue', 'CIM', '追加の題名', 'high', 'もう一つの題名', 'low']),
    ).toBe(
      [
        `created: ${join(root, 'issue', 'records', '01not_yet', '261130_CIM_06.md')}`,
        `created: ${join(root, 'issue', 'records', '01not_yet', '261130_CIM_07.md')}`,
      ].join('\n'),
    );
    expect(call(root, ['--list', 'not_yet'])).toBe(
      ['261130_CIM_06 normal 追加の題名:high', '261130_CIM_07 normal もう一つの題名:low'].join(
        '\n',
      ),
    );
  });

  it('--upgrade と --continue を併用 → 既存の最大番号の次に upgrade issue を作る', () => {
    const root = issueRoot([['done', '261130_UDE_03', '# 過去の更新:mid\n']]);

    const created = call(root, ['--add', '--upgrade', '--continue', 'UDE', '依存更新', 'mid']);

    expect(created).toBe(
      `created: ${join(root, 'issue', 'records', '01not_yet', '261130_UDE_04.md')}`,
    );
    expect(call(root, ['--list', 'not_yet'])).toBe('261130_UDE_04 upgrade 依存更新:mid');
    expect(foundIssue(root, '261130_UDE_04').body).toContain('<!-- issue-kind: upgrade -->');
  });
});

describe('不正な指定の拒否とヘルプ', () => {
  it.each([
    { name: '知らない操作', argv: ['--nope'], error: /unknown argument/ },
    {
      name: '知らない --add オプション',
      argv: ['--add', '--nope', 'CIM', '題名', 'mid'],
      error: /unknown --add option/,
    },
    {
      name: '重複した --add オプション',
      argv: ['--add', '--continue', '--continue', 'CIM', '題名', 'mid'],
      error: /duplicate --add option/,
    },
    { name: '略号だけ', argv: ['--add', 'CIM'], error: /requires a VOO and one or more/ },
    {
      name: 'オプションだけの --add',
      argv: ['--add', '--upgrade'],
      error: /requires a VOO and one or more/,
    },
    {
      name: '3 文字でない略号',
      argv: ['--add', 'CI', '題名', 'mid'],
      error: /three uppercase letters/,
    },
    { name: '空白だけのタイトル', argv: ['--add', 'CIM', '   ', 'mid'], error: /empty title/ },
    { name: '2 行のタイトル', argv: ['--add', 'CIM', '題名\n二行目', 'mid'], error: /one line/ },
    { name: '知らない優先度', argv: ['--add', 'CIM', '題名', 'urgent'], error: /not a priority/ },
    {
      name: '優先度のない 2 件目',
      argv: ['--add', 'CIM', '題名', 'mid', '別題名'],
      error: /title and priority pairs/,
    },
    {
      name: '知らない状態の --set',
      argv: ['--set', 'doing', '261130_CIM_01'],
      error: /not a state/,
    },
    { name: '知らない状態の --list', argv: ['--list', 'doing'], error: /not a state/ },
    {
      name: '旧形式の ID の --set',
      argv: ['--set', 'wip', '261130_01'],
      error: /not an issue name/,
    },
    { name: '旧形式の ID の --path', argv: ['--path', '261130_01'], error: /not an issue name/ },
    { name: '不足した --set', argv: ['--set', 'wip'], error: /takes 2 value/ },
    {
      name: '余分な --set',
      argv: ['--set', 'wip', '261130_CIM_01', 'extra'],
      error: /takes 2 value/,
    },
    { name: '不足した --remove', argv: ['--remove'], error: /takes 1 value/ },
    {
      name: '余分な --remove',
      argv: ['--remove', '261130_CIM_01', '261130_CIM_02'],
      error: /takes 1 value/,
    },
    { name: '不足した --list', argv: ['--list'], error: /takes 1 value/ },
    { name: '余分な --list', argv: ['--list', 'wip', 'extra'], error: /takes 1 value/ },
    { name: '不足した --path', argv: ['--path'], error: /takes 1 value/ },
    {
      name: '余分な --path',
      argv: ['--path', '261130_CIM_01', 'extra'],
      error: /takes 1 value/,
    },
    { name: '余分な --help', argv: ['--help', 'extra'], error: /takes 0 value/ },
  ])('$name → 理由付きで拒否し、記録を作らない', ({ argv, error }) => {
    const root = issueRoot();

    expect(() => call(root, argv)).toThrow(error);
    expect(call(root, ['--list', 'not_yet'])).toBe('');
  });

  it('引数なしと --help → 操作・状態・移動順・段階ごとの追加欄・採番と種別の規則を確認できる', () => {
    const root = issueRoot();

    const help = call(root, ['--help']);

    expect(call(root, [])).toBe(help);
    for (const text of [
      '--add [--upgrade] [--continue] <VOO> <title> <high|mid|low>',
      '--set <state> <YYMMDD_VOO_NN>',
      'state: not_yet  wip  in_review  done  pending  archive',
      'A move takes one step: not_yet -> wip -> in_review -> done.',
      'pending and archive take an issue from anywhere.',
      'A move to the state it is already in is an error, because it is not a move.',
      'VOO is three uppercase letters: one for the verb, two for the object.',
      "The script names the files using today's date, VOO, and a sequence starting at 01.",
      'A new group is rejected if its YYMMDD_VOO prefix is already used in any state.',
      'With --continue, a used prefix starts at the next number instead.',
      'With --upgrade, the same scaffold also includes the upgrade marker and Update Candidates.',
      '--set wip adds parts, right after the title (and marker, when present):',
      "Files, made from the issue's Affected; Todos; and, on a normal issue, Pre-review Confirmation.",
      '--set in_review adds Review, right after the title (and marker, when present):',
      'For upgrade issues, --set wip also adds Update Execution, --set in_review adds Audit,',
      'and --set pending adds a place for hold and resume records.',
      'A part that is already there is not added again, and a move never removes one.',
    ]) {
      expect(help).toContain(text);
    }
  });
});

describe('記録の削除', () => {
  it('指定した記録だけを消す → 空になった一覧と存在しない ID の --path・取得を区別できる', () => {
    const root = issueRoot([
      ['not_yet', '261130_CIM_01', '# 削除する:mid\n'],
      ['done', '261130_CIM_02', '# 残す:low\n'],
    ]);

    expect(call(root, ['--remove', '261130_CIM_01'])).toBe('removed: 261130_CIM_01');

    expect(call(root, ['--list', 'not_yet'])).toBe('');
    expect(call(root, ['--list', 'done'])).toBe('261130_CIM_02 normal 残す:low');
    expect(() => call(root, ['--path', '261130_CIM_01'])).toThrow(/no such issue/);
    expect(getIssue(root, '261130_CIM_01')).toEqual({ kind: 'missing' });
  });

  it('同じ ID が 2 か所にある → 削除でも移動でも片方を選ばず、どちらも変えない', () => {
    const root = issueRoot();
    const first = placeRecord(root, 'not_yet', NAME, '未着手の本文');
    const second = placeRecord(root, 'done', NAME, '完了の本文');

    expect(() => call(root, ['--remove', NAME])).toThrow(/more than one place/);
    expect(() => call(root, ['--set', 'wip', NAME])).toThrow(/more than one place/);

    expect(readFileSync(first, 'utf8')).toBe('未着手の本文');
    expect(readFileSync(second, 'utf8')).toBe('完了の本文');
  });
});

describe('移動時の記入漏れの拒否', () => {
  it('`# ` のタイトルがない本文を wip へ移す → 拒否し、元の場所と本文を保つ', () => {
    const body = [
      '## Affected',
      '',
      '### Code',
      '',
      'なし',
      '',
      '### External',
      '',
      'なし',
      '',
    ].join('\n');
    const root = issueRoot([['not_yet', NAME, body]]);

    expect(() => call(root, ['--set', 'wip', NAME])).toThrow(/no title/);

    expect(getIssue(root, NAME)).toEqual({ kind: 'found', state: 'not_yet', body });
  });

  it('`## Files` がない本文を in_review へ移す → 拒否し、元の場所と本文を保つ', () => {
    const body = '# 題名:mid\n\n## Todos\n\nなし\n';
    const root = issueRoot([['wip', NAME, body]]);

    expect(() => call(root, ['--set', 'in_review', NAME])).toThrow(/no ## Files/);

    expect(getIssue(root, NAME)).toEqual({ kind: 'found', state: 'wip', body });
  });

  it('対象のない Affected を wip へ移す → 拒否せず Files を「なし」にする', () => {
    const root = issueRoot();
    call(root, ['--add', 'CIM', '題名', 'mid']);
    editIssue(root, NAME, (body) => withPaths(body, []));

    call(root, ['--set', 'wip', NAME]);

    const wip = foundIssue(root, NAME);
    expect(wip.state).toBe('wip');
    expect(wip.body).toContain('```text\nなし\n```');
  });
});

describe('通常の進行列の移動制限', () => {
  it.each([
    { name: '2 つ先への飛び越し', from: 'not_yet', to: 'in_review' },
    { name: '3 つ先への飛び越し', from: 'not_yet', to: 'done' },
    { name: 'wip から done への飛び越し', from: 'wip', to: 'done' },
    { name: '同じ状態への移動', from: 'done', to: 'done' },
  ] as const)('$name → 拒否し、場所と本文を保つ', ({ from, to }) => {
    const body = '# 題名:mid\n\n本文\n';
    const root = issueRoot([[from, NAME, body]]);

    expect(() => call(root, ['--set', to, NAME])).toThrow(/cannot move/);

    expect(getIssue(root, NAME)).toEqual({ kind: 'found', state: from, body });
  });

  it('差し戻して再度進む → 既存の記録欄を初期化せず、重複もしない', () => {
    const root = issueRoot();
    call(root, ['--add', 'CIM', '題名', 'mid']);
    editIssue(root, NAME, (body) => withPaths(body, ['src/a.ts']));
    call(root, ['--set', 'wip', NAME]);
    editIssue(root, NAME, (body) => body.replace(/^  a\.ts$/m, '  a.ts                update'));
    call(root, ['--set', 'in_review', NAME]);
    editIssue(root, NAME, (body) =>
      body.replace('## Review\n', '## Review\n\n記入した指摘と合意\n'),
    );
    const before = foundIssue(root, NAME).body;

    call(root, ['--set', 'wip', NAME]);
    expect(foundIssue(root, NAME).body).toBe(before);

    call(root, ['--set', 'in_review', NAME]);
    const after = foundIssue(root, NAME).body;

    expect(after).toBe(before);
    expect(after.match(/^## Files$/gm)).toHaveLength(1);
    expect(after.match(/^## Todos$/gm)).toHaveLength(1);
    expect(after.match(/^## Review$/gm)).toHaveLength(1);
    expect(after).toContain('記入した指摘と合意');
  });
});

describe('Affected の記入から wip へ移す', () => {
  it('調査欄にも Code と Path の例がある → Affected 直下の対象だけが Files に並び、既存の記録を保って wip に移る', () => {
    const root = issueRoot();
    call(root, ['--add', 'CIM', '題名', 'mid']);
    const before = withPath(foundIssue(root, NAME).body, 'src/real.ts').replace(
      '### Research & Trial\n\n',
      '### Research & Trial\n\n### Code\n\n- Path: `issue/records/example.ts`\n  - Kind: `module`\n\n',
    );
    editIssue(root, NAME, () => before);

    call(root, ['--set', 'wip', NAME]);

    const moved = foundIssue(root, NAME);
    expect(moved.state).toBe('wip');
    expect(moved.body.split('## Files\n\n```text\n')[1]?.split('\n```')[0]).toBe(
      ['src/', '  real.ts'].join('\n'),
    );
    expect(moved.body).toContain('## Todos');
    expect(moved.body).toContain('- Path: `issue/records/example.ts`');
    expect(call(root, ['--path', NAME])).toBe(
      join(root, 'issue', 'records', '10wip', `${NAME}.md`),
    );
  });

  it('調査欄に有効な例があり Affected の Code がプレースホルダーのまま → 移らず、本文も変わらない', () => {
    const root = issueRoot();
    call(root, ['--add', 'CIM', '題名', 'mid']);
    const before = foundIssue(root, NAME).body.replace(
      '### Research & Trial\n\n',
      '### Research & Trial\n\n### Code\n\n- Path: `issue/records/example.ts`\n  - Kind: `module`\n\n',
    );
    editIssue(root, NAME, () => before);

    expect(() => call(root, ['--set', 'wip', NAME])).toThrow(/placeholder/);

    expect(call(root, ['--path', NAME])).toBe(
      join(root, 'issue', 'records', '01not_yet', `${NAME}.md`),
    );
    expect(foundIssue(root, NAME).body).toBe(before);
  });

  it('調査欄に有効な例があっても Affected の Code が欠落 → 移らず、本文も変わらない', () => {
    const root = issueRoot();
    call(root, ['--add', 'CIM', '題名', 'mid']);
    const before =
      foundIssue(root, NAME).body.replace('\n### Code\n\n- Path: `<パス>`', '\n- Path: `<パス>`') +
      '\n## Notes\n\n### Code\n\n- Path: `issue/records/example.ts`\n  - Kind: `module`\n';
    editIssue(root, NAME, () => before);

    expect(() => call(root, ['--set', 'wip', NAME])).toThrow(/### Code/);

    expect(call(root, ['--path', NAME])).toBe(
      join(root, 'issue', 'records', '01not_yet', `${NAME}.md`),
    );
    expect(foundIssue(root, NAME).body).toBe(before);
  });

  it('Affected 見出しがなく別セクションに有効な Code がある → 移らず、本文も変わらない', () => {
    const root = issueRoot();
    call(root, ['--add', 'CIM', '題名', 'mid']);
    const before = withPath(foundIssue(root, NAME).body, 'src/a.ts').replace(
      '## Affected',
      '## Notes',
    );
    editIssue(root, NAME, () => before);

    expect(() => call(root, ['--set', 'wip', NAME])).toThrow(/## Affected/);

    expect(call(root, ['--path', NAME])).toBe(
      join(root, 'issue', 'records', '01not_yet', `${NAME}.md`),
    );
    expect(foundIssue(root, NAME).body).toBe(before);
  });
});

describe('依存更新 issue の記録', () => {
  it('--upgrade で作成して完了まで進める → 種別マーカーと候補欄を保ち、段階ごとの記録欄が揃う', () => {
    const root = issueRoot();
    const records = join(root, 'issue', 'records');
    const name = '261130_UDE_01';

    expect(call(root, ['--add', '--upgrade', 'UDE', '依存更新', 'mid'])).toBe(
      `created: ${join(records, '01not_yet', `${name}.md`)}`,
    );
    expect(call(root, ['--path', name])).toBe(join(records, '01not_yet', `${name}.md`));
    expect(call(root, ['--list', 'not_yet'])).toBe(`${name} upgrade 依存更新:mid`);
    const created = foundIssue(root, name).body;
    expect(created.split('\n').slice(0, 3)).toEqual([
      '# 依存更新:mid',
      '',
      '<!-- issue-kind: upgrade -->',
    ]);
    expect(created).toContain('### Update Candidates');

    editIssue(root, name, (body) => withPaths(body, ['src/a.ts']));

    call(root, ['--set', 'wip', name]);

    const wip = foundIssue(root, name);
    expect(wip.state).toBe('wip');
    expect(call(root, ['--path', name])).toBe(join(records, '10wip', `${name}.md`));
    expect(call(root, ['--list', 'wip'])).toBe(`${name} upgrade 依存更新:mid`);
    expect(wip.body.split('\n').slice(0, 3)).toEqual([
      '# 依存更新:mid',
      '',
      '<!-- issue-kind: upgrade -->',
    ]);
    expect(wip.body).toContain('### Update Candidates');
    expect(wip.body).toContain('## Update Execution');
    expect(wip.body).toContain('   - Findings:\n     - <予定になく実装にも無関係だが、');
    expect(wip.body).toContain(
      '   - OutOfScope:\n     - <issueの関心外もしくは、スコープ外でかつ変更強度が大きいもの',
    );
    expect(wip.body).not.toContain('## Pre-review Confirmation');

    call(root, ['--set', 'in_review', name]);

    const inReview = foundIssue(root, name);
    expect(inReview.state).toBe('in_review');
    expect(call(root, ['--path', name])).toBe(join(records, '20in_review', `${name}.md`));
    expect(call(root, ['--list', 'in_review'])).toBe(`${name} upgrade 依存更新:mid`);
    expect(inReview.body).toContain('## Review');
    expect(inReview.body).toContain('## Audit');
    expect(inReview.body).toContain('3. Owner approval:');
    expect(inReview.body).toContain('<確認項目>: <更新または見送りの結果、検証の根拠と未確認事項>');
    expect(inReview.body).not.toContain('## Pre-review Confirmation');
    expect(inReview.body).toContain('<!-- issue-kind: upgrade -->');

    call(root, ['--set', 'done', name]);

    const done = foundIssue(root, name);
    expect(done.state).toBe('done');
    expect(call(root, ['--path', name])).toBe(join(records, '30done', `${name}.md`));
    expect(call(root, ['--list', 'done'])).toBe(`${name} upgrade 依存更新:mid`);
    expect(done.body).toContain('## Audit');
    expect(done.body).toContain('3. Owner approval:');
    expect(done.body).toContain('<検証結果への回答・残件・更新の有無にかかわらず完了を承認するか>');
    expect(done.body).not.toContain('## Pre-review Confirmation');
  });

  it('更新対象がない依存更新 issue → 監査と owner 承認の欄を保って完了できる', () => {
    const root = issueRoot();
    const name = '261130_UDE_01';
    call(root, ['--add', '--upgrade', 'UDE', '依存更新', 'mid']);
    editIssue(root, name, (body) => withPaths(body, []));

    call(root, ['--set', 'wip', name]);
    expect(foundIssue(root, name).body).toContain('```text\nなし\n```');

    call(root, ['--set', 'in_review', name]);
    call(root, ['--set', 'done', name]);

    const done = foundIssue(root, name);
    expect(done.state).toBe('done');
    expect(done.body).toContain('## Audit');
    expect(done.body).toContain('### Confirmation');
    expect(done.body).toContain('3. Owner approval:');
    expect(done.body).not.toContain('## Pre-review Confirmation');
  });
});

describe('通常 issue と依存更新 issue を区別する', () => {
  it('本文で更新用マーカーを引用した通常 issue → 通常のままで更新専用欄が付かない', () => {
    const root = issueRoot();
    call(root, ['--add', 'CIM', '題名', 'mid']);
    editIssue(root, NAME, (body) =>
      withPaths(body, ['src/a.ts']).replace(
        '### Research & Trial\n\n',
        '### Research & Trial\n\n```md\n<!-- issue-kind: upgrade -->\n```\n\n',
      ),
    );

    expect(call(root, ['--list', 'not_yet'])).toBe(`${NAME} normal 題名:mid`);

    call(root, ['--set', 'wip', NAME]);
    const wip = foundIssue(root, NAME);
    expect(call(root, ['--list', 'wip'])).toBe(`${NAME} normal 題名:mid`);
    expect(wip.body).toContain('## Pre-review Confirmation');
    expect(wip.body).not.toContain('## Update Execution');

    call(root, ['--set', 'in_review', NAME]);
    const inReview = foundIssue(root, NAME);
    expect(inReview.body).not.toContain('## Audit');
    expect(inReview.body).not.toContain('3. Owner approval:');
  });

  it('タイトル直後の正式な種別マーカー → upgrade として扱い、移動後も位置を保つ', () => {
    const root = issueRoot();
    const name = '261130_UDE_01';
    call(root, ['--add', '--upgrade', 'UDE', '依存更新', 'mid']);
    editIssue(root, name, (body) => withPaths(body, ['src/a.ts']));

    expect(call(root, ['--list', 'not_yet'])).toBe(`${name} upgrade 依存更新:mid`);

    call(root, ['--set', 'wip', name]);
    expect(foundIssue(root, name).body.split('\n').slice(0, 3)).toEqual([
      '# 依存更新:mid',
      '',
      '<!-- issue-kind: upgrade -->',
    ]);
    expect(call(root, ['--list', 'wip'])).toBe(`${name} upgrade 依存更新:mid`);

    call(root, ['--set', 'in_review', name]);
    expect(foundIssue(root, name).body.split('\n').slice(0, 3)).toEqual([
      '# 依存更新:mid',
      '',
      '<!-- issue-kind: upgrade -->',
    ]);
    expect(call(root, ['--list', 'in_review'])).toBe(`${name} upgrade 依存更新:mid`);
  });
});

describe('保留と復帰', () => {
  it('依存更新 issue を保留・再開・再保留する → 保留の記録を保ち、欄を重複させない', () => {
    const root = issueRoot();
    const name = '261130_UDE_01';
    call(root, ['--add', '--upgrade', 'UDE', '依存更新', 'mid']);
    editIssue(root, name, (body) => withPaths(body, ['src/a.ts']));
    call(root, ['--set', 'wip', name]);
    call(root, ['--set', 'in_review', name]);

    call(root, ['--set', 'pending', name]);
    const held = foundIssue(root, name);
    expect(held.state).toBe('pending');
    expect(held.body).toContain('## Pending');
    expect(held.body).toContain('### Hold 1');
    expect(held.body).toContain('## Review');
    editIssue(root, name, (body) =>
      body.replace('- Reason: <保留理由と未解決事項>', '- Reason: 再調査の完了待ち'),
    );

    call(root, ['--set', 'in_review', name]);
    const resumed = foundIssue(root, name);
    expect(resumed.state).toBe('in_review');
    expect(resumed.body).toContain('- Reason: 再調査の完了待ち');
    expect(resumed.body.match(/^## Pending$/gm)).toHaveLength(1);

    call(root, ['--set', 'pending', name]);
    const heldAgain = foundIssue(root, name);
    expect(heldAgain.body).toBe(resumed.body);
    expect(heldAgain.body.match(/^## Pending$/gm)).toHaveLength(1);
    expect(heldAgain.body.match(/^### Hold 1$/gm)).toHaveLength(1);

    editIssue(
      root,
      name,
      (body) => `${body.trimEnd()}\n\n### Hold 2\n\n- Reason: 別件の完了待ち\n`,
    );
    call(root, ['--set', 'in_review', name]);
    expect(foundIssue(root, name).body).toContain('### Hold 2');
  });

  it('通常 issue が pending・archive と復帰を経る → 更新専用の欄を追加しない', () => {
    const root = issueRoot();
    call(root, ['--add', 'CIM', '題名', 'mid']);
    editIssue(root, NAME, (body) => withPaths(body, ['src/a.ts']));
    call(root, ['--set', 'wip', NAME]);
    call(root, ['--set', 'in_review', NAME]);
    const before = foundIssue(root, NAME).body;

    call(root, ['--set', 'pending', NAME]);
    expect(call(root, ['--list', 'pending'])).toBe(`${NAME} normal 題名:mid`);
    expect(foundIssue(root, NAME).body).toBe(before);

    call(root, ['--set', 'archive', NAME]);
    expect(call(root, ['--list', 'archive'])).toBe(`${NAME} normal 題名:mid`);
    expect(foundIssue(root, NAME).body).toBe(before);

    call(root, ['--set', 'in_review', NAME]);
    const back = foundIssue(root, NAME);
    expect(back.state).toBe('in_review');
    expect(back.body).toBe(before);
    expect(back.body).not.toContain('## Pending');
    expect(back.body).not.toContain('## Update Execution');
    expect(back.body).not.toContain('## Audit');
    expect(back.body).not.toContain('3. Owner approval:');
  });
});

describe('記録の取得と保存', () => {
  it('取得時と同じ状態と本文 → 新しい本文で保存する', () => {
    const root = wipRoot(NAME, '取得時の本文');
    const found = foundIssue(root, NAME);

    expect(saveIssue(root, NAME, found, '新しい本文')).toEqual({ kind: 'saved' });

    expect(foundIssue(root, NAME)).toEqual({ state: 'wip', body: '新しい本文' });
  });

  it('取得後に状態だけが変わった → 競合を返し、移動後の記録を保つ', () => {
    const root = wipRoot(NAME, '取得時の本文');
    const found = foundIssue(root, NAME);
    call(root, ['--set', 'pending', NAME]);

    expect(saveIssue(root, NAME, found, '新しい本文')).toEqual({ kind: 'conflict' });

    expect(foundIssue(root, NAME)).toEqual({ state: 'pending', body: '取得時の本文' });
  });

  it('取得後に本文だけが変わった → 後から編集した本文を保ち競合を返す', () => {
    const root = wipRoot(NAME, '取得時の本文');
    const found = foundIssue(root, NAME);
    editIssue(root, NAME, () => '後から編集した本文');

    expect(saveIssue(root, NAME, found, '古い本文からの更新')).toEqual({ kind: 'conflict' });

    expect(foundIssue(root, NAME).body).toBe('後から編集した本文');
  });

  it('取得後に記録が削除された → 見つからないことを返し、記録を再作成しない', () => {
    const root = wipRoot(NAME, '取得時の本文');
    const found = foundIssue(root, NAME);
    call(root, ['--remove', NAME]);

    expect(saveIssue(root, NAME, found, '新しい本文')).toEqual({ kind: 'missing' });

    expect(getIssue(root, NAME)).toEqual({ kind: 'missing' });
  });

  it('取得後に同じ ID が別の状態にも現れた → 重複を返し、どちらの記録にも書き込まない', () => {
    const root = wipRoot(NAME, '取得時の本文');
    const found = foundIssue(root, NAME);
    const first = call(root, ['--path', NAME]);
    const second = placeRecord(root, 'done', NAME, '別の記録');

    expect(getIssue(root, NAME)).toEqual({ kind: 'duplicate' });
    expect(saveIssue(root, NAME, found, '新しい本文')).toEqual({ kind: 'duplicate' });

    expect(readFileSync(first, 'utf8')).toBe('取得時の本文');
    expect(readFileSync(second, 'utf8')).toBe('別の記録');
  });

  it.each([
    { name: '読み取れない', mode: 0o000 },
    { name: '書き込めない', mode: 0o444 },
  ])('保存先が$name → 競合と区別した失敗を理由付きで返し、成功と扱わない', ({ mode }) => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) return;
    const root = wipRoot(NAME, '取得時の本文');
    const found = foundIssue(root, NAME);
    const path = call(root, ['--path', NAME]);
    chmodSync(path, mode);
    try {
      const result = saveIssue(root, NAME, found, '新しい本文');

      expect(result.kind).toBe('failed');
      if (result.kind === 'failed') {
        expect(result.reason).not.toBe('');
      }
    } finally {
      chmodSync(path, 0o644);
    }
    expect(foundIssue(root, NAME).body).toBe('取得時の本文');
  });
});

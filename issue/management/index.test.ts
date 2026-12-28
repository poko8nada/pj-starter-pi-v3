/**
 * `issue/management` の入口を、`--add` から `--set done` まで通す。
 *
 * `run` は I/O を持つので、Module の入口の試験としてここに置く。
 * store の I/O（list・locate・create・read・write・remove・move）と、記録の取得・照合付き更新・初期化（getIssue・saveIssue・hasRecords・initializeRecords）も、単体の I/O 試験としてここに集める。
 * 通常 issue と upgrade 専用 issue の作成・状態移動を通して、本文と保存場所の組み合わせを確認する。
 */

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../tooling/test-support/temp-dir.fixture.ts';
import { parse, USAGE } from './args/index.ts';
import { getIssue, hasRecords, initializeRecords, run, saveIssue } from './index.ts';
import { foundIssue, issueRoot, placeRecord, wipRoot } from './issue.fixture.ts';
import { create, list, locate, move, read, remove as removeRecord, write } from './store/index.ts';

/** テストで使う保存先のルートからのパス */
const RECORDS = join('issue', 'records');

/** 試験で固定する日付 */
const TODAY = '261130';

/** 取得と更新のケースで使う wip の記録 */
const WIP = { name: '261130_CIM_01', body: '取得時の本文' } as const;

/**
 * 今日の日付を固定して命令を実行する。
 * @param root issue の保存場所
 * @param argv `--` より後ろの引数
 * @returns 表示するテキスト。複数件の作成なら複数行
 */
function call(root: string, argv: readonly string[]): string {
  return run(root, parse(argv), TODAY);
}

/**
 * Affected の `### Code` に、実在するパスを 1 つ入れる。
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

/**
 * 1 件だけ作ったあとのファイル名を返す。
 * @param root issue の保存場所
 * @returns ファイル名
 */
function onlyFile(root: string): string {
  const [file] = list(root);
  if (file === undefined) {
    throw new Error('the issue was not created');
  }
  return file;
}

/**
 * 1 つ作って、名を返す。
 * @param root issue の保存場所
 * @param path Affected に入れるパス
 * @returns issue の名
 */
function seeded(root: string, path: string): string {
  call(root, ['--add', 'CIM', '題名', 'mid']);
  const file = onlyFile(root);
  const name = file.slice(0, -'.md'.length);
  write(root, name, withPath(read(root, name), path));
  return name;
}

describe('入口', () => {
  it('(happy) 日付か略号だけが一致 → 別の改修として 01 からまとめて作る', () => {
    const root = issueRoot([
      ['done', '261130_FPA_07'],
      ['wip', '261129_CIM_09'],
      ['archive', '261130_07'],
    ]);

    const message = call(root, ['--add', 'CIM', '題名', 'mid', '規則の更新', 'low']);

    expect(message.split('\n')).toEqual([
      `created: ${join(root, RECORDS, '01not_yet', '261130_CIM_01.md')}`,
      `created: ${join(root, RECORDS, '01not_yet', '261130_CIM_02.md')}`,
    ]);
    expect(read(root, '261130_CIM_01').split('\n')[0]).toBe('# 題名:mid');
    expect(read(root, '261130_CIM_02').split('\n')[0]).toBe('# 規則の更新:low');
  });

  it('(happy) 通常 issue を作成 → 達成条件と対象外を Description の下に分けて書ける', () => {
    const root = tempDir('issue-');

    call(root, ['--add', 'CIM', '題名', 'mid']);

    const body = read(root, '261130_CIM_01');
    expect(body).toMatch(
      /^## Purpose & Description\n\n- Purpose: [^\n]+\n- Description: [^\n]+\n  - Outcomes:\n    - O1: [^\n]+\n  - Out of scope: [^\n]+\n\n### Research & Trial$/m,
    );
  });

  it('(error) archive に同じ接頭辞の 02 だけがある → 一式を作成しない', () => {
    const root = issueRoot([['archive', '261130_CIM_02']]);
    write(root, '261130_CIM_02', '既存の本文');

    expect(() => call(root, ['--add', 'CIM', '題名', 'mid', '別の題名', 'low'])).toThrow(
      /issue prefix already exists: 261130_CIM.*Choose a different VOO/,
    );

    expect(list(root)).toEqual(['261130_CIM_02.md']);
    expect(read(root, '261130_CIM_02')).toBe('既存の本文');
  });

  it('(happy) 調査欄にも Code と Path の例がある → Affected 直下の Code の対象だけが Files に並び、既存の記録を保って wip に移る', () => {
    const root = tempDir('issue-');
    call(root, ['--add', 'CIM', '題名', 'mid']);
    const file = onlyFile(root);
    const name = file.slice(0, -'.md'.length);
    const filled = withPath(read(root, name), 'src/real.ts').replace(
      '### Research & Trial\n\n',
      '### Research & Trial\n\n### Code\n\n- Path: `issue/records/example.ts`\n  - Kind: `module`\n\n',
    );
    write(root, name, filled);

    call(root, ['--set', 'wip', name]);

    const moved = read(root, name);
    expect(moved.split('## Files\n\n```text\n')[1]?.split('\n```')[0]).toBe(
      ['src/', '  real.ts'].join('\n'),
    );
    expect(moved).toContain('## Todos');
    expect(moved).toContain('- Path: `issue/records/example.ts`');
    expect(locate(root, name)).toBe(join(root, RECORDS, '10wip', `${name}.md`));
  });

  it('(error) 調査欄に有効な例があり Affected の Code がプレースホルダーのまま → 移らず、本文も変わらない', () => {
    const root = tempDir('issue-');
    call(root, ['--add', 'CIM', '題名', 'mid']);
    const file = onlyFile(root);
    const name = file.slice(0, -'.md'.length);
    const withExample = read(root, name).replace(
      '### Research & Trial\n\n',
      '### Research & Trial\n\n### Code\n\n- Path: `issue/records/example.ts`\n  - Kind: `module`\n\n',
    );
    write(root, name, withExample);

    expect(() => call(root, ['--set', 'wip', name])).toThrow(/placeholder/);

    expect(locate(root, name)).toBe(join(root, RECORDS, '01not_yet', file));
    expect(read(root, name)).toBe(withExample);
  });

  it('(error) 調査欄に有効な例があっても Affected の Code が欠落 → 移らず、本文も変わらない', () => {
    const root = tempDir('issue-');
    call(root, ['--add', 'CIM', '題名', 'mid']);
    const file = onlyFile(root);
    const name = file.slice(0, -'.md'.length);
    const withDecoy =
      read(root, name).replace('\n### Code\n\n- Path: `<パス>`', '\n- Path: `<パス>`') +
      '\n## Notes\n\n### Code\n\n- Path: `issue/records/example.ts`\n  - Kind: `module`\n';
    write(root, name, withDecoy);

    expect(() => call(root, ['--set', 'wip', name])).toThrow(/### Code/);

    expect(locate(root, name)).toBe(join(root, RECORDS, '01not_yet', file));
    expect(read(root, name)).toBe(withDecoy);
  });

  it('(error) Affected 見出しがなく別セクションに有効な Code がある → 移らず、本文も変わらない', () => {
    const root = tempDir('issue-');
    call(root, ['--add', 'CIM', '題名', 'mid']);
    const file = onlyFile(root);
    const name = file.slice(0, -'.md'.length);
    const withDecoy = withPath(read(root, name), 'src/a.ts').replace('## Affected', '## Notes');
    write(root, name, withDecoy);

    expect(() => call(root, ['--set', 'wip', name])).toThrow(/## Affected/);

    expect(locate(root, name)).toBe(join(root, RECORDS, '01not_yet', file));
    expect(read(root, name)).toBe(withDecoy);
  });

  it('(happy) wip へ移す → Files と Todos が付き、10wip に移る', () => {
    const root = tempDir('issue-');
    const name = seeded(root, 'src/a.ts');

    call(root, ['--set', 'wip', name]);

    expect(locate(root, name)).toBe(join(root, RECORDS, '10wip', `${name}.md`));
    expect(read(root, name).split('\n').slice(0, 8)).toEqual([
      '# 題名:mid',
      '',
      '## Files',
      '',
      '```text',
      'src/',
      '  a.ts',
      '```',
    ]);
    expect(read(root, name)).not.toContain('## Update Execution');
  });

  it('(happy) wip のあと in_review へ移す → 記入した確認を保ち、Review が Files より上に付く', () => {
    const root = tempDir('issue-');
    const name = seeded(root, 'src/a.ts');
    call(root, ['--set', 'wip', name]);
    const confirmed = [
      '## Pre-review Confirmation',
      '',
      '1. Verification:',
      '   - a を起動して確認: 期待どおり',
      '2. Findings:',
      '   - なし',
    ].join('\n');
    const filled = read(root, name)
      .replace('  a.ts', '  a.ts                update')
      .replace(/## Pre-review Confirmation\n[\s\S]*?(?=\n\n## )/, confirmed);
    write(root, name, filled);

    call(root, ['--set', 'in_review', name]);

    const body = read(root, name);
    const lines = body.split('\n');
    expect(body).not.toContain('## Audit');
    expect(locate(root, name)).toBe(join(root, RECORDS, '20in_review', `${name}.md`));
    expect(body).toContain(`${confirmed}\n\n## Purpose & Description`);
    expect(lines.indexOf('## Review')).toBeLessThan(lines.indexOf('## Files'));
    expect(lines.filter((line) => /^### [A-F]\. /.test(line))).toEqual([
      '### A. Structure',
      '### B. Responsibility',
      '### C. Dependencies',
      '### D. Coding and code comments',
    ]);
    expect(lines.filter((line) => line.startsWith('#### Round '))).toHaveLength(8);
  });

  it('(happy) in_review から done へ移す → 30done に移る', () => {
    const root = tempDir('issue-');
    const name = seeded(root, 'src/a.ts');
    call(root, ['--set', 'wip', name]);
    call(root, ['--set', 'in_review', name]);

    call(root, ['--set', 'done', name]);

    expect(locate(root, name)).toBe(join(root, RECORDS, '30done', `${name}.md`));
  });

  it('(error) 隣でない先へ移す → 移らず、本文も変わらない', () => {
    const root = tempDir('issue-');
    const name = seeded(root, 'src/a.ts');
    call(root, ['--set', 'wip', name]);
    const before = read(root, name);

    expect(() => call(root, ['--set', 'done', name])).toThrow(/cannot move/);

    expect(locate(root, name)).toBe(join(root, RECORDS, '10wip', `${name}.md`));
    expect(read(root, name)).toBe(before);
  });

  it('(happy) --remove で 2 件の一方を指定 → 指定した issue だけを消す', () => {
    const root = issueRoot([
      ['done', '261130_CIM_01'],
      ['done', '261130_CIM_02'],
    ]);

    expect(call(root, ['--remove', '261130_CIM_01'])).toBe('removed: 261130_CIM_01');
    expect(list(root)).toEqual(['261130_CIM_02.md']);
  });

  it('--help → 一括作成と ID、テスト計画の記入方法を案内する', () => {
    const root = tempDir('issue-');

    const help = call(root, ['--help']);

    expect(help).toBe(USAGE.trimEnd());
    expect(help).toContain('<VOO> <title> <high|mid|low> [<title> <high|mid|low> ...]');
    expect(help).toContain('--set <state> <YYMMDD_VOO_NN>');
    expect(help).toContain('--remove <YYMMDD_VOO_NN>');
    expect(help).toContain('Development > Capabilities > MIS.create-issue');
    expect(help).toContain('Scope, Definition, Capability Acceptance, and Affected');
    expect(help).toContain('Add, Update, Keep or Remove');
  });
});

/**
 * 指定した日付で最初の upgrade 専用 issue を作成する。
 * @param root issue の保存場所
 * @returns 最初に作成した upgrade issue の名
 */
function seededUpgrade(root: string): string {
  const name = '261130_UDE_01';
  expect(call(root, ['--add', '--upgrade', '--continue', 'UDE', '依存更新', 'mid'])).toBe(
    `created: ${join(root, RECORDS, '01not_yet', `${name}.md`)}`,
  );
  return name;
}

describe('upgrade 専用 issue', () => {
  it('(empty) 更新対象なし → 監査と完了承認の記録を保って完了する', () => {
    const root = tempDir('issue-');
    const name = seededUpgrade(root);
    const initial = read(root, name).replace(
      /### Code\n[\s\S]*?(?=### External)/,
      '### Code\n\nなし\n\n',
    );
    write(root, name, initial);
    call(root, ['--set', 'wip', name]);
    const work = read(root, name).replace(
      /## Todos\n[\s\S]*?(?=\n## )/,
      '## Todos\n\nなし（候補なし）\n',
    );
    write(root, name, work);
    call(root, ['--set', 'in_review', name]);
    const recorded = read(root, name)
      .replace(
        /### A\. Structure[\s\S]*?(?=### Confirmation)/,
        '### A. Structure\n\nなし（変更なし）\n\n',
      )
      .replace(
        /1\. Verification:\n(?:   - <確認項目>: <更新または見送りの結果、検証の根拠と未確認事項>\n)+(?=2\. Findings:)/,
        '1. Verification:\n   - 更新候補なし\n',
      )
      .replace(/^   - <検証結果への回答・.*>$/m, '   - 完了を承認')
      .replace(/^- Run: .+$/m, '- Run: 監査完了');
    write(root, name, recorded);
    call(root, ['--set', 'done', name]);
    expect(read(root, name)).toMatch(
      /### Confirmation[\s\S]*更新候補なし[\s\S]*3\. Owner approval:\n   - 完了を承認[\s\S]*## Audit\n\n- Run: 監査完了/,
    );
  });

  it('upgrade 専用 issue を完了まで通す → 専用の記録が各段階で残る', () => {
    const root = tempDir('issue-');
    const name = seededUpgrade(root);
    const initial = read(root, name);
    const marker = '<!-- issue-kind: upgrade -->';
    expect(initial).toMatch(
      /^# 依存更新:mid\n\n<!-- issue-kind: upgrade -->\n\n## Purpose & Description/,
    );
    expect(initial).toMatch(/^### Update Candidates[\s\S]*?- Decision: .+\n\n## Scope/m);
    expect(initial).toMatch(
      /^## Definition\n[\s\S]*?^## Capability Acceptance\n\n### <Capability ID>\n[\s\S]*?^## Affected$/m,
    );
    const decision = '- Target: harness のみ';
    write(root, name, withPath(initial, 'src/a.ts').replace(/^- Target: .+$/m, decision));

    call(root, ['--set', 'wip', name]);
    const work = read(root, name);
    expect(locate(root, name)).toBe(join(root, RECORDS, '10wip', `${name}.md`));
    expect(work.split('\n')[2]).toBe(marker);
    expect(work).toMatch(/^## Files\n\n```text\nsrc\/\n  a\.ts\n```\n\n## Todos/m);
    const execution = '- Baseline: 更新前の検証済みコミット';
    write(
      root,
      name,
      work.replace('  a.ts\n', '  a.ts  update\n').replace(/^- Baseline: .+$/m, execution),
    );

    call(root, ['--set', 'in_review', name]);
    const review = read(root, name);
    expect(locate(root, name)).toBe(join(root, RECORDS, '20in_review', `${name}.md`));
    expect(review.split('\n')[2]).toBe(marker);
    expect(review).toMatch(/^## Review\n\n### A\. Structure$/m);
    expect(review.match(/^### [A-F]\. .+$/gm)).toEqual([
      '### A. Structure',
      '### B. Responsibility',
      '### C. Dependencies',
      '### D. Coding and code comments',
    ]);
    expect(review.match(/^#### Round /gm)).toHaveLength(8);
    expect(review).toMatch(
      /^### Confirmation\n[\s\S]+^3\. Owner approval:[\s\S]+^## Audit\n[\s\S]+^  - Reassessment: /m,
    );
    expect(review).toContain(decision);
    expect(review).toContain(execution);
    const confirmed = review.replace(
      '1. Verification:\n',
      '1. Verification:\n   - 起動確認: 承認済み\n',
    );
    const approved = confirmed.replace(
      /^   - <検証結果への回答・残件・更新の有無にかかわらず完了を承認するか>$/m,
      '   - 起動は期待どおり。残件なし。完了を承認。',
    );

    write(root, name, approved);

    call(root, ['--set', 'done', name]);
    expect(locate(root, name)).toBe(join(root, RECORDS, '30done', `${name}.md`));
    expect(read(root, name)).toBe(approved);
  });

  it('(error) 隣でない先へ移す → レビュー欄を追加せず、元の場所に残す', () => {
    const root = tempDir('issue-');
    const name = seededUpgrade(root);
    const before = read(root, name);

    expect(() => call(root, ['--set', 'in_review', name])).toThrow(/cannot move/);

    expect(locate(root, name)).toBe(join(root, RECORDS, '01not_yet', `${name}.md`));
    expect(read(root, name)).toBe(before);
  });

  it('(happy) 保留とレビュー再開を繰り返す → 各回の記録を残せる', () => {
    const root = tempDir('issue-');
    const name = seededUpgrade(root);
    write(root, name, withPath(read(root, name), 'src/a.ts'));
    call(root, ['--set', 'wip', name]);
    call(root, ['--set', 'in_review', name]);
    const before = read(root, name).replace(
      '1. Verification:\n',
      '1. Verification:\n   - 前回の確認結果\n',
    );
    write(root, name, before);

    call(root, ['--set', 'pending', name]);
    expect(locate(root, name)).toBe(join(root, RECORDS, '40pending', `${name}.md`));
    const held = read(root, name);
    expect(held.startsWith(before.trimEnd())).toBe(true);
    expect(held).toMatch(/^## Pending\n\n### Hold 1[\s\S]+^- Resume condition: /m);
    const first = held.replace(/^- Resume condition: .+$/m, '- Resume condition: 別 issue の完了');
    write(root, name, first);

    call(root, ['--set', 'in_review', name]);
    expect(locate(root, name)).toBe(join(root, RECORDS, '20in_review', `${name}.md`));
    expect(read(root, name)).toBe(first);

    call(root, ['--set', 'pending', name]);
    expect(read(root, name)).toBe(first);
    const second = `${first}\n### Hold 2\n\n- Resume condition: 再調査の完了\n`;
    write(root, name, second);
    call(root, ['--set', 'in_review', name]);
    expect(read(root, name)).toBe(second);
  });
});

describe('store の I/O', () => {
  it('(happy) 別々のフォルダに置く → すべてのファイル名を集める', () => {
    const root = issueRoot([
      ['not_yet', '261130_CIM_01'],
      ['wip', '261130_CIM_02'],
      ['archive', '261129_CIM_01'],
    ]);
    writeFileSync(join(root, RECORDS, '01not_yet', 'note.txt'), 'メモ');

    expect(list(root).toSorted()).toEqual([
      '261129_CIM_01.md',
      '261130_CIM_01.md',
      '261130_CIM_02.md',
    ]);
  });

  it('(happy) 保存済みの名 → その場所を返す', () => {
    const root = issueRoot([['in_review', '261130_CIM_01']]);

    expect(locate(root, '261130_CIM_01')).toBe(
      join(root, RECORDS, '20in_review', '261130_CIM_01.md'),
    );
  });

  it('(error) 同じ名が 2 か所にある → エラー', () => {
    const root = issueRoot([
      ['not_yet', '261130_CIM_01'],
      ['wip', '261130_CIM_01'],
    ]);

    expect(() => locate(root, '261130_CIM_01')).toThrow(/more than one place/);
  });

  it('(error) 同じ名が既にある → 作成しない', () => {
    const root = issueRoot([['wip', '261130_CIM_01']]);

    expect(() => create(root, '261130_CIM_01', '')).toThrow(/already exists/);
  });

  it('(happy) 書いた本文 → そのまま読める', () => {
    const root = issueRoot([['wip', '261130_CIM_01']]);
    write(root, '261130_CIM_01', '一行目\n二行目\n');

    expect(read(root, '261130_CIM_01')).toBe('一行目\n二行目\n');
  });

  it('(error) ない名を読む → エラー', () => {
    expect(() => read(tempDir('issue-'), '261130_CIM_01')).toThrow(/no such issue/);
  });

  it('(error) 同じ状態へ移す → 移らず拒否する', () => {
    const root = issueRoot([['pending', '261130_UDE_01', '保留の本文']]);

    expect(() => {
      move(root, '261130_UDE_01', 'pending', (body) => body);
    }).toThrow(/cannot move pending to pending/);
    expect(read(root, '261130_UDE_01')).toBe('保留の本文');
  });
});

describe('archive の置き場所', () => {
  it('(happy) 99archive のフォルダに置いた記録 → archive の状態として取得しパスを返す', () => {
    const root = tempDir('issue-');
    const path = join(root, RECORDS, '99archive', '261130_CIM_01.md');
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, 'アーカイブの本文');

    expect(getIssue(root, '261130_CIM_01')).toEqual({
      kind: 'found',
      state: 'archive',
      body: 'アーカイブの本文',
    });
    expect(call(root, ['--path', '261130_CIM_01'])).toBe(path);
  });
});

describe('記録の取得と更新', () => {
  it('(happy) 全状態に異なるIDと本文がある → それぞれの状態と本文をそのまま返す', () => {
    const rows = [
      ['261130_CIM_01', 'not_yet', '未着手の本文'],
      ['261130_CIM_02', 'wip', '作業中の本文'],
      ['261130_CIM_03', 'in_review', 'レビュー中の本文'],
      ['261130_CIM_04', 'done', '完了の本文'],
      ['261130_CIM_05', 'pending', '保留の本文'],
      ['261130_CIM_06', 'archive', 'アーカイブの本文'],
    ] as const;
    const root = issueRoot(rows.map(([name, state, body]) => [state, name, body] as const));

    for (const [name, state, body] of rows) {
      expect(getIssue(root, name)).toEqual({ kind: 'found', state, body });
    }
  });

  it('(error) 同じIDが2つの状態にある → どちらも選ばず重複として拒否する', () => {
    const root = issueRoot([['wip', '261130_CIM_01', '作業中']]);
    placeRecord(root, 'done', '261130_CIM_01', '完了');

    expect(getIssue(root, '261130_CIM_01')).toEqual({ kind: 'duplicate' });
  });

  it('(error) 存在しないID → 見つからないことを返す', () => {
    const root = issueRoot([['wip', '261130_CIM_01', '作業中']]);

    expect(getIssue(root, '261130_CIM_02')).toEqual({ kind: 'missing' });
  });

  it('(happy) 取得後に状態も本文も変わっていない → 同じ状態の記録に新しい本文を保存する', () => {
    const root = wipRoot(WIP.name, WIP.body);
    const found = foundIssue(root, WIP.name);

    const saved = saveIssue(root, WIP.name, found, '新しい本文');

    expect(saved).toEqual({ kind: 'saved' });
    expect(getIssue(root, WIP.name)).toEqual({
      kind: 'found',
      state: 'wip',
      body: '新しい本文',
    });
  });
  it('(error) 取得後に本文を変えず状態だけを移した → 移動後の記録を上書きせず競合として拒否する', () => {
    const root = wipRoot(WIP.name, WIP.body);
    const found = foundIssue(root, WIP.name);
    move(root, WIP.name, 'in_review', (body) => `${body}\n確認欄`);
    const movedBody = read(root, WIP.name);

    const saved = saveIssue(root, WIP.name, found, '新しい本文');

    expect(saved).toEqual({ kind: 'conflict' });
    expect(locate(root, WIP.name)).toBe(join(root, RECORDS, '20in_review', `${WIP.name}.md`));
    expect(read(root, WIP.name)).toBe(movedBody);
  });

  it('(error) 取得後に状態を変えず本文だけを編集した → 後から編集した本文を保ち競合として拒否する', () => {
    const root = wipRoot(WIP.name, WIP.body);
    const found = foundIssue(root, WIP.name);
    write(root, WIP.name, '後から編集した本文');

    const saved = saveIssue(root, WIP.name, found, '古い本文からの更新');

    expect(saved).toEqual({ kind: 'conflict' });
    expect(read(root, WIP.name)).toBe('後から編集した本文');
  });

  it('(error) 取得後に記録が削除された → 削除済みの記録を再作成せず拒否する', () => {
    const root = wipRoot(WIP.name, WIP.body);
    const found = foundIssue(root, WIP.name);
    removeRecord(root, WIP.name);

    const saved = saveIssue(root, WIP.name, found, '新しい本文');

    expect(saved).toEqual({ kind: 'missing' });
    expect(locate(root, WIP.name)).toBeNull();
  });

  it('(error) 取得後に別の状態にも同じIDが現れた → どちらの記録にも書き込まない', () => {
    const root = wipRoot(WIP.name, WIP.body);
    const found = foundIssue(root, WIP.name);
    const wipPath = locate(root, WIP.name);
    if (wipPath === null) {
      throw new Error('the issue must be located');
    }
    const otherPath = placeRecord(root, 'done', WIP.name, '別の記録');

    const saved = saveIssue(root, WIP.name, found, '新しい本文');

    expect(saved).toEqual({ kind: 'duplicate' });
    expect(readFileSync(wipPath, 'utf8')).toBe(WIP.body);
    expect(readFileSync(otherPath, 'utf8')).toBe('別の記録');
  });

  it('(error) 記録の書き込み先が利用できない → 保存失敗を返す', () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) return;
    const root = wipRoot(WIP.name, WIP.body);
    const found = foundIssue(root, WIP.name);
    const path = locate(root, WIP.name);
    if (path === null) {
      throw new Error('the issue must be located');
    }
    chmodSync(path, 0o444);
    try {
      const saved = saveIssue(root, WIP.name, found, '新しい本文');

      expect(saved.kind).toBe('failed');
    } finally {
      chmodSync(path, 0o644);
    }
    expect(read(root, WIP.name)).toBe(WIP.body);
  });
});

describe('記録の初期化', () => {
  it('(empty) 記録領域が存在しない → 初期化は何もせず正常に終わる', () => {
    const root = tempDir('issue-');

    expect(hasRecords(root)).toBe(false);
    expect(() => {
      initializeRecords(root);
    }).not.toThrow();
    expect(hasRecords(root)).toBe(false);
  });

  it('(boundary) 記録領域が空のフォルダとして存在する → 削除対象ありとして true を返す', () => {
    const root = tempDir('issue-');
    mkdirSync(join(root, 'issue', 'records'), { recursive: true });

    expect(hasRecords(root)).toBe(true);
  });

  it('(happy) 記録領域を初期化した直後 → 新しい記録をnot_yetの状態で取得できる', () => {
    const root = issueRoot([['wip', '261130_CIM_01', '作業中']]);
    initializeRecords(root);

    call(root, ['--add', 'CIM', '題名', 'mid']);

    expect(getIssue(root, '261130_CIM_01')).toMatchObject({ kind: 'found', state: 'not_yet' });
  });
});

describe('一覧とパス', () => {
  const NORMAL = '# 通常の題名:mid\n\n本文\n';
  const UPGRADE = '# 依存更新の題名:high\n\n<!-- issue-kind: upgrade -->\n\n本文\n';

  it('(happy) 通常と依存更新の記録が複数の状態に分かれている → 指定状態の記録だけを種別ごとに識別できる', () => {
    const root = tempDir('issue-');
    placeRecord(root, 'wip', '261130_CIM_01', NORMAL);
    placeRecord(root, 'wip', '261130_UDE_01', UPGRADE);
    placeRecord(root, 'done', '261130_CIM_02', '# 完了の題名:low\n');

    expect(call(root, ['--list', 'wip'])).toBe(
      ['261130_CIM_01 normal 通常の題名:mid', '261130_UDE_01 upgrade 依存更新の題名:high'].join(
        '\n',
      ),
    );
    expect(call(root, ['--list', 'done'])).toBe('261130_CIM_02 normal 完了の題名:low');
  });

  it('(empty) 指定した状態のディレクトリがまだない → 空の一覧として扱われる', () => {
    const root = tempDir('issue-');
    placeRecord(root, 'wip', '261130_CIM_01', NORMAL);

    expect(call(root, ['--list', 'not_yet'])).toBe('');
  });

  it('(happy) 同じIDのIssueをwipからin_reviewに移した → 移動先の本文を読み取れる', () => {
    const root = tempDir('issue-');
    const name = seeded(root, 'src/a.ts');
    call(root, ['--set', 'wip', name]);
    call(root, ['--set', 'in_review', name]);

    const path = call(root, ['--path', name]);

    expect(path).toBe(join(root, RECORDS, '20in_review', `${name}.md`));
    expect(readFileSync(path, 'utf8')).toContain('## Review');
  });

  it('(error) 存在しないIDのパスを求める → 見つからないことを示して拒否する', () => {
    const root = tempDir('issue-');

    expect(() => call(root, ['--path', '261130_CIM_01'])).toThrow(/no such issue/);
  });
});

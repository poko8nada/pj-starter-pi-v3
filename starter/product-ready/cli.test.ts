import { describe, expect, it } from 'vitest';
import { ONLY_FLAG, RUN_FLAG, countLine, indented, onlyEquals } from './product-ready.fixture.ts';
import { parseArgs, planLines, resultLines } from './cli.ts';
import { labels } from './targets.ts';

const ISSUES_DETAIL = 'the whole issue records will be removed.';
const REPLACE_DETAIL = 'these files will be replaced from rules/ templates.';

describe('parseArgs', () => {
  it('(empty) 引数を指定しない → 記録と文書の両方を対象とする予定になる', () => {
    const args = parseArgs([]);
    expect(args).toEqual({ run: false, only: undefined });
    const lines = planLines({ labels: labels(args.only), entries: [], headings: [] });
    expect(lines).toContain('no issues to remove');
    expect(lines).toContain('no replace to replace');
  });

  it('(happy) --runだけを指定する → 記録と文書の両方を初期化する実行になる', () => {
    const args = parseArgs([RUN_FLAG]);
    expect(args).toEqual({ run: true, only: undefined });
    const lines = planLines({ labels: labels(args.only), entries: [], headings: [] });
    expect(lines).toContain('no issues to remove');
    expect(lines).toContain('no replace to replace');
  });

  it('(happy) --onlyと値を空白で区切る → 指定された初期化対象だけが選ばれる', () => {
    for (const only of ['issues', 'replace']) {
      const args = parseArgs([ONLY_FLAG, only]);
      expect(args).toEqual({ run: false, only });
      const lines = planLines({ labels: labels(args.only), entries: [], headings: [] });
      expect(lines).toContain(`no ${only} to ${only === 'issues' ? 'remove' : 'replace'}`);
      expect(lines).not.toContain(
        `no ${only === 'issues' ? 'replace' : 'issues'} to ${
          only === 'issues' ? 'replace' : 'remove'
        }`,
      );
    }
  });

  it('(happy) --onlyと値を等号でつなぐ → 空白区切りと同じ対象が選ばれる', () => {
    for (const only of ['issues', 'replace']) {
      expect(parseArgs([onlyEquals(only)])).toEqual(parseArgs([ONLY_FLAG, only]));
    }
  });

  it('(error) --onlyの値が欠けているか空である → 値の不足として拒否する', () => {
    expect(() => parseArgs([ONLY_FLAG])).toThrow(/missing a value for --only/);
    expect(() => parseArgs([onlyEquals('')])).toThrow(/missing a value for --only/);
  });

  it('(error) --onlyに未対応の値を指定する → 不正な指定として拒否する', () => {
    expect(() => parseArgs([ONLY_FLAG, 'harness'])).toThrow(/invalid value for --only/);
    expect(() => parseArgs([onlyEquals('harness')])).toThrow(/invalid value for --only/);
  });

  it('(error) 同じ値で--onlyを繰り返す → 最後の指定で上書きせず重複を拒否する', () => {
    expect(() => parseArgs([ONLY_FLAG, 'issues', ONLY_FLAG, 'issues'])).toThrow(/duplicate --only/);
    expect(() => parseArgs([onlyEquals('issues'), onlyEquals('issues')])).toThrow(
      /duplicate --only/,
    );
    expect(() => parseArgs([ONLY_FLAG, 'issues', onlyEquals('issues')])).toThrow(
      /duplicate --only/,
    );
  });

  it('(error) 未知のオプションがある → 不正な指定として拒否する', () => {
    expect(() => parseArgs(['--bogus'])).toThrow(/unknown argument: --bogus/);
  });
});

describe('planLines', () => {
  it('(happy) 初期化対象を絞った計画 → 両検査設定の変更と移行許可の削除を共通の予定として示す', () => {
    const lines = planLines({
      labels: labels('issues'),
      entries: [{ label: 'issues' }],
      headings: [],
    });
    expect(lines).toContain('settings: vitest.config.ts, mutator.config.ts');
    expect(lines).toContain(
      'permission: starter/product-ready/.starter will be removed after migration',
    );
    expect(lines).toContain(`issues: ${ISSUES_DETAIL}`);
    expect(lines).not.toContain('no replace to replace');
    expect(lines.some((line) => line.startsWith('headings:'))).toBe(false);
  });

  it('(empty) 記録の初期化対象がない → 記録の削除対象がないことを示す', () => {
    const lines = planLines({ labels: labels('issues'), entries: [], headings: [] });
    expect(lines).toContain('no issues to remove');
  });

  it('(happy) 複数ラベルで一部のラベルにだけ対象がある → 一致するラベルの対象だけを示す', () => {
    const lines = planLines({
      labels: labels(),
      entries: [{ label: 'replace', at: 'ROADMAP.md' }],
      headings: [],
    });
    expect(lines).toContain('no issues to remove');
    expect(lines).toContain('replace (1): these files will be replaced from rules/ templates.');
    expect(lines).toContain('  ROADMAP.md');
  });

  it('(happy) detailを持たないラベルに対象がある → 説明を付けずに表示する', () => {
    const lines = planLines({
      labels: [{ label: 'custom', verb: 'remove' }],
      entries: [{ label: 'custom' }],
      headings: [],
    });
    expect(lines).toContain('custom:');
  });

  it('(happy) 置換する文書が3件ある → 件数とパスを示す', () => {
    const entries = ['ROADMAP.md', 'README.md', 'README.ja.md'].map((at) => ({
      label: 'replace',
      at,
    }));
    const lines = planLines({ labels: labels('replace'), entries, headings: [] });
    expect(lines).toContain(`${countLine('replace', 3)} ${REPLACE_DETAIL}`);
    for (const at of ['ROADMAP.md', 'README.md', 'README.ja.md']) {
      expect(lines).toContain(indented(at));
    }
  });

  it('(happy) 1件の見出し付き → headings行を出す', () => {
    const headings = ['Roadmap & Issue', 'Agent'];
    const lines = planLines({
      labels: labels('replace'),
      entries: [{ label: 'replace', at: 'README.md' }],
      headings,
    });
    expect(lines).toContain(`headings: README headings to fill: ${headings.join(', ')}`);
  });
});

describe('resultLines', () => {
  it('(happy) 両検査設定の保存後に文書の保存が失敗した結果 → 完了した処理と失敗箇所・理由を区別できる', () => {
    const lines = resultLines({
      completed: ['vitest.config.ts', 'mutator.config.ts'],
      failure: { at: 'README.md', reason: 'EACCES: permission denied' },
    });
    expect(lines).toEqual([
      'completed: vitest.config.ts, mutator.config.ts',
      'failed: README.md: EACCES: permission denied',
    ]);
  });

  it('(empty) 完了した処理がない失敗 → completed: none と失敗行を示す', () => {
    const lines = resultLines({
      completed: [],
      failure: { at: 'vitest.config.ts', reason: 'EACCES: permission denied' },
    });
    expect(lines).toEqual([
      'completed: none',
      'failed: vitest.config.ts: EACCES: permission denied',
    ]);
  });

  it('(happy) 失敗がない結果 → 完了した処理だけを示す', () => {
    expect(resultLines({ completed: ['vitest.config.ts'], failure: undefined })).toEqual([
      'completed: vitest.config.ts',
    ]);
  });
});

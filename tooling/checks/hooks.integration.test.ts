import { readFileSync, unlinkSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { hookRepo, runPrePushHook } from './hooks.integration.fixture.ts';

const CODE_JOBS = [
  'format',
  'git-check',
  'ja-check',
  'lint',
  'suppression-check',
  'test',
  'typecheck',
];
const DOC_JOBS = ['format', 'git-check', 'ja-check', 'lint', 'suppression-check', 'typecheck'];
const FORBIDDEN_WORD = String.fromCharCode(0x96db, 0x5f62);

describe('pre-commit フック', () => {
  it('コード変更を commit → 関連テストを含む 7 検査が走り、整形結果を再ステージして commit する', () => {
    const repo = hookRepo();
    repo.write('fmt.ts', 'export const value=1\n');
    repo.git.stagePaths(repo.dir, ['fmt.ts']);

    repo.commit('code change');

    expect(repo.log().toSorted()).toEqual(CODE_JOBS);
    expect(repo.fileAtHead('fmt.ts')).toBe('export const value = 1;\n');
  });

  it('文書だけを commit → 関連テストを除く 6 検査が走り、commit される', () => {
    const repo = hookRepo();
    const before = repo.git.headCommit(repo.dir);
    repo.write('notes.md', '# title\n');
    repo.git.stagePaths(repo.dir, ['notes.md']);

    repo.commit('docs only');

    expect(repo.log().toSorted()).toEqual(DOC_JOBS);
    expect(repo.git.headCommit(repo.dir)).not.toBe(before);
  });

  it.each([
    { job: 'format', env: 'format' },
    { job: 'lint', env: 'lint' },
    { job: 'typecheck', env: 'typecheck' },
    { job: 'test', env: 'test' },
    {
      job: 'suppression-check',
      content: '// oxlint-disable-next-line max-params\nexport const bad = 1;\n',
    },
    {
      job: 'git-check',
      content: "import { spawnSync } from 'node:child_process';\nspawnSync('git', ['status']);\n",
    },
    { job: 'ja-check', content: `// ${FORBIDDEN_WORD}\nexport const bad = 1;\n` },
  ])('$job が失敗 → commit されず HEAD が変わらない', ({ env, content }) => {
    const repo = hookRepo();
    const before = repo.git.headCommit(repo.dir);
    if (env !== undefined) {
      vi.stubEnv('HOOK_FAIL', env);
    }
    repo.write('bad.ts', content ?? 'export const bad = 1;\n');
    repo.git.stagePaths(repo.dir, ['bad.ts']);

    expect(() => {
      repo.commit('failing commit');
    }).toThrow();
    expect(repo.git.headCommit(repo.dir)).toBe(before);
  });

  it('削除だけをステージし未ステージの未整形ファイルがある → 未ステージ分を変更せず commit する', () => {
    const repo = hookRepo({
      'del.ts': 'export const del = 1;\n',
      'unstaged.ts': 'export const unstaged = 1;\n',
    });
    const before = repo.git.headCommit(repo.dir);
    unlinkSync(repo.holePath('del.ts'));
    repo.git.stageAll(repo.dir);
    repo.write('unstaged.ts', 'export const unstaged=1\n');

    repo.commit('delete only');

    expect(repo.git.headCommit(repo.dir)).not.toBe(before);
    expect(readFileSync(repo.holePath('unstaged.ts'), 'utf8')).toBe('export const unstaged=1\n');
  });

  it('除外対象だけをステージし未ステージの未整形ファイルがある → 未ステージ分を変更せず commit する', () => {
    const repo = hookRepo({ 'unstaged.ts': 'export const unstaged = 1;\n' });
    const before = repo.git.headCommit(repo.dir);
    repo.write('ignored.yaml', 'key:  value\n');
    repo.git.stagePaths(repo.dir, ['ignored.yaml']);
    repo.write('unstaged.ts', 'export const unstaged=1\n');

    repo.commit('excluded only');

    expect(repo.git.headCommit(repo.dir)).not.toBe(before);
    expect(repo.fileAtHead('ignored.yaml')).toBe('key:  value\n');
    expect(readFileSync(repo.holePath('unstaged.ts'), 'utf8')).toBe('export const unstaged=1\n');
  });
});

describe('pre-push フック', () => {
  const cases = [
    { name: '型検査だけが失敗', fail: 'typecheck', expected: 1 },
    { name: '全テストだけが失敗', fail: 'test', expected: 1 },
    { name: '両方成功', fail: '', expected: 0 },
  ].map((row) => ({
    name: row.name,
    fail: row.fail,
    expected: row.expected,
    title: `${row.name} → ${row.expected === 0 ? '終了コード 0 で成功する' : `終了コード ${row.expected} で失敗する`}`,
  }));
  it.each(cases)('$title', ({ fail, expected }) => {
    const repo = hookRepo();
    repo.clearLog();
    vi.stubEnv('HOOK_FAIL', fail);

    const result = runPrePushHook(repo);

    expect(result.status).toBe(expected);
    if (expected === 0) {
      expect(repo.log().toSorted()).toEqual(['test', 'typecheck']);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { aConsultOptions, aTypePolicy } from '../consult.fixture.ts';
import { prepare, sessionFile, subagentEnv } from './subagent.ts';
import { branchFor, type Worktree } from './worktree.ts';

// 実行場所と環境の組み立てだけを試す。サブエージェントの起動は入口（index.execution.test.ts）が持つ。

const CONTEXT = { cwd: '/tmp/base', ui: { notify: () => {} } } as const;

const UNIT_ID = '2-a';

const WORKTREE: Worktree = {
  id: UNIT_ID,
  branch: branchFor(UNIT_ID),
  path: `/tmp/pi-consult/demo/${UNIT_ID}/wt`,
  unitDir: `/tmp/pi-consult/demo/${UNIT_ID}`,
};

function policy(isolated: boolean) {
  return aTypePolicy({
    name: isolated ? 'code' : 'review',
    tools: isolated ? ['read', 'edit'] : ['read'],
    isolated,
    continueByDefault: isolated,
  });
}

describe('実行場所を決める', () => {
  it('(happy) 隔離しないロール → ベースで走る', () => {
    const options = aConsultOptions({ type: 'review', task: 'x', policy: policy(false) });
    expect(prepare(CONTEXT, options)).toEqual({
      cwd: '/tmp/base',
    });
  });

  it('(happy) 隔離しないロールに worktree → その worktree で走る', () => {
    const options = aConsultOptions({ type: 'review', task: 'x', policy: policy(false) });
    const prepared = prepare(CONTEXT, options, WORKTREE);
    expect(prepared.cwd).toBe(WORKTREE.path);
    expect(prepared.worktree).toBe(WORKTREE);
  });

  it('(happy) 隔離するロール → 渡した worktree で走る', () => {
    const options = aConsultOptions({ type: 'code', task: 'x', policy: policy(true) });
    const prepared = prepare(CONTEXT, options, WORKTREE);
    expect(prepared.cwd).toBe(WORKTREE.path);
  });

  it('(error) 隔離するロールで worktree がない → 投げる', () => {
    const options = aConsultOptions({ type: 'code', task: 'x', policy: policy(true) });
    expect(() => prepare(CONTEXT, options)).toThrow(/needs a worktree/);
  });
});

describe('サブエージェントの環境', () => {
  it('(happy) 上限と許可 → env に載せる', () => {
    const base = policy(false);
    const paths = ['issue/**/*.md'];
    const bash = ['git'];
    const env = subagentEnv({ ...base, paths, bash });
    expect(env.CONSULT_TURNS).toBe(String(base.limits.turns));
    expect(env.CONSULT_POLICY).toBe(JSON.stringify({ paths, bash }));
  });
});

describe('セッションのファイル', () => {
  it('(happy) worktree とロール → unit の下の session-<role>', () => {
    const codeRole = 'code';
    const reviewRole = 'review';
    expect(sessionFile(WORKTREE, codeRole)).toBe(`${WORKTREE.unitDir}/session-${codeRole}`);
    expect(sessionFile(WORKTREE, reviewRole)).toBe(`${WORKTREE.unitDir}/session-${reviewRole}`);
  });
});

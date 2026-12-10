import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { errorCode } from '../error.ts';
import { loadRoles, parseRoles, resolveRole } from './types.ts';

/** このプロジェクトのロールが使うツール。pi が公開している名前として渡す */
const AVAILABLE: ReadonlySet<string> = new Set([
  'read',
  'ls',
  'find',
  'grep',
  'edit',
  'write',
  'bash',
]);

/** スキーマに合う 1 つのロール。変えたい所だけ渡す */
function aRole(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'review',
    models: ['provider/model'],
    tools: ['read'],
    worktree: false,
    paths: ['issue/**/*.md'],
    bash: ['git diff'],
    limits: { turns: 40, output: 60000 },
    role: 'レビューをする',
    ...overrides,
  };
}

/** ロールの一覧を本文にする */
function textOf(...roles: readonly Record<string, unknown>[]): string {
  return JSON.stringify({ types: roles });
}

/** 例外の種類を読む。投げなければ undefined */
function codeOf(run: () => unknown): string | undefined {
  try {
    run();
    return undefined;
  } catch (error) {
    return errorCode(error);
  }
}

describe('parseRoles', () => {
  it('(happy) 正しい本文 → その名前のロール', () => {
    const names = parseRoles(
      textOf(aRole({ name: 'alpha' }), aRole({ name: 'beta' })),
      AVAILABLE,
    ).map((role) => role.name);
    expect(names).toEqual(['alpha', 'beta']);
  });

  it('(error) JSON が壊れている → エラー', () => {
    expect(codeOf(() => parseRoles('{', AVAILABLE))).toBe('invalid-json');
  });

  it('(error) pi が公開していないツール名 → エラー', () => {
    expect(
      codeOf(() => parseRoles(textOf(aRole({ tools: ['read', 'no_such_tool'] })), AVAILABLE)),
    ).toBe('unknown-tool');
  });

  it('(error) 名前が重複 → エラー', () => {
    const twice = aRole({ name: 'alpha' });
    expect(codeOf(() => parseRoles(textOf(twice, twice), AVAILABLE))).toBe('duplicate-name');
  });

  it('(empty) types が空 → エラー', () => {
    expect(codeOf(() => parseRoles('{"types": []}', AVAILABLE))).toBe('bad-shape');
  });

  it('(error) 上限が 0 → エラー', () => {
    expect(() => parseRoles(textOf(aRole({ limits: { turns: 0, output: 1 } })), AVAILABLE)).toThrow(
      /turns/,
    );
  });

  it('(happy) リポジトリの types.json → 4 つのロール', () => {
    const dir = fileURLToPath(new URL('..', import.meta.url));
    const names = loadRoles(dir, AVAILABLE).map((role) => role.name);
    expect(names).toEqual(['research', 'review', 'proofreader', 'trial']);
  });
});

describe('resolveRole', () => {
  it('(happy) 名前 → そのロール', () => {
    const roles = parseRoles(
      textOf(aRole({ name: 'review' }), aRole({ name: 'trial' })),
      AVAILABLE,
    );
    expect(resolveRole(roles, 'trial').name).toBe('trial');
  });

  it('(error) 知らない名前 → エラー', () => {
    const roles = parseRoles(textOf(aRole({ name: 'review' })), AVAILABLE);
    expect(codeOf(() => resolveRole(roles, 'code'))).toBe('unknown-role');
  });
});

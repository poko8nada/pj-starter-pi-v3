import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { errorCode } from '../error.ts';
import { AVAILABLE } from '../assistant.fixture.ts';
import { configDirOf, loadRoles, parseRoles } from './types.ts';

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

describe('configDirOf', () => {
  it('(happy) 拡張のルート → 同じ .pi の config ディレクトリを返す', () => {
    const extensionDir = join('/repo', '.pi', 'extensions', 'assistant');
    expect(configDirOf(extensionDir)).toBe(join('/repo', '.pi', 'config'));
  });
});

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
    expect(
      codeOf(() => parseRoles(textOf(aRole({ limits: { turns: 0, output: 1 } })), AVAILABLE)),
    ).toBe('bad-shape');
  });

  it('(happy) リポジトリの assistant.json → 4 つのロール', () => {
    const dir = fileURLToPath(new URL('../../../config', import.meta.url));
    const names = loadRoles(dir, AVAILABLE).map((role) => role.name);
    expect(names).toEqual(['research', 'review', 'proofreader', 'trial']);
  });

  it('(error) assistant.json の読み取りで I/O エラーが発生する → 対象ファイルを示す読み込みエラーになる', () => {
    const dir = join(fileURLToPath(new URL('.', import.meta.url)), 'missing-config');
    let error: unknown;
    try {
      loadRoles(dir, AVAILABLE);
    } catch (caught) {
      error = caught;
    }
    expect(errorCode(error)).toBe('unreadable-config');
    expect(error instanceof Error).toBe(true);
    if (error instanceof Error) {
      expect(error.message).toContain(join(dir, 'assistant.json'));
    }
  });
});

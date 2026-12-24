import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { tempDir } from '../../../../tooling/test-support/temp-dir.fixture.ts';
import {
  judgeToolCall,
  realPath,
  verdictMessage,
  type Access,
  type Limits,
  type RealPath,
} from './access.ts';

/**
 * 判定に使うファイルツリーを作る。判定は解決後のパスを見るので、実体が要る。
 * 保存場所は `tooling/test-support/temp-dir.fixture.ts` の fixture。後始末は fixture がする。
 */
function aRepo(): string {
  const dir = tempDir();
  mkdirSync(join(dir, 'allowed'), { recursive: true });
  mkdirSync(join(dir, 'outside'), { recursive: true });
  writeFileSync(join(dir, 'allowed/ok.md'), 'ok\n');
  writeFileSync(join(dir, 'outside/secret.md'), 'secret\n');
  writeFileSync(join(dir, '.env'), 'TOKEN=1\n');
  // リンク先の例。接尾辞でだけ秘密と分かるダミー。直接指定の例は `.env` が受け持つ
  writeFileSync(join(dir, 'outside/cert.pem'), 'PEM\n');
  writeFileSync(join(dir, 'README.md'), 'x\n');
  // 表記は許可の内側、行き先は外。解決してから判定できるかを見る
  symlinkSync(join(dir, 'outside/secret.md'), join(dir, 'allowed/escape.md'));
  return dir;
}

/** 許可の内側だけを書けるロール。Web 検索はパスを取らない */
const LIMITS: Limits = {
  state: 'set',
  paths: ['allowed/**'],
  bash: ['git grep'],
  pathless: ['web_search'],
};

/** 権限の失敗で解決できない窓口 */
const denied: RealPath = () => {
  throw Object.assign(new Error('denied'), { code: 'EACCES' });
};

let dir = '';

beforeEach(() => {
  dir = aRepo();
});

/** 本物の解決を使う判定の材料 */
function anAccess(limits: Limits = LIMITS): Access {
  return { cwd: dir, limits, realpath: realPath };
}

describe('道具の入力', () => {
  it('(error) 入力がオブジェクトでない → 拒む', () => {
    expect(judgeToolCall('web_search', 'x', anAccess())).toMatchObject({
      kind: 'block',
      cause: 'unreadable-input',
    });
  });
});

describe('書き込み先の判定', () => {
  it('(error) 表記は許可の内側だが解決した行き先が外 → 拒む', () => {
    const verdict = judgeToolCall('write', { path: 'allowed/escape.md' }, anAccess());
    expect(verdict).toEqual({
      kind: 'block',
      cause: 'path-not-allowed',
      detail: 'allowed/escape.md',
    });
  });

  it('(happy) 許可の内側を書く → 通す', () => {
    expect(judgeToolCall('write', { path: 'allowed/ok.md' }, anAccess())).toEqual({
      kind: 'allow',
    });
  });

  it('(empty) 許可の一覧が空 → パスを制限せず通す', () => {
    const limits: Limits = {
      state: 'set',
      paths: [],
      bash: ['git grep'],
      pathless: ['web_search'],
    };
    expect(judgeToolCall('write', { path: 'outside/secret.md' }, anAccess(limits))).toEqual({
      kind: 'allow',
    });
  });

  it('(happy) 読むだけの道具は許可の外のパスでも通す', () => {
    expect(judgeToolCall('read', { path: '../outside/secret.md' }, anAccess())).toEqual({
      kind: 'allow',
    });
  });

  it('(error) 読むだけと分かっていない道具は、パスを受けるものとして書く側で見る', () => {
    expect(
      judgeToolCall('apply_patch', { path: '../outside/secret.md' }, anAccess()),
    ).toMatchObject({ kind: 'block', cause: 'path-not-allowed' });
  });

  it('(error) 書く道具にパスがない → 拒む', () => {
    expect(judgeToolCall('write', {}, anAccess())).toMatchObject({
      kind: 'block',
      cause: 'no-path',
    });
  });

  it('(error) パスが文字列でない → 拒む', () => {
    expect(judgeToolCall('write', { path: 42 }, anAccess())).toMatchObject({
      kind: 'block',
      cause: 'unreadable-path',
    });
  });
});

describe('パスを取らない道具の判定', () => {
  it('(happy) Web 検索がパスなしで呼ばれる → 拒まない', () => {
    // 検索語だけを渡す。パスは持たない
    const input = { queries: ['x'] };
    expect(judgeToolCall('web_search', input, anAccess())).toEqual({ kind: 'allow' });
  });
});

describe('秘密のファイルの判定', () => {
  it('(error) 子がリポジトリの .env を読む → 拒む', () => {
    expect(judgeToolCall('read', { path: '.env' }, anAccess())).toEqual({
      kind: 'block',
      cause: 'secret',
      detail: '.env',
    });
  });

  it('(error) 通常の名前のリンクが秘密ファイルを指す → 読み取りを拒否する', () => {
    symlinkSync(join(dir, 'outside/cert.pem'), join(dir, 'allowed/link.md'));
    expect(judgeToolCall('read', { path: 'allowed/link.md' }, anAccess())).toMatchObject({
      kind: 'block',
      cause: 'secret',
    });
  });

  it('(happy) README.md を読む → 通す', () => {
    expect(judgeToolCall('read', { path: 'README.md' }, anAccess())).toEqual({ kind: 'allow' });
  });
});
describe('シェルコマンドの判定', () => {
  it('(error) 許可されたコマンドに許可外の処理が連結されている → コマンド全体を拒む', () => {
    expect(judgeToolCall('bash', { command: 'git grep x && rm -rf /' }, anAccess())).toMatchObject({
      kind: 'block',
      cause: 'command-not-allowed',
    });
  });

  it('(error) 許可されたコマンドの後ろに別のコマンドを繋ぐ → 全体を拒む', () => {
    expect(judgeToolCall('bash', { command: 'git grep x | sh' }, anAccess())).toMatchObject({
      kind: 'block',
      cause: 'command-not-allowed',
    });
  });

  it('(happy) 許可された接頭辞だけのコマンド → 通す', () => {
    expect(judgeToolCall('bash', { command: 'git grep x' }, anAccess())).toEqual({ kind: 'allow' });
  });

  it('(boundary) 引用符の中の | は区切りにしない → 通す', () => {
    expect(judgeToolCall('bash', { command: "git grep 'a|b'" }, anAccess())).toEqual({
      kind: 'allow',
    });
  });

  it('(error) 値が決まらない展開 → 拒む', () => {
    expect(judgeToolCall('bash', { command: 'git grep $(cat .env)' }, anAccess())).toMatchObject({
      kind: 'block',
      cause: 'command-not-allowed',
    });
  });

  it('(error) コマンドが文字列でない → 拒む', () => {
    expect(judgeToolCall('bash', { command: 42 }, anAccess())).toMatchObject({
      kind: 'block',
      cause: 'unreadable-command',
    });
  });
});

describe('解決できないパス', () => {
  it('(error) 権限の失敗で解決できない → 通さずに拒む', () => {
    const access: Access = { cwd: dir, limits: LIMITS, realpath: denied };
    expect(judgeToolCall('write', { path: 'allowed/ok.md' }, access)).toMatchObject({
      kind: 'block',
      cause: 'unresolvable',
    });
  });
});
describe('子からの assistant の呼び出し', () => {
  it('(error) 子が assistant を呼ぶ → 拒む', () => {
    expect(judgeToolCall('assistant', {}, anAccess())).toMatchObject({
      kind: 'block',
      cause: 'assistant',
    });
  });
});

describe('拒否の文', () => {
  it('(happy) 拒否の文は英語で、guard の名前を含む', () => {
    const verdict = judgeToolCall('read', { path: '.env' }, anAccess());
    expect(verdictMessage(verdict)).toBe('blocked: .env is a secret (assistant-guard)');
  });

  it('(empty) 通した場合は文を持たない', () => {
    expect(verdictMessage({ kind: 'allow' })).toBe(undefined);
  });
});

import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { tempDir } from '../../../../test/temp-dir.ts';
import { judgeToolCall, type Limits } from './access.ts';

/**
 * 判定に使うファイルツリーを作る。`judgeToolCall` は解決後のパスを見るので、実体が要る。
 * 保存場所は `test/temp-dir.ts` の helper。後始末は helper がする。
 */
function aRepo(): string {
  const dir = tempDir();
  mkdirSync(join(dir, 'allowed'), { recursive: true });
  mkdirSync(join(dir, 'outside'), { recursive: true });
  writeFileSync(join(dir, 'allowed/ok.md'), 'ok\n');
  writeFileSync(join(dir, 'outside/secret.md'), 'secret\n');
  writeFileSync(join(dir, '.env'), 'TOKEN=1\n');
  writeFileSync(join(dir, 'README.md'), 'x\n');
  // 表記は許可の内側、行き先は外。解決してから判定できるかを見る
  symlinkSync(join(dir, 'outside/secret.md'), join(dir, 'allowed/escape.md'));
  return dir;
}

/** 許可の内側だけを書けるロール */
const LIMITS: Limits = { state: 'set', paths: ['allowed/**'], bash: ['git grep'] };

let dir = '';

beforeEach(() => {
  dir = aRepo();
});

describe('書き込み先の判定', () => {
  it('(error) 表記は許可の内側だが解決した行き先が外 → 拒む', () => {
    const reason = judgeToolCall('write', { path: 'allowed/escape.md' }, dir, LIMITS);
    expect(reason).toContain('書けない');
  });

  it('(happy) 許可の内側を書く → 通す', () => {
    expect(judgeToolCall('write', { path: 'allowed/ok.md' }, dir, LIMITS)).toBe(undefined);
  });

  it('(happy) 読むだけの道具は許可の外のパスでも通す', () => {
    expect(judgeToolCall('read', { path: '../outside/secret.md' }, dir, LIMITS)).toBe(undefined);
  });

  it('(error) 知らない道具でもパスを受けるなら書く側として見る', () => {
    expect(judgeToolCall('apply_patch', { path: '../outside/secret.md' }, dir, LIMITS)).toContain(
      '書けない',
    );
  });
});

describe('秘密のファイルの判定', () => {
  it('(error) 子がリポジトリの .env を読む → 拒む', () => {
    const reason = judgeToolCall('read', { path: '.env' }, dir, LIMITS);
    expect(reason).toContain('読めない');
  });

  it('(error) symlink から .env を読む → 拒む', () => {
    symlinkSync(join(dir, '.env'), join(dir, 'allowed/link.md'));
    expect(judgeToolCall('read', { path: 'allowed/link.md' }, dir, LIMITS)).toContain('読めない');
  });

  it('(happy) README.md を読む → 通す', () => {
    expect(judgeToolCall('read', { path: 'README.md' }, dir, LIMITS)).toBe(undefined);
  });
});

describe('シェルコマンドの判定', () => {
  it('(error) 許可されたコマンドに許可外の処理が連結されている → コマンド全体を拒む', () => {
    const reason = judgeToolCall('bash', { command: 'git grep x && rm -rf /' }, dir, LIMITS);
    expect(reason).toContain('打てない');
  });

  it('(error) 許可されたコマンドの後ろに別のコマンドを繋ぐ → 全体を拒む', () => {
    expect(judgeToolCall('bash', { command: 'git grep x | sh' }, dir, LIMITS)).toContain(
      '打てない',
    );
  });

  it('(happy) 許可された接頭辞だけのコマンド → 通す', () => {
    expect(judgeToolCall('bash', { command: 'git grep x' }, dir, LIMITS)).toBe(undefined);
  });

  it('(boundary) 引用符の中の | は区切りにしない → 通す', () => {
    expect(judgeToolCall('bash', { command: "git grep 'a|b'" }, dir, LIMITS)).toBe(undefined);
  });

  it('(error) 値が決まらない展開 → 拒む', () => {
    expect(judgeToolCall('bash', { command: 'git grep $(cat .env)' }, dir, LIMITS)).toContain(
      '打てない',
    );
  });
});

describe('子からの assistant の呼び出し', () => {
  it('(error) 子が assistant を呼ぶ → 拒む', () => {
    expect(judgeToolCall('assistant', {}, dir, LIMITS)).toContain('呼べない');
  });
});

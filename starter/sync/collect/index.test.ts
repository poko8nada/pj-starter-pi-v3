/**
 * `starter/sync/collect/index.ts` の設定検証と対象収集を一時ディレクトリで試す。
 *
 * 設定は `starter/config/sync.json` に書き、収集は fake root のファイル・ディレクトリ・リンクで確かめる。
 */

import { chmodSync, mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../../../tooling/test-support/file-tree.fixture.ts';
import { writeSyncConfig } from '../sync.fixture.ts';
import { collect, readSyncConfig, syncConfigPath } from './index.ts';

function errorOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('expected an error');
}

describe('readSyncConfig', () => {
  it('(error) sync.jsonが存在しない → 設定先を示す読み込みエラーになる', () => {
    const root = fakeRoot();
    const message = errorOf(() => readSyncConfig(root));
    expect(message).toContain('no such file');
    expect(message).toContain(syncConfigPath(root));
  });

  it('(error) 設定ファイルを読み取れない → 空の設定で代用せず読み込み失敗を報告する', () => {
    const root = fakeRoot();
    mkdirSync(join(root, 'starter', 'config', 'sync.json'), { recursive: true });
    const message = errorOf(() => readSyncConfig(root));
    expect(message).toContain('cannot be read');
    expect(message).toContain(syncConfigPath(root));
  });

  it('(error) JSONの構文が壊れている → 構文エラーとして拒否する', () => {
    const root = fakeRoot();
    writeFile(root, 'starter/config/sync.json', '{');
    const message = errorOf(() => readSyncConfig(root));
    expect(message).toContain('JSON');
    expect(message).toContain(syncConfigPath(root));
  });

  it('(error) 最上位が配列・null・プリミティブ → オブジェクト以外は拒否する', () => {
    const root = fakeRoot();
    for (const value of [[], null, 'text', 1]) {
      writeFile(root, 'starter/config/sync.json', JSON.stringify(value));
      expect(errorOf(() => readSyncConfig(root))).toContain('must be an object');
    }
  });

  it('(error) starterが欠けている → 同期相手の指定漏れを報告する', () => {
    const root = fakeRoot();
    writeSyncConfig(root, { pull: [], push: [] });
    const message = errorOf(() => readSyncConfig(root));
    expect(message).toContain('missing starter');
    expect(message).toContain(syncConfigPath(root));
  });

  it('(error) starterが文字列以外か空文字・空白のみ → 有効なパスとして受け付けない', () => {
    const root = fakeRoot();
    for (const starter of [42, '', '   ']) {
      writeSyncConfig(root, { starter, pull: [], push: [] });
      expect(errorOf(() => readSyncConfig(root))).toContain('non-empty string');
    }
  });

  it('(error) pullまたはpushが欠けている → 欠落した方向を空配列で補わず拒否する', () => {
    const root = fakeRoot();
    const cases = [
      { config: { starter: '~/s', push: [] }, missing: 'pull' },
      { config: { starter: '~/s', pull: [] }, missing: 'push' },
    ] as const;
    for (const { config, missing } of cases) {
      writeSyncConfig(root, config);
      expect(errorOf(() => readSyncConfig(root))).toContain(`missing ${missing}`);
    }
  });

  it('(error) 方向別の値が配列でないか文字列以外の要素を含む → 不正な方向の設定を拒否する', () => {
    const root = fakeRoot();
    const cases = [
      {
        config: { starter: '~/s', pull: 'x', push: [] },
        direction: 'pull',
        needed: 'array of strings',
      },
      {
        config: { starter: '~/s', pull: [42], push: [] },
        direction: 'pull',
        needed: 'expected a string',
      },
      {
        config: { starter: '~/s', pull: [], push: 'x' },
        direction: 'push',
        needed: 'array of strings',
      },
      {
        config: { starter: '~/s', pull: [], push: [true] },
        direction: 'push',
        needed: 'expected a string',
      },
    ] as const;
    for (const { config, direction, needed } of cases) {
      writeSyncConfig(root, config);
      const message = errorOf(() => readSyncConfig(root));
      expect(message).toContain(direction);
      expect(message).toContain(needed);
      expect(message).toContain(syncConfigPath(root));
    }
  });

  it('(error) 必須項目に加えて旧copyなど未知のキーがある → 未知のキーを示して拒否する', () => {
    const root = fakeRoot();
    writeSyncConfig(root, { starter: '~/s', pull: [], push: [], copy: [], extra: [] });
    const message = errorOf(() => readSyncConfig(root));
    expect(message).toContain('unknown');
    expect(message).toContain('copy');
    expect(message).toContain('extra');
    expect(message).toContain(syncConfigPath(root));
  });

  it('(happy) 対象に途中のC:を含む相対パス → ルート相対として受け付ける', () => {
    const root = fakeRoot();
    writeSyncConfig(root, { starter: '~/s', pull: ['notes/C:/file.txt'], push: [] });
    expect(readSyncConfig(root)).toEqual({
      starter: '~/s',
      pull: ['notes/C:/file.txt'],
      push: [],
    });
  });

  it('(happy) 保護領域の配下をglobで指定する → 自動除外する対象として受け付ける', () => {
    const root = fakeRoot();
    writeSyncConfig(root, { starter: '~/s', pull: ['issue/records/*'], push: [] });
    expect(readSyncConfig(root).pull).toEqual(['issue/records/*']);
  });

  it('(empty) pullとpushが空配列 → 空配列のまま返す', () => {
    const root = fakeRoot();
    writeSyncConfig(root, { starter: '~/starter', pull: [], push: [] });
    expect(readSyncConfig(root)).toEqual({ starter: '~/starter', pull: [], push: [] });
  });

  it('(boundary) 同じ対象を重複して書く → 拒否せず重複を保ったまま返す', () => {
    const root = fakeRoot();
    writeSyncConfig(root, { starter: '~/s', pull: ['tooling', 'tooling'], push: ['tooling'] });
    expect(readSyncConfig(root)).toEqual({
      starter: '~/s',
      pull: ['tooling', 'tooling'],
      push: ['tooling'],
    });
  });

  it('(error) 対象に空文字または空白だけの指定がある → 空の対象を黙って無視せず拒否する', () => {
    const root = fakeRoot();
    for (const target of ['', '   ']) {
      writeSyncConfig(root, { starter: '~/s', pull: [target], push: [] });
      expect(errorOf(() => readSyncConfig(root))).toContain('empty path');
    }
  });

  it('(error) 対象に絶対パス・Windowsの絶対パス・ホーム基準のパスがある → ルート基準でない指定を拒否する', () => {
    const root = fakeRoot();
    for (const target of [
      '/tmp/a',
      'C:\\work\\a',
      'C:/work/a',
      '~/project/a',
      '\\\\server\\share',
    ]) {
      writeSyncConfig(root, { starter: '~/s', pull: [target], push: [] });
      expect(errorOf(() => readSyncConfig(root))).toContain('relative to the project root');
    }
  });

  it('(error) 対象が.または./である → ルート全体の指定を拒否する', () => {
    const root = fakeRoot();
    for (const target of ['.', './']) {
      writeSyncConfig(root, { starter: '~/s', pull: [target], push: [] });
      expect(errorOf(() => readSyncConfig(root))).toContain('project root cannot be synced');
    }
  });

  it('(error) 対象に上位階層を指す要素がある → 解決後にルート内となる指定も拒否する', () => {
    const root = fakeRoot();
    for (const target of ['.pi/../tooling', '../starter']) {
      writeSyncConfig(root, { starter: '~/s', pull: [target], push: [] });
      expect(errorOf(() => readSyncConfig(root))).toContain('parent directory segments');
    }
  });

  it('(error) 先頭のパス要素にワイルドカードがある → ルート直下や全階層から始まるglobを拒否する', () => {
    const root = fakeRoot();
    for (const target of ['*.md', '**/*.ts', '**/*', '.p*/a']) {
      writeSyncConfig(root, { starter: '~/s', pull: [target], push: [] });
      expect(errorOf(() => readSyncConfig(root))).toContain('concrete directory');
    }
  });

  it('(error) 同期禁止のファイルやディレクトリ自体またはその配下を直接指定した → 指定したパスと禁止理由を含むエラーとして拒否する', () => {
    const root = fakeRoot();
    const cases = [
      {
        direction: 'pull',
        target: 'starter/config/sync.json',
        reason: 'starter/config/sync.json is protected',
      },
      {
        direction: 'push',
        target: 'starter/config/sync.json/child',
        reason: 'starter/config/sync.json is protected',
      },
      {
        direction: 'push',
        target: 'starter/product-ready/.starter',
        reason: 'starter/product-ready/.starter is protected',
      },
      {
        direction: 'pull',
        target: 'starter/product-ready/.starter/child',
        reason: 'starter/product-ready/.starter is protected',
      },
      { direction: 'pull', target: 'issue/records', reason: 'issue/records is protected' },
      {
        direction: 'push',
        target: 'issue/records/01/a.md',
        reason: 'issue/records is protected',
      },
      {
        direction: 'pull',
        target: 'tooling/node_modules/pkg/index.js',
        reason: 'node_modules is protected',
      },
      { direction: 'push', target: '.git', reason: '.git is protected' },
      { direction: 'pull', target: 'tooling/.git/config', reason: '.git is protected' },
    ] as const;
    for (const entry of cases) {
      if (entry.direction === 'pull') {
        writeSyncConfig(root, { starter: '~/s', pull: [entry.target], push: [] });
      } else {
        writeSyncConfig(root, { starter: '~/s', pull: [], push: [entry.target] });
      }
      const message = errorOf(() => readSyncConfig(root));
      expect(message).toContain(entry.target);
      expect(message).toContain(entry.reason);
    }
  });
});

describe('collect', () => {
  it('(happy) 空白を含むファイルを./付きで指定した → 名前の空白を保ったルート相対パスが得られる', () => {
    const root = fakeRoot();
    writeFile(root, 'my notes/a b.txt', 'x\n');
    expect(collect(root, ['./my notes/a b.txt'])).toEqual({
      paths: ['my notes/a b.txt'],
      missing: [],
    });
  });

  it('(happy) 指定ディレクトリの配下に複数階層のファイルがある → 末尾のスラッシュの有無を変えても同じファイルが再帰的に集まる', () => {
    const root = fakeRoot();
    writeFile(root, 'tooling/a.ts', 'a\n');
    writeFile(root, 'tooling/sub/b.ts', 'b\n');
    const expected = { paths: ['tooling/a.ts', 'tooling/sub/b.ts'], missing: [] };
    expect(collect(root, ['tooling'])).toEqual(expected);
    expect(collect(root, ['tooling/'])).toEqual(expected);
    expect(collect(root, ['tooling///'])).toEqual(expected);
  });

  it('(happy) 直接指定とディレクトリ配下のglobが重なる → 重複のない辞書順の一覧になる', () => {
    const root = fakeRoot();
    for (const name of ['a.ts', 'b.ts', 'guide.md', 'other.md']) {
      writeFile(root, join('.pi', name), 'x\n');
    }
    expect(collect(root, ['.pi/guide.md', '.pi/a.ts', '.pi/*.ts'])).toEqual({
      paths: ['.pi/a.ts', '.pi/b.ts', '.pi/guide.md'],
      missing: [],
    });
  });

  it('(empty) 指定ディレクトリ配下のglobに一致する項目がない → 一致しなかった指定がmissingに入る', () => {
    const root = fakeRoot();
    writeFile(root, '.pi/a.ts', 'a\n');
    expect(collect(root, ['.pi/*.nomatch'])).toEqual({
      paths: [],
      missing: ['.pi/*.nomatch'],
    });
  });

  it('(boundary) 一致したファイルがすべて保護対象である → 一致なしと区別して対象なしとして正常に扱う', () => {
    const root = fakeRoot();
    writeFile(root, 'wrap/node_modules/pkg/index.js', 'x\n');
    const expected = { paths: [], missing: [] };
    expect(collect(root, ['wrap'])).toEqual(expected);
    expect(collect(root, ['wrap/*'])).toEqual(expected);
  });

  it('(happy) 複数階層にnode_modulesとファイルまたはディレクトリである.gitがある → 依存先とGit管理情報が候補から外れる', () => {
    const root = fakeRoot();
    writeFile(root, 'wrap/keep.ts', 'keep\n');
    writeFile(root, 'wrap/node_modules/pkg/index.js', 'x\n');
    writeFile(root, 'wrap/a/node_modules/pkg/index.js', 'x\n');
    writeFile(root, 'wrap/.git/config', 'x\n');
    writeFile(root, 'wrap/sub/.git', 'x\n');
    writeFile(root, 'wrap/a/b/.git/HEAD', 'x\n');
    expect(collect(root, ['wrap'])).toEqual({ paths: ['wrap/keep.ts'], missing: [] });
  });

  it('(boundary) 設定ファイルがディレクトリ指定またはglobだけに一致する → 一致が1件でも直接指定とは扱わない', () => {
    const root = fakeRoot();
    writeFile(root, '.pi/config/assistant.json', '{}\n');
    const expected = { paths: [], missing: [] };
    expect(collect(root, ['.pi/config'])).toEqual(expected);
    expect(collect(root, ['.pi/config/*'])).toEqual(expected);
  });

  it('(boundary) 同期可能な設定が一括指定と直接指定に重なる → 指定順を入れ替えても直接指定した方向だけで1回コピー対象になる', () => {
    const root = fakeRoot();
    writeFile(root, 'tooling/config/ja-check.json', '{}\n');
    writeFile(root, 'tooling/config/other.json', '{}\n');
    const expected = { paths: ['tooling/config/ja-check.json'], missing: [] };
    expect(collect(root, ['tooling/config', 'tooling/config/ja-check.json'])).toEqual(expected);
    expect(collect(root, ['tooling/config/ja-check.json', 'tooling/config'])).toEqual(expected);
  });

  it('(happy) 指定ディレクトリ配下にシンボリックリンクがある → リンク先を辿らずリンク自体も対象にしない', () => {
    const root = fakeRoot();
    writeFile(root, 'tree/keep.txt', 'keep\n');
    writeFile(root, 'outside/secret.txt', 'secret\n');
    symlinkSync(join(root, 'outside'), join(root, 'tree', 'link-dir'), 'dir');
    symlinkSync(join(root, 'outside', 'secret.txt'), join(root, 'tree', 'link-file'));
    symlinkSync(join(root, 'nowhere'), join(root, 'tree', 'broken'));
    expect(collect(root, ['tree'])).toEqual({ paths: ['tree/keep.txt'], missing: [] });
    expect(collect(root, ['tree/**/*.txt'])).toEqual({ paths: ['tree/keep.txt'], missing: [] });
  });

  it('(error) 対象が空 → collectも設定と同じ規則で拒否する', () => {
    const root = fakeRoot();
    const message = errorOf(() => collect(root, ['']));
    expect(message).toContain('invalid sync target');
    expect(message).not.toContain('undefined');
  });

  it('(empty) 指定したファイルが同期元にない → missingに入る', () => {
    const root = fakeRoot();
    expect(collect(root, ['tooling/missing.txt'])).toEqual({
      paths: [],
      missing: ['tooling/missing.txt'],
    });
  });

  it('(boundary) 親が通常ファイルの配下を指定する → 存在しないものとしてmissingに入る', () => {
    const root = fakeRoot();
    writeFile(root, 'tooling/file', 'file\n');
    expect(collect(root, ['tooling/file/child.txt'])).toEqual({
      paths: [],
      missing: ['tooling/file/child.txt'],
    });
  });

  it('(happy) 未整列の複数指定 → 辞書順の重複のない一覧になる', () => {
    const root = fakeRoot();
    for (const name of ['z.ts', 'a.ts', 'm.ts']) {
      writeFile(root, join('tooling', name), 'x\n');
    }
    expect(collect(root, ['tooling/z.ts', 'tooling/a.ts', 'tooling/m.ts', 'tooling/a.ts'])).toEqual(
      {
        paths: ['tooling/a.ts', 'tooling/m.ts', 'tooling/z.ts'],
        missing: [],
      },
    );
  });

  it('(error) 同期元の非保護ディレクトリやパスを読めない → missingと区別してエラーにする', () => {
    const root = fakeRoot();
    const locked = join(root, 'locked');
    mkdirSync(locked);
    writeFile(root, 'locked/file.txt', 'x\n');
    chmodSync(locked, 0o000);
    try {
      expect(errorOf(() => collect(root, ['locked']))).toContain('cannot read source directory');
      const message = errorOf(() => collect(root, ['locked/file.txt']));
      expect(message).toContain('locked/file.txt');
      expect(message).toMatch(/EACCES|permission denied/u);
    } finally {
      chmodSync(locked, 0o755);
    }
  });

  it('(happy) 保護ディレクトリが読めない → 読み取らず対象から外す', () => {
    const root = fakeRoot();
    writeFile(root, 'wrap/keep.txt', 'keep\n');
    writeFile(root, 'wrap/node_modules/secret.js', 'x\n');
    const protectedDir = join(root, 'wrap/node_modules');
    chmodSync(protectedDir, 0o000);
    try {
      const expected = { paths: ['wrap/keep.txt'], missing: [] };
      expect(collect(root, ['wrap'])).toEqual(expected);
      expect(collect(root, ['wrap/*'])).toEqual(expected);
    } finally {
      chmodSync(protectedDir, 0o755);
    }
  });

  it('(happy) globがディレクトリに一致する → 配下のファイルも集まる', () => {
    const root = fakeRoot();
    writeFile(root, 'tooling/a.ts', 'a\n');
    writeFile(root, 'tooling/sub/b.ts', 'b\n');
    expect(collect(root, ['tooling/*'])).toEqual({
      paths: ['tooling/a.ts', 'tooling/sub/b.ts'],
      missing: [],
    });
  });
});

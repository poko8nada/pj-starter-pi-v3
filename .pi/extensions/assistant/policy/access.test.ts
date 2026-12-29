import { describe, expect, it } from 'vitest';
import { commandAllowed, pathAllowed } from './access.ts';

describe('commandAllowed', () => {
  it.each([
    { name: '許可した接頭辞そのもの', command: 'git grep', prefixes: ['git grep'] },
    { name: '許可した接頭辞に引数を続ける', command: 'git grep -n x', prefixes: ['git grep'] },
    {
      name: '引用符内の区切りを含む許可済み引数',
      command: "git grep 'a|b'",
      prefixes: ['git grep'],
    },
    {
      name: '二重引用符内の区切りを含む許可済み引数',
      command: 'git grep "a;b"',
      prefixes: ['git grep'],
    },
    {
      name: 'リダイレクトを含む許可済みコマンド',
      command: 'git grep x > out.txt',
      prefixes: ['git grep'],
    },
    { name: '2>&1 を区切りにしない', command: 'git grep x 2>&1', prefixes: ['git grep'] },
    {
      name: '改行で続く同じ許可済み接頭辞',
      command: 'git grep x\ngit grep y',
      prefixes: ['git grep'],
    },
    {
      name: '接頭辞の指定が空なら展開のないコマンドを通す',
      command: 'anything --flag',
      prefixes: [],
    },
  ])('$name → 許可する', ({ command, prefixes }) => {
    expect(commandAllowed(command, prefixes)).toBe(true);
  });

  it.each([
    { name: '接頭辞と似た別名', command: 'git grepfoo x', prefixes: ['git grep'] },
    { name: '接頭辞と似たハイフン付きの別名', command: 'git grep-all x', prefixes: ['git grep'] },
    {
      name: '複合コマンドの後半が許可外',
      command: 'git grep x && rm -rf /',
      prefixes: ['git grep'],
    },
    { name: 'パイプの後ろが許可外', command: 'git grep x | sh', prefixes: ['git grep'] },
    { name: 'セミコロンの後ろが許可外', command: 'git grep x; cat y', prefixes: ['git grep'] },
    { name: '改行の後が許可外', command: 'git grep x\nrm y', prefixes: ['git grep'] },
    {
      name: 'リダイレクトの後に別のコマンド',
      command: 'git grep x > out.txt && cat out.txt',
      prefixes: ['git grep'],
    },
    { name: '未解決のコマンド置換', command: 'git grep $(cat .env)', prefixes: ['git grep'] },
    { name: '未解決の変数展開', command: 'git grep ${HOME}', prefixes: ['git grep'] },
    { name: '未解決のバッククォート', command: 'git grep `whoami`', prefixes: ['git grep'] },
    {
      name: '接頭辞が空でも未解決の展開は許可しない',
      command: 'git grep $(cat x)',
      prefixes: [],
    },
    { name: '空のコマンド', command: '', prefixes: ['git grep'] },
  ])('$name → 許可しない', ({ command, prefixes }) => {
    expect(commandAllowed(command, prefixes)).toBe(false);
  });
});

describe('pathAllowed', () => {
  const cwd = '/work/repo';

  it.each([
    { name: '許可ディレクトリ自身', resolved: '/work/repo/allowed', patterns: ['allowed'] },
    { name: '許可ディレクトリの直下', resolved: '/work/repo/allowed/a.md', patterns: ['allowed'] },
    {
      name: '許可ディレクトリの配下の階層',
      resolved: '/work/repo/allowed/sub/a.md',
      patterns: ['allowed'],
    },
    {
      name: '許可した glob に一致する直下のファイル',
      resolved: '/work/repo/notes/a.md',
      patterns: ['notes/*.md'],
    },
    {
      name: 'glob の ** は階層を越える',
      resolved: '/work/repo/notes/sub/a.md',
      patterns: ['notes/**/*.md'],
    },
    { name: '許可の一覧が空なら制限しない', resolved: '/work/repo/outside/a.txt', patterns: [] },
  ])('$name → 許可する', ({ resolved, patterns }) => {
    expect(pathAllowed(resolved, cwd, patterns)).toBe(true);
  });

  it.each([
    {
      name: '似た名前の隣接ディレクトリ',
      resolved: '/work/repo/allowed-other/a.md',
      patterns: ['allowed'],
    },
    {
      name: '許可パスと似た別の名前',
      resolved: '/work/repo/allowed/a.md',
      patterns: ['allowed/a'],
    },
    { name: '作業ディレクトリの外側', resolved: '/other/a.md', patterns: ['allowed'] },
    {
      name: '親をたどる作業ディレクトリの外側',
      resolved: '/work/other/a.md',
      patterns: ['allowed'],
    },
    {
      name: 'glob の * が階層を越える',
      resolved: '/work/repo/notes/sub/a.md',
      patterns: ['notes/*.md'],
    },
    { name: 'glob と拡張子が違う', resolved: '/work/repo/notes/a.txt', patterns: ['notes/*.md'] },
    { name: '許可ディレクトリの外', resolved: '/work/repo/tools/a.md', patterns: ['allowed'] },
  ])('$name → 許可しない', ({ resolved, patterns }) => {
    expect(pathAllowed(resolved, cwd, patterns)).toBe(false);
  });
});

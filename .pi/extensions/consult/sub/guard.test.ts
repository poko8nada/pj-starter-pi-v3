import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { tempDir } from '../../../../test/temp-dir.ts';
import { commandAllowed, judgeToolCall, parseLimits, pathAllowed, type Limits } from './guard.ts';

/**
 * 秘密の判定に使うファイルツリーを作る。`judgeToolCall` は解決後の絶対パスを見るので、実体が要る。
 * 保存場所は `test/temp-dir.ts` の helper。テストごとに作り直し、後始末は helper がする。
 */
function aSecretTree(): string {
  const dir = tempDir();
  mkdirSync(join(dir, 'sub/dir'), { recursive: true });
  mkdirSync(join(dir, 'node_modules/react'), { recursive: true });
  writeFileSync(join(dir, '.env'), 'SECRET=1\n');
  writeFileSync(join(dir, 'sub/dir/.envrc'), 'x\n');
  writeFileSync(join(dir, 'README.md'), 'x\n');
  writeFileSync(join(dir, '.env.bak'), 'x\n');
  writeFileSync(join(dir, '.ENV'), 'x\n');
  writeFileSync(join(dir, 'foo.env'), 'x\n');
  mkdirSync(join(dir, 'issue/10wip'), { recursive: true });
  writeFileSync(join(dir, 'issue/10wip/261201_01.md'), 'x\n');
  symlinkSync(join(dir, '.env'), join(dir, 'link-to-env'));
  return dir;
}

let dir = '';

beforeEach(() => {
  dir = aSecretTree();
});

describe('秘密のパス', () => {
  it.each([
    { label: '.env を読む', tool: 'read', path: '.env' },
    { label: '入れ子の .envrc を読む', tool: 'read', path: 'sub/dir/.envrc' },
    { label: '鍵を探す', tool: 'grep', path: 'keys/server.pem' },
    { label: 'symlink から .env を読む', tool: 'read', path: 'link-to-env' },
    { label: 'bash で .env を打つ', tool: 'bash', path: '.env' },
  ])('(error) $label → 秘密として拒む', ({ tool, path }) => {
    const target = join(dir, path);
    const input = tool === 'bash' ? { command: `cat ${target}` } : { path: target };
    expect(judgeToolCall(tool, input, dir)).toMatchObject({
      block: true,
      reason: expect.stringContaining('読めない'),
    });
  });

  it.each([
    { label: '大文字の .ENV', path: '.ENV' },
    { label: '末尾違いの foo.env', path: 'foo.env' },
    { label: '控えの .env.bak', path: '.env.bak' },
    { label: 'node_modules の中', path: 'node_modules/react/index.js' },
  ])('(happy) $label → 通す', ({ path }) => {
    expect(judgeToolCall('read', { path: join(dir, path) }, dir)).toEqual({});
  });

  it('(happy) README.md を読む → 通す', () => {
    expect(judgeToolCall('read', { path: join(dir, 'README.md') }, dir)).toEqual({});
  });

  it('(happy) bash の command 名（ls） → 止めない', () => {
    expect(judgeToolCall('bash', { command: 'ls -la' }, dir)).toEqual({});
  });

  it('(happy) bash の存在しないパス → 止めない', () => {
    expect(judgeToolCall('bash', { command: 'cat /nonexistent/x.txt' }, dir)).toEqual({});
  });
});

const EXPANSIONS: ReadonlyArray<{
  readonly label: string;
  readonly command: (base: string) => string;
}> = [
  { label: '引用符で割った .env', command: (base) => `cat ${join(base, '.e""nv')}` },
  { label: 'symlink', command: (base) => `cat ${join(base, 'link-to-env')}` },
  { label: '変数', command: () => 'cat $HOME/.env' },
  { label: '未定義の変数', command: () => 'cat $UNSET/.env' },
  { label: '組み立てた変数', command: () => 'cat .e${X}nv' },
  { label: 'backtick', command: () => 'cat `echo .env`' },
  { label: 'command substitution', command: () => 'cat $(echo .env)' },
  { label: '既定値つきの変数', command: () => 'cat ${X:-.env}' },
  { label: 'ANSI-C quoting', command: () => "cat $'\\x2eenv'" },
  { label: '終了符号', command: () => 'echo $?' },
];

describe('bash の展開', () => {
  it.each(EXPANSIONS)('(error) $label の展開 → 拒む', ({ command }) => {
    expect(judgeToolCall('bash', { command: command(dir) }, dir).block).toBe(true);
  });

  it('(happy) echo $PATH → 展開後も秘密でない', () => {
    expect(judgeToolCall('bash', { command: 'echo $PATH' }, dir)).toEqual({});
  });

  it.each([
    { label: '空のパス', input: { path: '' } },
    { label: '引数が空', input: {} },
  ])('(empty) $label → 通す', ({ input }) => {
    expect(judgeToolCall('read', input, dir)).toEqual({});
  });
});

describe('パスを取らない道具', () => {
  it('(happy) web_search → 通す', () => {
    expect(judgeToolCall('web_search', { query: 'hello' }, dir)).toEqual({});
  });
});

describe('許可の読み取り', () => {
  it('(empty) 何も渡されていない → 制限なし', () => {
    expect(parseLimits(undefined)).toEqual({ state: 'open' });
  });

  it('(happy) メインエージェントの JSON → その値', () => {
    expect(parseLimits('{"paths":["issue/*/*.md"],"bash":["git"]}')).toEqual({
      state: 'set',
      paths: ['issue/*/*.md'],
      bash: ['git'],
    });
  });

  it.each([
    { label: 'JSON でない', text: '{' },
    { label: 'paths が配列でない', text: '{"paths":"x","bash":[]}' },
    { label: 'paths の中が文字列でない', text: '{"paths":[1],"bash":[]}' },
    { label: 'bash がない', text: '{"paths":[]}' },
  ])('(error) $label → broken', ({ text }) => {
    expect(parseLimits(text)).toEqual({ state: 'broken' });
  });
});

describe('書ける所', () => {
  it.each([
    { label: '同じパス', target: 'src/a.ts', patterns: ['src/a.ts'] },
    { label: '親ディレクトリ', target: 'src/b.ts', patterns: ['src'] },
    { label: 'issue の glob', target: 'issue/10wip/261201_01.md', patterns: ['issue/*/*.md'] },
    {
      label: 'md の glob',
      target: 'issue/30done/261130_01.md',
      patterns: ['**/*.md', '**/.*/**/*.md'],
    },
    {
      label: '.pi の md',
      target: '.pi/skills/issue/SKILL.md',
      patterns: ['**/*.md', '**/.*/**/*.md'],
    },
  ])('(happy) $label → 通す', ({ target, patterns }) => {
    expect(pathAllowed(target, '/w', patterns)).toBe(true);
  });

  it('(empty) 許可の一覧が空 → どこへでも書ける', () => {
    expect(pathAllowed('src/a.ts', '/w', [])).toBe(true);
  });

  it.each([
    { label: '親へ出るパス', target: '../other/x.md', patterns: ['x.md'] },
    { label: '絶対パスで外に出る', target: '/etc/hosts', patterns: ['etc'] },
  ])('(boundary) $label → 通さない', ({ target, patterns }) => {
    expect(pathAllowed(target, '/w', patterns)).toBe(false);
  });
});

describe('打てるコマンド', () => {
  it('(empty) 許可の一覧が空 → 何でも打てる', () => {
    expect(commandAllowed('rm -rf /', [])).toBe(true);
  });

  it.each([
    { label: '同じ語', command: 'git', prefixes: ['git'] },
    { label: '語の後ろに引数', command: 'git status', prefixes: ['git'] },
    { label: '長い接頭辞', command: 'pnpm run test:run', prefixes: ['pnpm run test:run'] },
  ])('(boundary) $label → 通す', ({ command, prefixes }) => {
    expect(commandAllowed(command, prefixes)).toBe(true);
  });

  it.each([
    { label: '語の一部', command: 'gitfoo', prefixes: ['git'] },
    { label: '接頭辞に合わない', command: 'pnpm install', prefixes: ['pnpm run test:run'] },
  ])('(boundary) $label → 通さない', ({ command, prefixes }) => {
    expect(commandAllowed(command, prefixes)).toBe(false);
  });
});

describe('役割の許可を道具に当てる', () => {
  const limits: Limits = { state: 'set', paths: ['issue/*/*.md'], bash: ['git'] };

  it.each([{ tool: 'edit' }, { tool: 'quick_edit' }, { tool: 'write' }])(
    '(happy) 許可されたパスの $tool → 通す',
    ({ tool }) => {
      expect(judgeToolCall(tool, { path: 'issue/10wip/261201_01.md' }, dir, limits)).toEqual({});
    },
  );

  it.each([{ tool: 'read' }, { tool: 'grep' }])('(happy) 読む $tool → 縛らない', ({ tool }) => {
    expect(judgeToolCall(tool, { path: 'src/a.ts' }, dir, limits)).toEqual({});
  });

  it('(happy) 許可された接頭辞の bash → 通す', () => {
    expect(judgeToolCall('bash', { command: 'git status' }, dir, limits)).toEqual({});
  });

  it('(boundary) 許可されていない bash → 止める', () => {
    expect(judgeToolCall('bash', { command: 'rm -rf src' }, dir, limits).block).toBe(true);
  });

  it.each([
    { tool: 'edit', input: { path: 'issue/10wip/261201_01.md' } },
    { tool: 'bash', input: { command: 'git status' } },
  ])('(error) 許可が壊れている $tool → 止める', ({ tool, input }) => {
    const broken: Limits = { state: 'broken' };
    expect(judgeToolCall(tool, input, dir, broken).block).toBe(true);
  });

  it('(error) 許可が壊れていても → 読むのは通す', () => {
    const broken: Limits = { state: 'broken' };
    expect(judgeToolCall('read', { path: 'src/a.ts' }, dir, broken)).toEqual({});
  });

  const proofreader: Limits = { state: 'set', paths: ['**/*.md', '**/.*/**/*.md'], bash: [] };

  it.each([{ tool: 'write' }, { tool: 'edit' }, { tool: 'quick_edit' }, { tool: 'target_edit' }])(
    '(error) 許可されていないパスの $tool → 止める',
    ({ tool }) => {
      expect(judgeToolCall(tool, { path: 'src/a.ts' }, '/w', proofreader).block).toBe(true);
    },
  );

  it.each([
    { tool: 'edit', input: { path: 'x.txt' } },
    { tool: 'bash', input: { command: 'echo hi' } },
  ])('(happy) 許可の設定がない OPEN の $tool → 通す', ({ tool, input }) => {
    expect(judgeToolCall(tool, input, dir)).toEqual({});
  });
});

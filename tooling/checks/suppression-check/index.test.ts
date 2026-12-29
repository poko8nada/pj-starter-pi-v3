import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile, writeJson } from '../../test-support/file-tree.fixture.ts';
import { aDirective, aReason, anAllow } from '../test-support/checks.fixture.ts';
import { runCheckCli } from '../test-support/cli.fixture.ts';
import { findSuppressions, judge, type Suppression } from './index.ts';

function writeAllow(
  root: string,
  allow: readonly { readonly path: string; readonly rules: readonly string[] }[],
): void {
  writeJson(root, join('tooling', 'config', 'suppression-check.json'), { allow });
}

function firstSuppression(file: string, text: string): Suppression {
  const [record] = findSuppressions(file, text);
  if (record === undefined) {
    throw new Error('suppression was not found');
  }
  return record;
}

describe('suppression-check CLI', () => {
  it('許可済みと未許可・理由なしの抑制が混在 → 許可分だけ通し、残りの位置と理由を報告して失敗する', () => {
    const root = fakeRoot();
    writeAllow(root, [anAllow('allowed.ts'), anAllow('no-reason.ts')]);
    writeFile(
      root,
      'allowed.ts',
      `${aReason()}\n// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );
    writeFile(root, 'not-listed.ts', `// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`);
    writeFile(
      root,
      'no-reason.ts',
      `const x = 1;\n// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );
    writeFile(root, 'disabled.ts', '// Reason: owner approved\n// eslint-enable max-params\n');
    writeFile(root, 'string.ts', 'const text = "// eslint-disable-next-line max-params";\n');

    const result = runCheckCli('suppression-check', root, [
      'allowed.ts',
      'not-listed.ts',
      'no-reason.ts',
      'disabled.ts',
      'string.ts',
    ]);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      'not-listed.ts:1: eslint-disable-next-line [eslint] max-params not allowed',
    );
    expect(result.stdout).toContain(
      'no-reason.ts:2: eslint-disable-next-line [eslint] max-params no Reason line: add // Reason: above',
    );
    expect(result.stdout).not.toContain('allowed.ts:2:');
    expect(result.stdout).not.toContain('disabled.ts:');
    expect(result.stdout).not.toContain('string.ts:');
    expect(result.stdout).toContain('suppression-check: 5 files, 2 violations, 1 allowed.');
  });

  it('--report を付ける → 許可済みの抑制も表示する', () => {
    const root = fakeRoot();
    writeAllow(root, [anAllow('allowed.ts')]);
    writeFile(
      root,
      'allowed.ts',
      `${aReason()}\n// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );
    writeFile(root, 'bad.ts', `// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`);

    const result = runCheckCli('suppression-check', root, ['--report', 'allowed.ts', 'bad.ts']);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      'allowed.ts:2: eslint-disable-next-line [eslint] max-params allowed',
    );
    expect(result.stdout).toContain(
      'bad.ts:1: eslint-disable-next-line [eslint] max-params not allowed',
    );
    expect(result.stdout).toContain('suppression-check: 2 files, 1 violations, 1 allowed.');
  });

  it('全体指定と空の --files → .pi とサブディレクトリを集め、生成物・対象外・外部リンクをたどらない', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    const directive = `// ${aDirective({ tool: 'oxlint', scope: 'next-line' })}\n`;
    writeFile(root, join('.pi', 'x.ts'), directive);
    writeFile(root, join('src', 'sub', 'y.ts'), directive);
    writeFile(root, join('dist', 'a.ts'), directive);
    writeFile(root, join('node_modules', 'a.ts'), directive);
    writeFile(root, join('.next', 'a.ts'), directive);
    writeFile(root, join('.git', 'a.ts'), directive);
    writeFile(root, join('docs', 'readme.md'), directive);
    const external = fakeRoot();
    writeFile(external, 'ext.ts', directive);
    symlinkSync(external, join(root, 'linked'), 'dir');

    const all = runCheckCli('suppression-check', root, []);

    expect(all.status).toBe(1);
    expect(all.stdout).toContain('.pi/x.ts:1:');
    expect(all.stdout).toContain('src/sub/y.ts:1:');
    expect(all.stdout).not.toContain('dist/a.ts');
    expect(all.stdout).not.toContain('node_modules/a.ts');
    expect(all.stdout).not.toContain('.next/a.ts');
    expect(all.stdout).not.toContain('.git/a.ts');
    expect(all.stdout).not.toContain('docs/readme.md');
    expect(all.stdout).not.toContain('linked/ext.ts');
    expect(all.stdout).toContain('suppression-check: 2 files, 2 violations, 0 allowed.');

    const empty = runCheckCli('suppression-check', root, ['--files']);

    expect(empty.status).toBe(0);
    expect(empty.stdout).toContain('suppression-check: 0 files, 0 violations, 0 allowed.');
    expect(empty.stdout).not.toContain('.pi/x.ts');
  });

  it('許可設定がない → 理由があっても抑制を許可せず失敗する', () => {
    const root = fakeRoot();
    writeFile(
      root,
      'a.ts',
      `${aReason()}\n// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );

    const result = runCheckCli('suppression-check', root, ['a.ts']);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('not allowed');
    expect(result.stdout).toContain('suppression-check: 1 files, 1 violations, 0 allowed.');
  });

  it.each([
    { name: '不正な JSON', body: '{not json', reason: 'is not valid JSON' },
    {
      name: 'allow 以外の鍵がある',
      body: JSON.stringify({ allow: [], extra: 1 }),
      reason: 'must have only allow',
    },
    {
      name: 'rules が空',
      body: JSON.stringify({ allow: [{ path: 'a.ts', rules: [] }] }),
      reason: 'rules must be a non-empty array of strings',
    },
  ])('許可設定が$name → 理由を示して失敗する', ({ body, reason }) => {
    const root = fakeRoot();
    writeFile(root, join('tooling', 'config', 'suppression-check.json'), body);
    writeFile(root, 'a.ts', 'ok\n');

    const result = runCheckCli('suppression-check', root, ['a.ts']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('suppression-check:');
    expect(result.stderr).toContain(reason);
  });
});

describe('findSuppressions', () => {
  it('引用符で囲まれた抑制指令 → 検出せず、次の行のコメント指令だけを開始行付きで検出する', () => {
    const text =
      [
        "const single = '// eslint-disable-next-line max-params';",
        'const double = "// eslint-disable-next-line max-params";',
        'const template = `// eslint-disable-next-line max-params`;',
        '// eslint-disable-next-line max-params',
      ].join('\n') + '\n';

    const found = findSuppressions('a.ts', text);

    expect(found).toHaveLength(1);
    expect(found[0]?.line).toBe(4);
    expect(found[0]?.directive).toBe('eslint-disable-next-line');
  });

  it('エスケープ・閉じない引用符・ブロックコメントの切り替わり → コメント内の指令だけを開始行付きで検出する', () => {
    const text =
      [
        'const escaped = "a\\" // eslint-disable-next-line max-params";',
        "const open = 'oops",
        '/* eslint-disable max-params */',
        '// please use eslint-disable-next-line max-params here',
        '// oxlint-enable max-params',
        '// eslint-disable-next-line max-params',
      ].join('\n') + '\n';

    const found = findSuppressions('a.ts', text);

    expect(found.map((record) => [record.line, record.directive])).toEqual([
      [3, 'eslint-disable'],
      [6, 'eslint-disable-next-line'],
    ]);
  });
});

describe('judge', () => {
  it.each([
    {
      name: 'ドットディレクトリに **/ が当たらない',
      file: '.pi/x.ts',
      rules: ['max-params', 'no-await-in-loop'],
      allow: [anAllow('**/*.{ts,tsx}', ['max-params', 'no-await-in-loop'])],
      expected: 'not-listed',
    },
    {
      name: 'ドットディレクトリを明示して複数ルールを満たす',
      file: '.pi/x.ts',
      rules: ['max-params', 'no-await-in-loop'],
      allow: [anAllow('.pi/**', ['max-params', 'no-await-in-loop'])],
      expected: 'allowed',
    },
    {
      name: '複数ルールの 1 つが欠ける',
      file: 'unit.ts',
      rules: ['max-params', 'no-await-in-loop'],
      allow: [anAllow('unit.ts', ['max-params'])],
      expected: 'not-listed',
    },
  ])('$name → $expected', ({ file, rules, allow, expected }) => {
    const record = firstSuppression(
      file,
      `// ${aDirective({ tool: 'eslint', scope: 'next-line', rules })}\n`,
    );

    expect(judge({ ...record, before: aReason() }, allow).kind).toBe(expected);
  });

  it.each([
    {
      name: 'ルール名なしの指令を指令名で許可',
      allow: [anAllow('unit.ts', ['eslint-disable'])],
      expected: 'allowed',
    },
    {
      name: 'ルール名なしの指令に別の指令名だけ許可',
      allow: [anAllow('unit.ts', ['eslint-disable-next-line'])],
      expected: 'not-listed',
    },
  ])('$name → $expected', ({ allow, expected }) => {
    const record = firstSuppression(
      'unit.ts',
      `// ${aDirective({ tool: 'eslint', scope: 'block', rules: [] })}\n`,
    );

    expect(judge({ ...record, before: aReason() }, allow).kind).toBe(expected);
  });

  it.each([
    { name: '先頭の空白と日本語理由', before: '  // Reason: 承認', expected: 'allowed' },
    { name: '行の途中の理由', before: 'const x = 1; // Reason: 承認', expected: 'no-reason' },
    { name: '空白だけの理由', before: '// Reason:    ', expected: 'no-reason' },
  ])('$name → $expected', ({ before, expected }) => {
    const record = firstSuppression(
      'unit.ts',
      `// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );

    expect(judge({ ...record, before }, [anAllow('unit.ts')]).kind).toBe(expected);
  });
});

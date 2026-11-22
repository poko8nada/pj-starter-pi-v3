import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { setupCycle } from './integration.fixture.ts';
import { tempDir } from '../../../test/temp-dir.ts';

describe('CLI', () => {
  const script = fileURLToPath(new URL('./scripts/index.mjs', import.meta.url));

  it('(happy) affected2件と01,02指定 → ファイルとFilesツリー', () => {
    const { root, cycleDir } = setupCycle();
    const done = spawnSync(
      process.execPath,
      [
        script,
        '--root',
        root,
        'xxx-update',
        '--order',
        '1',
        '--place',
        'worktree',
        '--entries',
        '01,02',
      ],
      { encoding: 'utf8' },
    );
    expect(done.status).toBe(0);
    const markdown = readFileSync(join(cycleDir, 'plan', '01-xxx-update.md'), 'utf8');
    expect(markdown).toContain('```text\nsrc/\n  b/\n    c.ts\n  a.ts\nREADME.md\n```');
  });

  it('(error) 開いたサイクルがない → 止まる', () => {
    const root = tempDir();
    const done = spawnSync(
      process.execPath,
      [script, '--root', root, 'xxx', '--order', '1', '--place', 'worktree', '--entries', '01'],
      { encoding: 'utf8' },
    );
    expect(done.status).not.toBe(0);
    expect(`${done.stderr}${done.stdout}`).toMatch(/no open cycle/);
  });

  it('(error) ADR にないエントリ → 止まる', () => {
    const { root } = setupCycle();
    const done = spawnSync(
      process.execPath,
      [script, '--root', root, 'xxx', '--order', '1', '--place', 'worktree', '--entries', '01,03'],
      { encoding: 'utf8' },
    );
    expect(done.status).not.toBe(0);
    expect(`${done.stderr}${done.stdout}`).toMatch(/entry not found: 03/);
  });

  it('(error) plan が既にある → 止まる', () => {
    const { root } = setupCycle();
    const args = [
      script,
      '--root',
      root,
      'xxx',
      '--order',
      '1',
      '--place',
      'worktree',
      '--entries',
      '01',
    ];
    expect(spawnSync(process.execPath, args, { encoding: 'utf8' }).status).toBe(0);
    const done = spawnSync(process.execPath, args, { encoding: 'utf8' });
    expect(done.status).not.toBe(0);
    expect(`${done.stderr}${done.stdout}`).toMatch(/exists:/);
  });
});

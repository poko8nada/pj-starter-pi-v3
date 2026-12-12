import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../../../test/scripts.fixture.ts';
import { createFakeGit } from '../../../test/fake-git.fixture.ts';
import { run } from './index.ts';
import { anIssueBody } from './issue.fixture.ts';

describe('mutation-check for an issue', () => {
  it('(happy) 記録どおりのコミットだけが残る → 最初の Todo コミットの親で汎用チェックを呼ぶ', async () => {
    const id = '261130_AAA_01';
    const first = 'aaaaaaa';
    const second = 'bbbbbbb';
    const parent = 'ppppppp';
    const root = fakeRoot();
    writeFile(root, `issue/10wip/${id}.md`, anIssueBody([first, second]));
    const fake = createFakeGit((_cwd, args) => {
      const command = args.join(' ');
      if (command.startsWith('rev-parse')) {
        return { status: 0, stdout: `${parent}\n`, stderr: '' };
      }
      if (command.startsWith('log')) {
        return { status: 0, stdout: `${second}\n${first}\n`, stderr: '' };
      }
      if (command.startsWith('status')) {
        return { status: 0, stdout: ` M issue/10wip/${id}.md\n`, stderr: '' };
      }
      if (command.startsWith('diff')) {
        return { status: 0, stdout: 'lib/a.ts\n', stderr: '' };
      }
      return { status: 1, stdout: '', stderr: `unexpected: ${command}` };
    });
    const calls: (readonly string[])[] = [];
    const outcome = await run([id], {
      root,
      git: fake.git,
      check: async (args) => {
        calls.push(args);
        return { kind: 'none', exitCode: 0, lines: [] };
      },
    });
    expect(outcome.exitCode).toBe(0);
    expect(calls).toEqual([['--since', parent]]);
  });
});

import { describe, expect, it } from 'vitest';
import { createFakeGit } from '../../../../test/fake-git.fixture.ts';
import { mutationGit } from '../git.fixture.ts';
import { anIssueBody } from '../issue.fixture.ts';
import { scopeOf } from './index.ts';

describe('scopeOf', () => {
  it.each(['rev-parse', 'log', 'status', 'diff'])(
    '(error) git %s に失敗 → 理由を示して検査を止める',
    (command) => {
      const io = mutationGit();
      const fake = createFakeGit((cwd, args) =>
        args[0] === command
          ? { status: 1, stdout: '', stderr: 'fatal: repository error' }
          : io.git(cwd, args),
      );
      expect(
        scopeOf(
          { root: '.', git: fake.git, mode: 'starter' },
          anIssueBody(['aaaaaaa', 'bbbbbbb']),
          { since: null, commits: [] },
          false,
        ),
      ).toMatchObject({
        kind: 'notRun',
        reason: expect.stringContaining('fatal: repository error'),
      });
    },
  );
});

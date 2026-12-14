import { createFakeGit, type FakeGit } from '../../../test/fake-git.fixture.ts';

export const PARENT = '1111111';
export interface GitState {
  readonly extraCommit?: string;
  readonly files?: readonly string[];
  readonly status?: string;
}

/** 実際の Git は起動せず、想定外の命令は例外にする。 */
export function mutationGit({
  extraCommit = '',
  files = ['lib/a.ts', 'lib/b.ts'],
  status = '',
}: GitState = {}): FakeGit {
  return createFakeGit((_cwd, args) => {
    const command = args.join(' ');
    const patch = `diff --no-color --no-ext-diff --no-textconv --no-renames -U0 ${PARENT}..HEAD -- :(literal)`;
    const outputs = new Map([
      [patch + 'lib/a.ts', '@@ -4 +5 @@\n-false\n+true\n'],
      [patch + 'lib/b.ts', '@@ -4 +4 @@\n-false\n+true\n'],
      ['rev-parse --verify aaaaaaa^', PARENT + '\n'],
      [`log --format=%H ${PARENT}..HEAD`, [extraCommit, 'bbbbbbb', 'aaaaaaa'].join('\n')],
      ['status --porcelain -z --no-renames --untracked-files=all', status],
      [
        `diff --name-only -z --no-renames ${PARENT}..HEAD`,
        files.map((file) => file + '\0').join(''),
      ],
    ]);
    if (command.startsWith(patch) && !outputs.has(command)) {
      return { status: 0, stdout: '@@ -1 +1 @@\n-old\n+new\n', stderr: '' };
    }
    const output = outputs.get(command);
    if (output === undefined) throw new Error(`unexpected: ${command}`);
    return { status: 0, stdout: output, stderr: '' };
  });
}

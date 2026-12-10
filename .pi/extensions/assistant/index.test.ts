import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { git as runGit } from '../../../lib/git-env.mjs';
import { createFakeSpawn, type FakeChild } from '../../../test/child-process.fixture.ts';
import { createFakeGit } from '../../../test/fake-git.fixture.ts';
import { tempDir } from '../../../test/temp-dir.ts';
import { createAssistant } from './index.ts';
import { aRole } from './assistant.fixture.ts';
import { placeFor, projectKey, worktreePath } from './run/place.ts';
import type { Spawn } from './run/proc.ts';
import type { InstallRunner } from './run/preparation.ts';
import type { Git } from './run/worktree.ts';
import type { Role } from './policy/types.ts';
import type { AssistantDetails, AssistantTool } from './tool/assistant.ts';

/** 1 回分の道具の戻り値から本文を取る。取れなければ空 */
function textOf(result: { readonly content: readonly { readonly type: string }[] }): string {
  for (const part of result.content) {
    if (part.type === 'text') {
      return 'text' in part && typeof part.text === 'string' ? part.text : '';
    }
  }
  return '';
}

/** 子の 1 体目。いなければ例外 */
function first(children: readonly FakeChild[]): FakeChild {
  const found = children[0];
  if (found === undefined) {
    throw new Error('no child was started');
  }
  return found;
}

/** 子に 1 イベントを流す */
function send(child: FakeChild, event: unknown): void {
  child.stdout.emit('data', Buffer.from(`${JSON.stringify(event)}\n`));
}

/** 子を終わらせる */
function close(child: FakeChild, code: number | null): void {
  child.emit('close', code);
}

/** assistant のメッセージが終わったイベント */
function messageEnd(text: string, stopReason = 'end'): unknown {
  return {
    type: 'message_end',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text }],
      usage: { output: 1 },
      stopReason,
    },
  };
}

/** 本物の git。`GIT_*` を落とした環境で走らせる */
const realGit: Git = (cwd, args) => runGit(cwd, args, process.env);

/** 中断されるまで終わらないインストール。準備中の中断を見る */
const pendingInstall: InstallRunner = (_cwd, signal) =>
  new Promise((resolve) => {
    if (signal?.aborted === true) {
      resolve({ kind: 'aborted' });
      return;
    }
    signal?.addEventListener('abort', () => {
      resolve({ kind: 'aborted' });
    });
  });

/** 実行に渡す一式 */
interface Rig {
  readonly run: AssistantTool;
  readonly children: FakeChild[];
  readonly calls: string[][];
  readonly repo: string;
  readonly place: ReturnType<typeof placeFor>;
}

/** 偽の起動・git・インストールで、ツールを 1 つ組み立てる */
function aRig(
  options: {
    readonly roles?: readonly Role[];
    readonly install?: InstallRunner;
    readonly git?: Git;
    readonly repo?: string;
  } = {},
): Rig {
  const root = tempDir();
  const repo = options.repo ?? tempDir();
  const fake = createFakeSpawn();
  const calls: string[][] = [];
  const spawn: Spawn = (command, args, spawnOptions) => {
    calls.push([...args]);
    return fake.spawn(command, args, spawnOptions);
  };
  const git =
    options.git ??
    createFakeGit((_cwd, args) =>
      args[0] === 'rev-parse'
        ? { status: 0, stdout: `${repo}\n`, stderr: '' }
        : { status: 0, stdout: '', stderr: '' },
    ).git;
  const run = createAssistant({
    roles: () => options.roles ?? [aRole({ name: 'review', worktree: false })],
    session: () => 'session-1',
    root: () => root,
    env: {},
    ports: {
      spawn,
      killGroup: () => {
        // 記録は要らない。止めたことは子の killed で見る
      },
      git,
      install: options.install ?? (() => Promise.resolve({ kind: 'ok' })),
    },
  });
  return {
    run,
    children: fake.children,
    calls,
    repo,
    place: placeFor(root, projectKey(repo), 'session-1'),
  };
}

describe('子の起動引数', () => {
  it('(error) 子は assistant を読み込まず、ガードだけを自分で読む', async () => {
    const rig = aRig();
    const done = rig.run(
      'call-1',
      { tasks: [{ role: 'review', task: 'x' }] },
      undefined,
      undefined,
      { cwd: rig.repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    const args = rig.calls[0] ?? [];
    expect(args).toContain('--no-extensions');
    expect(args).toContain('--no-skills');
    expect(args).toContain('--no-mcp');
    for (const flag of ['--session', '--tools', '--extension']) {
      expect(args).toContain(flag);
    }
    expect(args.some((arg) => arg.endsWith('policy/guard.ts'))).toBe(true);
    expect(args.some((arg) => arg.endsWith('assistant/index.ts'))).toBe(false);
    close(first(rig.children), 0);
    await done;
  });
});

describe('専用ワークツリー', () => {
  it('(happy) 親の HEAD から作られ、未コミット変更を含まない', async () => {
    // macOS の /var は /private/var への symlink。git が返す頂点に揃える
    const repo = realpathSync(tempDir());
    const gitIn = (...args: readonly string[]): void => {
      execFileSync('git', [...args], { cwd: repo, encoding: 'utf8' });
    };
    gitIn('init', '-q');
    gitIn('config', 'user.email', 'test@example.com');
    gitIn('config', 'user.name', 'test');
    writeFileSync(join(repo, 'note.txt'), 'HEAD\n');
    gitIn('add', '.');
    gitIn('commit', '-q', '-m', 'head');
    writeFileSync(join(repo, 'note.txt'), 'DIRTY\n');
    const rig = aRig({ repo, roles: [aRole({ name: 'trial' })], git: realGit });
    const done = rig.run(
      'call-1',
      { tasks: [{ role: 'trial', task: 'x' }] },
      undefined,
      undefined,
      { cwd: repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    close(first(rig.children), 0);
    await done;
    const worktree = worktreePath(rig.place, 'trial-01');
    expect(readFileSync(join(worktree, 'note.txt'), 'utf8')).toBe('HEAD\n');
  });
});

describe('進捗の更新', () => {
  it('(happy) 2 件目が終わる前に、1 件目の進捗が届く', async () => {
    const rig = aRig();
    const updates: AssistantDetails[] = [];
    const done = rig.run(
      'call-1',
      {
        tasks: [
          { role: 'review', task: 'a' },
          { role: 'review', task: 'b' },
        ],
      },
      undefined,
      (update) => {
        updates.push(update.details);
      },
      { cwd: rig.repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(2);
    });
    send(first(rig.children), {
      type: 'tool_execution_start',
      toolName: 'read',
      args: { path: 'src/auth.ts' },
    });
    await vi.waitFor(() => {
      expect(updates.at(-1)?.tasks[0]?.activity).toBe('read src/auth.ts');
    });
    // 2 件目はまだ閉じていない。1 件目の進捗が先に届いたことが、これで分かる
    expect(rig.children.length).toBe(2);
    close(first(rig.children), 0);
    close(rig.children[1] ?? first(rig.children), 0);
    await done;
  });
});

describe('結果の返却', () => {
  it('(happy) 2 件目が先に成功し、1 件目が後で失敗しても、入力順で両方返る', async () => {
    const rig = aRig();
    const done = rig.run(
      'call-1',
      {
        tasks: [
          { role: 'review', task: 'first' },
          { role: 'review', task: 'second' },
        ],
      },
      undefined,
      undefined,
      { cwd: rig.repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(2);
    });
    const [one, two] = rig.children;
    if (one === undefined || two === undefined) {
      throw new Error('two children were not started');
    }
    send(two, messageEnd('the second answer'));
    close(two, 0);
    send(one, messageEnd('the first answer', 'error'));
    close(one, 1);
    const text = textOf(await done);
    expect(text.indexOf('[review-01]')).toBeLessThan(text.indexOf('[review-02]'));
    expect(text).toContain('the first answer');
    expect(text).toContain('the second answer');
  });
});

describe('中断', () => {
  it('(error) 実行中の子と準備中のインストールをまとめて止める', async () => {
    const rig = aRig({
      install: pendingInstall,
      roles: [aRole({ name: 'trial' }), aRole({ name: 'review', worktree: false })],
    });
    const controller = new AbortController();
    const done = rig.run(
      'call-1',
      {
        tasks: [
          { role: 'trial', task: 'a' },
          { role: 'review', task: 'b' },
        ],
      },
      controller.signal,
      undefined,
      { cwd: rig.repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    controller.abort();
    await vi.waitFor(() => {
      expect(first(rig.children).killed).toBe(true);
    });
    close(first(rig.children), null);
    const result = await done;
    expect(result.details.tasks.map((row) => row.state)).toEqual(['aborted', 'aborted']);
    // インストール中だった試作の子は、最後まで起動しない
    expect(rig.children.length).toBe(1);
  });
});

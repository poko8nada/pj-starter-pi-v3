import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { tempDir } from '../../../tooling/test-support/temp-dir.fixture.ts';
import { aRig, aRole, close, first, seedPlace } from './assistant.fixture.ts';
import { conversationFile, projectKey } from './run/place.ts';
import { runInstall } from './run/preparation.ts';
import type { AssistantGit } from './run/worktree.ts';

describe('中断と親セッションの終了', () => {
  it('実行中の子とインストール中の子がいる状態で Esc する → 両方のプロセス群を止め、準備中の子は起動せず未着手や次のモデルも始めない', async () => {
    const bin = tempDir();
    const log = join(tempDir(), 'pnpm.log');
    const script = join(bin, 'pnpm');
    const scriptText = [
      '#!/bin/sh',
      'trap \'echo TERM >> "$PNPM_LOG"; exit 0\' TERM',
      'echo STARTED >> "$PNPM_LOG"',
      'i=0',
      'while [ "$i" -lt 20 ]; do',
      '  sleep 1',
      '  i=$((i + 1))',
      'done',
      '',
    ].join('\n');
    writeFileSync(script, scriptText, { mode: 0o755 });
    vi.stubEnv('PATH', `${bin}:${process.env.PATH ?? ''}`);
    vi.stubEnv('PNPM_LOG', log);
    const repo = tempDir();
    const kills: { readonly pid: number | undefined; readonly signal: NodeJS.Signals }[] = [];
    const git: AssistantGit = {
      topLevel: () => ({ kind: 'found', path: repo }),
      createWorktree: (_repo, path) => {
        mkdirSync(path, { recursive: true });
        return { kind: 'created' };
      },
      listWorktrees: () => ({ kind: 'listed', paths: [] }),
      removeWorktree: () => ({ kind: 'removed' }),
    };
    const rig = aRig({
      repo,
      git,
      install: runInstall,
      killGroup: (pid, signal) => {
        kills.push({ pid, signal });
      },
      roles: [
        aRole({ name: 'trial', worktree: true, models: ['provider/first', 'provider/second'] }),
        aRole({ name: 'review', worktree: false, models: ['provider/first', 'provider/second'] }),
      ],
    });
    const controller = new AbortController();
    const running = rig.run(
      'call-1',
      {
        tasks: [
          { role: 'trial', task: 'a' },
          { role: 'review', task: 'b' },
        ],
      },
      controller.signal,
      undefined,
      { cwd: repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    await vi.waitFor(() => {
      expect(existsSync(log) && readFileSync(log, 'utf8').includes('STARTED')).toBe(true);
    });
    const child = first(rig.children);
    controller.abort();
    await vi.waitFor(() => {
      expect(child.killed).toBe(true);
    });
    close(child, null);
    const result = await running;
    await vi.waitFor(
      () => {
        expect(readFileSync(log, 'utf8')).toContain('TERM');
      },
      { timeout: 3000 },
    );
    expect(child.signals).toContain('SIGTERM');
    expect(kills).toContainEqual({ pid: child.pid, signal: 'SIGTERM' });
    expect(result.details.tasks.map((row) => [row.name, row.state])).toEqual([
      ['trial-01', 'aborted'],
      ['review-02', 'aborted'],
    ]);
    for (const row of result.details.tasks) {
      expect(row.text.trim().length).toBeGreaterThan(0);
    }
    expect(rig.children).toHaveLength(1);
    expect(rig.calls.map((args) => args[args.indexOf('--model') + 1])).toEqual(['provider/first']);
  });

  it('子の実行中に親セッションを終了する → 走っているツール実行を待ってから自分の場所だけを消す', async () => {
    const repo = tempDir();
    const rig = aRig({ repo, roles: [aRole({ name: 'review', worktree: false })] });
    const other = seedPlace(rig.root, projectKey(repo), 'session-other', {
      pid: process.pid,
      session: 'session-other',
      at: 1,
    });
    mkdirSync(join(rig.place.worktrees, 'review-01'), { recursive: true });
    writeFileSync(join(rig.place.worktrees, 'review-01', 'work.txt'), 'keep\n');
    writeFileSync(conversationFile(rig.place, 'review-01'), '');
    const running = rig.run(
      'call-1',
      { tasks: [{ role: 'review', task: 'x' }] },
      undefined,
      undefined,
      { cwd: repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    const child = first(rig.children);
    const shutdown = rig.shutdown('quit');
    await vi.waitFor(() => {
      expect(child.killed).toBe(true);
    });
    expect(existsSync(rig.place.dir)).toBe(true);
    expect(existsSync(join(rig.place.dir, 'lock.json'))).toBe(true);
    close(child, null);
    await shutdown;
    await running;
    expect(existsSync(rig.place.dir)).toBe(false);
    expect(existsSync(join(rig.place.worktrees, 'review-01'))).toBe(false);
    expect(existsSync(conversationFile(rig.place, 'review-01'))).toBe(false);
    expect(existsSync(other.dir)).toBe(true);
  });
});

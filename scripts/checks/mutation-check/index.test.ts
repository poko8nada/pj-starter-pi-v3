import { describe, expect, it } from 'vitest';
import { anAgentReport } from './agent-report.fixture.ts';
import { run, type CheckIo } from './index.ts';
import type { MutatorRun } from './result.ts';

/** mutator の起動を記録する偽の実行。実物を起こさない */
function aRecordingIo(result: MutatorRun = { exitCode: 0, stdout: anAgentReport(), stderr: '' }): {
  readonly io: CheckIo;
  readonly calls: readonly (readonly string[])[];
} {
  const calls: string[][] = [];
  return {
    calls,
    io: {
      dependency: { kind: 'present' },
      runMutator: async (args) => {
        calls.push([...args]);
        return result;
      },
    },
  };
}

describe('mutation-check', () => {
  it('(happy) 比較起点を指定する → 変更したテストも含める要求が mutator に渡る', async () => {
    const { io, calls } = aRecordingIo();
    const outcome = await run(['--since', 'HEAD'], io);
    expect(outcome.exitCode).toBe(0);
    expect(calls).toEqual([['--since', 'HEAD', '--include-test-changes', '--reporter', 'agent']]);
  });

  it('(error) --since が無い → 実行せずにエラー', async () => {
    const { io, calls } = aRecordingIo();
    const outcome = await run([], io);
    expect(outcome.exitCode).toBe(1);
    expect(calls).toEqual([]);
  });

  it('(error) mutator が未導入 → 起動せずにエラー', async () => {
    const { io, calls } = aRecordingIo();
    const missing: CheckIo = { ...io, dependency: { kind: 'missing' } };
    const outcome = await run(['--since', 'HEAD'], missing);
    expect(outcome.exitCode).toBe(1);
    expect(calls).toEqual([]);
  });

  it('(happy) 等価な変異を記録する → mutator に accept と key と理由が渡る', async () => {
    const { io, calls } = aRecordingIo({
      exitCode: 0,
      stdout: '',
      stderr: 'accepted 1 mutant(s) in mutator.accepted.json',
    });
    const outcome = await run(['--accept', 'k1', '--reason', 'never nullish'], io);
    expect(outcome.exitCode).toBe(0);
    expect(calls).toEqual([['accept', 'k1', '--reason', 'never nullish']]);
  });
});

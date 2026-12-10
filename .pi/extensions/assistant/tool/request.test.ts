import { describe, expect, it } from 'vitest';
import { aRole } from '../assistant.fixture.ts';
import { failureMessage, parseRequest, type RequestContext } from './request.ts';

/** 判定に使う窓口。会話は `review-01` だけが残っていて、走っている子はいない */
function aContext(overrides: Partial<RequestContext> = {}): RequestContext {
  return {
    roles: [aRole({ name: 'review', worktree: false }), aRole({ name: 'trial' })],
    conversationExists: (name) => name === 'review-01',
    running: () => false,
    ...overrides,
  };
}

describe('新規のタスク', () => {
  it('(happy) ロールと指示 → そのロールのタスク', () => {
    const parsed = parseRequest({ tasks: [{ role: 'review', task: '見てください' }] }, aContext());
    expect(parsed).toEqual({
      ok: true,
      tasks: [
        {
          kind: 'new',
          role: expect.objectContaining({ name: 'review' }),
          task: '見てください',
        },
      ],
    });
  });

  it('(error) 存在しないロール → 実行前に拒む', () => {
    expect(parseRequest({ tasks: [{ role: 'code', task: 'x' }] }, aContext())).toMatchObject({
      ok: false,
      failure: 'unknown-role',
      detail: 'code',
    });
  });

  it('(error) role も continue もない → スキーマで拒む', () => {
    expect(parseRequest({ tasks: [{ task: 'x' }] }, aContext())).toMatchObject({
      ok: false,
      failure: 'bad-shape',
    });
  });

  it('(error) role と continue の両方 → スキーマで拒む', () => {
    expect(
      parseRequest({ tasks: [{ role: 'review', continue: 'review-01', task: 'x' }] }, aContext()),
    ).toMatchObject({ ok: false, failure: 'bad-shape' });
  });
});

describe('継続のタスク', () => {
  it('(happy) 残っている会話の名前 → 同じロールの継続', () => {
    const parsed = parseRequest({ tasks: [{ continue: 'review-01', task: '続きを' }] }, aContext());
    expect(parsed).toEqual({
      ok: true,
      tasks: [
        {
          kind: 'continue',
          name: 'review-01',
          role: expect.objectContaining({ name: 'review' }),
          task: '続きを',
        },
      ],
    });
  });

  it('(error) 同じ子の名前を継続先に指定したタスクが 2 件 → 実行前に拒む', () => {
    expect(
      parseRequest(
        {
          tasks: [
            { continue: 'review-01', task: 'a' },
            { continue: 'review-01', task: 'b' },
          ],
        },
        aContext(),
      ),
    ).toMatchObject({ ok: false, failure: 'duplicate-continue', detail: 'review-01' });
  });

  it('(error) 会話が残っていない継続先 → 実行前に拒む', () => {
    expect(
      parseRequest({ tasks: [{ continue: 'trial-02', task: 'x' }] }, aContext()),
    ).toMatchObject({ ok: false, failure: 'no-such-subagent', detail: 'trial-02' });
  });

  it('(error) 実行中の継続先 → 実行前に拒む', () => {
    expect(
      parseRequest(
        { tasks: [{ continue: 'review-01', task: 'x' }] },
        aContext({ running: (name) => name === 'review-01' }),
      ),
    ).toMatchObject({ ok: false, failure: 'still-running', detail: 'review-01' });
  });

  it('(error) 名前の形が違う → 実行前に拒む', () => {
    expect(parseRequest({ tasks: [{ continue: 'review', task: 'x' }] }, aContext())).toMatchObject({
      ok: false,
      failure: 'bad-name',
      detail: 'review',
    });
  });

  it('(error) 名前のロールが知らない → 実行前に拒む', () => {
    expect(
      parseRequest(
        { tasks: [{ continue: 'code-01', task: 'x' }] },
        aContext({ conversationExists: () => true }),
      ),
    ).toMatchObject({ ok: false, failure: 'unknown-role-in-name', detail: 'code-01' });
  });
});

describe('引数の形', () => {
  it('(empty) tasks が空 → 実行前に拒む', () => {
    expect(parseRequest({ tasks: [] }, aContext())).toMatchObject({
      ok: false,
      failure: 'bad-shape',
    });
  });

  it('(error) task がない → 実行前に拒む', () => {
    expect(parseRequest({ tasks: [{ role: 'review' }] }, aContext())).toMatchObject({
      ok: false,
      failure: 'bad-shape',
    });
  });

  it('(error) 引数がオブジェクトでない → 実行前に拒む', () => {
    expect(parseRequest('tasks', aContext())).toMatchObject({
      ok: false,
      failure: 'bad-shape',
    });
  });
});

describe('拒否の文', () => {
  it('(happy) 拒否の文は英語で、指した値を載せる', () => {
    expect(failureMessage({ failure: 'still-running', detail: 'review-01' })).toBe(
      'the subagent is still running: review-01',
    );
  });
});

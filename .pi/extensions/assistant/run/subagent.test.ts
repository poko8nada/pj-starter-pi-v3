/**
 * 子に渡す許可の組み立て。
 *
 * 親が `pi.getAllTools()` から求めた「パスを取らない道具」を、ロールの `tools` と交わして
 * 環境変数に載せる。子のガード（`policy/access.ts`）がその一覧を読むので、ここでは
 * 「載ったものがガードに届く」ことを確かめる。
 */

import { describe, expect, it } from 'vitest';
import { aRole } from '../assistant.fixture.ts';
import { parseLimits } from '../policy/access.ts';
import { childEnv } from './subagent.ts';

describe('子に渡す許可', () => {
  it('(happy) ロールのツールのうち、パスを取らないものだけを pathless に載せる', () => {
    const role = aRole({ name: 'research', tools: ['read', 'bash', 'web_search'] });
    const env = childEnv(role, {}, new Set(['bash', 'web_search', 'todo']));
    expect(parseLimits(env.ASSISTANT_POLICY)).toMatchObject({
      state: 'set',
      pathless: ['bash', 'web_search'],
    });
  });
});

/**
 * 音そのものを、差し替えた player で確かめる。
 *
 * afplay は起動しない。`setPlayer` に記録するだけの関数を渡し、実際に鳴る所をテストから外す。
 * `sound.ts` はモジュールに 1 つの状態（enabled、player）を持つ。テストごとに enabled と player を戻す。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { playSound, setPlayer, setSoundEnabled } from './sound.ts';

describe('sound', () => {
  const played: string[] = [];

  beforeEach(() => {
    played.length = 0;
    setSoundEnabled(true);
    setPlayer(() => {
      played.push('tink');
    });
  });

  afterEach(() => {
    setSoundEnabled(true);
  });

  it('(happy) enabled が off → player を呼ばない', () => {
    setSoundEnabled(false);
    playSound();
    expect(played).toHaveLength(0);
  });

  it('(happy) player を差し替えて戻す → 差し替え先だけが呼ばれ、戻すと元に戻る', () => {
    const restore = setPlayer(() => {
      played.push('swapped');
    });

    playSound();
    expect(played).toEqual(['swapped']);

    restore();
    playSound();
    expect(played).toEqual(['swapped', 'tink']);
  });
});

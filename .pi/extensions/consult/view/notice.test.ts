/**
 * consult の完了報告の表示のテスト。
 *
 * 折りたたみの1行（`noticeParts` と `noticeLine`）、展開とクリックでの開閉、レンダラーの登録を確かめる。
 * 開閉の状態はレンダラーごとに作る（モジュールで共有しない）。
 */

import { beforeAll, describe, expect, it } from 'vitest';
import {
  initTheme,
  type MessageRenderer,
  type MessageRenderOptions,
} from '@earendil-works/pi-coding-agent';
import type { MouseRegion, TuiMouseButton, TuiMouseEvent } from '@earendil-works/pi-tui';
import {
  createOpenState,
  noticeLine,
  noticeParts,
  registerNotice,
  renderNotice,
  type NoticeMessage,
  type NoticeOpenState,
  type NoticePaint,
  type NoticeRegistry,
} from './notice.ts';
/** 色を付けないテーマ。表示は `fg` と `bg` だけを使う */
const plainTheme: NoticePaint = {
  fg: (_color, text) => text,
  bg: (_color, text) => text,
};

/** 報告の詳細。テストごとに中身を変えない */
const details = {
  id: 'consult-1',
  type: 'code',
  state: 'done',
  turns: 21,
  spend: '0.0111 usd',
  files: ['run/log.ts'],
};

/** 報告のメッセージ。時刻は開閉の状態のキーになるため、テストごとに変える */
function aMessage(detailsOf: unknown, timestamp: number, content = '本文です'): NoticeMessage {
  return {
    role: 'custom',
    customType: 'consult',
    content,
    display: true,
    details: detailsOf,
    timestamp,
  };
}

function aOptions(expanded: boolean, expandKey = 'ctrl+o'): MessageRenderOptions {
  return {
    expanded,
    outputPad: 1,
    keyText: (keybinding) => (keybinding === 'app.tools.expand' ? expandKey : ''),
    keyHint: () => '',
  };
}

/** クリックのイベント。座標は使わない */
function aClick(button: TuiMouseButton = 'left'): TuiMouseEvent {
  return {
    type: 'click',
    button,
    x: 0,
    y: 0,
    screenX: 0,
    screenY: 0,
    width: 78,
    height: 3,
    shift: false,
    alt: false,
    ctrl: false,
  };
}

/** 描いた行をつないだ文字列 */
function drawn(view: MouseRegion): string {
  return view.render(78).join('\n');
}

/** レンダラー 1 つ分の開閉の状態。ケースごとに新しく作る */
function aState(): NoticeOpenState {
  return createOpenState();
}

beforeAll(() => {
  // 本文は `Markdown` で描くため、テーマを先に用意する
  initTheme('dark', false);
});

describe('noticeLine', () => {
  it('(happy) id・type・state がある → 案内を添えた1行を返す', () => {
    const parts = noticeParts({ id: 'consult-1', type: 'code', state: 'done' });
    expect(noticeLine(parts, 'ctrl+o')).toBe(
      '[consult] consult-1 — code / done (ctrl+o かクリックで展開)',
    );
  });

  it('(boundary) id・type だけで state がない → state のない1行を返す', () => {
    const parts = noticeParts({ id: 'consult-1', type: 'code' });
    expect(noticeLine(parts, 'ctrl+o')).toBe(
      '[consult] consult-1 — code (ctrl+o かクリックで展開)',
    );
  });

  it('(empty) details が undefined → 例外を投げずに [consult] だけの1行を返す', () => {
    const parts = noticeParts(undefined);
    expect(noticeLine(parts, 'ctrl+o')).toBe('[consult] (ctrl+o かクリックで展開)');
  });

  it('(boundary) 案内の名前が空 → 案内を添えない', () => {
    const parts = noticeParts({ id: 'consult-1', type: 'code' });
    expect(noticeLine(parts, '')).toBe('[consult] consult-1 — code');
  });
});

describe('renderNotice', () => {
  it('(happy) 展開している → turns・spend・files と本文を描画する', () => {
    const view = renderNotice(aMessage(details, 1), aOptions(true), plainTheme, aState());
    const text = drawn(view);
    expect(text).toContain('turns: 21');
    expect(text).toContain('spend: 0.0111 usd');
    expect(text).toContain('files: run/log.ts');
    expect(text).toContain('本文です');
  });

  it('(happy) 折りたたみ時にホストがキーを渡す → そのキーの案内を添えた1行を描画する', () => {
    const view = renderNotice(aMessage(details, 2), aOptions(false, 'alt+o'), plainTheme, aState());
    const lines = view.render(78).filter((line) => line.trim() !== '');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('[consult] consult-1 — code / done (alt+o かクリックで展開)');
  });

  it('(happy) 本文が文字の塊の配列 → 本文を描画する', () => {
    const message = aMessage(details, 21);
    const view = renderNotice(
      { ...message, content: [{ type: 'text', text: '本文です' }] },
      aOptions(true),
      plainTheme,
      aState(),
    );
    expect(drawn(view)).toContain('本文です');
  });

  it('(empty) files が空 → files: (none) を描画する', () => {
    const view = renderNotice(
      aMessage({ turns: 3, spend: '0.0001 usd', files: [] }, 23),
      aOptions(true),
      plainTheme,
      aState(),
    );
    expect(drawn(view)).toContain('files: (none)');
  });

  it('(happy) 折りたたみを左クリックし、もう一度押す → 開いて閉じる', () => {
    const view = renderNotice(aMessage(details, 11), aOptions(false), plainTheme, aState());
    expect(drawn(view)).not.toContain('本文です');
    view.handleMouse(aClick());
    expect(drawn(view)).toContain('本文です');
    view.handleMouse(aClick());
    expect(drawn(view)).not.toContain('本文です');
  });

  it('(boundary) 時刻の違う2件のうち1件をクリックする → 開くのはその1件だけになる', () => {
    const opened = aState();
    const first = renderNotice(aMessage(details, 15), aOptions(false), plainTheme, opened);
    const second = renderNotice(aMessage(details, 16), aOptions(false), plainTheme, opened);
    first.handleMouse(aClick());
    expect(drawn(first)).toContain('本文です');
    expect(drawn(second)).not.toContain('本文です');
  });
});

describe('registerNotice', () => {
  it('(happy) 登録する → consult のメッセージのレンダラーを渡す', () => {
    const registered: Array<[string, MessageRenderer]> = [];
    const registry: NoticeRegistry = {
      registerMessageRenderer: (customType, renderer) => {
        registered.push([customType, renderer]);
      },
    };
    registerNotice(registry);
    expect(registered.map(([customType]) => customType)).toEqual(['consult']);
  });
});

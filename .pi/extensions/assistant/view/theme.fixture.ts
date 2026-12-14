/**
 * テストが使う Pi の `Theme` の代役である。
 *
 * `Theme` は private を持つので、同じ形の偽物を作れない。代わりに本物を色なしで組み立てる。
 * `fg` は端末の既定色を、`bold` は太字を返す。色を比べないテストだけが使う。
 *
 * 実行しても端末へは出ない。ファイルだけ読まれても何も走らない。テストの外で読み込んでも hang はしない。
 */
import { Theme } from '@earendil-works/pi-coding-agent';

/** 色を持たない `Theme` を作る。すべてのトークンを空にし、装飾だけを返す。 */
export function themeFake(): Theme {
  return new Theme(
    {
      accent: '',
      border: '',
      borderAccent: '',
      borderMuted: '',
      success: '',
      error: '',
      warning: '',
      muted: '',
      dim: '',
      text: '',
      thinkingText: '',
      scrollbarTrack: '',
      scrollbarThumb: '',
      searchMatchText: '',
      userMessageText: '',
      customMessageText: '',
      customMessageLabel: '',
      toolTitle: '',
      toolOutput: '',
      mdHeading: '',
      mdLink: '',
      mdLinkUrl: '',
      mdCode: '',
      mdCodeBlock: '',
      mdCodeBlockBorder: '',
      mdQuote: '',
      mdQuoteBorder: '',
      mdHr: '',
      mdListBullet: '',
      toolDiffAdded: '',
      toolDiffRemoved: '',
      toolDiffContext: '',
      syntaxComment: '',
      syntaxKeyword: '',
      syntaxFunction: '',
      syntaxVariable: '',
      syntaxString: '',
      syntaxNumber: '',
      syntaxType: '',
      syntaxOperator: '',
      syntaxPunctuation: '',
      thinkingOff: '',
      thinkingMinimal: '',
      thinkingLow: '',
      thinkingMedium: '',
      thinkingHigh: '',
      thinkingXhigh: '',
      thinkingMax: '',
      bashMode: '',
    },
    {
      selectedBg: '',
      searchMatchBg: '',
      userMessageBg: '',
      customMessageBg: '',
      toolPendingBg: '',
      toolSuccessBg: '',
      toolErrorBg: '',
    },
    'truecolor',
  );
}

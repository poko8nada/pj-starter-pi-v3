import { describe, expect, it } from 'vitest';
import { fillDefaults } from './targets.ts';

const TEMPLATE = [
  '# Title',
  '',
  '## What is in it',
  '',
  '### Product',
  '',
  '### Default',
  '',
  '## Getting started',
  '',
  '### Install',
  '',
  '## License',
].join('\n');

const SOURCE = [
  '# old',
  '',
  '## Other',
  '',
  '### Outside',
  '',
  'Outside text.',
  '',
  '## What is in it',
  '',
  '### Roadmap & Issue',
  '',
  'Direction stays traceable.',
  '',
  '### Agent',
  '',
  'Work runs through',
  'a harness.',
  '',
  'Second paragraph is not used.',
  '',
  '### Checks',
  '',
  'Gates stay consistent.',
].join('\n');

const EXPECTED = [
  '# Title',
  '',
  '## What is in it',
  '',
  '### Product',
  '',
  '### Default',
  '',
  '- Roadmap & Issue: Direction stays traceable.',
  '- Agent: Work runs through a harness.',
  '- Checks: Gates stay consistent.',
  '',
  '## Getting started',
  '',
  '### Install',
  '',
  '## License',
].join('\n');

describe('fillDefaults', () => {
  it('対応する ## 見出しに複数の ### 段落がある → 直後の段落だけを箇条書きにして Default を埋め、隣のセクションと埋めない部分を保つ', () => {
    expect(fillDefaults(TEMPLATE, SOURCE)).toEqual({
      text: EXPECTED,
      filled: ['Roadmap & Issue', 'Agent', 'Checks'],
    });
  });

  it.each([
    ['### が1つしかない', ['## What is in it', '', '### Product', '', '## License'].join('\n')],
    ['## 見出しがない', ['## Getting started', '', '### Install'].join('\n')],
  ])('テンプレート側で %s → 補完不要として本文を変えず返す', (_name, template) => {
    const result = fillDefaults(template, SOURCE);
    expect(result).toEqual({ text: template, filled: [] });
  });

  it.each([
    [
      '対象の ## 見出しがない',
      ['# old', '', '## Other', '', '### A', '', 'text'].join('\n'),
      /no such heading: ## What is in it/,
    ],
    [
      '### が1件しかない',
      ['# old', '', '## What is in it', '', '### A', '', 'text'].join('\n'),
      /not enough headings under ## What is in it/,
    ],
    [
      '段落がない',
      ['# old', '', '## What is in it', '', '### A', '### B', '', 'text'].join('\n'),
      /no paragraph under ### A/,
    ],
  ])('元文書の %s → 補完不能として拒否する', (_name, source, pattern) => {
    expect(() => fillDefaults(TEMPLATE, source)).toThrow(pattern);
  });
});

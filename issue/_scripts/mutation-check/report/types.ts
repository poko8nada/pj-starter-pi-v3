export type Reason = 'changed' | 'regression' | 'critical';

/** コードを消してよいかを判断する手がかり。削除を勧める証拠ではない。 */
export type Simplify = 'statement' | 'block' | 'condition' | 'optionalChain' | 'methodCall';

/** 同じ位置にまとめても、判断と記録は変異ごとにできるようにする。 */
export interface Variant {
  readonly key: string;
  readonly column: number;
  readonly gap: string;
  readonly original: string;
  readonly replacement: string;
  readonly coveredByCount: number;
  readonly simplify?: Simplify;
  readonly childProcess?: boolean;
}

export interface AgentGap extends Variant {
  readonly file: string;
  readonly line: number;
  readonly critical?: boolean;
}

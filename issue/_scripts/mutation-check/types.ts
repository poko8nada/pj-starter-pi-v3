/** mutator の agent レポートのうち、この feature が共有する項目。 */
export interface AgentGap {
  readonly key: string;
  readonly file: string;
  readonly gap: string;
  readonly line: number;
  readonly original: string;
  readonly critical?: boolean;
}

import { EventEmitter } from 'node:events';

/**
 * 偽の子プロセス。ストリームと終了の合図だけを持つ。
 *
 * テストの外から呼んでもプロセスは起こさず、その場で子を返す。
 * 子は自分から終わらないので、終わりはテストが `close` で伝える。
 */
export class FakeChild extends EventEmitter {
  readonly stdout = new EventEmitter();
  readonly stderr = new EventEmitter();
  readonly pid: number;
  readonly stdinText: string[] = [];
  readonly signals: (NodeJS.Signals | undefined)[] = [];
  readonly stdin: { readonly end: (data?: string) => void };

  constructor(pid = 123) {
    super();
    this.pid = pid;
    this.stdin = {
      end: (data?: string) => {
        if (data !== undefined) {
          this.stdinText.push(data);
        }
      },
    };
  }

  /** 止める要求を 1 度でも受けたか */
  get killed(): boolean {
    return this.signals.length > 0;
  }

  kill(signal?: NodeJS.Signals): void {
    this.signals.push(signal);
  }
}

/** 偽の `spawn` と、それが作った子の並び */
export function createFakeSpawn(): {
  readonly spawn: (command: string, args: readonly string[], options: unknown) => FakeChild;
  readonly children: FakeChild[];
} {
  const children: FakeChild[] = [];
  let nextPid = 1000;
  const spawn = (_command: string, _args: readonly string[], _options: unknown): FakeChild => {
    const child = new FakeChild(nextPid);
    nextPid += 1;
    children.push(child);
    return child;
  };
  return { spawn, children };
}

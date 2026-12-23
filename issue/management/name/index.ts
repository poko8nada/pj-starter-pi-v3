/**
 * issue の名を扱う。採番と読み取りだけで、ファイルも時計も触らない。
 *
 * 名は `YYMMDD_<VOO>_NN`。
 * 新規は `01`、継続は日付と略号が同じ既存の最大連番の次から振る。
 * 状態を移しても名は変わらないので、採番は全 6 状態のファイルを対象にする。
 */

/** `YYMMDD` の 6 桁 */
export type DateStamp = string;

/** 動詞 1 文字と対象 2 文字から選んだ略号。英大文字 3 文字 */
export type GroupCode = string;

/** 接頭辞が同じまとまりの中で `01` から振る連番 */
export type Sequence = number;

/** 未使用の接頭辞を使うか、既存の連番を続けてもよいか */
export type Allocation = 'new' | 'continue';

/** issue の名。ファイル名から `.md` を除いたもの */
export type IssueName = string;

/** 1 つの改修を表す日付と略号 */
type IssueGroup = {
  readonly date: DateStamp;
  readonly code: GroupCode;
};

/** 分割した名 */
export type ParsedName = IssueGroup & {
  readonly sequence: Sequence;
};

/** 名の形 */
const SHAPE = /^(\d{6})_([A-Z]{3})_(\d{2,})$/;

/** ファイル名の拡張子 */
const EXT = '.md';

/** 連番の桁数。これを超えたら桁が増える */
const WIDTH = 2;

/**
 * 日付を `YYMMDD` にする。
 * @param date 変換する日時
 * @returns `YYMMDD` の 6 桁
 */
export function formatDate(date: Date): DateStamp {
  if (Number.isNaN(date.getTime())) {
    throw new Error('date is invalid');
  }
  const year = date.getFullYear() % 100;
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return [year, month, day].map((part) => String(part).padStart(2, '0')).join('');
}

/**
 * `YYMMDD` の 6 桁か返す。
 * @param value 確かめる値
 * @returns 6 桁の数字なら true
 */
export function isDateStamp(value: string): boolean {
  return /^\d{6}$/.test(value);
}

/**
 * 日付と略号から接頭辞を作る。
 * @param date `YYMMDD` の 6 桁
 * @param code 英大文字 3 文字の略号
 * @returns `YYMMDD_<VOO>`
 */
function prefix(date: DateStamp, code: GroupCode): string {
  return `${toDateStamp(date)}_${toGroupCode(code)}`;
}

/**
 * 日付・略号・連番から名を作る。
 * @param date `YYMMDD` の 6 桁
 * @param code 英大文字 3 文字の略号
 * @param sequence 1 以上の連番
 * @returns `YYMMDD_<VOO>_NN`
 */
export function formatName(date: DateStamp, code: GroupCode, sequence: Sequence): IssueName {
  return `${prefix(date, code)}_${String(toSequence(sequence)).padStart(WIDTH, '0')}`;
}

/**
 * 名を日付・略号・連番に分ける。
 * @param name 分ける名
 * @returns 分割した名。形が違えば null
 */
export function parseName(name: string): ParsedName | null {
  const shape = SHAPE.exec(name);
  if (shape === null) {
    return null;
  }
  const [, date, code, digits] = shape;
  if (date === undefined || code === undefined || digits === undefined) {
    return null;
  }
  const sequence = Number(digits);
  if (
    !Number.isSafeInteger(sequence) ||
    sequence < 1 ||
    formatName(date, code, sequence) !== name
  ) {
    return null;
  }
  return { date, code, sequence };
}

/**
 * 名に拡張子を付ける。
 * @param name issue の名
 * @returns `<名>.md`
 */
export function fileName(name: IssueName): string {
  return `${name}${EXT}`;
}

/**
 * ファイル名を日付・略号・連番に分ける。
 * @param file 分けるファイル名
 * @returns 分割した名。issue のファイル名でなければ null
 */
export function parseFileName(file: string): ParsedName | null {
  if (!file.endsWith(EXT)) {
    return null;
  }
  return parseName(file.slice(0, -EXT.length));
}

/**
 * 次に振る連番を返す。
 * @param date `YYMMDD` の 6 桁
 * @param code 英大文字 3 文字の略号
 * @param files 全状態のファイル名
 * @returns 接頭辞が一致する名の最大連番の次。1 件もなければ 1
 */
function nextSequence(date: DateStamp, code: GroupCode, files: readonly string[]): Sequence {
  let highest = 0;
  for (const file of files) {
    const parsed = parseFileName(file);
    if (parsed === null || parsed.date !== date || parsed.code !== code) {
      continue;
    }
    if (parsed.sequence > highest) {
      highest = parsed.sequence;
    }
  }
  return highest + 1;
}

/**
 * まとめて作るときの名を、先に全て振る。
 * @param group 改修の日付と略号
 * @param files 全状態のファイル名
 * @param count 作る件数
 * @param allocation 未使用の接頭辞を使うか、既存の連番を続けてもよいか
 * @returns 振った名。作る順に並ぶ
 */
export function assignNames(
  group: IssueGroup,
  files: readonly string[],
  count: number,
  allocation: Allocation,
): readonly IssueName[] {
  const { date, code } = group;
  const groupPrefix = prefix(date, code);
  if (!Number.isInteger(count) || count < 0) {
    throw new Error(`count must be a non-negative integer: ${count}`);
  }
  const start = nextSequence(date, code, files);
  if (allocation === 'new' && start !== 1) {
    throw new Error(`issue prefix already exists: ${groupPrefix}. Choose a different VOO.`);
  }
  return Array.from({ length: count }, (_, offset) => formatName(date, code, start + offset));
}

/**
 * 日付の形を確かめる。
 * @param value 確かめる値
 * @returns `YYMMDD` の 6 桁
 */
export function toDateStamp(value: string): DateStamp {
  if (!isDateStamp(value)) {
    throw new Error(`date must be YYMMDD: ${value}`);
  }
  return value;
}

/**
 * 略号の形を確かめる。
 * @param value 確かめる値
 * @returns 英大文字 3 文字の略号
 */
export function toGroupCode(value: string): GroupCode {
  if (value.length !== 3 || !/^[A-Z]{3}$/.test(value)) {
    throw new Error(`VOO must be three uppercase letters: ${value}`);
  }
  return value;
}

/**
 * 連番の形を確かめる。
 * @param value 確かめる値
 * @returns 1 以上の整数
 */
export function toSequence(value: number): Sequence {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`sequence must be a positive integer: ${value}`);
  }
  return value;
}

/**
 * issue の名の形を確かめる。
 * @param value 確かめる値
 * @returns issue の名
 */
export function toIssueName(value: string): IssueName {
  if (parseName(value) === null) {
    throw new Error(`not an issue name: ${value}`);
  }
  return value;
}

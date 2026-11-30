/**
 * issue の名を扱う。採番と読み取りだけで、ファイルも時計も触らない。
 *
 * 名は `<日付>_<連番>`。日付は作った日を `YYMMDD` で、連番は同じ日付の中で `01` から振る。
 *
 * どうして 6 つのフォルダをまたいで数えるか
 * - issue は `--set` でフォルダを移るが、名は動かない。
 * - 数える範囲をフォルダの中に閉じると、移った先の別の issue と番号が重なる。
 *
 * 値を確かめて返すのは `toDateStamp`、`toSequence`、`toIssueName` の 3 つ。
 * 形を読むだけの `isDateStamp` と `parseName` は値を作らない。
 */

/** `YYMMDD` の 6 桁 */
export type DateStamp = string;

/** 同じ日付の中で `01` から振る連番 */
export type Sequence = number;

/** issue の名。ファイル名から `.md` を除いたもの */
export type IssueName = string;

/** 分割した名 */
export type ParsedName = {
  readonly date: DateStamp;
  readonly sequence: Sequence;
};

/** 名の形 */
const SHAPE = /^(\d{6})_(\d{2,})$/;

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
 * 日付と連番から名を作る。
 * @param date `YYMMDD` の 6 桁
 * @param sequence 1 以上の連番
 * @returns `<日付>_<連番>`
 */
export function formatName(date: DateStamp, sequence: Sequence): IssueName {
  return `${toDateStamp(date)}_${String(toSequence(sequence)).padStart(WIDTH, '0')}`;
}

/**
 * 名を日付と連番に分ける。
 * @param name 分ける名
 * @returns 分割した名。形が違えば null
 */
export function parseName(name: string): ParsedName | null {
  const shape = SHAPE.exec(name);
  if (shape === null) {
    return null;
  }
  const date = shape[1];
  const sequence = Number(shape[2]);
  if (sequence < 1 || formatName(date, sequence) !== name) {
    return null;
  }
  return { date, sequence };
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
 * ファイル名を日付と連番に分ける。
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
 * @param files 同じ親の下にあるファイル名
 * @returns その日付の最大の連番 + 1。1 件もなければ 1
 */
export function nextSequence(date: DateStamp, files: readonly string[]): Sequence {
  const wanted = toDateStamp(date);
  let highest = 0;
  for (const file of files) {
    const parsed = parseFileName(file);
    if (parsed === null || parsed.date !== wanted) {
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
 * @param date `YYMMDD` の 6 桁
 * @param files 同じ親の下にあるファイル名
 * @param count 作る件数
 * @returns 振った名。作る順に並ぶ
 */
export function assignNames(
  date: DateStamp,
  files: readonly string[],
  count: number,
): readonly IssueName[] {
  if (!Number.isInteger(count) || count < 0) {
    throw new Error(`count must be a non-negative integer: ${count}`);
  }
  const start = nextSequence(date, files);
  return Array.from({ length: count }, (_, offset) => formatName(date, start + offset));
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
 * 連番の形を確かめる。
 * @param value 確かめる値
 * @returns 1 以上の整数
 */
export function toSequence(value: number): Sequence {
  if (!Number.isInteger(value) || value < 1) {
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

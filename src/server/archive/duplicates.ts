/**
 * Whether two documents are the same sheet of paper, scanned twice. The files differ, so only what
 * the OCR read can tell. Letters of one sender are mostly the same text: next month's invoice, the
 * yearly letter, the same letter to someone else in the family. A false alarm costs more trust than
 * a missed duplicate, so the text alone never decides:
 *
 *   - Dates, amounts and numbers must be the same. When each text has a value that the other one
 *     lacks, something else is written there: no duplicate. A value missing on one side only was
 *     not read (a stamp, a fold), which is fine for a few of them.
 *   - The same goes for words: a name on each side that the other text does not have.
 *   - Texts with hardly any words or values say too little and are never reported.
 *
 * No AI, nothing leaves the server.
 */
import { diffLines } from './diff.js';

const MONTHS: string[][] = [
  ['januar', 'january', 'janvier', 'jan'],
  ['februar', 'february', 'fevrier', 'feb'],
  ['marz', 'maerz', 'march', 'mars', 'mrz'],
  ['april', 'avril', 'apr'],
  ['mai', 'may'],
  ['juni', 'june', 'juin', 'jun'],
  ['juli', 'july', 'juillet', 'jul'],
  ['august', 'aout', 'aug'],
  ['september', 'septembre', 'sept', 'sep'],
  ['oktober', 'october', 'octobre', 'okt', 'oct'],
  ['november', 'novembre', 'nov'],
  ['dezember', 'december', 'decembre', 'dez', 'dec'],
];
const MONTH_OF = new Map(MONTHS.flatMap((names, i) => names.map((n) => [n, String(i + 1).padStart(2, '0')] as const)));
const MONTH = [...MONTH_OF.keys()].sort((a, b) => b.length - a.length).join('|');

const DAY = /(?<!\d)(\d{1,2}) ?[./-] ?(\d{1,2}) ?[./-] ?((?:19|20)\d{2}|\d{2})(?!\d)/g;
const ISO_DAY = /(?<!\d)((?:19|20)\d{2})-(\d{2})-(\d{2})(?!\d)/g;
const NAMED_DAY = new RegExp(`(?<!\\d)(\\d{1,2})\\.? ?(${MONTH})\\.? ?((?:19|20)\\d{2})(?!\\d)`, 'g');
const NAMED_MONTH = new RegExp(`(?<![a-z])(${MONTH})(?![a-z])\\.?(?: ?((?:19|20)\\d{2})(?!\\d))?`, 'g');
const MONTH_YEAR = /(?<![\d./-])(0?[1-9]|1[0-2]) ?\/ ?((?:19|20)\d{2})(?!\d)/g;
const AMOUNT = /(?<![\d.,])(\d{1,3}(?:[. ]\d{3})+|\d+) ?[.,] ?(\d{2})(?![\d]|[.,]\d)/g;

/** What a text says, in a form that survives other line breaks, spaces and columns. */
export interface TextFacts {
  /** Words of at least four letters: as `shape` writes them, and as they were read. */
  words: Map<string, string>;
  /** Days (2024-03-12), months (2024-03, or --03 without a year). */
  dates: Set<string>;
  /** In cents. */
  amounts: Set<string>;
  /** Other numbers of at least four digits. */
  numbers: Set<string>;
  /** All letters and all digits in a row: a word or number that was read in pieces is still in there. */
  letters: string;
  digits: string;
  /** Words and numbers in reading order. */
  row: string[];
}

const fold = (text: string): string => text.replace(/ß/g, 'ss').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** Letters the OCR takes for each other are one: "Herm" is "Herrn", "Belspiel" is "Beispiel". */
const shape = (word: string) => word.replace(/rn/g, 'm').replace(/l/g, 'i');

const two = (n: string) => n.padStart(2, '0');
/** 24 is 2024, 87 is 1987. */
const fullYear = (y: string) => (y.length === 4 ? y : Number(y) < 70 ? `20${y}` : `19${y}`);
const isDay = (d: string, m: string) => Number(d) >= 1 && Number(d) <= 31 && Number(m) >= 1 && Number(m) <= 12;

export function textFacts(text: string): TextFacts {
  let rest = fold(text).replace(/[^\S\n]+/g, ' ');
  const letters = shape(rest.replace(/[^\p{L}]/gu, ''));
  const digits = rest.replace(/\D/g, '');
  const row = (rest.match(/\p{L}+|\d+/gu) ?? []).map(shape);
  const dates = new Set<string>();
  const amounts = new Set<string>();
  const take = (re: RegExp, read: (m: string[]) => string | null, into: Set<string>) => {
    rest = rest.replace(re, (...m: string[]) => {
      const value = read(m);
      if (!value) return m[0];
      into.add(value);
      return ' ';
    });
  };
  take(ISO_DAY, ([, y, m, d]) => (isDay(d, m) ? `${y}-${m}-${d}` : null), dates);
  take(DAY, ([, d, m, y]) => (isDay(d, m) ? `${fullYear(y)}-${two(m)}-${two(d)}` : null), dates);
  take(NAMED_DAY, ([, d, m, y]) => (isDay(d, MONTH_OF.get(m)!) ? `${y}-${MONTH_OF.get(m)}-${two(d)}` : null), dates);
  take(NAMED_MONTH, ([, m, y]) => `${y ?? '-'}-${MONTH_OF.get(m)}`, dates);
  take(MONTH_YEAR, ([, m, y]) => `${y}-${two(m)}`, dates);
  take(AMOUNT, ([, whole, cents]) => `${whole.replace(/\D/g, '')}${cents}`, amounts);
  return {
    words: new Map((rest.match(/\p{L}{4,}/gu) ?? []).map((w) => [shape(w), w])),
    dates,
    amounts,
    numbers: new Set(rest.match(/\d{4,}/g) ?? []),
    letters,
    digits,
    row,
  };
}

/** Edit distance, up to `max`. */
function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    if (Math.min(...next) > max) return false;
    row = next;
  }
  return row[b.length] <= max;
}

/** The same word, one of them misread. */
const misread = (a: string, b: string): boolean => within(a, b, Math.max(1, Math.floor(Math.min(a.length, b.length) / 4)));

/** From here on a word is not another one by chance. */
const LONG = 7;

/**
 * A word that was read in pieces, or glued to the next one. A short one only counts at the edge of a
 * word: "lena" is in "allen Angaben", too.
 */
const hasWord =
  (t: TextFacts) =>
  (word: string): boolean =>
    word.length >= LONG ? t.letters.includes(word) : [...t.words.keys()].some((w) => w.startsWith(word) || w.endsWith(word));

/** What only one of two texts has. */
interface Lacking {
  a: string[];
  b: string[];
}

type Values = Set<string> | Map<string, string>;

function lacking(a: Values, b: Values, inA: (v: string) => boolean, inB: (v: string) => boolean): Lacking {
  return { a: [...a.keys()].filter((v) => !b.has(v) && !inB(v)), b: [...b.keys()].filter((v) => !a.has(v) && !inA(v)) };
}

export interface TextComparison {
  /** Share of the words both have, of the text with more words. */
  words: number;
  /** Values (dates, amounts, numbers) both have. */
  same: { dates: string[]; amounts: string[]; numbers: string[] };
  lacking: { words: Lacking; dates: Lacking; amounts: Lacking; numbers: Lacking };
}

type ValueComparison = Omit<TextComparison, 'words' | 'lacking'> & { lacking: Omit<TextComparison['lacking'], 'words'> };

function compareValues(a: TextFacts, b: TextFacts): ValueComparison {
  // Read in pieces or glued together ("DE12 2905 0101"). Short ones are in all the digits by chance, so only in one number.
  const inRow = (t: TextFacts) => (v: string) =>
    v.length >= 6 ? t.digits.includes(v) : [...t.numbers].some((n) => n.length >= 8 && n.includes(v));
  const both = (x: Set<string>, l: Lacking) => [...x].filter((v) => !l.a.includes(v));
  const dates = lacking(
    a.dates,
    b.dates,
    () => false,
    () => false,
  );
  const amounts = lacking(a.amounts, b.amounts, inRow(a), inRow(b));
  const numbers = lacking(a.numbers, b.numbers, inRow(a), inRow(b));
  return {
    same: { dates: both(a.dates, dates), amounts: both(a.amounts, amounts), numbers: both(a.numbers, numbers) },
    lacking: { dates, amounts, numbers },
  };
}

function compareWords(a: TextFacts, b: TextFacts): { words: number; lacking: Lacking } {
  const words = lacking(a.words, b.words, hasWord(a), hasWord(b));
  const missing = Math.max(words.a.length / Math.max(1, a.words.size), words.b.length / Math.max(1, b.words.size));
  // A misread word is on both sides, a bit different: not a contradiction. A long one may be read well
  // in another place, too; of short ones not, or "Hans" would be a misread "Haus" of the same letter.
  const known = (w: string, t: TextFacts) =>
    w.length >= LONG && [...t.words.keys()].some((o) => o.length >= LONG && misread(w, o));
  const open = new Set(words.b);
  const only = words.a.filter((w) => {
    for (const o of open)
      if (misread(w, o)) {
        open.delete(o);
        return false;
      }
    return !known(w, b);
  });
  for (const o of open) if (known(o, a)) open.delete(o);
  return { words: 1 - missing, lacking: { a: only, b: [...open] } };
}

const MIN_WORDS = 20;
/** Dates, amounts and numbers both texts must share, at least one of them a day or month. */
const MIN_VALUES = 3;
/** So much of the text with more words has to be in the other one. */
const MIN_COMMON = 0.85;
/** Share of the values of one text that the other one may lack (not read). */
const MAX_UNREAD = 0.2;
/** Other words on both sides, but not in the same place: read in another order, or badly. So many are fine. */
const MIN_MISTAKES = 2;
const WORDS_PER_MISTAKE = 25;

/** A day only one text has: it was not read (its digits may still be there), or a form was filled in. */
const missingDay = (days: string[], other: TextFacts) =>
  days
    .filter((d) => /^\d{4}-\d\d-\d\d$/.test(d))
    .some((d) => {
      const [y, m, day] = d.split('-');
      return ![day + m + y, day + m + y.slice(2), y + m + day].some((row) => other.digits.includes(row));
    });

/** Differences on both sides: what is in one place of the paper is something else in the other. */
const contradictions = (l: Lacking) => Math.min(l.a.length, l.b.length);

/** More different words or numbers in a row are a part one scan does not have, or that was read in another order. */
const MAX_SWAP = 3;

/**
 * Something else in the same place, with the same text before and after it: "Herrn Peter Beispiel"
 * and "Frau Petra Beispiel". One is enough, however long the text is, and even when the word is
 * somewhere else in the other text, too.
 */
function swapped(a: TextFacts, b: TextFacts, isWord: (word: string) => boolean): boolean {
  const known = (w: string, t: TextFacts) => t.words.has(w) && isWord(t.words.get(w)!);
  /** A long word nobody else has was read badly: it may differ more. */
  const alike = (x: string, y: string) =>
    misread(x, y) ||
    (Math.min(x.length, y.length) >= LONG &&
      !(known(x, a) && known(y, b)) &&
      within(x, y, Math.floor(Math.max(x.length, y.length) * 0.4)));
  let del: string[] = [];
  let add: string[] = [];
  const other = () => {
    if (!del.length || !add.length || del.length > MAX_SWAP || add.length > MAX_SWAP) return false;
    const [x, y] = [del.join(''), add.join('')];
    const [dx, dy] = [x.replace(/\D/g, ''), y.replace(/\D/g, '')];
    if (dx.length > 1 && dx.length === dy.length && dx !== dy) return true;
    const [lx, ly] = [x.replace(/\d/g, ''), y.replace(/\d/g, '')];
    if (alike(lx, ly)) return false;
    // Word by word: what is left on both sides when those read a bit differently, or glued together, are gone.
    const left = (from: string[], to: string[], row: string) =>
      from.filter(
        (w) => /^\p{L}{4,}$/u.test(w) && !row.includes(w) && !to.some((o) => o.length >= 4 && (alike(w, o) || w.includes(o))),
      );
    return left(del, add, ly).length > 0 && left(add, del, lx).length > 0;
  };
  for (const d of diffLines(a.row.join('\n'), b.row.join('\n'))) {
    if (d.type === 'del') del.push(d.text);
    else if (d.type === 'add') add.push(d.text);
    else {
      if (other()) return true;
      del = [];
      add = [];
    }
  }
  return other();
}

/**
 * The comparison when both are the same paper, else null. The words come last, they take the longest.
 * `isWord`: other documents have this word, too - it is a name or a word, not one the OCR got wrong.
 */
export function samePaper(a: TextFacts, b: TextFacts, isWord: (word: string) => boolean = () => true): TextComparison | null {
  const [few, many] = [a.words.size, b.words.size].sort((x, y) => x - y);
  if (few < MIN_WORDS || few < many * MIN_COMMON * 0.8) return null;
  const v = compareValues(a, b);
  const { dates, amounts, numbers } = v.lacking;
  const shared = v.same.dates.length + v.same.amounts.length + v.same.numbers.length;
  if (!v.same.dates.length || shared < MIN_VALUES) return null;
  // A single other day is another letter, however long it is.
  if (contradictions(dates) || missingDay(dates.a, b) || missingDay(dates.b, a)) return null;
  if (contradictions(amounts) || contradictions(numbers)) return null;
  const unread = Math.max(...(['a', 'b'] as const).map((s) => dates[s].length + amounts[s].length + numbers[s].length));
  if (unread / (shared + unread) > MAX_UNREAD) return null;
  const w = compareWords(a, b);
  const real = { a: w.lacking.a.filter((x) => isWord(a.words.get(x)!)), b: w.lacking.b.filter((x) => isWord(b.words.get(x)!)) };
  if (
    w.words < MIN_COMMON ||
    contradictions(real) > Math.max(MIN_MISTAKES, Math.floor(few / WORDS_PER_MISTAKE)) ||
    swapped(a, b, isWord)
  )
    return null;
  return { words: w.words, same: v.same, lacking: { ...v.lacking, words: w.lacking } };
}

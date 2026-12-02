import {
  breakLines,
  positionItems,
  MaxAdjustmentExceededError,
  Box,
  Glue,
  Penalty,
  PositionedItem,
  MAX_COST,
  forcedBreak,
} from './layout';
import {
  TypesettingOptions,
  TEX_DEFAULTS,
  BREAKABLE_SPACE,
  badnessToAdjustmentRatio,
  endsWithHyphen,
  isBreakableSpace,
  splitAtExplicitHyphens,
} from './typesetting';

export interface TextBox extends Box {
  text: string;
}

export interface TextGlue extends Glue {
  text: string;
}

export type TextInputItem = TextBox | TextGlue | Penalty;

/**
 * Split `segment`, a word or the part of a word up to and including a hyphen already in it, at
 * the hyphenation points `hyphenateFn` finds. A trailing hyphen is kept out of the hyphenation and
 * stays on the last piece.
 */
export function hyphenateSegment(segment: string, hyphenateFn?: (word: string) => string[]) {
  if (!hyphenateFn) {
    return [segment];
  }
  const tail = endsWithHyphen(segment) ? segment.slice(-1) : '';
  const body = tail ? segment.slice(0, -1) : segment;
  const pieces = body ? hyphenateFn(body) : [''];
  pieces[pieces.length - 1] += tail;
  return pieces;
}

/**
 * A convenience function that generates a set of input items for `breakLines`
 * from a string.
 *
 * Spaces stretch and shrink by the fractions given in `options` (TeX's 1/2 and 1/3 unless set).
 * No-break spaces keep words together. A line may also break after a hyphen or dash already in a
 * word, which adds no further hyphen.
 *
 * @param s - Text to process
 * @param measureFn - Callback that calculates the width of a given string
 * @param hyphenateFn - Callback that calculates legal hyphenation points in
 *                      words and returns an array of pieces that can be joined
 *                      with hyphens.
 * @param options - Spacing and penalties; TeX's values unless set
 */
export function layoutItemsFromString(
  s: string,
  measureFn: (word: string) => number,
  hyphenateFn?: (word: string) => string[],
  options: Partial<TypesettingOptions> = {},
): TextInputItem[] {
  const opts = { ...TEX_DEFAULTS, ...options };
  const items: TextInputItem[] = [];
  const chunks = s.split(BREAKABLE_SPACE).filter((w) => w.length > 0);

  // Here we assume that every space has the same default size. Callers who want
  // more flexibility can use the lower-level functions.
  const spaceWidth = measureFn(' ');
  const hyphenWidth = measureFn('-');
  const stretch = spaceWidth * opts.spaceStretch;
  const shrink = spaceWidth * opts.spaceShrink;

  chunks.forEach((w) => {
    if (isBreakableSpace(w)) {
      const g: TextGlue = { type: 'glue', width: spaceWidth, shrink, stretch, text: w };
      items.push(g);
      return;
    }

    const segments = splitAtExplicitHyphens(w);
    segments.forEach((segment, s) => {
      const pieces = hyphenateSegment(segment, hyphenateFn);
      pieces.forEach((piece, i) => {
        const b: TextBox = { type: 'box', width: measureFn(piece), text: piece };
        items.push(b);
        if (i < pieces.length - 1) {
          items.push({
            type: 'penalty',
            width: hyphenWidth,
            cost: opts.hyphenPenalty,
            flagged: true,
          });
        }
      });
      if (s < segments.length - 1) {
        // A break after a hyphen or dash already in the text adds nothing to the line.
        items.push({ type: 'penalty', width: 0, cost: opts.explicitHyphenPenalty, flagged: true });
      }
    });
  });
  // Add "finishing glue" to space out final line.
  items.push({ type: 'glue', width: 0, stretch: MAX_COST, shrink: 0, text: '' });
  items.push(forcedBreak());

  return items;
}

/**
 * Helper for laying out a paragraph of text.
 *
 * As TeX does, it first tries to set the paragraph without hyphenation, accepting lines up to the
 * badness `options.pretolerance`, and otherwise sets it with hyphenation up to `options.tolerance`,
 * relaxing that limit only if it must.
 *
 * @param text - The text to lay out
 * @param lineWidth - Width for each line
 * @param measure - Function which is called to measure each word or space in the input
 * @param hyphenate - Function which is called to split words at possible
 * hyphenation points
 * @param options - Spacing, penalties and tolerances; TeX's values unless set
 */
export function layoutText(
  text: string,
  lineWidth: number | number[],
  measure: (word: string) => number,
  hyphenate: (word: string) => string[],
  options: Partial<TypesettingOptions> = {},
) {
  const opts = { ...TEX_DEFAULTS, ...options };
  const demerits = {
    doubleHyphenPenalty: opts.doubleHyphenPenalty,
    adjacentLooseTightPenalty: opts.adjacentLooseTightPenalty,
  };

  let items: TextInputItem[];
  let breakpoints;
  let positions: PositionedItem[];

  if (opts.pretolerance >= 0) {
    try {
      items = layoutItemsFromString(text, measure, undefined, opts);
      breakpoints = breakLines(items, lineWidth, {
        ...demerits,
        maxAdjustmentRatio: badnessToAdjustmentRatio(opts.pretolerance),
      });
      positions = positionItems(items, lineWidth, breakpoints);
      return { items, breakpoints, positions };
    } catch (e) {
      if (!(e instanceof MaxAdjustmentExceededError)) {
        throw e;
      }
    }
  }

  items = layoutItemsFromString(text, measure, hyphenate, opts);
  breakpoints = breakLines(items, lineWidth, {
    ...demerits,
    initialMaxAdjustmentRatio: badnessToAdjustmentRatio(opts.tolerance),
  });
  positions = positionItems(items, lineWidth, breakpoints);

  return { items, breakpoints, positions };
}

/**
 * Spacing, penalties and tolerances used to set a paragraph. The defaults are TeX's (plain TeX and
 * LaTeX use the same values), so that paragraphs are set as TeX would set them.
 */
export interface TypesettingOptions {
  /**
   * How far an interword space may stretch, as a fraction of its natural width. TeX's fonts give
   * about 1/2.
   */
  spaceStretch: number;

  /**
   * How far an interword space may shrink, as a fraction of its natural width. TeX's fonts give
   * about 1/3.
   */
  spaceShrink: number;

  /** Cost of breaking a line at a hyphenation point (TeX's `\hyphenpenalty`). */
  hyphenPenalty: number;

  /**
   * Cost of breaking a line after a hyphen or dash that is already in the text (TeX's
   * `\exhyphenpenalty`). No further hyphen is added at such a break.
   */
  explicitHyphenPenalty: number;

  /** Demerits for two consecutive lines that end at hyphens (TeX's `\doublehyphendemerits`). */
  doubleHyphenPenalty: number;

  /**
   * Demerits for adjacent lines whose spacing differs by more than one fitness class, such as a
   * tight line next to a loose one (TeX's `\adjdemerits`).
   */
  adjacentLooseTightPenalty: number;

  /**
   * The badness each line may have in the first pass, which sets the paragraph without hyphenation
   * (TeX's `\pretolerance`). A negative value skips this pass, so that hyphenation is always
   * considered.
   */
  pretolerance: number;

  /**
   * The badness each line may have in the pass with hyphenation (TeX's `\tolerance`). If the
   * paragraph cannot be set within it, the limit is relaxed until it can, much as TeX's
   * `\emergencystretch` allows.
   */
  tolerance: number;
}

/** TeX's values for the options of {@link TypesettingOptions}. */
export const TEX_DEFAULTS: Readonly<TypesettingOptions> = Object.freeze({
  spaceStretch: 1 / 2,
  spaceShrink: 1 / 3,
  hyphenPenalty: 50,
  explicitHyphenPenalty: 50,
  doubleHyphenPenalty: 10000,
  adjacentLooseTightPenalty: 10000,
  pretolerance: 100,
  tolerance: 200,
});

/**
 * Convert a TeX badness to the adjustment ratio `r` at which a line reaches it, since TeX's
 * badness is approximately `100 * r^3`.
 */
export function badnessToAdjustmentRatio(badness: number) {
  return Math.cbrt(badness / 100);
}

/**
 * Whitespace at which a line may break. No-break spaces (U+00A0, U+2007 and U+202F) and the
 * zero-width no-break space (U+FEFF) are not included: they keep the words on either side of them
 * together, as they do in the browser's own line breaking.
 */
export const BREAKABLE_SPACE = /([^\S   ﻿]+)/;

/** Return `true` if `text` begins with whitespace at which a line may break. */
export function isBreakableSpace(text: string) {
  return /^[^\S   ﻿]/.test(text);
}

/**
 * Split a word after each hyphen or dash it already contains that follows a letter or a digit,
 * eg. "well-known" into "well-" and "known". A line may break at these points without a hyphen
 * being added.
 */
export function splitAtExplicitHyphens(word: string): string[] {
  return word.split(/(?<=[\p{L}\p{N}][-‐–—])(?=\S)/u);
}

/** Return `true` if `text` ends with a hyphen or dash. */
export function endsWithHyphen(text: string) {
  return /[-‐–—]$/.test(text);
}

/**
 * Typesetting refinements in the manner of the microtype package for LaTeX, which `justifyContent`
 * applies after lines have been broken when enabled.
 */
export interface MicrotypeOptions {
  /**
   * The most letter spacing that a line may add or remove per character, as a fraction of the
   * font size. Like microtype's font expansion, this lets word spaces vary less from line to line.
   */
  maxLetterSpacing: number;

  /**
   * The share of each line's extra or missing space that letter spacing takes up, before the rest
   * goes to the spaces between words.
   */
  letterSpacingShare: number;

  /**
   * How far characters at the end of a line hang into the right margin, as a fraction of their
   * width (microtype's character protrusion). Hanging punctuation and hyphens makes the margin look
   * straight.
   */
  protrusion: Record<string, number>;
}

/** Values for {@link MicrotypeOptions} modelled on microtype's defaults. */
export const MICROTYPE_DEFAULTS: Readonly<MicrotypeOptions> = Object.freeze({
  maxLetterSpacing: 0.012,
  letterSpacingShare: 0.5,
  protrusion: Object.freeze({
    '.': 0.7,
    ',': 0.7,
    ':': 0.5,
    ';': 0.5,
    '!': 0.2,
    '?': 0.2,
    '-': 0.7,
    '‐': 0.7,
    '–': 0.3,
    '—': 0.2,
    "'": 0.7,
    '’': 0.7,
    '"': 0.5,
    '”': 0.5,
  }) as Record<string, number>,
});

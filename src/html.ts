import {
  breakLines,
  forcedBreak,
  lineContentStart,
  InputItem,
  MaxAdjustmentExceededError,
  Box,
  Glue,
  PARAGRAPH_START,
  Penalty,
} from './layout';
import { textNodesInRange } from './util/range';
import DOMTextMeasurer from './util/dom-text-measurer';
import { hyphenateSegment } from './helpers';
import {
  TypesettingOptions,
  MicrotypeOptions,
  TEX_DEFAULTS,
  MICROTYPE_DEFAULTS,
  BREAKABLE_SPACE,
  badnessToAdjustmentRatio,
  isBreakableSpace,
  splitAtExplicitHyphens,
} from './typesetting';

const NODE_TAG = 'insertedByTexLinebreak';

/**
 * The inline `white-space` of each element that `justifyContent` has set to `nowrap`, so that
 * `unjustifyContent` can restore it.
 */
const originalWhiteSpace = new WeakMap<HTMLElement, string>();

interface NodeOffset {
  node: Node;
  start: number;
  end: number;
}

type DOMBox = Box & NodeOffset;
type DOMGlue = Glue & NodeOffset;
type DOMPenalty = Penalty & NodeOffset;
type DOMItem = DOMBox | DOMGlue | DOMPenalty;

function setRangeStartAtItem(r: Range, item: DOMItem) {
  if (item.node instanceof Text) {
    r.setStart(item.node, item.start);
    return;
  }

  const parent = item.node.parentNode;
  if (!parent) {
    r.setStart(item.node, item.start);
    return;
  }

  const childIndex = Array.prototype.indexOf.call(parent.childNodes, item.node);
  if (childIndex === -1) {
    r.setStart(item.node, item.start);
    return;
  }

  r.setStart(parent, childIndex);
}

function lineStartItem(items: DOMItem[], breakpoint: number, nextBreakpoint: number) {
  const startIndex = lineContentStart(items, breakpoint, nextBreakpoint);
  return startIndex <= nextBreakpoint ? items[startIndex] : null;
}

function isolateRangeStart(r: Range) {
  const { startContainer, startOffset } = r;
  if (startContainer instanceof Text && startOffset > 0 && startOffset < startContainer.length) {
    const remainder = startContainer.splitText(startOffset);
    r.setStart(remainder, 0);
  }
}

/**
 * Add layout items for `node` to `items`.
 */
function addItemsForTextNode(
  items: DOMItem[],
  node: Text,
  measureFn: (context: Element, word: string) => number,
  hyphenateFn: ((word: string) => string[]) | undefined,
  opts: TypesettingOptions,
) {
  const text = node.nodeValue!;
  const el = node.parentNode! as Element;

  const spaceWidth = measureFn(el, ' ');
  const stretch = spaceWidth * opts.spaceStretch;
  const shrink = spaceWidth * opts.spaceShrink;
  const hyphenWidth = measureFn(el, '-');

  const chunks = text.split(BREAKABLE_SPACE).filter((w) => w.length > 0);
  let textOffset = 0;

  chunks.forEach((w) => {
    if (isBreakableSpace(w)) {
      const glue: DOMGlue = {
        type: 'glue',
        width: spaceWidth,
        shrink,
        stretch,
        node,
        start: textOffset,
        end: textOffset + w.length,
      };
      items.push(glue);
      textOffset += w.length;
      return;
    }

    const segments = splitAtExplicitHyphens(w);
    segments.forEach((segment, s) => {
      const pieces = hyphenateSegment(segment, hyphenateFn);
      pieces.forEach((c, i) => {
        const box: DOMBox = {
          type: 'box',
          width: measureFn(el, c),
          node,
          start: textOffset,
          end: textOffset + c.length,
        };
        textOffset += c.length;
        items.push(box);
        if (i < pieces.length - 1) {
          const hyphen: DOMPenalty = {
            type: 'penalty',
            width: hyphenWidth,
            cost: opts.hyphenPenalty,
            flagged: true,
            node,
            start: textOffset,
            end: textOffset,
          };
          items.push(hyphen);
        }
      });
      if (s < segments.length - 1) {
        // A break after a hyphen or dash already in the text adds nothing to the line.
        const explicitHyphen: DOMPenalty = {
          type: 'penalty',
          width: 0,
          cost: opts.explicitHyphenPenalty,
          flagged: true,
          node,
          start: textOffset,
          end: textOffset,
        };
        items.push(explicitHyphen);
      }
    });
  });
}

/**
 * Add layout items for `element` and its descendants to `items`.
 */
function addItemsForElement(
  items: DOMItem[],
  element: Element,
  measureFn: (context: Element, word: string) => number,
  hyphenateFn: ((word: string) => string[]) | undefined,
  opts: TypesettingOptions,
) {
  const {
    display,
    width,
    paddingLeft,
    paddingRight,
    marginLeft,
    marginRight,
    borderLeftWidth,
    borderRightWidth,
  } = getComputedStyle(element);

  if (display === 'inline') {
    // Add box for margin/border/padding at start of box.
    const leftMargin =
      parseFloat(marginLeft!) + parseFloat(borderLeftWidth!) + parseFloat(paddingLeft!);
    if (leftMargin > 0) {
      items.push({ type: 'box', width: leftMargin, node: element, start: 0, end: 0 });
    }

    // Add items for child nodes.
    addItemsForNode(items, element, measureFn, hyphenateFn, opts, false);

    // Add box for margin/border/padding at end of box.
    const rightMargin =
      parseFloat(marginRight!) + parseFloat(borderRightWidth!) + parseFloat(paddingRight!);
    if (rightMargin > 0) {
      const length = element.childNodes.length;
      items.push({ type: 'box', width: rightMargin, node: element, start: length, end: length });
    }
  } else {
    // Treat this item as an opaque box.
    items.push({
      type: 'box',
      width: parseFloat(width!),
      node: element,
      start: 0,
      end: 1,
    });
  }
}

/**
 * Add layout items for input to `breakLines` for `node` to `items`.
 *
 * This function, `addItemsForTextNode` and `addItemsForElement` take an
 * existing array as a first argument to avoid allocating a large number of
 * small arrays.
 */
function addItemsForNode(
  items: DOMItem[],
  node: Node,
  measureFn: (context: Element, word: string) => number,
  hyphenateFn: ((word: string) => string[]) | undefined,
  opts: TypesettingOptions,
  addParagraphEnd = true,
) {
  const children = Array.from(node.childNodes);

  children.forEach((child) => {
    if (child instanceof Text) {
      addItemsForTextNode(items, child, measureFn, hyphenateFn, opts);
    } else if (child instanceof Element) {
      addItemsForElement(items, child, measureFn, hyphenateFn, opts);
    }
  });

  if (addParagraphEnd) {
    const end = node.childNodes.length;

    // Add a synthetic glue that aborbs any left-over space at the end of the
    // last line.
    items.push({ type: 'glue', width: 0, shrink: 0, stretch: 1000, node, start: end, end });

    // Add a forced break to end the paragraph.
    items.push({ ...forcedBreak(), node, start: end, end });
  }
}

function elementLineWidth(el: HTMLElement) {
  const { width, boxSizing, paddingLeft, paddingRight } = getComputedStyle(el);
  let w = parseFloat(width!);
  if (boxSizing === 'border-box') {
    w -= parseFloat(paddingLeft!);
    w -= parseFloat(paddingRight!);
  }
  return w;
}

/**
 * Calculate the actual width of each line and the number of spaces that can be
 * stretched or shrunk to adjust the width.
 */
function lineWidthsAndGlueCounts(items: InputItem[], breakpoints: number[]) {
  const widths: number[] = [];
  const glueCounts: number[] = [];

  for (let b = 0; b < breakpoints.length - 1; b++) {
    let actualWidth = 0;
    let glueCount = 0;

    const start = lineContentStart(
      items,
      b === 0 ? PARAGRAPH_START : breakpoints[b],
      breakpoints[b + 1],
    );
    for (let p = start; p <= breakpoints[b + 1]; p++) {
      const item = items[p];
      if (item.type === 'box') {
        actualWidth += item.width;
      } else if (item.type === 'glue' && p !== start && p !== breakpoints[b + 1]) {
        actualWidth += item.width;
        ++glueCount;
      } else if (item.type === 'penalty' && p === breakpoints[b + 1]) {
        actualWidth += item.width;
      }
    }

    widths.push(actualWidth);
    glueCounts.push(glueCount);
  }

  return [widths, glueCounts];
}

/**
 * Mark a node as having been created by `justifyContent`.
 */
function tagNode(node: Node) {
  (node as any)[NODE_TAG] = true;
}

/**
 * Return `true` if `node` was created by `justifyContent`.
 */
function isTaggedNode(node: Node) {
  return node.hasOwnProperty(NODE_TAG);
}

/**
 * Return all descendants of `node` created by `justifyContent`.
 */
function taggedChildren(node: Node): Node[] {
  const children = [];
  for (let i = 0; i < node.childNodes.length; i++) {
    const child = node.childNodes[i];
    if (isTaggedNode(child)) {
      children.push(child);
    }
    if (child.childNodes.length > 0) {
      children.push(...taggedChildren(child));
    }
  }
  return children;
}

function isTextOrInlineElement(node: Node) {
  if (node instanceof Text) {
    return true;
  } else if (node instanceof Element) {
    const style = getComputedStyle(node);
    return style.display === 'inline';
  } else {
    return false;
  }
}

/**
 * Wrap text nodes in a range and adjust the inter-word and letter spacing.
 *
 * A no-break space joins words rather than separating them, so it keeps its natural width.
 *
 * @param texts - The text nodes on the line, from `textNodesInRange`
 * @param wordSpacing - The additional spacing to add between words in pixels
 * @param letterSpacing - The additional spacing to add between letters in pixels
 */
function setLineSpacing(texts: Text[], wordSpacing: number, letterSpacing = 0) {
  const wrappers: HTMLElement[] = [];
  for (let t of texts) {
    const wrapper = document.createElement('span');
    tagNode(wrapper);
    wrapper.style.wordSpacing = `${wordSpacing}px`;
    if (letterSpacing !== 0) {
      wrapper.style.letterSpacing = `${letterSpacing}px`;
    }
    t.parentNode!.replaceChild(wrapper, t);
    wrapper.appendChild(t);
    wrappers.push(wrapper);

    if (wordSpacing !== 0 && t.nodeValue!.includes('\u00a0')) {
      const parts = t.nodeValue!.split('\u00a0');
      const frag = document.createDocumentFragment();
      parts.forEach((part, i) => {
        if (i > 0) {
          const nbsp = document.createElement('span');
          tagNode(nbsp);
          nbsp.style.wordSpacing = '0px';
          nbsp.textContent = '\u00a0';
          frag.appendChild(nbsp);
        }
        if (part) {
          frag.appendChild(document.createTextNode(part));
        }
      });
      // The new text nodes are not tagged: `unjustifyContent` joins them up again.
      wrapper.replaceChild(frag, t);
    }
  }
  return wrappers;
}

/**
 * Reverse the changes made to an element by `justifyContent`.
 */
export function unjustifyContent(el: HTMLElement) {
  // Find and remove all elements inserted by `justifyContent`.
  const tagged = taggedChildren(el);
  for (let node of tagged) {
    const parent = node.parentNode!;
    const children = Array.from(node.childNodes);
    children.forEach((child) => {
      parent.insertBefore(child, node);
    });
    parent.removeChild(node);
  }

  // Re-join text nodes that were split by `justifyContent`.
  el.normalize();

  // Let the browser wrap the text again. Without this the content would run on as a single line,
  // and when `justifyContent` measures the element again, that line could widen a container sized
  // to its content (a grid column of `1fr`, say), so that the new lines were set for that width.
  if (originalWhiteSpace.has(el)) {
    el.style.whiteSpace = originalWhiteSpace.get(el)!;
    originalWhiteSpace.delete(el);
  }
}

interface ElementBreakpoints {
  el: HTMLElement;
  items: DOMItem[];
  breakpoints: number[];
  lineWidth: number;
}

/**
 * Options for `justifyContent`: TeX's spacing, penalties and tolerances, and the optional
 * refinements of the microtype package.
 */
export interface JustifyOptions extends TypesettingOptions {
  /**
   * Apply letter spacing and character protrusion after breaking lines, in the manner of the
   * microtype package for LaTeX. `true` uses `MICROTYPE_DEFAULTS`. Off unless set.
   */
  microtype: boolean | Partial<MicrotypeOptions>;
}

/**
 * Justify an existing paragraph.
 *
 * Justify the contents of `elements`, using `hyphenateFn` to apply hyphenation if
 * necessary. As TeX does, a paragraph is first set without hyphenation, accepting lines up to the
 * badness `options.pretolerance`, and otherwise with hyphenation up to `options.tolerance`, which
 * is relaxed only if it must be.
 *
 * To justify multiple paragraphs, it is more efficient to call `justifyContent`
 * once with all the elements to be processed, than to call `justifyContent`
 * separately for each element. Passing a list allows `justifyContent` to
 * optimize DOM manipulations.
 */
export function justifyContent(
  elements: HTMLElement | HTMLElement[],
  hyphenateFn?: (word: string) => string[],
  options: Partial<JustifyOptions> = {},
) {
  const { microtype: microtypeOption, ...typesetting } = options;
  const opts: TypesettingOptions = { ...TEX_DEFAULTS, ...typesetting };
  const microtype: MicrotypeOptions | null = microtypeOption
    ? { ...MICROTYPE_DEFAULTS, ...(microtypeOption === true ? {} : microtypeOption) }
    : null;
  const demerits = {
    doubleHyphenPenalty: opts.doubleHyphenPenalty,
    adjacentLooseTightPenalty: opts.adjacentLooseTightPenalty,
  };

  // To avoid layout thrashing, we batch DOM layout reads and writes in this
  // function. ie. we first measure the available width and compute linebreaks
  // for all elements and then afterwards modify all the elements.

  if (!Array.isArray(elements)) {
    elements = [elements];
  }

  // Undo the changes made by any previous justification of this content.
  elements.forEach((el) => {
    unjustifyContent(el);
  });

  // Calculate line-break positions given current element width and content.
  const measurer = new DOMTextMeasurer();
  const measure = measurer.measure.bind(measurer);

  const elementBreaks: ElementBreakpoints[] = [];
  elements.forEach((el) => {
    const lineWidth = elementLineWidth(el);
    let items: DOMItem[] = [];
    let breakpoints: number[] | null = null;
    if (opts.pretolerance >= 0) {
      // First try without hyphenation, accepting lines up to the badness `pretolerance`.
      addItemsForNode(items, el, measure, undefined, opts);
      try {
        breakpoints = breakLines(items, lineWidth, {
          ...demerits,
          maxAdjustmentRatio: badnessToAdjustmentRatio(opts.pretolerance),
        });
      } catch (e) {
        if (!(e instanceof MaxAdjustmentExceededError)) {
          throw e;
        }
      }
    }
    if (!breakpoints) {
      // Then with hyphenation, up to the badness `tolerance`, relaxed only if needed.
      items = [];
      addItemsForNode(items, el, measure, hyphenateFn, opts);
      breakpoints = breakLines(items, lineWidth, {
        ...demerits,
        initialMaxAdjustmentRatio: badnessToAdjustmentRatio(opts.tolerance),
      });
    }
    elementBreaks.push({ el, items, breakpoints, lineWidth });
  });

  // Insert line-breaks and adjust inter-word spacing.
  elementBreaks.forEach(({ el, items, breakpoints, lineWidth }) => {
    const [actualWidths, glueCounts] = lineWidthsAndGlueCounts(items, breakpoints);

    // Create a `Range` for each line. We create the ranges before modifying the
    // contents so that node offsets in `items` are still valid at the point when
    // we create the Range.
    const endsWithHyphen: boolean[] = [];
    const lineRanges: Range[] = [];
    const visibleLineWidths: number[] = [];
    const visibleGlueCounts: number[] = [];
    for (let b = 1; b < breakpoints.length; b++) {
      const breakpoint = breakpoints[b];
      const startItem = lineStartItem(
        items,
        b > 1 ? breakpoints[b - 1] : PARAGRAPH_START,
        breakpoint,
      );
      if (!startItem) {
        continue;
      }

      const breakItem = items[breakpoint];
      const r = document.createRange();
      setRangeStartAtItem(r, startItem);
      r.setEnd(breakItem.node, breakItem.start);
      lineRanges.push(r);
      endsWithHyphen.push(breakItem.type === 'penalty' && breakItem.flagged && breakItem.width > 0);
      visibleLineWidths.push(actualWidths[b - 1]);
      visibleGlueCounts.push(glueCounts[b - 1]);
    }

    // Disable automatic line wrap. `unjustifyContent` restores the previous value.
    if (!originalWhiteSpace.has(el)) {
      originalWhiteSpace.set(el, el.style.whiteSpace);
    }
    el.style.whiteSpace = 'nowrap';

    // Insert linebreaks.
    lineRanges.forEach((r, i) => {
      if (i === 0) {
        return;
      }
      const brEl = document.createElement('br');
      tagNode(brEl);

      // Insert linebreak. The browser will automatically adjust subsequent
      // ranges.
      r.insertNode(brEl);

      r.setStart(brEl.nextSibling!, 0);
    });

    // Adjust inter-word spacing on each line and add hyphenation if needed.
    const fontSize = parseFloat(getComputedStyle(el).fontSize);
    lineRanges.forEach((r, i) => {
      isolateRangeStart(r);

      const spaceDiff = lineWidth - visibleLineWidths[i];
      const glueCount = visibleGlueCounts[i];
      let wordSpacing = spaceDiff / glueCount;
      let letterSpacing = 0;

      // If this is the final line and the natural spacing between words does
      // not need to be compressed, then don't try to expand the spacing to fill
      // the line.
      const isFinalLine = i === lineRanges.length - 1;
      if (isFinalLine && wordSpacing >= 0) {
        return;
      }

      // Collect all text nodes in range, skipping any non-inline elements and
      // their children because those are treated as opaque blocks by the line-
      // breaking step.
      const texts = textNodesInRange(r, isTextOrInlineElement);

      if (microtype && !isFinalLine) {
        // Characters on the line, counting each run of spaces once since the browser collapses it.
        const visible = Array.from(
          r
            .toString()
            .trim()
            .replace(/[^\S\u00a0\u2007\u202f\ufeff]+/g, ' '),
        );
        if (endsWithHyphen[i]) {
          visible.push('-');
        }
        const lastChar = visible[visible.length - 1] ?? '';
        const lastText = texts[texts.length - 1];
        const context = (lastText?.parentNode as Element | null) ?? el;
        const hang =
          (microtype.protrusion[lastChar] ?? 0) * (lastChar ? measure(context, lastChar) : 0);
        const slack = spaceDiff + hang;

        // Letter spacing follows every character, but only the gaps before the last one move it.
        const gaps = Math.max(visible.length - 1, 0);
        const limit = microtype.maxLetterSpacing * fontSize;
        const clamp = (x: number) => Math.max(-limit, Math.min(limit, x));
        if (gaps > 0) {
          letterSpacing = clamp(
            ((glueCount > 0 ? microtype.letterSpacingShare : 1) * slack) / gaps,
          );
        }
        wordSpacing = glueCount > 0 ? (slack - letterSpacing * gaps) / glueCount : 0;
      }

      const wrappers = setLineSpacing(
        texts,
        Number.isFinite(wordSpacing) ? wordSpacing : 0,
        letterSpacing,
      );
      if (endsWithHyphen[i] && wrappers.length > 0) {
        const hyphen = document.createTextNode('-');
        tagNode(hyphen);
        wrappers[wrappers.length - 1].appendChild(hyphen);
      }
    });
  });
}

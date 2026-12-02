# tex-linebreak, with TeX's settings

This is a fork of Robert Knight's [tex-linebreak](https://github.com/robertknight/tex-linebreak). The
line breaking is the same Knuth–Plass algorithm, but paragraphs are now set with TeX's own parameters,
two bugs are fixed, and `justifyContent` can apply refinements in the manner of LaTeX's
[microtype](https://ctan.org/pkg/microtype) package.

## What this fork changes

- **TeX's defaults.** The library let an interword space shrink to 3 px and stretch to twice its width
  in the first pass, which it tried before any hyphenation, and it charged nothing for consecutive
  hyphenated lines or for a tight line next to a loose one. The defaults are now TeX's (`TEX_DEFAULTS`):

  | Option | Default | TeX |
  |---|---|---|
  | `spaceStretch`, `spaceShrink` | 1/2 and 1/3 of a space | the interword glue of TeX's fonts |
  | `hyphenPenalty`, `explicitHyphenPenalty` | 50 | `\hyphenpenalty`, `\exhyphenpenalty` |
  | `doubleHyphenPenalty` | 10000 | `\doublehyphendemerits` |
  | `adjacentLooseTightPenalty` | 10000 | `\adjdemerits` |
  | `pretolerance` | 100 (a negative value skips the pass without hyphenation) | `\pretolerance` |
  | `tolerance` | 200, relaxed only if no breaks meet it | `\tolerance` |

  `justifyContent`, `layoutItemsFromString` and `layoutText` take these as a final `options` argument.
- **No-break spaces keep words together.** Text used to be split at every `\s`, so U+00A0 was a
  break point. No-break spaces (U+00A0, U+2007, U+202F) now join the words on either side.
- **No doubled hyphens.** A line may break after a hyphen or dash already in the text (as TeX's
  `\exhyphenpenalty` breaks do), and no second hyphen is added. Before, a hyphenator that split
  "1.4B-parameter" after its hyphen produced "1.4B--".
- **Microtype, if asked for.** `justifyContent(elements, hyphenate, { microtype: true })` adjusts
  letter spacing by up to 1.2% of the font size per character, taking up to half of each line's slack,
  so that word spaces vary less (like font expansion). It also lets punctuation and hyphens at the end
  of a line hang into the margin (character protrusion). `MICROTYPE_DEFAULTS` lists the amounts. Pass
  an object instead of `true` to change them.

```js
import enUsPatterns from 'hyphenation.en-us';
import { createHyphenator, justifyContent } from 'tex-linebreak';

const hyphenate = createHyphenator(enUsPatterns);
justifyContent(Array.from(document.querySelectorAll('p')), hyphenate, { microtype: true });
```

The rest of this README is the original project's.

---

# tex-linebreak

![npm version](https://img.shields.io/npm/v/tex-linebreak.svg)

_tex-linebreak_ is a JavaScript library for laying out justified text as you
would find in a newspaper, book or technical paper. It implements the
Knuth-Plass line-breaking algorithm, as used by TeX.

## Introduction

Most text on the web is presented with "ragged-right" margins, as opposed to
the justified text you would find in eg. a scientific paper or newspaper.
Text can be justified in web pages using `text-align: justify`.
However this option alone tends to result in large&nbsp;&nbsp;&nbsp;spaces
&nbsp;&nbsp;&nbsp;between words which is distracting to read. This is due to the
use of "first fit" line-breaking algorithms where the browser considers only the
current line when finding the next breakpoint. Some browsers support hyphenation
via `hyphens: auto` which reduces this effect. However the first-fit approach
can still produce wide lines and it can also produce more hyphenated lines than
necessary.

The Knuth-Plass algorithm on the other hand optimizes the spacing between words
over the whole paragraph, seeking to minimize the overall "badness" of the
layout. This factor depends on the amount by which spaces have been shrunk or
stretched and the number of hyphenated lines. The benefits of this approach are
greater when rendering narrower columns of text (eg. on small screens).

This table compares the same text rendered in the same environment (font, font
size, device width, margins) using CSS justification, CSS justification +
hyphenation and this library:

<table>
  <tr>
    <td>Safari: text-align: justify</td>
    <td>Chrome: text-align: justify; hyphens: auto</td>
    <td>_tex-linebreak_</td>
  </tr>
  <tr>
    <td><img width="200" src="images/bigint-safari-justify.png"></td>
    <td><img width="200" src="images/bigint-chrome-justify-hyphens.png"></td>
    <td><img width="200" src="images/bigint-tex-linebreak.png"></td>
  </tr>
  <tr>
    <td>CSS justification produces large spaces on the second and penultimate
        lines.</td>
    <td>Enabling hyphenation using `hyphens: auto` in browsers that support it
        (as of 2018-04-07 this appears to be only Chrome) produces better
        output but still produces wide lines.</td>
    <td>The TeX algorithm in contrast hyphenates fewer lines and avoids
        excessive spacing between words.</td>
  </tr>
</table>

_tex-linebreak_ has no dependencies on a particular JS environment (browser,
Node) or render target (`<canvas>`, HTML elements, PDF).

## Try it out

The easiest way to see what the library can do is to [install the bookmarklet](
src/demos/bookmarklet.js) and activate it on an existing web page, such as this
[Medium article](https://medium.com/@parismarx/ubers-unrealistic-plan-for-flying-cars-6c9569d6fa8b).

It will justify and apply hyphenation to the content of any paragraph (`<p>`)
elements on the page. The difference is more beneficial on smaller screens,
so try in your browser's responsive design mode.

Note that the bookmarklet does not work on sites that use
[Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP)
to restrict where scripts can be loaded from.

## Usage

First, add the _tex-linebreak_ package to your dependencies:

```sh
npm install tex-linebreak
```

The library has low-level APIs which implement the core line-breaking and
positioning algorithm, as well as higher-level APIs that provide a convenient
way to justify existing HTML content.

### Low-level APIs

The low-level APIs `breakLines` and `positionItems` work with generic "box"
(typeset material), "glue" (spaces with flexible sizing) and "penalty" items.
Typically "boxes" are words, "glue" items are spaces and "penalty" items
represent hyphenation points or the end of a paragraph. However you can use them
to lay out arbitrary content.

```js
import { layoutItemsFromString, breakLines, positionItems } from 'tex-linebreak';

// Convert your text to a set of "box", "glue" and "penalty" items used by the
// line-breaking process.
//
// "Box" items are things (typically words) to typeset.
// "Glue" items are spaces that can stretch or shrink or be a breakpoint.
// "Penalty" items are possible breakpoints (hyphens, end of a paragraph etc.).
//
// `layoutItemsFromString` is a helper that takes a string and a function to
// measure the width of a piece of that string and returns a suitable set of
// items.
const measureText = text => text.length * 5;
const items = layoutItemsFromString(yourText, measureText);

// Find where to insert line-breaks in order to optimally lay out the text.
const lineWidth = 200;
const breakpoints = breakLines(items, lineWidth)

// Compute the (xOffset, line number) at which to draw each box item.
const positionedItems = positionItems(items, lineWidth, breakpoints);

positionedItems.forEach(pi => {
  const item = items[pi.item];

  // Add code to draw `item.text` at `(box.xOffset, box.line)` to whatever output
  // you want, eg. `<canvas>`, HTML elements with spacing created using CSS,
  // WebGL, ...
});
```

### High-level APIs

The high-level APIs provide convenience methods for justifying content in
existing HTML elements and laying out justified lines for rendering to HTML,
canvas or other outputs. This includes support for hyphenation using the
[hypher](https://github.com/bramstein/hypher) library.

#### Justifying existing HTML content

The contents of an existing HTML element can be justified using the
`justifyContent` function.

```js
import enUsPatterns from 'hyphenation.en-us';
import { createHyphenator, justifyContent } from 'tex-linebreak';

const hyphenate = createHyphenator(enUsPatterns);
const paragraphs = Array.from(document.querySelectorAll('p'));
justifyContent(paragraphs, hyphenate);
```

After an element is justified, its layout will remain fixed until `justifyContent`
is called again. In order to re-justify content in response to window size
changes or other events, your code will need to listen for the appropriate
events and re-invoke `justifyContent`.

#### Rendering text

For rendering justified text into a variety of targets (HTML, canvas, SVG,
WebGL etc.), the `layoutText` helper can be used to lay out justifed text and
obtain the positions which each word should be drawn at.

```js
import { createHyphenator, layoutText } from 'tex-linebreak';

import enUsPatterns from 'hyphenation.en-us';

const hyphenate = createHyphenator(enUsPatterns);
const measure = word => word.length * 5;

const { items, positions } = layoutText(text, lineWidth, measure, hyphenate);

positions.forEach(pos => {
  // Draw text as in the above example for the low-level APIs
});
```

## API reference

The source files in [src/](src/) have documentation in the form of TypeScript
annotations.

## Examples

For working code showing different ways to use this library, see [the
demos](src/demos/). You can build and run the demos using:

```sh
git clone https://github.com/robertknight/tex-linebreak.git
cd tex-linebreak
yarn
yarn dev
```

The test suite runs in a real Chromium browser via Playwright. Install the
browser once, then run the tests:

```sh
yarn playwright install chromium
yarn test
```

## Caveats

The library currently has a number of caveats:

- It is [not aware of floated content](https://github.com/robertknight/tex-linebreak/issues/1)
  which can affect the available space in a paragraph to lay out text into.
  In the presence of floats lines can exceed the width of the paragraph.
- Justification of existing HTML content relies on modifying the DOM to insert
  linebreaks and wrap text nodes in order to adjust inter-word spacing on each
  line. This can be in slow in large documents. Test it on your content to
  decide whether the overhead is acceptable for your use case. Also limit the
  number of elements which you apply justification to.

## References

[1] D. E. Knuth and M. F. Plass, “[Breaking paragraphs into lines](http://www.eprg.org/G53DOC/pdfs/knuth-plass-breaking.pdf),” Softw. Pract. Exp., vol. 11, no. 11, pp. 1119–1184, Nov. 1981.

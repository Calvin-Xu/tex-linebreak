import { assert, describe, it, beforeEach, afterEach } from 'vitest';
import enUsPatterns from 'hyphenation.en-us';

import { justifyContent, unjustifyContent } from '../src/html';
import { createHyphenator } from '../src/hyphenate';

const hyphenate = createHyphenator(enUsPatterns);

function extractLines(el: HTMLElement) {
  const tmpEl = document.createElement('span');
  tmpEl.innerHTML = el.innerHTML.replace(/<br>/g, '--');
  return tmpEl.textContent!.split('--').map((s) => s.trim());
}

function stripSpacing(el: HTMLElement) {
  const spans = Array.from(el.querySelectorAll('span'));
  spans.forEach((s) => (s.style.wordSpacing = ''));
}

function trimLineSpans(spans: HTMLElement[]) {
  spans.forEach((span) => {
    const text = span.childNodes[0];
    text.nodeValue = text.nodeValue!.trim();
  });
}

describe('html', () => {
  describe('justifyContent', () => {
    let para: HTMLParagraphElement;
    let cleanupEls: HTMLElement[];

    function createParagraph(html: string) {
      const para = document.createElement('p');
      para.innerHTML = html;
      para.style.width = '100px';
      document.body.appendChild(para);
      cleanupEls.push(para);
      return para;
    }

    beforeEach(() => {
      cleanupEls = [];
      para = createParagraph('This is some test content that should be wrapped');
    });

    afterEach(() => {
      cleanupEls.forEach((el) => el.remove());
    });

    it('adds line breaks to existing text', () => {
      justifyContent(para);

      const lines = extractLines(para);
      assert.deepEqual(lines, ['This is some', 'test content', 'that should be', 'wrapped']);
    });

    it('uses word-spacing to adjust lines to fill available space', () => {
      justifyContent(para);
      const spans = Array.from(para.querySelectorAll('span'));

      // Strip trailing space from each line which is not visible and not
      // accounted for when justifying the text, but does count towards the
      // width reported by `getBoundingClientRect`.
      trimLineSpans(spans);
      const lineWidths = spans.map((s) => s.getBoundingClientRect().width);

      // Check that every line is the expected width.
      const expectedWidth = parseInt(getComputedStyle(para).width!);
      assert.deepEqual(
        lineWidths,
        lineWidths.map(() => expectedWidth),
      );

      // Check that this has been achieved by adjusting `word-spacing`.
      spans.forEach((span) => {
        const extraSpacing = parseInt(span.style.wordSpacing!);
        assert.notEqual(extraSpacing, 0);
      });
    });

    it('does not stretch leading whitespace skipped at the start of a line', () => {
      para.textContent = '   This is some test content that should be wrapped';

      justifyContent(para);

      const firstSpan = para.querySelector('span')!;
      assert.isFalse(firstSpan.textContent!.startsWith(' '));
    });

    it("disables the browser's own line wrapping", () => {
      justifyContent(para);
      assert.equal(para.style.whiteSpace, 'nowrap');
    });

    it('does not add unnecessary spacing to final line', () => {
      justifyContent(para);

      const lastChild = para.childNodes[para.childNodes.length - 1];
      assert.equal(lastChild.nodeType, Node.TEXT_NODE);
      assert.equal(lastChild.nodeValue!, 'wrapped');
    });

    it('can re-justify already-justified content', () => {
      justifyContent(para);
      const firstResult = para.innerHTML;
      justifyContent(para);
      const secondResult = para.innerHTML;

      assert.equal(firstResult, secondResult);
    });

    it('re-justifies to the new width of a column that is sized to its content', () => {
      // A grid column of \`1fr\` cannot shrink below its content. If the paragraph kept
      // \`white-space: nowrap\` while it was measured again, its unbroken text would hold the
      // column at the old width (or widen it), and the lines would be set for that width.
      const grid = document.createElement('div');
      grid.style.display = 'grid';
      grid.style.gridTemplateColumns = '1fr';
      grid.style.width = '300px';
      document.body.appendChild(grid);
      cleanupEls.push(grid);
      const p = document.createElement('p');
      p.textContent = 'This is some test content that should be wrapped and wrapped again';
      grid.appendChild(p);

      justifyContent(p);
      grid.style.width = '120px';
      justifyContent(p);

      assert.isAtMost(p.getBoundingClientRect().width, 120);
      const range = document.createRange();
      range.selectNodeContents(p);
      const right = Math.max(...Array.from(range.getClientRects()).map((r) => r.right));
      assert.isAtMost(right, grid.getBoundingClientRect().right + 1);
    });

    it('removes existing hyphens that are no longer needed when re-justifying text', () => {
      const text = 'Content with longwords thatdefinitely needshyphenation';
      para.textContent = text;

      justifyContent(para, hyphenate);
      assert.notEqual(para.textContent, text, 'did not insert hyphens');

      para.style.width = '400px';
      justifyContent(para, hyphenate);
      assert.equal(para.textContent, text, 'did not remove hyphens');
    });

    it('justifies rich text', () => {
      para.innerHTML = `This is <b>some text</b> with <i>various styles</i>`;

      justifyContent(para);
      stripSpacing(para);

      assert.deepEqual(extractLines(para), ['This is some', 'text with', 'various styles']);
      assert.equal(para.querySelector('b')!.textContent, 'some text');
      assert.equal(para.querySelector('i')!.textContent, 'various styles');
    });

    it('applies hyphenation', () => {
      const hyphenate = (s: string) => s.split('e');

      justifyContent(para, hyphenate);

      const lines = extractLines(para);
      assert.deepEqual(lines, ['This is som', '-e test conte', 'nt that shoul', '-d be wrapped']);
    });

    it('uses correct line width if `box-sizing` is `border-box`', () => {
      para.style.boxSizing = 'border-box';
      para.style.paddingLeft = '15px';
      para.style.paddingRight = '15px';

      justifyContent(para);

      const lines = extractLines(para);
      assert.deepEqual(lines, ['This is', 'some test', 'content that', 'should be', 'wrapped']);
    });

    it('accounts for font style', () => {
      para.style.fontSize = '9px';

      justifyContent(para);

      const lines = extractLines(para);
      assert.deepEqual(lines, ['This is some test content', 'that should be wrapped']);
    });

    it('does not break lines or adjust spacing inside `inline-block` boxes', () => {
      const blockContent = 'This is a lengthy line which should not be wrapped';
      para.innerHTML = `foo
      <span class="block" style="display: inline-block">${blockContent}</span>
      bar`;

      justifyContent(para);

      const blockBox = para.querySelector('.block')!;
      assert.equal(blockBox.innerHTML.trim(), blockContent);
    });

    [
      'marginLeft',
      'borderLeftWidth',
      'paddingLeft',
      'paddingRight',
      'borderRightWidth',
      'marginRight',
    ].forEach((property) => {
      it(`accounts for '${property}' property on inline children`, () => {
        para.innerHTML = 'test with <b>inline child</b> and some other text';
        justifyContent(para);
        const linesBefore = extractLines(para);

        const inlineEl = para.querySelector('b')!;
        inlineEl.style[property as any] = '10px';
        if (property.startsWith('border')) {
          inlineEl.style.borderStyle = 'solid';
        }
        justifyContent(para);
        const linesAfter = extractLines(para);

        // Check that the line breaking changes before and after adding a
        // margin/border/padding to the inline element.
        //
        // Ideally we should check whether the _visible content_ is the same
        // width on each line. That is a bit fiddly at present because some
        // lines may actually be longer but end with invisible whitespace.
        assert.notDeepEqual(linesBefore, linesAfter);
      });
    });

    it('keeps words joined by a no-break space on one line', () => {
      para.innerHTML = 'a b c d e f g h i j k l m n o p In\u00a0Catilinam q r s t u v w';
      justifyContent(para);
      const lines = extractLines(para);
      assert.isTrue(lines.some((l) => l.includes('In\u00a0Catilinam')));
    });

    it('does not add a second hyphen when breaking after a hyphen in the text', () => {
      para.innerHTML = 'tested a well-known example of hyphenated-compound breaking here';
      justifyContent(para, hyphenate);
      assert.notInclude(para.textContent!, '--');
    });

    it('applies letter spacing and protrusion only when microtype is enabled', () => {
      justifyContent(para, hyphenate);
      const plain = Array.from(para.querySelectorAll('span')).filter((s) => s.style.letterSpacing);
      assert.equal(plain.length, 0);

      justifyContent(para, hyphenate, { microtype: true });
      const fontSize = parseFloat(getComputedStyle(para).fontSize);
      const spaced = Array.from(para.querySelectorAll('span')).filter((s) => s.style.letterSpacing);
      assert.isAbove(spaced.length, 0);
      spaced.forEach((s) => {
        assert.isAtMost(Math.abs(parseFloat(s.style.letterSpacing)), 0.012 * fontSize + 1e-9);
      });
    });

    it('lets punctuation at the end of a line hang into the margin with microtype', () => {
      para.style.width = '180px';
      para.innerHTML =
        'One line ends here, and another one follows it, so that a comma or a period may end a line.';
      justifyContent(para, undefined, { microtype: true });
      const right = para.getBoundingClientRect().right;
      const lines = extractLines(para);
      const endsWithComma = lines.slice(0, -1).some((l) => /[,.]$/.test(l));
      if (endsWithComma) {
        const range = document.createRange();
        range.selectNodeContents(para);
        const overhang =
          Math.max(...Array.from(range.getClientRects()).map((r) => r.right)) - right;
        assert.isAbove(overhang, 0.5);
      }
    });

    it('justifies multiple paragraphs', () => {
      const text = 'test that multiple paragraphs are justified';
      const p1 = createParagraph(text);
      const p2 = createParagraph(text);

      justifyContent([p1, p2]);

      const lines1 = extractLines(p1);
      const lines2 = extractLines(p2);
      assert.deepEqual(lines1, ['test that', 'multiple paragraphs', 'are justified']);
      assert.deepEqual(lines1, lines2);
    });
  });

  describe('unjustifyContent', () => {
    let para: HTMLParagraphElement;

    beforeEach(() => {
      para = document.createElement('p');
      para.innerHTML = 'This is some <i>test content</i> that should be wrapped';
      para.style.width = '100px';
      document.body.appendChild(para);
    });

    afterEach(() => {
      para.remove();
    });

    it('restores the original content', () => {
      const html = para.innerHTML;
      justifyContent(para, hyphenate);
      assert.notEqual(para.innerHTML, html);
      unjustifyContent(para);
      assert.equal(para.innerHTML, html);
    });

    it("restores the browser's own line wrapping", () => {
      justifyContent(para);
      assert.equal(para.style.whiteSpace, 'nowrap');
      unjustifyContent(para);
      assert.equal(para.style.whiteSpace, '');
      assert.isAbove(para.getClientRects().length && para.getBoundingClientRect().height, 30);
    });

    it('restores a `white-space` value set on the element before it was justified', () => {
      para.style.whiteSpace = 'pre-line';
      justifyContent(para);
      justifyContent(para);
      unjustifyContent(para);
      assert.equal(para.style.whiteSpace, 'pre-line');
    });

    it('leaves `white-space` alone on an element that was never justified', () => {
      para.style.whiteSpace = 'pre-wrap';
      unjustifyContent(para);
      assert.equal(para.style.whiteSpace, 'pre-wrap');
    });
  });
});

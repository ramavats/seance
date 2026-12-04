/**
 * The playground's look, checked rather than asserted (Requirements 4.1, 4.2).
 *
 * A dark Halloween theme is exactly the kind of styling that quietly fails a
 * business owner reading a credit figure on a laptop in a bright room. So the
 * palette is not reviewed by eye: every colour in `playground/src/style.css` is
 * a custom property declared in one `:root` block, this test parses that block
 * and computes the WCAG 2.1 contrast ratio of each pair the page actually puts
 * together, and the build fails if one drops below AA.
 *
 * It also guards the two structural promises that make the rest hold:
 *
 *  - no colour literal anywhere outside `:root`, so a hard-coded hex cannot
 *    sneak a pair past the table below;
 *  - one page-wide `:focus-visible` ring and one `prefers-reduced-motion`
 *    switch, so a control cannot be added without a visible focus state and an
 *    animation cannot be added that ignores the reader's preference.
 *
 * Keyboard operation and the reduced-motion behaviour are checked here as far
 * as static files can show it; the rest was walked by hand in a browser and
 * written up in docs/BUILD-LOG.md.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fc from "fast-check";

const css = readFileSync(fileURLToPath(new URL("../playground/src/style.css", import.meta.url)), "utf8");
const html = readFileSync(fileURLToPath(new URL("../playground/index.html", import.meta.url)), "utf8");

/** WCAG AA: 4.5:1 for body text, 3:1 for large text and for UI components. */
const AA_TEXT = 4.5;
const AA_NON_TEXT = 3;

/** The source of truth: `--name: #rrggbb` declarations in the first `:root` block. */
const palette = parsePalette(css);

/**
 * Every foreground/background pair the page puts on screen, with the threshold
 * that applies to it. A pair the page uses and this table omits is a gap, so
 * each entry names where it appears.
 */
const PAIRS: ReadonlyArray<[fg: string, bg: string, min: number, where: string]> = [
  // The hero. The veil over the photograph is built from one colour at three
  // opacities, and `--hero-floor` is that colour: it is what the gradient
  // resolves to on the side the words sit on, so it is the background the
  // headline, the sub-line and the button are measured against.
  ["ink", "hero-floor", AA_TEXT, "the hero headline and its sub-line"],
  ["ink-dim", "hero-floor", AA_TEXT, "anything secondary in the hero"],
  ["ghost", "hero-floor", AA_NON_TEXT, "the hero button's edge and its halo"],
  ["focus", "hero-floor", AA_NON_TEXT, "focus ring in the hero"],

  // Body text on each of the four grounds.
  ["ink", "paper", AA_TEXT, "section headings, page text"],
  ["ink", "paper-raised", AA_TEXT, "panel text, the rewrite's answers"],
  ["ink", "paper-card", AA_TEXT, "ruling card text, EARS text, skip link"],
  ["ink", "paper-sunken", AA_TEXT, "what you type into the form"],

  // Captions, labels, hints and cell addresses.
  ["ink-dim", "paper", AA_TEXT, "the \"try it yourself\" standfirst"],
  ["ink-dim", "paper-raised", AA_TEXT, "section captions, hints, cell addresses"],
  ["ink-dim", "paper-card", AA_TEXT, "ruling card hints, a settled card's state"],

  // The dead system's voice. Candle amber is reserved for the spreadsheet's
  // own values, in the reveal, the answers and the comparison table.
  ["candle", "paper-raised", AA_TEXT, "the dead system's answers, the reveal's big figure"],
  ["candle", "paper-card", AA_TEXT, "the old system's answer on a ruling card"],

  // The accent: the page's own chrome, status and counters.
  ["ghost", "paper-raised", AA_TEXT, "the run counters, the undecided tally"],
  ["ghost", "paper-card", AA_TEXT, "an undecided card's state"],
  ["ghost", "ghost-press", AA_TEXT, "the label of the ruling that was chosen"],

  // Verdicts.
  ["alarm", "paper-raised", AA_TEXT, "a disagreeing answer, a failed run"],
  ["alarm", "paper-card", AA_TEXT, "a rewrite that threw, on a card"],
  ["agree", "paper-raised", AA_TEXT, "a passing unit test, an agreeing run"],

  // The one call to action, in the hero and again above the séance.
  ["ghost-ink", "ghost", AA_TEXT, "\"Hold the séance\""],
  ["ghost-ink", "ghost-bright", AA_TEXT, "\"Hold the séance\", hovered"],

  // Control edges and accents: UI components, so 3:1.
  ["line-strong", "paper-sunken", AA_NON_TEXT, "the edge of an input, the rewrite's bar in its track"],
  ["line-strong", "paper-raised", AA_NON_TEXT, "the rewrite's top edge, a disabled button"],
  ["line-strong", "paper-card", AA_NON_TEXT, "the edge of a ruling button"],
  ["candle", "paper-raised", AA_NON_TEXT, "the dead system's lit top edge"],
  ["candle", "paper-sunken", AA_NON_TEXT, "the spreadsheet's bar in its track"],
  ["candle", "paper-card", AA_NON_TEXT, "the dead side of a ruling card"],
  ["ghost", "paper-raised", AA_NON_TEXT, "the séance's lit top edge"],
  ["ghost", "paper-card", AA_NON_TEXT, "an undecided card's lit left edge, a chosen button"],

  // The focus ring, against everything it can land on.
  ["focus", "paper", AA_NON_TEXT, "focus ring on the page ground"],
  ["focus", "paper-raised", AA_NON_TEXT, "focus ring on a panel"],
  ["focus", "paper-card", AA_NON_TEXT, "focus ring on a ruling card"],
  ["focus", "paper-sunken", AA_NON_TEXT, "focus ring against an input's well"],
  ["ink", "paper-raised", AA_NON_TEXT, "focus ring on \"Hold the séance\""],
];

test("the palette is declared once, in :root", () => {
  // The pairs below only prove anything if these are the colours in use.
  for (const [fg, bg] of PAIRS) {
    assert.ok(palette.has(fg), `--${fg} is used by this test but not declared in :root`);
    assert.ok(palette.has(bg), `--${bg} is used by this test but not declared in :root`);
  }
  assert.ok(palette.size >= 14, `expected the whole palette in :root, found ${palette.size} colours`);
});

test("no colour literal outside :root, so no pair escapes this test", () => {
  const body = stripComments(css).replace(rootBlockRegex(), "");
  const literals = [...body.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/g)].map((m) => m[0]);
  assert.deepEqual(literals, [], `colour literals must be tokens in :root: ${literals.join(", ")}`);
});

test("every pair the page uses meets WCAG AA", () => {
  const report: string[] = [];
  const failures: string[] = [];
  for (const [fg, bg, min, where] of PAIRS) {
    const ratio = contrast(palette.get(fg)!, palette.get(bg)!);
    report.push(`  ${ratio.toFixed(2)}:1  (needs ${min}:1)  --${fg} on --${bg} — ${where}`);
    if (ratio < min) failures.push(`--${fg} on --${bg} is ${ratio.toFixed(2)}:1, needs ${min}:1 (${where})`);
  }
  // Printed whether or not it passes: the ratios are the evidence, and the
  // numbers belong in the test log rather than in a claim in a commit message.
  console.log(`contrast ratios in playground/src/style.css:\n${report.join("\n")}`);
  assert.deepEqual(failures, []);
});

test("one focus ring covers the whole page", () => {
  const body = stripComments(css);
  // A bare `:focus-visible` rule, not scoped to a selector: a control added
  // later inherits a visible ring instead of needing its own.
  assert.match(body, /(^|\})\s*:focus-visible\s*\{[^}]*outline:[^}]*\}/, "expected a page-wide :focus-visible rule");
  assert.doesNotMatch(body, /outline:\s*(none|0)\b/, "nothing may remove an outline without replacing it");
  // The skip link is the keyboard-only way past the masthead, so it has to
  // come back on screen when focused rather than stay parked off it.
  assert.match(body, /\.skip-link:focus-visible\s*\{[^}]*transform:\s*translateY\(0\)/);
});

test("reduced motion stops everything that moves", () => {
  const body = stripComments(css);
  const block = body.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(block, "expected a prefers-reduced-motion: reduce block");
  const rules = block[1];
  assert.match(rules, /animation:\s*none\s*!important/, "animations must be held still, not slowed");
  // The hero's button scrolls to the result, so the smooth scroll is part of
  // the page's motion and has to be switched off with the rest of it.
  assert.match(body, /\bhtml\s*\{[^}]*scroll-behavior:\s*smooth/);
  assert.match(rules, /scroll-behavior:\s*auto\s*!important/);
  assert.match(rules, /transition:\s*none\s*!important/);
  // The fade-in that announces a result is an animation and nothing else: its
  // resting state is never `opacity: 0`, so holding it still leaves the result
  // on screen rather than hiding it from the reader who asked for less motion.
  const appear = body.match(/\.appear\s*\{[^}]*\}/);
  assert.ok(appear, "expected an .appear rule for results that arrive");
  assert.match(appear[0], /animation:\s*appear\s+calc\(var\(--motion\)/);
  assert.doesNotMatch(appear[0], /opacity:\s*0/);
  // Transitions are all timed by --motion, so zeroing it belongs here too.
  assert.match(rules, /--motion:\s*0m?s/);
  assert.match(body, /transition:[^;]*var\(--motion\)/, "transitions must be timed by --motion");
});

test("the page's own markup is reachable by keyboard", () => {
  // The skip link is first in the document, so it is the first thing Tab finds.
  assert.match(html, /<body>\s*(?:<!--[\s\S]*?-->\s*)*<a class="skip-link" href="#main">/);
  assert.match(html, /<main id="main">/, "the skip link needs something to skip to");
  // Every panel sits inside the one landmark, so nothing is stranded outside it.
  for (const id of ["dead", "rewrite", "seance", "rulings"]) {
    const panel = html.indexOf(`id="${id}"`);
    assert.ok(panel > html.indexOf("<main id=\"main\">") && panel < html.indexOf("</main>"), `#${id} is outside <main>`);
  }
  // The scene means nothing to a screen reader, so it says nothing.
  assert.match(html, /<div class="hero-scene" aria-hidden="true">/);
  assert.match(html, /<html lang="en">/);
});

test("the hero says what the page is for, in one headline and one button", () => {
  // One h1, and it is the name.
  const h1s = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => m[1].trim());
  assert.deepEqual(h1s, ["Séance"]);
  assert.match(html, /<p class="tagline">Your rewrite passes its unit tests\. The dead spreadsheet says it's wrong\.<\/p>/);
  // The call to action is a real button, so Enter and Space both work on it and
  // it is in the tab order without any help.
  assert.match(html, /<button id="hold-seance" class="summon summon-hero" type="button">Hold the séance<\/button>/);
  // The hero is the first thing after the skip link, and it is a banner.
  const hero = html.indexOf('<header class="hero">');
  assert.ok(hero > 0 && hero < html.indexOf('<main id="main">'), "the hero must come before the result");
  // The scene is decoration: a div with no alternative text, hidden from screen
  // readers, rather than an <img> announcing a graveyard to someone who came
  // for a number.
  assert.match(html, /<div class="hero-scene" aria-hidden="true"><\/div>/);
  assert.doesNotMatch(html, /<img\b/, "the hero scene is a background, not content");
});

test("the hero's button hands the reader to the result it starts", () => {
  const main = readFileSync(fileURLToPath(new URL("../playground/src/main.ts", import.meta.url)), "utf8");
  // One séance, started from either button, rather than two runs that could
  // show two different answers.
  assert.match(main, /#hold-seance/);
  assert.match(main, /seance\.hold\(\)/);
  // Both the viewport and the keyboard are moved to the result.
  assert.match(main, /seancePanel\.scrollIntoView\(/);
  assert.match(main, /seancePanel\.focus\(/);
  // Focus needs somewhere to land: the section is a scroll target, not a control.
  assert.match(html, /<section id="seance"[^>]*tabindex="-1"/);
});

test("the hero is sized to be above the fold, over a veil built from the palette", () => {
  const body = stripComments(css);
  const hero = body.match(/\.hero\s*\{[^}]*\}/);
  assert.ok(hero, "expected a .hero rule");
  // Sized against the viewport, so the headline and the button are on screen
  // without scrolling, and capped so a tall monitor is not left empty.
  assert.match(hero[0], /min-height:\s*min\([^)]*vh/);
  const scene = body.match(/\.hero-scene\s*\{[^}]*\}/);
  assert.ok(scene, "expected a .hero-scene rule");
  // The WebP is what ships: the photograph is 1600px wide and under 250 KB, so
  // the hero is not a megabyte of graveyard.
  assert.match(scene[0], /url\("\.\/assets\/graveyard\.webp"\)/);
  const image = fileURLToPath(new URL("../playground/src/assets/graveyard.webp", import.meta.url));
  const bytes = statSync(image).size;
  assert.ok(bytes <= 256_000, `the hero image is ${Math.round(bytes / 1024)} KB, over the 250 KB budget`);
  // The veil is tokens, so the contrast pairs above are the pairs that apply.
  assert.match(scene[0], /linear-gradient\([^)]*var\(--veil-solid\)/);
  assert.match(body, /--hero-floor:\s*#/, "the hero's floor must be a token this test can measure");
});

test("nothing on the site is italic", () => {
  // A slant is the first thing to go soft on a dark screen, and the sub-line is
  // the sentence the whole page rests on.
  assert.doesNotMatch(stripComments(css), /font-style:\s*(italic|oblique)/);
});

test("the dead system keeps its own voice, and the data keeps tabular figures", () => {
  const body = stripComments(css);
  // Requirement 4.1: the serif is the dead system's voice, not the page's font.
  assert.doesNotMatch(body, /\bbody\s*\{[^}]*font-family:\s*var\(--serif\)/);
  // In the sheet, column B is the spreadsheet answering: its cells are in the serif.
  assert.match(body, /\.sheet \.cell-dead\s*\{[^}]*font-family:\s*var\(--serif\)/);
  // Figures that are read across columns have to line up digit for digit.
  const tabular = [...body.matchAll(/font-variant-numeric:\s*tabular-nums/g)];
  assert.ok(tabular.length >= 6, `expected tabular figures wherever numbers are shown, found ${tabular.length}`);
});

test("contrast is symmetric, bounded, and 1:1 against itself", () => {
  const hex = fc
    .tuple(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }))
    .map(([r, g, b]) => `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`);
  fc.assert(
    fc.property(hex, hex, (a, b) => {
      const ratio = contrast(a, b);
      assert.ok(ratio >= 1 && ratio <= 21, `${ratio} out of range for ${a}/${b}`);
      assert.ok(Math.abs(ratio - contrast(b, a)) < 1e-12, "contrast must not depend on which colour is named first");
      assert.ok(Math.abs(contrast(a, a) - 1) < 1e-12);
    }),
    { numRuns: 300 },
  );
});

/** The first `:root` block's `--name: #hex` declarations. */
function parsePalette(source: string): Map<string, string> {
  const block = stripComments(source).match(rootBlockRegex());
  assert.ok(block, "playground/src/style.css must declare its palette in a :root block");
  const found = new Map<string, string>();
  for (const match of block[0].matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,8})\s*;/g)) found.set(match[1], match[2]);
  return found;
}

function rootBlockRegex(): RegExp {
  return /:root\s*\{[^}]*\}/;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** WCAG 2.1 contrast ratio. Both colours are opaque, which every token is. */
function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Relative luminance, per WCAG 2.1. */
function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function toRgb(hex: string): [number, number, number] {
  const digits = hex.slice(1);
  const full = digits.length === 3 || digits.length === 4 ? [...digits.slice(0, 3)].map((d) => d + d).join("") : digits.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

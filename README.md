# Tailwind CSS `:has()` Performance on WebKit/Safari

Minimal Next.js repro showing that `:has()` selectors cause significant page load overhead on WebKit during RSC streaming.

## The problem

A Next.js page with 200 Suspense boundaries streaming checkbox cards. With 100+ matching `:has()` selectors (realistic for a design system using Tailwind v4's `has-*` variant), WebKit's page load is **+120ms slower**. Chromium and Firefox: zero impact.

```
PAGE LOAD (200 Suspense boundaries × 2 cards, streamed 1ms apart)
──────────────────────────────────────────────────────────────
Variant               Chromium     Firefox      WebKit
────────────────────────────────────────────────────────────
No :has()                207ms       209ms       225ms
9 :has() (Tailwind)      206ms       208ms       224ms
100 matching :has()      205ms       209ms       342ms (+117ms)
200 matching :has()      205ms       210ms       347ms (+122ms)
```

The overhead shows up in DOM Complete (style invalidation after streaming), not DOM Interactive (HTML parsing). Each streaming chunk that completes a Suspense boundary triggers `:has()` style invalidation across the document. With 200 chunks and 100+ `:has()` selectors, the cumulative cost is 120ms on WebKit.

## How you hit 100+ `:has()` selectors with Tailwind v4

Tailwind's `has-*` variant generates one `:has()` CSS rule per unique `has-[selector]:utility` combination. A design system with:

- 10 color themes × `has-[input:checked]:bg-{color}` = 10 selectors
- Same with `border`, `text`, `ring` = 40
- Add `group-has-*` variants = 80
- Add `focus`, `disabled` states = 120+

One component pattern, 10 colors: 120+ `:has()` selectors. That's the threshold where WebKit starts paying +120ms during streaming page load.

## The component

```jsx
<label className="group
  has-[input:checked]:bg-blue-50
  has-[input:checked]:border-blue-500
  has-[input:focus]:ring-2">
  <input type="checkbox" className="sr-only" />
  <span className="group-has-[input:checked]:text-blue-700">
    Option
  </span>
</label>
```

Streamed across 200 Suspense boundaries to simulate a real RSC page.

## Background: verified on vercel.com

This repro was built after benchmarking vercel.com's production site:

- **1.39MB CSS, 14K selectors, 112 `:has()` selectors** from Geist UI components
- **578 inline RSC streaming scripts** completing Suspense boundaries during page load
- Removing `:has()` from the CSS saved **177ms on WebKit's DOM Interactive**
- Removing the inline streaming scripts eliminated the `:has()` overhead completely
- Chromium was unaffected in both cases

## Reproduce

```bash
npm install
npx playwright install
npm run build
npm run bench
```

The benchmark injects additional matching `:has()` selectors via Playwright route interception to simulate a larger design system. The base Tailwind output has 9 `:has()` selectors (too few to trigger the issue). At 100+, the overhead appears.

## How it works

1. Builds a Next.js app with 200 Suspense boundaries, each streaming 2 checkbox cards with 1ms staggered delays
2. Starts a production Next.js server (RSC streaming)
3. Tests 4 CSS variants: no `:has()`, 9 (Tailwind only), +100 matching, +200 matching
4. Measures page load across Chromium, Firefox, and WebKit via Playwright
5. Reports median of 7 runs

## Key findings

1. **9 `:has()` selectors (Tailwind default)**: no measurable overhead on any engine
2. **100+ matching `:has()` selectors**: +117ms on WebKit page load, 0ms on Chromium/Firefox
3. **The trigger is RSC streaming**: each Suspense boundary completion mutates the DOM, triggering `:has()` style invalidation
4. **The cost scales with `:has()` count, not CSS size**: 100 vs 200 `:has()` selectors show similar overhead (~120ms), suggesting a threshold effect
5. **This is a WebKit-specific issue**: Chromium and Firefox handle `:has()` invalidation efficiently during streaming

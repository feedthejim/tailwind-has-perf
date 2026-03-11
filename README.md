# Tailwind CSS `:has()` Performance on WebKit/Safari

Minimal repro showing that Tailwind v4's `has-*` variant causes severe style invalidation overhead on WebKit (Safari) during user interactions.

## The problem

A Next.js page with 200 checkbox cards using Tailwind's `has-[input:checked]` for CSS-only selection state. Just **9 `:has()` CSS selectors** make checkbox toggling **312x slower on WebKit**:

```
STYLE INVALIDATION: 10 rounds × toggle 200 checkboxes
──────────────────────────────────────────────────────────────
Engine         with :has()     without    overhead  slowdown
────────────────────────────────────────────────────────────
Chromium              26ms         3ms       +23ms      9.3x
Firefox               28ms         2ms       +26ms     14.0x
WebKit               312ms         1ms      +311ms    312.0x

DOM INSERT/REMOVE: 10 rounds
──────────────────────────────────────────────────────────────
Engine         with :has()     without    overhead  slowdown
────────────────────────────────────────────────────────────
Chromium             2.2ms       2.5ms        +0ms      1.0x
Firefox                4ms         4ms        +0ms      1.0x
WebKit                29ms         5ms       +24ms      5.8x
```

## Why this matters

The `has-*` variant is the promoted Tailwind v4 pattern for CSS-only state management:

```jsx
<label className="has-[input:checked]:bg-blue-50 has-[input:checked]:border-blue-500">
  <input type="checkbox" />
  <span className="group-has-[input:checked]:text-blue-700">Option</span>
</label>
```

This changes the browser's invalidation model. With the traditional approach (`useState` + conditional `className`), toggling a checkbox restyles **one element**. With `:has()`, the browser re-evaluates **every `:has()` subject in the document**. WebKit handles this ~45x slower than Chromium.

The overhead surfaces on **every user interaction**: checkbox clicks, input focus, form changes. It's invisible during development (Chrome DevTools) and in Lighthouse (no real interactions). It only shows up in Safari with real users.

## Investigation on vercel.com

We also tested this on the production vercel.com site (captured via HAR replay). With 1.39MB of CSS and 112 `:has()` selectors:

- Removing `:has()` from the CSS saved **177ms on WebKit's DOM Interactive**
- We isolated the trigger: it's the **inline RSC streaming scripts** (`$RC` boundary completions). Each boundary completion mutates the DOM, triggering `:has()` style invalidation. Removing the inline scripts eliminated the `:has()` overhead completely.
- At vercel.com's scale (14K CSS selectors, 2700 DOM nodes, 578 inline scripts), the per-mutation `:has()` cost is large enough to affect page load. In a minimal repro with small CSS, it only shows up during user interactions.

## Reproduce

```bash
npm install
npx playwright install
npm run build
npm run bench
```

## How it works

1. Builds a Next.js page with 200 checkbox cards using Tailwind `has-[input:checked]`
2. Serves two variants: original CSS and same CSS with `:has()` stripped
3. For each variant, measures checkbox toggle cost across Chromium, Firefox, and WebKit (via Playwright)
4. Reports median of 7 runs

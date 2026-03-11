# Tailwind CSS `:has()` Performance on WebKit/Safari

A minimal repro demonstrating that Tailwind v4's `has-*` variant causes severe style invalidation performance issues on WebKit (Safari).

## The problem

A simple Next.js page with 200 checkbox cards using Tailwind's `has-[input:checked]` pattern. Just 9 `:has()` CSS selectors. Toggling checkboxes triggers style invalidation that is **312x slower on WebKit** compared to the same page without `:has()`.

```
CHECKBOX TOGGLE: 10 rounds x 200 checkboxes + forced recalc
──────────────────────────────────────────────────────────────
Engine         with :has()     without    overhead  slowdown
────────────────────────────────────────────────────────────
Chromium            26ms         3ms       +23ms      9.3x
Firefox             28ms         2ms       +26ms     14.0x
WebKit             312ms         1ms      +311ms    312.0x

DOM INSERT/REMOVE: 10 rounds + forced recalc
──────────────────────────────────────────────────────────────
Engine         with :has()     without    overhead  slowdown
────────────────────────────────────────────────────────────
Chromium            2ms          2ms        +0ms      1.0x
Firefox             4ms          4ms        +0ms      1.0x
WebKit             29ms          6ms       +23ms      4.8x
```

- **Page**: 200 cards, 1226 DOM nodes, 10KB CSS
- **`:has()` selectors**: 9 total (from `has-[input:checked]` + `group-has-[input:checked]`)
- **Test**: toggle all checkboxes 10 times, force synchronous style recalculation each round

## Why this matters

The `has-*` variant is a promoted Tailwind v4 pattern for CSS-only state management. Combined with React (which triggers frequent DOM mutations during rendering, hydration, and user interactions), this creates a significant Safari performance penalty.

The cost is **not** during initial page load. It surfaces during **DOM mutations**: checkbox toggles, form interactions, React re-renders, hydration, anything that triggers style invalidation in the presence of `:has()` selectors.

## The component

The entire repro is one component:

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

Repeated 200 times in a grid. That's it.

## Reproduce

```bash
npm install
npx playwright install  # install browser engines
npm run build           # build the Next.js static export
npm run bench           # run the benchmark
```

## How the benchmark works

1. Builds the Next.js + Tailwind v4 app as a static export
2. Serves the output via a local HTTP server
3. Runs two variants: original CSS (with `:has()`) and the same CSS with `:has()` stripped
4. For each variant, loads the page in Chromium, Firefox, and WebKit (via Playwright)
5. Toggles all 200 checkboxes 10 times, forcing synchronous style recalculation after each round
6. Also measures DOM insert/remove cost
7. Reports median of 7 runs

## Key findings

- `:has()` makes **all** engines slower during style invalidation, but WebKit is disproportionately affected
- WebKit's `:has()` invalidation cost is ~12x worse than Chromium's and ~11x worse than Firefox's
- DOM insertion with `:has()` present is 4.8x slower on WebKit (Chromium and Firefox: no impact)
- CSS file size is irrelevant: the cost scales with number of DOM mutations, not CSS volume
- Just 9 `:has()` selectors are enough to trigger the issue with 200 elements

# Tailwind CSS `:has()` Performance on WebKit/Safari

Minimal repro showing that Tailwind v4's `has-*` variant causes severe style invalidation overhead on WebKit (Safari) during user interactions.

## The problem

A Next.js page with 200 checkbox cards streamed via RSC Suspense boundaries. Each card uses Tailwind's `has-[input:checked]` for CSS-only selection state. After the page loads, toggling checkboxes is **316x slower on WebKit** compared to the same page without `:has()`.

```
STREAMING PAGE LOAD
──────────────────────────────────────────────────────────────
Engine         with :has()     without    overhead   ratio
────────────────────────────────────────────────────────────
Chromium             509ms       508ms        +1ms    1.0x
Firefox              510ms       510ms        +0ms    1.0x
WebKit               531ms       527ms        +4ms    1.0x

POST-LOAD INTERACTION: 10 rounds × toggle all checkboxes
──────────────────────────────────────────────────────────────
Engine         with :has()     without    overhead   ratio
────────────────────────────────────────────────────────────
Chromium              25ms       3.5ms       +21ms    7.1x
Firefox               33ms         2ms       +31ms   16.5x
WebKit               316ms         1ms      +315ms  316.0x
```

- **Page**: 200 cards streamed across 10 Suspense boundaries, 1213 DOM nodes
- **`:has()` selectors**: 9 (from `has-[input:checked]` + `group-has-[input:checked]`)
- **Streaming load**: no measurable `:has()` impact (server delay dominates)
- **Interactions**: 316x slower on WebKit, 16.5x on Firefox, 7.1x on Chromium

## Why this matters

Tailwind v4's `has-*` variant is the promoted pattern for CSS-only state management:

```jsx
<label className="has-[input:checked]:bg-blue-50 has-[input:checked]:border-blue-500">
  <input type="checkbox" />
  <span className="group-has-[input:checked]:text-blue-700">Option</span>
</label>
```

This is cleaner than the JavaScript alternative (`useState` + conditional `className`). But it changes the browser's style invalidation model: instead of restyling one element on state change, the browser must re-evaluate **every** `:has()` subject in the document. WebKit handles this re-evaluation ~45x slower than Chromium.

The cost shows up on every checkbox click, input focus, and form interaction, for the lifetime of the page. It's invisible during development (Chrome DevTools) and in Lighthouse (no DOM mutations during synthetic tests). It only manifests in Safari during real user interactions.

## The component

```jsx
function Card({ n }) {
  return (
    <label className="group
      has-[input:checked]:bg-blue-50
      has-[input:checked]:border-blue-500
      has-[input:focus]:ring-2">
      <input type="checkbox" className="sr-only" />
      <div className="flex items-center gap-3">
        <div className="group-has-[input:checked]:bg-blue-500" />
        <span className="group-has-[input:checked]:text-blue-700">
          Option {n + 1}
        </span>
      </div>
    </label>
  );
}
```

Rendered 200 times in a grid, streamed via 10 Suspense boundaries.

## Reproduce

```bash
npm install
npx playwright install
npm run build
npm run bench
```

## How the benchmark works

1. Builds the Next.js app (RSC streaming via Suspense boundaries with staggered server delays)
2. Starts a production Next.js server
3. For each browser (Chromium, Firefox, WebKit via Playwright):
   - Loads the page with original CSS (with `:has()`)
   - Loads the page with `:has()` stripped from CSS (via route interception)
4. Measures two things:
   - **Streaming page load**: wall clock time from navigation to load event
   - **Post-load interactions**: toggles all 200 checkboxes 10 times, forcing synchronous style recalculation each round
5. Reports median of 7 runs

## Key findings

1. **Streaming page load is unaffected** by `:has()`. Server-side delays dominate, and boundary completions trigger too few DOM mutations to show overhead.

2. **Post-load interactions are catastrophically affected on WebKit.** Every checkbox toggle triggers `:has()` style invalidation across the entire document. WebKit is 316x slower than without `:has()`, and 45x slower than Chromium with the same `:has()` selectors.

3. **Just 9 `:has()` selectors are enough** to trigger the issue with 200 elements.

4. **The traditional React pattern (useState + conditional className) doesn't have this problem**, because it only restyles the specific element that changed, not every potential `:has()` match in the document.

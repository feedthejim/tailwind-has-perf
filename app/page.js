import { Suspense } from 'react';
import { connection } from 'next/server';

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function Card({ n }) {
  return (
    <label className="group block rounded-xl border border-gray-200 bg-white p-4 cursor-pointer
      has-[input:checked]:bg-blue-50 has-[input:checked]:border-blue-500 has-[input:checked]:shadow-sm
      has-[input:focus]:ring-2 has-[input:focus]:ring-blue-200">
      <input type="checkbox" className="sr-only" defaultChecked={n % 3 === 0} />
      <div className="flex items-center gap-3">
        <div className="h-5 w-5 rounded border-2 border-gray-300
          group-has-[input:checked]:bg-blue-500 group-has-[input:checked]:border-blue-500">
        </div>
        <span className="text-sm font-medium text-gray-700
          group-has-[input:checked]:text-blue-700 group-has-[input:checked]:font-semibold">
          Option {n + 1}
        </span>
      </div>
    </label>
  );
}

async function CardBatch({ delayMs, start, count }) {
  await connection();
  await delay(delayMs);
  return (
    <section className="mb-6">
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
        {Array.from({ length: count }, (_, i) => (
          <Card key={i} n={start + i} />
        ))}
      </div>
    </section>
  );
}

function Skeleton() {
  return <div className="h-40 rounded-xl bg-gray-100 animate-pulse mb-6" />;
}

// 10 Suspense boundaries, each streaming 20 cards at staggered intervals.
// Each boundary completion inserts ~130 DOM nodes and triggers :has() style invalidation.
export default function Page() {
  const SECTIONS = 10;
  const CARDS_PER_SECTION = 20;
  const DELAY_STEP = 50; // ms between each section resolving

  return (
    <main className="max-w-4xl mx-auto p-8">
      <h1 className="text-xl font-bold mb-4">Streaming :has() Benchmark</h1>
      <p className="text-sm text-gray-500 mb-6">
        {SECTIONS} Suspense boundaries, each streaming {CARDS_PER_SECTION} checkbox cards
      </p>
      {Array.from({ length: SECTIONS }, (_, i) => (
        <Suspense key={i} fallback={<Skeleton />}>
          <CardBatch
            delayMs={DELAY_STEP * (i + 1)}
            start={i * CARDS_PER_SECTION}
            count={CARDS_PER_SECTION}
          />
        </Suspense>
      ))}
    </main>
  );
}

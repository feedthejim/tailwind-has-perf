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
    <section>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 mb-2">
        {Array.from({ length: count }, (_, i) => (
          <Card key={i} n={start + i} />
        ))}
      </div>
    </section>
  );
}

function Skeleton() {
  return <div className="h-24 rounded-xl bg-gray-100 animate-pulse mb-2" />;
}

const SECTIONS = 200;
const CARDS_PER_SECTION = 2;
const DELAY_STEP_MS = 1;

export default function Page() {
  return (
    <main className="max-w-4xl mx-auto p-8">
      <h1 className="text-xl font-bold mb-4">Streaming :has() Benchmark</h1>
      <p className="text-sm text-gray-500 mb-6">
        {SECTIONS} Suspense boundaries, {CARDS_PER_SECTION} cards each, {DELAY_STEP_MS}ms apart
      </p>
      {Array.from({ length: SECTIONS }, (_, i) => (
        <Suspense key={i} fallback={<Skeleton />}>
          <CardBatch
            delayMs={DELAY_STEP_MS * (i + 1)}
            start={i * CARDS_PER_SECTION}
            count={CARDS_PER_SECTION}
          />
        </Suspense>
      ))}
    </main>
  );
}

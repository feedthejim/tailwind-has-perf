const items = Array.from({ length: 200 }, (_, i) => i);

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

export default function Page() {
  return (
    <main className="max-w-4xl mx-auto p-8">
      <h1 className="text-xl font-bold mb-4">Tailwind :has() Performance Benchmark</h1>
      <p className="text-sm text-gray-500 mb-6">
        200 checkbox cards using <code>has-[input:checked]</code> and <code>group-has-[input:checked]</code>
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
        {items.map(i => <Card key={i} n={i} />)}
      </div>
    </main>
  );
}

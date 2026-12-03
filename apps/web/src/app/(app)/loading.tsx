import { Skeleton } from "../../components/ui/primitives.tsx";

export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <section className="bg-page-top pt-14 pb-32">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="h-3 w-24 rounded bg-white/15" />
          <div className="mt-4 h-10 w-2/3 max-w-xl rounded-lg bg-white/15" />
          <div className="mt-4 h-4 w-1/2 max-w-md rounded bg-white/10" />
        </div>
      </section>
      <div className="relative mx-auto -mt-20 grid max-w-7xl gap-4 px-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="rounded-2xl bg-white p-5 shadow-card">
            <Skeleton className="h-5 w-20 rounded-full" />
            <Skeleton className="mt-4 h-5 w-4/5" />
            <Skeleton className="mt-3 h-4 w-full" />
            <Skeleton className="mt-2 h-4 w-2/3" />
          </div>
        ))}
      </div>
    </div>
  );
}

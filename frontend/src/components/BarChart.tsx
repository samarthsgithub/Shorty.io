// Dependency-free bar chart. Each bar has a native tooltip (title) and the whole
// chart has a text summary for screen readers.
export function BarChart({ data }: { data: { date: string; clicks: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.clicks));
  const total = data.reduce((s, d) => s + d.clicks, 0);
  const fmt = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

  return (
    <figure>
      <figcaption className="sr-only">
        {total} clicks between {fmt(data[0].date)} and {fmt(data[data.length - 1].date)}
      </figcaption>
      <div className="flex h-48 items-end gap-px sm:gap-0.5" role="img" aria-label={`Clicks per day, ${total} in total`}>
        {data.map((d) => (
          <div key={d.date} className="group relative flex h-full flex-1 flex-col justify-end" title={`${fmt(d.date)}: ${d.clicks} click${d.clicks === 1 ? "" : "s"}`}>
            <div
              className={`w-full rounded-t ${d.clicks > 0 ? "bg-indigo-500 group-hover:bg-indigo-600" : "bg-slate-200"}`}
              style={{ height: d.clicks > 0 ? `${Math.max(4, (d.clicks / max) * 100)}%` : "2px" }}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs text-slate-500" aria-hidden>
        <span>{fmt(data[0].date)}</span>
        <span>peak {max} / day</span>
        <span>{fmt(data[data.length - 1].date)}</span>
      </div>
    </figure>
  );
}

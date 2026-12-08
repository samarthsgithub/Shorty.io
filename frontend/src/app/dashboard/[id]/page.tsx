"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { BarChart } from "@/components/BarChart";
import { api, ApiError, type Stats } from "@/lib/api";
import { useRequireAuth } from "@/lib/useRequireAuth";

const RANGES = [7, 30, 90];

export default function LinkStatsPage() {
  const { ready } = useRequireAuth();
  const { id } = useParams<{ id: string }>();
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false; // ignore a slow response if the range changed meanwhile
    setError(null);
    api
      .stats(Number(id), days)
      .then((s) => !cancelled && setStats(s))
      .catch((err) => !cancelled && setError(err instanceof ApiError ? (err.status === 404 ? "Link not found." : err.message) : "Couldn't load stats."));
    return () => {
      cancelled = true;
    };
  }, [ready, id, days]);

  if (!ready) return <p className="text-slate-500">Loading…</p>;

  const topMax = Math.max(1, ...(stats?.topReferrers.map((r) => r.clicks) ?? [1]));

  return (
    <div className="space-y-6">
      <Link href="/dashboard" className="text-sm font-medium text-indigo-600 hover:underline">
        ← All links
      </Link>

      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}

      {!stats && !error && <p className="text-slate-500">Loading stats…</p>}

      {stats && (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold">/{stats.shortCode}</h1>
              <p className="text-sm text-slate-600">Click statistics</p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5" role="group" aria-label="Date range">
              {RANGES.map((r) => (
                <button
                  key={r}
                  onClick={() => setDays(r)}
                  aria-pressed={days === r}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium ${days === r ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}
                >
                  {r} days
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-sm text-slate-500">All-time clicks</p>
              <p className="text-3xl font-bold">{stats.totalClicks.toLocaleString()}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-sm text-slate-500">Last {stats.periodDays} days</p>
              <p className="text-3xl font-bold">{stats.clicksInPeriod.toLocaleString()}</p>
            </div>
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 font-semibold">Clicks per day</h2>
            <BarChart data={stats.clicksByDay} />
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 font-semibold">Top referrers</h2>
            {stats.topReferrers.length === 0 ? (
              <p className="text-sm text-slate-500">No clicks in this period yet.</p>
            ) : (
              <ul className="space-y-3">
                {stats.topReferrers.map((r) => (
                  <li key={r.referrer}>
                    <div className="mb-1 flex justify-between text-sm">
                      <span className="font-medium">{r.referrer}</span>
                      <span className="text-slate-600">{r.clicks.toLocaleString()}</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100">
                      <div className="h-2 rounded-full bg-indigo-500" style={{ width: `${(r.clicks / topMax) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CopyButton } from "@/components/CopyButton";
import { ShortenForm } from "@/components/ShortenForm";
import { api, ApiError, type Link as ShortLink } from "@/lib/api";
import { useRequireAuth } from "@/lib/useRequireAuth";

export default function DashboardPage() {
  const { ready, user } = useRequireAuth();
  const [links, setLinks] = useState<ShortLink[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (from?: number | null) => {
    setLoading(true);
    setError(null);
    try {
      const page = await api.listLinks(from);
      setLinks((prev) => (from ? [...prev, ...page.links] : page.links));
      setCursor(page.nextCursor);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't load your links.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  async function remove(link: ShortLink) {
    if (!window.confirm(`Delete ${link.shortUrl}? It will stop working and its stats will be lost.`)) return;
    try {
      await api.deleteLink(link.id);
      setLinks((prev) => prev.filter((l) => l.id !== link.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't delete the link.");
    }
  }

  if (!ready) return <p className="text-slate-500">Loading…</p>;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Your links</h1>
        <p className="text-sm text-slate-600">Signed in as {user?.email}</p>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 font-semibold">Create a link</h2>
        <ShortenForm onCreated={(link) => setLinks((prev) => [link, ...prev])} />
      </section>

      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}

      <section>
        {links.length === 0 && !loading ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-slate-500">
            No links yet. Create your first one above.
          </div>
        ) : (
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            {links.map((l) => (
              <li key={l.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <a href={l.shortUrl} target="_blank" rel="noreferrer" className="font-semibold text-indigo-700 hover:underline">
                    {l.shortUrl.replace(/^https?:\/\//, "")}
                  </a>
                  <p className="truncate text-sm text-slate-600" title={l.longUrl}>
                    {l.longUrl}
                  </p>
                  <p className="text-xs text-slate-400">Created {new Date(l.createdAt).toLocaleDateString()}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <CopyButton text={l.shortUrl} />
                  <Link href={`/dashboard/${l.id}`} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                    Stats
                  </Link>
                  <button onClick={() => remove(l)} className="rounded-md px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50">
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {loading && <p className="mt-4 text-sm text-slate-500">Loading…</p>}
        {cursor && !loading && (
          <button onClick={() => load(cursor)} className="mt-4 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50">
            Load more
          </button>
        )}
      </section>
    </div>
  );
}

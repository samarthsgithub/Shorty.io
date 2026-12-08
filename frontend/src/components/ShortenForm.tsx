"use client";

import { useState, type FormEvent } from "react";
import { api, ApiError, type Link } from "@/lib/api";
import { CopyButton } from "./CopyButton";

export function ShortenForm({ onCreated }: { onCreated?: (link: Link) => void }) {
  const [longUrl, setLongUrl] = useState("");
  const [alias, setAlias] = useState("");
  const [showAlias, setShowAlias] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Link | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      // People paste "example.com/page"; the API requires a scheme.
      const url = /^https?:\/\//i.test(longUrl.trim()) ? longUrl.trim() : `https://${longUrl.trim()}`;
      const link = await api.createLink(url, alias.trim() || undefined);
      setResult(link);
      setLongUrl("");
      setAlias("");
      onCreated?.(link);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <form onSubmit={submit} className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor="longUrl" className="sr-only">
            Long URL
          </label>
          <input
            id="longUrl"
            value={longUrl}
            onChange={(e) => setLongUrl(e.target.value)}
            placeholder="Paste a long URL, e.g. https://example.com/some/very/long/path"
            required
            maxLength={2048}
            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-4 py-3 text-base shadow-sm placeholder:text-slate-400"
          />
          <button
            disabled={busy}
            className="rounded-lg bg-indigo-600 px-6 py-3 font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
          >
            {busy ? "Shortening…" : "Shorten"}
          </button>
        </div>

        {showAlias ? (
          <div>
            <label htmlFor="alias" className="mb-1 block text-sm font-medium text-slate-700">
              Custom alias <span className="font-normal text-slate-500">(3–32 letters, numbers, - or _)</span>
            </label>
            <input
              id="alias"
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              pattern="[A-Za-z0-9_\-]{3,32}"
              placeholder="my-launch"
              className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm"
            />
          </div>
        ) : (
          <button type="button" onClick={() => setShowAlias(true)} className="text-sm font-medium text-indigo-600 hover:underline">
            + Custom alias
          </button>
        )}
      </form>

      {error && (
        <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}

      {result && (
        <div className="mt-4 flex flex-col gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-emerald-700">Your short link</p>
            <a href={result.shortUrl} target="_blank" rel="noreferrer" className="block truncate text-lg font-semibold text-emerald-900 hover:underline">
              {result.shortUrl}
            </a>
          </div>
          <CopyButton text={result.shortUrl} />
        </div>
      )}
    </div>
  );
}

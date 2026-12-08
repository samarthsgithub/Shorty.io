import { ShortenForm } from "@/components/ShortenForm";

const features = [
  { title: "Fast redirects", body: "Hot links are served from a Redis cache, so most clicks never touch the database." },
  { title: "Click analytics", body: "Daily clicks and top referrers for every link, recorded without slowing the redirect." },
  { title: "Custom aliases", body: "Pick a memorable slug like /my-launch, or let us generate a short random one." },
];

export default function Home() {
  return (
    <div className="space-y-14">
      <section className="mx-auto max-w-2xl text-center">
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Short links, with the numbers behind them.</h1>
        <p className="mt-4 text-lg text-slate-600">Paste a URL, get a short link. Create an account to track clicks.</p>
        <div className="mt-8 text-left">
          <ShortenForm />
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {features.map((f) => (
          <div key={f.title} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold">{f.title}</h2>
            <p className="mt-1 text-sm text-slate-600">{f.body}</p>
          </div>
        ))}
      </section>
    </div>
  );
}

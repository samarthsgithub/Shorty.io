// Load test for the redirect hot path.
//   node scripts/benchmark.mjs <baseUrl> <numCodes> [seconds] [connections]
// Seeds <numCodes> links through the API (bench-0 .. bench-N), then hammers GET /bench-i.
// Traffic is skewed like real traffic: 80% of requests go to the hottest 20% of codes.
import autocannon from "autocannon";

const [base, nCodes = "1000", seconds = "10", connections = "50"] = process.argv.slice(2);
const N = Number(nCodes);

for (let i = 0; i < N; i++) {
  await fetch(`${base}/api/links`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ longUrl: `https://example.com/bench/${i}`, customAlias: `bench-${i}` }),
  }); // 409 on re-runs is fine
}

const hot = Math.max(1, Math.floor(N * 0.2));
const pick = () => (Math.random() < 0.8 ? Math.floor(Math.random() * hot) : Math.floor(Math.random() * N));

const result = await autocannon({
  url: base,
  connections: Number(connections),
  duration: Number(seconds),
  requests: [{ method: "GET", setupRequest: (req) => ({ ...req, path: `/bench-${pick()}` }) }],
});

console.log(JSON.stringify({
  codes: N,
  reqPerSec: Math.round(result.requests.average),
  latencyAvgMs: result.latency.average,
  p50: result.latency.p50, p97_5: result.latency.p97_5, p99: result.latency.p99, maxMs: result.latency.max,
  total: result.requests.total, redirects3xx: result["3xx"], non2xx: result.non2xx, errors: result.errors, timeouts: result.timeouts,
}));

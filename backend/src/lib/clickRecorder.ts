import { env } from "../config/env";
import { prisma } from "./prisma";

// Click analytics, kept OFF the redirect's critical path.
//
//   redirect handler --recordClick()--> in-memory buffer --every 2s / 500 events--> one INSERT
//
// recordClick() is synchronous and does no I/O, so a redirect never waits on the
// database for analytics. Writing in batches turns N inserts into 1.
//
// Trade-off (deliberate, worth saying in an interview): this is fire-and-forget.
// A hard crash (kill -9, power loss) loses the unflushed buffer, at most one flush
// interval of clicks. Graceful shutdown flushes first. If exact counts mattered
// (billing), you'd put a durable queue (Redis Streams / Kafka / BullMQ) here.

export interface ClickInput {
  linkId: number;
  referrer?: string;
  userAgent?: string;
}

interface BufferedClick {
  linkId: number;
  referrer: string | null;
  userAgent: string | null;
  createdAt: Date;
}

let buffer: BufferedClick[] = [];
let flushing: Promise<void> | null = null;
let timer: NodeJS.Timeout | null = null;

// Keep only the host of the Referer header: groups cleanly ("twitter.com") and
// avoids storing full URLs that can contain personal data in the query string.
export function referrerHost(referer: string | undefined): string | null {
  if (!referer) return null;
  try {
    return new URL(referer).hostname.toLowerCase().slice(0, 255) || null;
  } catch {
    return null;
  }
}

export function recordClick({ linkId, referrer, userAgent }: ClickInput): void {
  buffer.push({
    linkId,
    referrer: referrerHost(referrer),
    userAgent: userAgent ? userAgent.slice(0, 255) : null,
    createdAt: new Date(),
  });
  // Backpressure: bound memory, drop the oldest.
  if (buffer.length > env.clicks.maxBuffer) {
    buffer.splice(0, buffer.length - env.clicks.maxBuffer);
  }
  if (buffer.length >= env.clicks.batchSize) void flushClicks();
}

async function writeBatch(batch: BufferedClick[]): Promise<void> {
  try {
    await prisma.clickEvent.createMany({ data: batch });
  } catch {
    // Most likely cause: a link in the batch was deleted after the click (FK violation
    // fails the whole insert). Keep only clicks whose link still exists and retry once.
    const ids = [...new Set(batch.map((c) => c.linkId))];
    const existing = new Set((await prisma.link.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((l) => l.id));
    const valid = batch.filter((c) => existing.has(c.linkId));
    if (valid.length > 0) await prisma.clickEvent.createMany({ data: valid });
  }
}

export function flushClicks(): Promise<void> {
  if (flushing) return flushing; // one flush at a time
  if (buffer.length === 0) return Promise.resolve();

  const batch = buffer;
  buffer = [];
  flushing = writeBatch(batch)
    .catch((err) => {
      console.error(`[clicks] failed to write ${batch.length} click(s): ${(err as Error).message}`);
      // DB likely down: put them back (bounded) so the next flush retries.
      buffer = batch.concat(buffer).slice(-env.clicks.maxBuffer);
    })
    .finally(() => {
      flushing = null;
    });
  return flushing;
}

export function startClickFlusher(): void {
  if (timer) return;
  timer = setInterval(() => void flushClicks(), env.clicks.flushIntervalMs);
  timer.unref(); // don't keep the process alive just for this
}

// Call on shutdown, before disconnecting Prisma.
export async function stopClickFlusher(): Promise<void> {
  if (timer) clearInterval(timer);
  timer = null;
  await flushing;
  await flushClicks();
}

export function pendingClicks(): number {
  return buffer.length;
}

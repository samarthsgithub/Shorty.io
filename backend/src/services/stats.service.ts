import { prisma } from "../lib/prisma";
import { AppError } from "../middleware/AppError";

const DAY_MS = 86_400_000;

export async function getLinkStats(userId: number, linkId: number, days: number) {
  // Ownership check doubles as the existence check (404 either way).
  const link = await prisma.link.findFirst({ where: { id: linkId, userId } });
  if (!link) throw new AppError(404, "Link not found");

  const startOfToday = new Date();
  startOfToday.setUTCHours(0, 0, 0, 0);
  const since = new Date(startOfToday.getTime() - (days - 1) * DAY_MS);

  const [totalClicks, perDay, referrers] = await Promise.all([
    prisma.clickEvent.count({ where: { linkId } }),
    prisma.$queryRaw<{ day: Date; clicks: number }[]>`
      SELECT date_trunc('day', "createdAt") AS day, COUNT(*)::int AS clicks
      FROM "ClickEvent"
      WHERE "linkId" = ${linkId} AND "createdAt" >= ${since}
      GROUP BY 1 ORDER BY 1`,
    prisma.clickEvent.groupBy({
      by: ["referrer"],
      where: { linkId, createdAt: { gte: since } },
      _count: { _all: true },
      orderBy: { _count: { referrer: "desc" } },
      take: 5,
    }),
  ]);

  // Fill days with no clicks with 0 so charts get a continuous series.
  const byDay = new Map(perDay.map((r) => [r.day.toISOString().slice(0, 10), r.clicks]));
  const clicksByDay = Array.from({ length: days }, (_, i) => {
    const date = new Date(since.getTime() + i * DAY_MS).toISOString().slice(0, 10);
    return { date, clicks: byDay.get(date) ?? 0 };
  });

  return {
    linkId: link.id,
    shortCode: link.shortCode,
    totalClicks,
    periodDays: days,
    clicksInPeriod: clicksByDay.reduce((sum, d) => sum + d.clicks, 0),
    clicksByDay,
    topReferrers: referrers.map((r) => ({ referrer: r.referrer ?? "direct", clicks: r._count._all })),
  };
}

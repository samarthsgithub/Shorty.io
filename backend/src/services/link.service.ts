import { Prisma } from "../generated/prisma/client";
import { AppError } from "../middleware/AppError";
import { prisma } from "../lib/prisma";
import { generateShortCode } from "../lib/shortCode";
import { env } from "../config/env";
import { cacheInvalidate } from "../lib/linkCache";

const MAX_GENERATION_ATTEMPTS = 5;

const OWN_HOST = new URL(env.baseUrl).host.toLowerCase();

function parseHttpUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function toShortUrl(shortCode: string): string {
  return `${env.baseUrl.replace(/\/$/, "")}/${shortCode}`;
}

function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

interface CreateShortLinkInput {
  longUrl: string;
  customAlias?: string;
  userId?: number;
}

export async function createShortLink({ longUrl, customAlias, userId }: CreateShortLinkInput) {
  const parsed = parseHttpUrl(longUrl);
  if (!parsed) {
    throw new AppError(400, "longUrl must be a valid http(s) URL");
  }
  // Shortening our own links would allow redirect chains/loops.
  if (parsed.host.toLowerCase() === OWN_HOST) {
    throw new AppError(400, "Cannot shorten a URL that points to this service");
  }

  if (customAlias) {
    try {
      const link = await prisma.link.create({
        data: { shortCode: customAlias, longUrl, userId },
      });
      // A "not found" answer may be cached for this alias; drop it now that it exists.
      await cacheInvalidate(link.shortCode);
      return { ...link, shortUrl: toShortUrl(link.shortCode) };
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new AppError(409, `Alias "${customAlias}" is already taken`);
      }
      throw err;
    }
  }

  for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt++) {
    const shortCode = generateShortCode();
    try {
      const link = await prisma.link.create({ data: { shortCode, longUrl, userId } });
      return { ...link, shortUrl: toShortUrl(link.shortCode) };
    } catch (err) {
      if (!isUniqueConstraintError(err)) throw err;
      // Extremely unlikely with a 62^7 code space — retry with a fresh random code.
    }
  }

  throw new AppError(500, "Could not generate a unique short code, please try again");
}

// Keyset pagination (WHERE id < cursor) instead of OFFSET: stays fast on large
// tables because the primary-key index is used, and is stable while rows are added.
export async function listUserLinks(userId: number, limit: number, cursor?: number) {
  const rows = await prisma.link.findMany({
    where: { userId, ...(cursor ? { id: { lt: cursor } } : {}) },
    orderBy: { id: "desc" },
    take: limit + 1,
  });
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  return {
    links: page.map((l) => ({ ...l, shortUrl: toShortUrl(l.shortCode) })),
    nextCursor: hasMore ? page[page.length - 1].id : null,
  };
}

export async function deleteUserLink(userId: number, id: number) {
  // Scoping the delete by userId makes ownership part of the query itself.
  // Not-found and not-yours both return 404 so we don't reveal which ids exist.
  const link = await prisma.link.findFirst({ where: { id, userId } });
  if (!link) throw new AppError(404, "Link not found");
  await prisma.link.deleteMany({ where: { id, userId } });
  // Delete from the DB first, then the cache: the other order would let a
  // concurrent redirect re-cache the row we're about to delete.
  await cacheInvalidate(link.shortCode);
}

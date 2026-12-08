import { z } from "zod";

// Words that would shadow real routes or look official. Compared case-insensitively.
export const RESERVED_ALIASES = new Set([
  "api", "health", "admin", "login", "logout", "signup", "register", "auth",
  "static", "assets", "favicon.ico", "robots.txt", "sitemap.xml", "dashboard", "links",
]);

// Shape of any short code we can possibly have stored (generated or custom).
export const SHORT_CODE_PATTERN = /^[A-Za-z0-9_-]{3,32}$/;

export const createLinkSchema = z.object({
  longUrl: z.string().trim().min(1, "longUrl is required").max(2048, "longUrl is too long (max 2048)"),
  customAlias: z
    .string()
    .regex(SHORT_CODE_PATTERN, "customAlias must be 3-32 chars: letters, numbers, - or _")
    .refine((v) => !RESERVED_ALIASES.has(v.toLowerCase()), "customAlias is reserved")
    .optional(),
});

export type CreateLinkInput = z.infer<typeof createLinkSchema>;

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

export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).email("email must be valid"),
  // scrypt has no 72-byte truncation like bcrypt, but cap length to bound hashing cost.
  password: z.string().min(8, "password must be at least 8 characters").max(128, "password is too long"),
});

export const listLinksQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.coerce.number().int().positive().optional(),
});

export const linkIdSchema = z.coerce.number().int().positive();

export const statsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(30),
});

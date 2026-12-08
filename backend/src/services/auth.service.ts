import { Prisma } from "../generated/prisma/client";
import { prisma } from "../lib/prisma";
import { signToken } from "../lib/jwt";
import { hashPassword, verifyPassword } from "../lib/password";
import { AppError } from "../middleware/AppError";

interface Credentials {
  email: string;
  password: string;
}

function publicUser(user: { id: number; email: string; createdAt: Date }) {
  return { id: user.id, email: user.email, createdAt: user.createdAt };
}

export async function signup({ email, password }: Credentials) {
  const passwordHash = await hashPassword(password);
  try {
    const user = await prisma.user.create({ data: { email, passwordHash } });
    return { user: publicUser(user), token: signToken(user.id) };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new AppError(409, "Email already registered");
    }
    throw err;
  }
}

// Hashed once at startup so that logins for unknown emails still spend the same
// time hashing; otherwise response timing reveals which emails are registered.
const dummyHash = hashPassword("dummy-password-for-timing");

export async function login({ email, password }: Credentials) {
  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await verifyPassword(password, user?.passwordHash ?? (await dummyHash));
  // Same message for "no such user" and "wrong password" on purpose.
  if (!user || !ok) throw new AppError(401, "Invalid email or password");
  return { user: publicUser(user), token: signToken(user.id) };
}

export async function getUser(id: number) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw new AppError(401, "Authentication required");
  return publicUser(user);
}

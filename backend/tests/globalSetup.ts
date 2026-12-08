import { execSync } from "node:child_process";

// Runs once before the whole suite: make sure the test DB exists and is migrated.
// `prisma migrate deploy` creates the database if it's missing.
export default function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5433/url_shortener_test?schema=public";
  if (!/_test\b/.test(url)) {
    throw new Error(`Refusing to run tests against a non-test database: ${url}`);
  }
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url },
  });
}

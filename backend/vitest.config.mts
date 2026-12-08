import { defineConfig } from "vitest/config";

// Tests run against a dedicated database so they can wipe tables freely
// without ever touching development data.
const TEST_DB = "url_shortener_test";
const baseUrl = process.env.TEST_DATABASE_URL ?? `postgresql://postgres:postgres@localhost:5433/${TEST_DB}?schema=public`;

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/globalSetup.ts"],
    fileParallelism: false, // integration files share one DB
    env: {
      NODE_ENV: "test",
      // Caching is off by default in tests (and never touches the dev Redis DB);
      // tests/integration/cache.test.ts turns it on explicitly.
      REDIS_URL: "",
      DATABASE_URL: baseUrl,
      JWT_SECRET: "test-secret-test-secret-test-secret-123",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      BASE_URL: "http://short.test",
      RATE_LIMIT_CREATE_PER_MIN: "1000",
      RATE_LIMIT_REDIRECT_PER_MIN: "1000",
    },
  },
});

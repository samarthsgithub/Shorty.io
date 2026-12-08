import { app } from "./app";
import { env } from "./config/env";
import { startClickFlusher, stopClickFlusher } from "./lib/clickRecorder";
import { cacheClose } from "./lib/linkCache";
import { prisma } from "./lib/prisma";

startClickFlusher();

const server = app.listen(env.port, () => {
  console.log(`Server listening on port ${env.port} [${env.nodeEnv}]`);
});

// Graceful shutdown: stop accepting connections, let in-flight requests finish,
// then close the DB pool. Orchestrators (Docker, k8s) send SIGTERM on deploy.
function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  const force = setTimeout(() => process.exit(1), 10_000);
  force.unref();
  server.close(async () => {
    await stopClickFlusher(); // flush buffered clicks before the DB closes
    await prisma.$disconnect();
    await cacheClose();
    process.exit(0);
  });
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

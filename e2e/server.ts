import { spawn } from "node:child_process";
import { request } from "node:http";
import { createServer } from "node:https";
import { generate } from "selfsigned";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import * as schema from "../src/db/schema";
import { addSampleRegistry, testDatabaseUrl } from "./fixtures";

async function main() {
  const code = process.env.AETHER_TEST_INVITE;
  if (!code) throw new Error("Launch the integration server through Playwright.");
  const connectionString = testDatabaseUrl();
  if (!process.env.AETHER_TEST_DATABASE_URL) {
    const pg = new PGLiteSocketServer({
      db: await PGlite.create(),
      host: "127.0.0.1",
      port: Number(new URL(connectionString).port),
      maxConnections: 12,
    });
    await pg.start();
  }

  const pool = new Pool({ connectionString });
  const db = drizzle(pool, { schema });
  await migrate(db, { migrationsFolder: "./drizzle" });
  await db.transaction(addSampleRegistry);
  await pool.end();

  // WebKit needs a secure origin for production cookies. This certificate is
  // ephemeral and is never installed on the host.
  const cert = await generate([{ name: "commonName", value: "localhost" }], {
    algorithm: "sha256",
    extensions: [{ name: "subjectAltName", altNames: [{ type: 2, value: "localhost" }] }],
  });
  createServer({ key: cert.private, cert: cert.cert }, (req, res) => {
    const upstream = request(
      {
        hostname: "127.0.0.1",
        port: 3174,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, "x-forwarded-proto": "https" },
      },
      (response) => {
        res.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(res);
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(503);
      res.end();
    });
    req.pipe(upstream);
  }).listen(3175, "127.0.0.1");

  const app = spawn(
    process.execPath,
    [require.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", "3174"],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        NODE_ENV: "production",
        NEXT_TELEMETRY_DISABLED: "1",
        DATABASE_URL: connectionString,
        AETHER_TEST_DATABASE_URL: connectionString,
        AETHER_SIGNUP_CODE: code,
        AETHER_TEST_SIGNING: "1",
        AETHER_DATA_MODE: "sample",
        RESEND_API_KEY: "",
        EMAIL_FROM: "",
        APP_URL: "",
        OPENSKY_CLIENT_ID: "",
        OPENSKY_CLIENT_SECRET: "",
      },
    },
  );
  app.on("exit", (exit) => process.exit(exit ?? 1));
}

main().catch((error: unknown) => {
  console.error(
    "Test server could not start:",
    error instanceof Error ? error.message.split("\n")[0] : "Unknown error",
  );
  process.exit(1);
});

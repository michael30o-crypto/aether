import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  driver: "pglite",
  schema: "./src/db/schema.ts",
  dbCredentials: {
    // Embedded Postgres for development. Swap to a Neon/Postgres URL for production.
    url: "./pgdata",
  },
});

import { defineConfig } from "drizzle-kit";
import { localDataDir, postgresUrl } from "./src/db/config";

// Use the same database selection as the app.
export default defineConfig(
  process.env.DATABASE_URL || process.env.NODE_ENV === "production"
    ? {
        dialect: "postgresql",
        schema: "./src/db/schema.ts",
        dbCredentials: { url: postgresUrl() },
      }
    : {
        dialect: "postgresql",
        driver: "pglite",
        schema: "./src/db/schema.ts",
        dbCredentials: {
          // Embedded Postgres for development. Swap to a Neon/Postgres URL for production.
          url: localDataDir(),
        },
      },
);

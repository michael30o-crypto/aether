if (process.env.NODE_ENV === "production" || process.env.DATABASE_URL) {
  throw new Error("This operation is limited to local PGlite. Use db:migrate for Postgres.");
}

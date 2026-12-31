export function localDataDir() {
  const dir = process.env.PGLITE_DIR || "./pgdata-registry";
  if (process.env.AETHER_DATA_MODE === "sample" || /(?:^|[\\/])pgdata-sample/i.test(dir))
    throw new Error("Sample stores cannot be opened by Aether. Use a registry directory.");
  return dir;
}

export function isBrowserTestDatabase(value: string | undefined) {
  if (!value || !URL.canParse(value)) return false;
  const url = new URL(value);
  return ["postgres:", "postgresql:"].includes(url.protocol) &&
    ["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname === "/aether_e2e" && !url.search;
}

export function postgresUrl() {
  const value = process.env.DATABASE_URL?.trim();
  if (!value || !URL.canParse(value) || !/^postgres(ql)?:\/\//.test(value)) {
    throw new Error("A Postgres DATABASE_URL is required. Embedded storage is for development only.");
  }
  if (new URL(value).pathname === "/aether_sample") throw new Error("The former sample database is not an operational registry.");
  return value;
}

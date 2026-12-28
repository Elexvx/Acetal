import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readLocalRuntime, withLocalRuntimeLock } from "./local-runtime-config.mjs";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await withLocalRuntimeLock(root, "db:prepare", async () => {
const file = path.join(root, ".runtime/local.json");
const localRuntime = readLocalRuntime(root, { requireConfig: false });
if (localRuntime.pinned) {
  console.log(
    `Pinned local database ${localRuntime.database.host}:${localRuntime.database.port}/${localRuntime.database.database} is configured. db:prepare validated the canonical runtime and did not create or switch databases.`,
  );
  return;
}
mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
const existed = existsSync(file);
const config = existed
  ? JSON.parse(readFileSync(file, "utf8"))
  : {
      ACETAL_DB_URL: "jdbc:postgresql://127.0.0.1:5432/acetal",
      ACETAL_DB_USER: "acetal",
      ACETAL_DB_PASSWORD: randomBytes(32).toString("hex"),
      ACETAL_BOOTSTRAP_PASSWORD: randomBytes(24).toString("base64url"),
      ACETAL_SECRET_KEYS: "primary=" + randomBytes(32).toString("base64"),
      ACETAL_SECRET_ACTIVE_KEY: "primary",
      ACETAL_COOKIE_SECURE: "false",
    };
let mutated = !existed;
if (!config.ACETAL_SECRET_KEYS) {
  config.ACETAL_SECRET_KEYS = "primary=" + randomBytes(32).toString("base64");
  config.ACETAL_SECRET_ACTIVE_KEY = config.ACETAL_SECRET_ACTIVE_KEY || "primary";
  mutated = true;
}
if (mutated)
  writeFileSync(file, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
if (
  config.ACETAL_DB_URL !== "jdbc:postgresql://127.0.0.1:5432/acetal" ||
  config.ACETAL_DB_USER !== "acetal"
)
  throw new Error(
    "db:prepare only prepares the fresh-clone default acetal database. For an existing custom database, adopt the running backend or use the guarded switch workflow; no SQL was run.",
  );
const psql = process.env.PSQL_BIN ?? config.PSQL_BIN ?? "psql";
const dockerContainer = process.env.ACETAL_PSQL_DOCKER_CONTAINER ?? config.ACETAL_PSQL_DOCKER_CONTAINER;
function sql(statement) {
  const command = dockerContainer ? "docker" : psql;
  const host = process.env.PGHOST ?? "127.0.0.1";
  const port = process.env.PGPORT ?? "5432";
  const args = dockerContainer
    ? ["exec", "-i", dockerContainer, "psql", "-X", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-At"]
    : ["-X", "-h", host, "-p", port, "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-At"];
  const result = spawnSync(
    command,
    args,
    { input: statement, encoding: "utf8" },
  );
  if (result.status !== 0)
    throw new Error(
      result.stderr || "PostgreSQL client unavailable; set PSQL_BIN",
    );
  return result.stdout.trim();
}
const literal = (s) => "'" + s.replaceAll("'", "''") + "'";
if (!sql("SELECT 1 FROM pg_roles WHERE rolname='acetal'"))
  sql(
    `CREATE ROLE acetal LOGIN PASSWORD ${literal(config.ACETAL_DB_PASSWORD)}`,
  );
else if (!existed)
  sql(
    `ALTER ROLE acetal LOGIN PASSWORD ${literal(config.ACETAL_DB_PASSWORD)}`,
  );
if (!sql("SELECT 1 FROM pg_database WHERE datname='acetal'"))
  sql("CREATE DATABASE acetal OWNER acetal");
console.log(
  "Independent database acetal is ready. Local credentials: .runtime/local.json (mode 0600).",
);
});

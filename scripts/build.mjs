// Build entry point used by `npm run build`.
//
// On Vercel production builds it first applies pending Prisma migrations to the
// production database, so schema and code ship together. Preview and local builds
// never touch the database. Connection strings are never printed.
import { spawnSync } from "node:child_process";

const isProductionDeploy = process.env.VERCEL_ENV === "production";

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { stdio: "pipe", env, shell: process.platform === "win32", encoding: "utf8" });
  const output = `${result.stdout || ""}${result.stderr || ""}`;
  process.stdout.write(redact(output));
  return { ok: result.status === 0, output };
}

function redact(text) {
  return text.replace(/postgres(ql)?:\/\/[^\s"']+/gi, "postgresql://<redacted>");
}

// Prisma Migrate needs a direct (non-pooled) connection: advisory locks do not
// work through Neon's PgBouncer pooler.
function directDatabaseUrl() {
  const explicit = process.env.DATABASE_URL_UNPOOLED || process.env.POSTGRES_URL_NON_POOLING || process.env.DIRECT_URL;
  if (explicit) return explicit;
  const pooled = process.env.DATABASE_URL || process.env.POSTGRES_PRISMA_URL;
  if (!pooled) return null;
  try {
    const url = new URL(pooled);
    url.hostname = url.hostname.replace("-pooler.", ".");
    url.searchParams.delete("pgbouncer");
    return url.toString();
  } catch {
    return pooled;
  }
}

function migrateProductionDatabase() {
  const databaseUrl = directDatabaseUrl();
  if (!databaseUrl) {
    console.error("[build] No database URL is configured for production; refusing to deploy without migrations.");
    process.exit(1);
  }
  const env = { ...process.env, DATABASE_URL: databaseUrl };

  console.log("[build] Applying Prisma migrations to the production database...");
  const deploy = run("npx", ["prisma", "migrate", "deploy"], env);
  if (deploy.ok) return;

  if (/P3005/.test(deploy.output)) {
    // The database was created without migration history (e.g. with db push).
    // Bring it up to the schema without allowing any data loss; Prisma refuses
    // destructive changes unless --accept-data-loss is passed, which we never do.
    console.log("[build] Database has no migration history (P3005); syncing schema with prisma db push (no data loss allowed)...");
    const push = run("npx", ["prisma", "db", "push", "--skip-generate"], env);
    if (push.ok) return;
  }

  console.error("[build] Database migration failed; stopping the build so the live site keeps running the previous version.");
  process.exit(1);
}

if (isProductionDeploy) {
  migrateProductionDatabase();
}

const build = spawnSync("npx", ["next", "build"], { stdio: "inherit", shell: process.platform === "win32" });
process.exit(build.status ?? 1);

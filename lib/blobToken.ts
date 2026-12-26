// Which Vercel Blob key works. When a store is connected while BLOB_READ_WRITE_TOKEN is already
// taken (say by a key from an old or deleted store), Vercel gives the new key a prefixed name, and
// the stale one keeps being used. This finds a key the store accepts and uses it everywhere.

export type BlobTokenCheck = { name: string; ok: boolean; detail: string };

/** Names (never values) of every Blob key on this server, BLOB_READ_WRITE_TOKEN first. */
export function blobTokenNames() {
  return Object.keys(process.env)
    .filter((name) => /READ_WRITE_TOKEN$/.test(name) && (process.env[name] ?? "").startsWith("vercel_blob_rw_"))
    .sort((a, b) => (a === "BLOB_READ_WRITE_TOKEN" ? -1 : b === "BLOB_READ_WRITE_TOKEN" ? 1 : a.localeCompare(b)));
}

/** Seam for tests: ask the store for one file with a key. */
export const blobProbe = {
  list: async (token: string) => {
    const { list } = await import("@vercel/blob");
    await list({ limit: 1, token });
  },
};

const withTimeout = <T,>(work: Promise<T>, ms: number) => Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`no answer in ${ms / 1000} s`)), ms))]);

/** Each key, tried against its store. */
export async function checkBlobTokens(): Promise<BlobTokenCheck[]> {
  return Promise.all(
    blobTokenNames().map(async (name) => {
      try {
        await withTimeout(blobProbe.list(process.env[name] ?? ""), 6_000);
        return { name, ok: true, detail: "works" };
      } catch (error) {
        return { name, ok: false, detail: `refused: ${(error instanceof Error ? error.message : String(error)).slice(0, 160)}` };
      }
    }),
  );
}

let adopted: string | null = null;
/** The prefixed key now used in place of a refused BLOB_READ_WRITE_TOKEN, if any. */
export function adoptedBlobToken() {
  return adopted;
}

/**
 * When BLOB_READ_WRITE_TOKEN is missing or refused but another key works, put the working one
 * under that name, so every upload, picture and deletion uses it. Run once when the server starts.
 */
export async function adoptWorkingBlobToken(): Promise<string | null> {
  const names = blobTokenNames();
  if (!names.some((name) => name !== "BLOB_READ_WRITE_TOKEN")) return null;
  const checks = await checkBlobTokens();
  if (checks.find((check) => check.name === "BLOB_READ_WRITE_TOKEN")?.ok) return null;
  const working = checks.find((check) => check.ok && check.name !== "BLOB_READ_WRITE_TOKEN");
  if (!working) return null;
  process.env.BLOB_READ_WRITE_TOKEN = process.env[working.name];
  adopted = working.name;
  console.warn(`[Blob] BLOB_READ_WRITE_TOKEN was refused; using ${working.name} instead.`);
  return adopted;
}

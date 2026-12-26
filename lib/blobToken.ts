// Which Vercel Blob key works. Two ways the usual key goes wrong: it was pasted with quotes or
// spaces around it, or a store was connected while BLOB_READ_WRITE_TOKEN was taken (Vercel then
// gives the new key a prefixed name, and the stale one keeps being used). This finds a key the
// store accepts and uses it everywhere.

export type BlobTokenCheck = { name: string; ok: boolean; detail: string };

const PREFIX = "vercel_blob_rw_";

/** A key without the quotes, spaces or line breaks a paste can leave around it. */
const unwrap = (value: string) => value.trim().replace(/^(["'`])([\s\S]*)\1$/, "$2").trim();

/** Whether the value was pasted as a whole line, NAME=value (or export NAME="value"). */
const WHOLE_LINE = /^(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=\s*([\s\S]+)$/;

/** The key itself: unwrapped, and taken out of a whole NAME=value line if it was pasted as one. */
export function cleanBlobToken(value: string | undefined) {
  const clean = unwrap(value ?? "");
  if (clean.startsWith(PREFIX)) return clean;
  const line = clean.match(WHOLE_LINE);
  return line ? unwrap(line[1]) : clean;
}

/**
 * The key to hand every Blob call (put, del, handleUpload): BLOB_READ_WRITE_TOKEN cleaned of
 * quotes, spaces and a NAME= part. Undefined when unset, so the library's own error shows.
 */
export function blobToken(): string | undefined {
  return cleanBlobToken(process.env.BLOB_READ_WRITE_TOKEN) || undefined;
}

/** Names (never values) of every Blob key on this server, BLOB_READ_WRITE_TOKEN first. */
export function blobTokenNames() {
  return Object.keys(process.env)
    .filter((name) => /READ_WRITE_TOKEN$/.test(name) && cleanBlobToken(process.env[name]).startsWith(PREFIX))
    .sort((a, b) => (a === "BLOB_READ_WRITE_TOKEN" ? -1 : b === "BLOB_READ_WRITE_TOKEN" ? 1 : a.localeCompare(b)));
}

/** What the usual key looks like, in words that give nothing of it away. */
export function describeBlobToken() {
  const raw = process.env.BLOB_READ_WRITE_TOKEN;
  if (!raw) return "BLOB_READ_WRITE_TOKEN is not set";
  const clean = cleanBlobToken(raw);
  const notes = [`${raw.length} characters`];
  if (raw !== raw.trim()) notes.push("has spaces or a line break around it");
  if (/^\s*["'`]/.test(raw)) notes.push("is wrapped in quotes");
  if (!unwrap(raw).startsWith(PREFIX) && WHOLE_LINE.test(unwrap(raw))) notes.push("is a whole NAME=value line rather than just the value");
  if (clean.startsWith(PREFIX)) notes.push(`starts with ${PREFIX} once cleaned (right)`);
  else {
    const kind = clean.startsWith("vercel_blob_") ? "another kind of Blob key (it should be a read-write key)"
      : /^store_/.test(clean) ? "a store id, not a key"
      : /^https?:\/\//.test(clean) ? "a web address, not a key"
      : clean.includes("=") ? "a whole line like NAME=value, not just the value"
      : "something else";
    notes.push(`does not start with ${PREFIX}: it looks like ${kind}`);
  }
  return `BLOB_READ_WRITE_TOKEN ${notes.join(", ")}`;
}

/** Seam for tests: ask the store for one file with a key. */
export const blobProbe = {
  list: async (token: string) => {
    const { list } = await import("@vercel/blob");
    await list({ limit: 1, token });
  },
};

const withTimeout = <T,>(work: Promise<T>, ms: number) => Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`no answer in ${ms / 1000} s`)), ms))]);

/** Each key, cleaned and tried against its store. */
export async function checkBlobTokens(): Promise<BlobTokenCheck[]> {
  return Promise.all(
    blobTokenNames().map(async (name) => {
      try {
        await withTimeout(blobProbe.list(cleanBlobToken(process.env[name])), 6_000);
        return { name, ok: true, detail: "works" };
      } catch (error) {
        return { name, ok: false, detail: `refused: ${(error instanceof Error ? error.message : String(error)).slice(0, 160)}` };
      }
    }),
  );
}

let adopted: string | null = null;
/** What the app did about a bad usual key ("" when nothing). */
export function adoptedBlobToken() {
  return adopted;
}

/**
 * Make BLOB_READ_WRITE_TOKEN a key the store accepts: the cleaned usual key, or else another
 * key that works, so every upload, picture and deletion uses it. Run once when the server starts.
 */
export async function adoptWorkingBlobToken(): Promise<string | null> {
  const names = blobTokenNames();
  const usualRaw = process.env.BLOB_READ_WRITE_TOKEN ?? "";
  const needsCleaning = names.includes("BLOB_READ_WRITE_TOKEN") && cleanBlobToken(usualRaw) !== usualRaw;
  if (!needsCleaning && !names.some((name) => name !== "BLOB_READ_WRITE_TOKEN")) return null;
  const checks = await checkBlobTokens();
  const working = checks.find((check) => check.ok);
  if (!working) return null;
  if (working.name === "BLOB_READ_WRITE_TOKEN" && !needsCleaning) return null;
  process.env.BLOB_READ_WRITE_TOKEN = cleanBlobToken(process.env[working.name]);
  adopted = working.name === "BLOB_READ_WRITE_TOKEN" ? "BLOB_READ_WRITE_TOKEN with only the key kept (the quotes, spaces or NAME= part removed)" : working.name;
  console.warn(`[Blob] using ${adopted}.`);
  return adopted;
}

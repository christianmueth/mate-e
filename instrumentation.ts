// Runs once when a server instance starts.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Use a Blob key the store accepts, when the usual one is stale (see lib/blobToken.ts).
  const { adoptWorkingBlobToken } = await import("./lib/blobToken");
  await adoptWorkingBlobToken().catch((error) => console.warn("[Blob] key check failed:", error instanceof Error ? error.message : error));
}

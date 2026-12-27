import { NextResponse } from "next/server";
import { prisma, safeUpsertUser } from "@/lib/db";
import { getPresentation, listPresentations } from "@/lib/presentations";
import { pictureFits } from "@/lib/presentationContent";
import { auth } from "@clerk/nextjs/server";
import { adoptedBlobToken, checkBlobTokens, describeBlobToken } from "@/lib/blobToken";
import { findPhoto, illustrationProblem, imageGenerationAvailable, storeProblem } from "@/lib/slideImages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Step = { step: string; ok: boolean; detail: string };

// GET /api/presentations/picture-check — runs each step a slide picture goes through on this
// server (search the web, download, store, load it back) and says in plain words which one fails.
// Signed-in users only; makes no AI pictures (they cost money) and shows no secrets.
export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
  const steps: Step[] = [];
  const timed = async <T,>(work: () => Promise<T>) => {
    const started = Date.now();
    const value = await work();
    return { value, ms: Date.now() - started };
  };

  // 1. The two photo libraries answer from this server.
  const openverse = await timed(() => fetch("https://api.openverse.org/v1/images/?q=mountain&license=by,cc0,pdm&page_size=5", { headers: { "User-Agent": "Mate-E/1.0 (https://mate-e.com)" }, signal: AbortSignal.timeout(8_000) }).then((r) => r.status).catch((e: Error) => e.message));
  steps.push({ step: "Openverse photo search", ok: openverse.value === 200, detail: `answered ${openverse.value} in ${openverse.ms} ms${openverse.value === 429 ? " (too many requests from this server; Wikimedia Commons is used instead)" : ""}` });
  const commons = await timed(() => fetch("https://commons.wikimedia.org/w/api.php?action=query&format=json&list=search&srsearch=mountain&srnamespace=6&srlimit=3", { headers: { "User-Agent": "Mate-E/1.0 (https://mate-e.com)" }, signal: AbortSignal.timeout(8_000) }).then((r) => r.status).catch((e: Error) => e.message));
  steps.push({ step: "Wikimedia Commons photo search", ok: commons.value === 200, detail: `answered ${commons.value} in ${commons.ms} ms` });

  // Stock photo libraries (modern, professional photos): connected when their key is set, and answering.
  const stockKeys = [
    { name: "Pixabay", key: process.env.PIXABAY_API_KEY?.trim(), url: (key: string) => `https://pixabay.com/api/?key=${encodeURIComponent(key)}&q=mountain&per_page=3&image_type=photo`, headers: () => ({}) },
    { name: "Pexels", key: process.env.PEXELS_API_KEY?.trim(), url: () => "https://api.pexels.com/v1/search?query=mountain&per_page=1", headers: (key: string) => ({ Authorization: key }) },
  ];
  for (const source of stockKeys) {
    if (!source.key) {
      steps.push({ step: `${source.name} stock photos`, ok: true, detail: `not connected (optional: add ${source.name.toUpperCase()}_API_KEY for better photos)` });
      continue;
    }
    const key = source.key;
    const answer = await timed(() => fetch(source.url(key), { headers: source.headers(key), signal: AbortSignal.timeout(8_000) }).then((r) => r.status).catch((e: Error) => e.message));
    steps.push({ step: `${source.name} stock photos`, ok: answer.value === 200, detail: answer.value === 200 ? `connected, answered in ${answer.ms} ms` : `the key was refused or the service didn't answer (${answer.value})` });
  }

  // 2. A whole photo: found, downloaded and stored where slides can show it.
  const photo = await timed(() => findPhoto("mountain lake", 25_000).catch(() => null));
  steps.push({
    step: "Find, download and store a photo",
    ok: Boolean(photo.value),
    detail: photo.value
      ? `stored in ${photo.value.url.includes("/api/slide-pictures/") ? "the app's database (the Blob store didn't take it" + (storeProblem() ? `: ${storeProblem()}` : "") + ")" : "the Blob store"} in ${photo.ms} ms`
      : `no photo came through in ${photo.ms} ms${storeProblem() ? ` (storing failed: ${storeProblem()})` : ""}`,
  });

  // 3. The stored photo loads back, as a slide (and the PowerPoint file) would load it.
  if (photo.value) {
    const back = await timed(() => fetch(photo.value!.url, { signal: AbortSignal.timeout(10_000) }).then((r) => `${r.status} ${r.headers.get("content-type") ?? ""}`).catch((e: Error) => e.message));
    steps.push({ step: "Load the stored photo back", ok: back.value.startsWith("200 image/"), detail: `answered ${back.value} in ${back.ms} ms` });
  }

  // 4. AI pictures: set up or not (none is made here).
  steps.push({ step: "AI pictures set up", ok: imageGenerationAvailable(), detail: imageGenerationAvailable() ? `yes${illustrationProblem() ? `; the last one failed: ${illustrationProblem()}` : ""}` : "no (needs OpenAI's own API key, and PRESENTATION_IMAGES not set to off)" });
  steps.push({ step: "Blob store connected", ok: Boolean(process.env.BLOB_READ_WRITE_TOKEN), detail: process.env.BLOB_READ_WRITE_TOKEN ? "yes" : "no: pictures are kept in the app's database instead" });

  // 5. Each Blob key on this server, by name only, tried against its store.
  const keys = await checkBlobTokens();
  const adopted = adoptedBlobToken();
  steps.push({
    step: "Blob store keys",
    ok: keys.some((key) => key.ok),
    detail: keys.length
      ? keys.map((key) => `${key.name}: ${key.detail}`).join("; ") + (adopted ? ` (the app is using ${adopted})` : "") + `. ${describeBlobToken()}`
      : `no key in the right form (Blob read-write keys start with vercel_blob_rw_). ${describeBlobToken()}. Other key names on this server: ${Object.keys(process.env).filter((name) => /BLOB|READ_WRITE/i.test(name) && name !== "BLOB_READ_WRITE_TOKEN").join(", ") || "none"}`,
  });

  // What happened to the pictures of the last few decks (made, or given pictures), newest first.
  const user = await safeUpsertUser(userId, { id: true }).catch(() => null);
  // The picture log can be saved and read back (a test entry, removed again).
  const logCheck = await timed(async () => {
    if (!user) return "no user record";
    try {
      const entry = await prisma.analyticsEvent.create({ data: { userId: user.id, name: "presentation_picture_log_test", properties: { test: true } } });
      await prisma.analyticsEvent.delete({ where: { id: entry.id } });
      return "ok";
    } catch (error) {
      return error instanceof Error ? error.message.slice(0, 200) : String(error);
    }
  });
  steps.push({ step: "Deck picture log", ok: logCheck.value === "ok", detail: logCheck.value === "ok" ? "can be saved (each new deck and picture pass adds an entry to recentDecks)" : `can't be saved: ${logCheck.value}` });
  const logs = user ? await prisma.analyticsEvent.findMany({ where: { userId: user.id, name: "presentation_picture_log" }, orderBy: { createdAt: "desc" }, take: 4, select: { createdAt: true, properties: true } }).catch(() => []) : [];
  const recentDecks = logs.map((entry) => ({ at: entry.createdAt.toISOString(), ...(entry.properties as Record<string, unknown>) }));
  // The last three decks as they are saved: which slides have room for a picture, which have one
  // and where it came from, and the notes under the deck.
  const savedDecks = user
    ? await (async () => {
        const list = (await listPresentations(user.id).catch(() => [])).slice(0, 3);
        const decks = await Promise.all(list.map((summary) => getPresentation(user.id, summary.id).catch(() => null)));
        return decks.flatMap((deck) => {
          if (!deck) return [];
          const slides = deck.presentation.slides;
          const kind = (credit?: string) => (!credit ? "yours" : /Pixabay/.test(credit) ? "Pixabay" : /Pexels/.test(credit) ? "Pexels" : /^Photo/.test(credit) ? "open photo" : /^Illustration/.test(credit) ? "AI" : "website");
          return [{
            title: deck.title.slice(0, 80),
            slides: slides.length,
            withRoom: slides.filter((slide) => slide.image || pictureFits(slide)).length,
            withPicture: slides.filter((slide) => slide.image).length,
            slideByslide: slides.map((slide, at) => `${at + 1} ${slide.layout}${slide.image ? ` [${kind(slide.image.credit)}]` : pictureFits(slide) ? " (room, none)" : ""}`).join(" | "),
            notes: deck.presentation.made ?? [],
          }];
        });
      })()
    : [];
  return NextResponse.json({ ok: steps.every((item) => item.ok || item.step.startsWith("Openverse") || item.step.startsWith("Blob")), steps, recentDecks, savedDecks }, { headers: { "Cache-Control": "no-store" } });
}

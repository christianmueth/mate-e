import { NextResponse } from "next/server";
import { exportUserData } from "@/lib/account";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/account/export — download everything Mate-E stores about the signed-in user as JSON.
export async function GET() {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const data = await exportUserData(userId);
    if (!data) return NextResponse.json({ ok: false, error: "Account not found." }, { status: 404 });
    const day = new Date().toISOString().slice(0, 10);
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="mate-e-export-${day}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("[Account] export failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to prepare your export right now." }, { status: 500 });
  }
}

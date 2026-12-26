import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { challengeView, claimLive, liveSync, submitLive } from "@/lib/challenges";
import { UserError } from "@/lib/errors";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * A phone in a live duel talks to the server here, several times a second while connecting and
 * whenever the direct connection is down:
 * - `{ rtc?, c?, t? }` checks in, posts its connection offer and inputs, and gets the other phone's.
 * - `{ log }` hands in the finished match; `{ claim: true }` claims the win when the other phone has left.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in to play" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const db = await getDb();
  try {
    if (typeof body.log === "string") {
      const c = await submitLive(db, user, id, body.log);
      return NextResponse.json({ view: await challengeView(db, c, user) }, { headers: { "Cache-Control": "no-store" } });
    }
    if (body.claim === true) {
      const c = await claimLive(db, user, id);
      return NextResponse.json({ view: await challengeView(db, c, user) }, { headers: { "Cache-Control": "no-store" } });
    }
    const sync = await liveSync(db, user, id, { rtc: body.rtc, c: body.c, t: body.t });
    return NextResponse.json(sync, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof UserError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}

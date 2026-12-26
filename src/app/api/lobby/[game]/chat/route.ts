import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { chatRoom } from "@/lib/lobby-chat";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** The game lobby's chatroom polls this for new messages and for the state of the matches posted in it. */
export async function GET(_: Request, { params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const room = await chatRoom(await getDb(), game, await getCurrentUser());
  return NextResponse.json(room, { headers: { "Cache-Control": "no-store" } });
}

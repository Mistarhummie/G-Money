"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/db";
import * as matches from "@/lib/challenges";
import { UserError } from "@/lib/errors";
import { chatRoom, deleteChatMessage, sendChatMessage, type ChatRoom } from "@/lib/lobby-chat";
import { getCurrentUser } from "@/lib/session";

type Result = { error?: string; room?: ChatRoom };

async function attempt(fn: () => Promise<void>): Promise<{ error?: string } | null> {
  try {
    await fn();
    return null;
  } catch (err) {
    if (err instanceof UserError) return { error: err.message };
    throw err;
  }
}

/** Sends a chat message in a game's lobby and hands back the updated room. */
export async function sendChatAction(game: string, body: string): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in to chat" };
  const db = await getDb();
  const failed = await attempt(async () => void (await sendChatMessage(db, user, game, body)));
  if (failed) return failed;
  return { room: await chatRoom(db, game, user) };
}

/** Removes a chat message (your own, or anyone's for admins). */
export async function deleteChatAction(game: string, id: string): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in first" };
  const db = await getDb();
  const failed = await attempt(() => deleteChatMessage(db, user, id));
  if (failed) return failed;
  return { room: await chatRoom(db, game, user) };
}

/**
 * Creates a match from the lobby: "post" puts an open match in the chat for anyone to join, "invite" makes a
 * private invite link to send a friend, and "challenge" sends it to one player by username. Opens the match.
 */
export async function newMatchAction(input: {
  game: string;
  stake: number;
  stage?: number;
  mode: "post" | "invite" | "challenge";
  opponent?: string;
}): Promise<{ error?: string }> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/play/${encodeURIComponent(input.game)}`);
  if (input.mode === "challenge" && !input.opponent?.trim()) return { error: "Type your friend's username" };
  let id = "";
  const failed = await attempt(async () => {
    const c = await matches.createChallenge(await getDb(), user, {
      game: input.game,
      stage: input.stage ?? 1,
      stake: Number(input.stake) || 0,
      linkOnly: input.mode === "invite",
      opponent: input.mode === "challenge" ? input.opponent : undefined,
    });
    id = c.id;
  });
  if (failed) return failed;
  redirect(`/challenge/${id}${input.mode === "invite" ? "?invite=1" : ""}`);
}

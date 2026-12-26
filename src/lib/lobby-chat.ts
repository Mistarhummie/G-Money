import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { challenges, lobbyMessages, users, type User } from "@/db/schema";
import { isQuick, OPEN_FOR_MS, prizeFor, WAITING_STALE_MS } from "./challenges";
import { UserError } from "./errors";
import { isArcadeKey } from "./games/arcade";

/** Longest chat message, in characters. */
export const CHAT_MAX_CHARS = 280;
/** How many messages the room shows. */
export const CHAT_HISTORY = 60;
/** A player may send at most this many messages in a minute. */
export const CHAT_PER_MINUTE = 8;
/** …and must wait this long between two. */
export const CHAT_GAP_MS = 1500;

/** A match card in the chat, as one viewer sees it. */
export type ChatMatch = {
  id: string;
  stakeKes: number;
  prizeKes: number;
  stage: number;
  /** open = can still be joined; playing; finished; gone = cancelled or expired. */
  state: "open" | "playing" | "finished" | "gone";
  /** The viewer can join it from the chat now. */
  canJoin: boolean;
  mine: boolean;
};

export type ChatMessage = {
  id: string;
  user: string;
  mine: boolean;
  body: string | null;
  match: ChatMatch | null;
  at: number;
};

export type ChatRoom = { messages: ChatMessage[]; serverNow: number };

function checkGame(game: string) {
  if (!isArcadeKey(game)) throw new UserError("Unknown game");
  return game;
}

/** Removes control characters and squeezes blank lines, so one message can't flood the room. */
export function cleanBody(raw: string): string {
  return raw
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Posts a player's message in a game's lobby chat. */
export async function sendChatMessage(db: Db, user: User, game: string, raw: string, now = new Date()) {
  const key = checkGame(game);
  if (user.bannedAt) throw new UserError("Your account is suspended");
  if (!user.username) throw new UserError("Choose a username on your profile first");
  const body = cleanBody(String(raw ?? ""));
  if (!body) throw new UserError("Type a message first");
  if (body.length > CHAT_MAX_CHARS) throw new UserError(`Keep it under ${CHAT_MAX_CHARS} characters`);

  const recent = await db
    .select({ at: lobbyMessages.createdAt })
    .from(lobbyMessages)
    .where(
      and(
        eq(lobbyMessages.userId, user.id),
        sql`${lobbyMessages.body} is not null`,
        gte(lobbyMessages.createdAt, new Date(now.getTime() - 60_000)),
      ),
    )
    .orderBy(desc(lobbyMessages.createdAt));
  if (recent.length >= CHAT_PER_MINUTE) throw new UserError("You're sending messages too fast. Wait a moment.");
  if (recent[0] && now.getTime() - recent[0].at.getTime() < CHAT_GAP_MS) throw new UserError("Slow down a little.");

  const [row] = await db.insert(lobbyMessages).values({ game: key, userId: user.id, body, createdAt: now }).returning();
  return row;
}

/** Takes a message down. Players can remove their own; admins can remove anyone's. */
export async function deleteChatMessage(db: Db, user: User, id: string, now = new Date()) {
  const [m] = await db.select().from(lobbyMessages).where(eq(lobbyMessages.id, id));
  if (!m || m.deletedAt) return;
  if (m.userId !== user.id && !user.isAdmin) throw new UserError("You can only remove your own messages");
  await db.update(lobbyMessages).set({ deletedAt: now }).where(eq(lobbyMessages.id, id));
}

/** The latest messages in a game's lobby chat, oldest first, with match cards as the viewer sees them. */
export async function chatRoom(db: Db, game: string, viewer: User | null, now = new Date()): Promise<ChatRoom> {
  if (!isArcadeKey(game)) return { messages: [], serverNow: now.getTime() };
  const rows = await db
    .select({ m: lobbyMessages, username: users.username })
    .from(lobbyMessages)
    .innerJoin(users, eq(users.id, lobbyMessages.userId))
    .where(and(eq(lobbyMessages.game, game), isNull(lobbyMessages.deletedAt), isNull(users.bannedAt)))
    .orderBy(desc(lobbyMessages.createdAt))
    .limit(CHAT_HISTORY);

  const ids = rows.map((r) => r.m.challengeId).filter((x): x is string => !!x);
  const matches = new Map(
    ids.length ? (await db.select().from(challenges).where(inArray(challenges.id, ids))).map((c) => [c.id, c]) : [],
  );
  const staleBefore = now.getTime() - WAITING_STALE_MS;

  const messages = rows.reverse().map(({ m, username }): ChatMessage => {
    let match: ChatMatch | null = null;
    const c = m.challengeId ? matches.get(m.challengeId) : undefined;
    if (c) {
      const expired = now.getTime() - c.createdAt.getTime() > OPEN_FOR_MS;
      const abandoned = isQuick(c) && (!c.lastMoveAt || c.lastMoveAt.getTime() < staleBefore);
      const state: ChatMatch["state"] =
        c.status === "open" ? (expired || abandoned ? "gone" : "open") : c.status === "active" ? "playing" : c.status === "finished" ? "finished" : "gone";
      const mine = !!viewer && c.createdBy === viewer.id;
      match = {
        id: c.id,
        stakeKes: c.stakeKes,
        prizeKes: c.stakeKes > 0 ? prizeFor(c.stakeKes) : 0,
        stage: c.stage,
        state,
        canJoin: state === "open" && !mine && (!c.invitedUserId || c.invitedUserId === viewer?.id),
        mine,
      };
    }
    return {
      id: m.id,
      user: username ?? "Player",
      mine: !!viewer && m.userId === viewer.id,
      body: m.body,
      match,
      at: m.createdAt.getTime(),
    };
  });
  return { messages, serverNow: now.getTime() };
}

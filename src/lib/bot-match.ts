import { randomInt } from "node:crypto";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { botMatches, gameSessions, type BotMatch, type GameSession, type User } from "@/db/schema";
import { checkFunds, parseStake, prizeFor } from "./challenges";
import { config } from "./config";
import { UserError } from "./errors";
import { ARCADE, isArcadeKey, type ArcadeKey } from "./games/arcade";
import { matchStage } from "./games/match-setup";
import { lockWallets, postTransfer, walletOf } from "./wallet";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Exec = Db | Tx;

/** Where the house pays bot-match prizes from and keeps lost entries. */
export const HOUSE_BOT = "platform:bot";
/** A bot match not handed in this long after its game's time limit counts as lost. */
const HAND_IN_GRACE_MS = 60_000;

const potOf = (id: string) => `botmatch:${id}`;

/** Used when nobody has played the match setup yet: about what a decent first game scores. */
const BOT_FALLBACK: Partial<Record<ArcadeKey, number>> = { blocks: 1800, darts: 190 };

/**
 * The bot's result for a match against the bot in a race game (Block Stacker, Darts): it plays like a real
 * player, so its score is a recent real result on the same setup, nudged a little either way.
 * Games played against the computer (Pistol Duel) don't need this: the computer plays the match itself.
 */
export async function botScore(db: Exec, game: ArcadeKey): Promise<number> {
  const recent = await db
    .select({ score: gameSessions.score })
    .from(gameSessions)
    .where(
      and(
        eq(gameSessions.game, game),
        eq(gameSessions.stage, matchStage(game)),
        eq(gameSessions.valid, true),
        eq(gameSessions.flagged, false),
        sql`${gameSessions.finishedAt} is not null and ${gameSessions.score} > 0 and ${gameSessions.runId} is null and ${gameSessions.botMatchId} is null`,
      ),
    )
    .orderBy(desc(gameSessions.finishedAt))
    .limit(100);
  const pick = recent.length ? recent[randomInt(0, recent.length)].score! : (BOT_FALLBACK[game] ?? 100);
  return Math.max(1, Math.round(pick * (0.85 + randomInt(0, 31) / 100)));
}

export type BotStart = { sessionId: string; seed: number; stage: number; matchId: string; botScore: number | null; stakeKes: number; prizeKes: number };

/**
 * Starts one match against the bot: takes the entry (test sites), fixes the bot's score for race games,
 * and hands out the board. Each "Play the bot again" is a new match with a new entry.
 */
export async function startBotMatch(db: Db, user: User, input: { game: string; stake?: number }, now = new Date()): Promise<BotStart> {
  if (user.bannedAt) throw new UserError("Your account is suspended");
  if (!isArcadeKey(input.game)) throw new UserError("Unknown game");
  const game = ARCADE[input.game];
  const stakeKes = parseStake(input.stake);
  if (config.testFunds() && stakeKes === 0) throw new UserError("Pick an entry to play the bot");

  return db.transaction(async (tx) => {
    await lockWallets(tx, [user.id]);
    await settleAbandoned(tx, user.id, now);
    await checkFunds(tx, user, stakeKes);
    const score = game.kind === "versus" ? null : await botScore(tx, game.key);
    const [m] = await tx.insert(botMatches).values({ userId: user.id, game: game.key, stakeKes, botScore: score, createdAt: now }).returning();
    if (stakeKes > 0) await postTransfer(tx, walletOf(user.id), potOf(m.id), stakeKes, `Entry: ${game.name} vs bot`);
    const stage = matchStage(game.key);
    const seed = randomInt(1, 2 ** 31);
    const [session] = await tx
      .insert(gameSessions)
      .values({ userId: user.id, game: game.key, stage, seed, botMatchId: m.id, startedAt: now })
      .returning();
    return { sessionId: session.id, seed, stage, matchId: m.id, botScore: score, stakeKes, prizeKes: stakeKes > 0 ? prizeFor(stakeKes) : 0 };
  });
}

export type BotOutcome = { status: Exclude<BotMatch["status"], "playing">; stakeKes: number; prizeKes: number };

/**
 * Settles a bot match once its round is handed in (inside the hand-in transaction). Pistol Duel: beating
 * the computer wins. Race games: a valid, unflagged score above the bot's wins, an equal one draws.
 */
export async function settleBotRound(
  tx: Tx,
  session: GameSession,
  verdict: { valid: boolean; cleared: boolean; flagged: boolean; score: number },
  now: Date,
): Promise<BotOutcome | undefined> {
  if (!session.botMatchId) return undefined;
  const [m] = await tx.select().from(botMatches).where(eq(botMatches.id, session.botMatchId)).for("update");
  if (!m || m.status !== "playing") return undefined;
  const fair = verdict.valid && !verdict.flagged;
  const score = fair ? Math.trunc(verdict.score) : 0;
  const status: BotOutcome["status"] =
    m.botScore == null ? (fair && verdict.cleared ? "won" : "lost") : !fair || score < m.botScore ? "lost" : score > m.botScore ? "won" : "draw";
  return settle(tx, m, status, now);
}

async function settle(tx: Exec, m: BotMatch, status: BotOutcome["status"], now: Date): Promise<BotOutcome> {
  const name = ARCADE[m.game].name;
  let prizeKes = 0;
  if (m.stakeKes > 0) {
    const pot = potOf(m.id);
    if (status === "won") {
      prizeKes = prizeFor(m.stakeKes);
      // The house adds the other half of the pot, less the platform fee.
      await postTransfer(tx, HOUSE_BOT, pot, prizeKes - m.stakeKes, `Bot prize: ${name}`);
      await postTransfer(tx, pot, walletOf(m.userId), prizeKes, `Won: ${name} vs bot`);
    } else if (status === "draw") {
      prizeKes = m.stakeKes;
      await postTransfer(tx, pot, walletOf(m.userId), m.stakeKes, `Stake back: ${name} draw vs bot`);
    } else {
      await postTransfer(tx, pot, HOUSE_BOT, m.stakeKes, `Bot won: ${name}`);
    }
  }
  await tx.update(botMatches).set({ status, prizeKes, finishedAt: now }).where(eq(botMatches.id, m.id));
  return { status, stakeKes: m.stakeKes, prizeKes };
}

/** Bot matches the player started and never handed in count as lost once their game's time is up. */
export async function settleAbandoned(tx: Exec, userId: string, now = new Date()) {
  const open = await tx
    .select()
    .from(botMatches)
    .where(and(eq(botMatches.userId, userId), eq(botMatches.status, "playing"), lt(botMatches.createdAt, now)));
  for (const m of open) {
    if (now.getTime() - m.createdAt.getTime() > ARCADE[m.game].timeLimitMs + HAND_IN_GRACE_MS) await settle(tx, m, "lost", now);
  }
}

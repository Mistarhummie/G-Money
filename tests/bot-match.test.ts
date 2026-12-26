import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createPgliteDb, type Db } from "@/db";
import { botMatches, gameSessions, type User } from "@/db/schema";
import { submitSession } from "@/lib/arcade";
import { HOUSE_BOT, settleAbandoned, settleBotRound, startBotMatch } from "@/lib/bot-match";
import { prizeFor } from "@/lib/challenges";
import { ARCADE } from "@/lib/games/arcade";
import { accountBalance, joinWithUsername, walletOf } from "@/lib/wallet";

let db: Db;
const T0 = new Date("2026-12-26T10:00:00Z");
const balance = (u: User) => accountBalance(db, walletOf(u.id));

beforeEach(async () => {
  db = await createPgliteDb();
  process.env.TEST_FUNDS = "true";
});
afterEach(() => {
  delete process.env.TEST_FUNDS;
});

async function settleWith(sessionId: string, verdict: { valid: boolean; cleared: boolean; flagged: boolean; score: number }) {
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(gameSessions).where(eq(gameSessions.id, sessionId));
    return settleBotRound(tx, s, verdict, T0);
  });
}

describe("staked matches against the bot", () => {
  it("takes the entry at the start and needs one on the test site", async () => {
    const a = await joinWithUsername(db, "botfan");
    await expect(startBotMatch(db, a, { game: "darts", stake: 0 }, T0)).rejects.toThrow("Pick an entry");
    await expect(startBotMatch(db, a, { game: "darts", stake: 123 }, T0)).rejects.toThrow("entry amounts");
    const m = await startBotMatch(db, a, { game: "darts", stake: 500 }, T0);
    expect(m.botScore).toBeGreaterThan(0);
    expect(m.prizeKes).toBe(prizeFor(500));
    expect(await balance(a)).toBe(50_000 - 500);
  });

  it("pays the prize from the house when the player beats the bot's score", async () => {
    const a = await joinWithUsername(db, "winner");
    const m = await startBotMatch(db, a, { game: "darts", stake: 1000 }, T0);
    const out = await settleWith(m.sessionId, { valid: true, cleared: true, flagged: false, score: m.botScore! + 1 });
    expect(out).toEqual({ status: "won", stakeKes: 1000, prizeKes: 1800 });
    expect(await balance(a)).toBe(50_000 - 1000 + 1800);
    expect(await accountBalance(db, HOUSE_BOT)).toBe(-800);
    // Settles once only.
    expect(await settleWith(m.sessionId, { valid: true, cleared: true, flagged: false, score: 99999 })).toBeUndefined();
  });

  it("gives the entry back on a draw and keeps it when the bot wins or the round is flagged", async () => {
    const a = await joinWithUsername(db, "drawer");
    const d = await startBotMatch(db, a, { game: "darts", stake: 100 }, T0);
    expect((await settleWith(d.sessionId, { valid: true, cleared: true, flagged: false, score: d.botScore! }))?.status).toBe("draw");
    expect(await balance(a)).toBe(50_000);
    const l = await startBotMatch(db, a, { game: "darts", stake: 100 }, T0);
    expect((await settleWith(l.sessionId, { valid: true, cleared: true, flagged: true, score: 1e9 }))?.status).toBe("lost");
    expect(await balance(a)).toBe(50_000 - 100);
    expect(await accountBalance(db, HOUSE_BOT)).toBe(100);
  });

  it("Pistol Duel: beating the computer wins; a bad hand-in loses through the normal submit", async () => {
    const a = await joinWithUsername(db, "gunner");
    const m = await startBotMatch(db, a, { game: "duel", stake: 100 }, T0);
    expect(m.botScore).toBeNull();
    const res = await submitSession(db, a, m.sessionId, "garbage", new Date(T0.getTime() + 5000));
    expect(res.bot).toEqual({ status: "lost", stakeKes: 100, prizeKes: 0 });
    const w = await startBotMatch(db, a, { game: "duel", stake: 100 }, T0);
    expect((await settleWith(w.sessionId, { valid: true, cleared: true, flagged: false, score: 0 }))?.status).toBe("won");
    expect(await balance(a)).toBe(50_000 - 100 - 100 + 180);
  });

  it("counts a match never handed in as lost once its time is up", async () => {
    const a = await joinWithUsername(db, "quitter");
    await startBotMatch(db, a, { game: "darts", stake: 500 }, T0);
    await settleAbandoned(db, a.id, new Date(T0.getTime() + 1000));
    expect((await db.select().from(botMatches))[0].status).toBe("playing");
    await settleAbandoned(db, a.id, new Date(T0.getTime() + ARCADE.darts.timeLimitMs + 120_000));
    expect((await db.select().from(botMatches))[0].status).toBe("lost");
    expect(await accountBalance(db, HOUSE_BOT)).toBe(500);
  });
});

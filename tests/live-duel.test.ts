import { beforeEach, describe, expect, it } from "vitest";
import { createPgliteDb, type Db } from "@/db";
import { users, type User } from "@/db/schema";
import { acceptChallenge, challengeView, claimLive, createChallenge, getChallenge, liveSync, submitLive } from "@/lib/challenges";
import { encodeLiveLog, H, newDuel, replayLive, step, type DuelState } from "@/lib/games/arcade/duel";
import { LIVE_GONE_MS, LIVE_SUBMIT_WAIT_MS } from "@/lib/live-rules";

let db: Db;
let counter = 0;
async function makeUser(): Promise<User> {
  counter++;
  const [u] = await db.insert(users).values({ phone: `+2547${String(counter).padStart(8, "0")}`, username: `duel${counter}` }).returning();
  return u;
}
const T0 = new Date("2026-12-01T10:00:00Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

beforeEach(async () => {
  db = await createPgliteDb();
});

async function start() {
  const a = await makeUser();
  const b = await makeUser();
  const c = await createChallenge(db, a, { game: "duel" });
  const accepted = await acceptChallenge(db, b, c.id, T0);
  const s0 = accepted.side0Id === a.id ? a : b;
  const s1 = s0 === a ? b : a;
  return { c: accepted, s0, s1 };
}

/** Plays a whole duel with two simple players who fire when lined up; returns the triggers and end tick. */
function playOut(seed: number) {
  const s = newDuel(seed, 1);
  const triggers: [number[], number[]] = [[], []];
  const aim = (st: DuelState, side: 0 | 1) => {
    const me = st.guns[side];
    const you = st.guns[side === 0 ? 1 : 0];
    if (me.y > H - 60 && me.dy > 0.85) return true;
    const tx = you.x - me.x;
    const ty = you.y - me.y;
    const l = Math.sqrt(tx * tx + ty * ty);
    return (tx / l) * me.dx + (ty / l) * me.dy >= (side === 0 ? 0.985 : 0.995);
  };
  while (!s.over) {
    const t = s.ticks + 1;
    const f0 = aim(s, 0);
    const f1 = aim(s, 1);
    if (f0) triggers[0].push(t);
    if (f1) triggers[1].push(t);
    step(s, f0, f1);
  }
  return { triggers, end: s.ticks, winner: s.winner };
}

describe("live duels", () => {
  it("are live matches, and the seed only goes to the two players", async () => {
    const { c, s0 } = await start();
    expect(c.kind).toBe("live");
    expect((await challengeView(db, c, s0)).seed).toBe(Number(c.seed));
    expect((await challengeView(db, c, await makeUser())).seed).toBe(0);
  });

  it("introduces the phones and relays each one's inputs to the other", async () => {
    const { c, s0, s1 } = await start();
    await liveSync(db, s0, c.id, { rtc: '{"n":"x","sdp":{}}', c: 5, t: "3" }, at(1000));
    const seen = await liveSync(db, s1, c.id, { c: 7, t: "" }, at(1100));
    expect(seen.rtc[0]).toContain('"n":"x"');
    expect(seen.opp).toMatchObject({ c: 5, t: "3" });
    expect(seen.mySide).toBe(1);
    const back = await liveSync(db, s0, c.id, {}, at(1200));
    expect(back.opp).toMatchObject({ c: 7, t: "" });
    expect(back.myConfirmed).toBe(5);
    await expect(liveSync(db, await makeUser(), c.id, {})).rejects.toThrow("not playing");
    await expect(liveSync(db, s0, c.id, { c: 1, t: "1,x" })).rejects.toThrow("Bad input");
  });

  it("settles when both phones hand in the same match", async () => {
    const { c, s0, s1 } = await start();
    const game = playOut(Number(c.seed));
    expect(game.winner).not.toBeNull();
    const log = encodeLiveLog(game.triggers, game.end);
    const ms = game.end * 16 + 3000;
    const first = await submitLive(db, s0, c.id, log, at(ms));
    expect(first.status).toBe("active");
    const done = await submitLive(db, s1, c.id, log, at(ms + 200));
    expect(done.status).toBe("finished");
    expect(done.winnerSide).toBe(game.winner);
    expect(replayLive(Number(c.seed), { triggers: game.triggers, end: game.end })!.winner).toBe(game.winner);
  });

  it("is a draw when the two phones disagree", async () => {
    const { c, s0, s1 } = await start();
    const game = playOut(Number(c.seed));
    const ms = game.end * 16 + 3000;
    await submitLive(db, s0, c.id, encodeLiveLog(game.triggers, game.end), at(ms));
    const done = await submitLive(db, s1, c.id, encodeLiveLog([[], game.triggers[1]], game.end), at(ms + 100));
    expect(done).toMatchObject({ status: "finished", winnerSide: null });
  });

  it("goes with the one copy handed in if the other phone never reports back", async () => {
    const { c, s0 } = await start();
    const game = playOut(Number(c.seed));
    const ms = game.end * 16 + 3000;
    await submitLive(db, s0, c.id, encodeLiveLog(game.triggers, game.end), at(ms));
    const later = await getChallenge(db, c.id, at(ms + LIVE_SUBMIT_WAIT_MS + 1000));
    expect(later).toMatchObject({ status: "finished", winnerSide: game.winner });
  });

  it("rejects matches played faster than real time, or that don't replay", async () => {
    const { c, s0 } = await start();
    const game = playOut(Number(c.seed));
    await expect(submitLive(db, s0, c.id, encodeLiveLog(game.triggers, game.end), at(1000))).rejects.toThrow("faster than real time");
    await expect(submitLive(db, s0, c.id, "1,2|x|end:5", at(60_000))).rejects.toThrow("Bad match log");
  });

  it("lets the player still there claim the win only once the other phone has gone quiet", async () => {
    const { c, s0, s1 } = await start();
    await liveSync(db, s0, c.id, { c: 5, t: "" }, at(1000));
    await liveSync(db, s1, c.id, { c: 5, t: "" }, at(1000));
    await expect(claimLive(db, s0, c.id, at(5000))).rejects.toThrow("still connected");
    await liveSync(db, s0, c.id, { c: 9, t: "" }, at(30_000));
    const done = await claimLive(db, s0, c.id, at(1000 + LIVE_GONE_MS + 1000));
    expect(done).toMatchObject({ status: "finished", winnerSide: 0, result: "Opponent left the match" });
  });
});

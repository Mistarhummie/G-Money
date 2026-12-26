import { describe, expect, it } from "vitest";
import { BULLET_SPEED, canShoot, computerFires, duel, encodeInput, GUN_R, H, LIVES, newDuel, replay, step, TICK_MS, W, type DuelState } from "@/lib/games/arcade/duel";

/** A decent player: fires when the barrel lines up with the computer, and hops off the floor. */
function bot(s: DuelState, aim = 0.985): boolean {
  const me = s.guns[0];
  const you = s.guns[1];
  if (me.y > H - 60 && me.dy > 0.85) return true;
  const tx = you.x - me.x;
  const ty = you.y - me.y;
  const l = Math.sqrt(tx * tx + ty * ty);
  return (tx / l) * me.dx + (ty / l) * me.dy >= aim;
}

function play(seed: number, stage: number, player: (s: DuelState) => boolean) {
  const s = newDuel(seed, stage);
  const shots: number[] = [];
  while (!s.over) {
    const want = player(s);
    const ai = computerFires(s);
    const t = s.ticks + 1;
    const ev = step(s, want, ai);
    if (ev.some((e) => e.type === "shot" && e.side === 0)) shots.push(t);
  }
  return { s, input: encodeInput(shots, s.ticks), ms: s.ticks * TICK_MS };
}

describe("pistol duel", () => {
  it("keeps both pistols inside the arena", () => {
    const s = newDuel(7, 3);
    for (let i = 0; i < 4000 && !s.over; i++) {
      step(s, i % 25 === 0, computerFires(s));
      for (const g of s.guns) {
        expect(g.x).toBeGreaterThanOrEqual(GUN_R);
        expect(g.x).toBeLessThanOrEqual(W - GUN_R);
        expect(g.y).toBeGreaterThanOrEqual(GUN_R);
        expect(g.y).toBeLessThanOrEqual(H - GUN_R);
        expect(Math.abs(g.dx * g.dx + g.dy * g.dy - 1)).toBeLessThan(1e-9);
      }
    }
  });

  it("fires along the barrel and kicks the pistol back", () => {
    const s = newDuel(1, 1);
    const g = s.guns[0];
    const [dx, dy] = [g.dx, g.dy];
    const ev = step(s, true, false);
    expect(ev[0]).toMatchObject({ type: "shot", side: 0 });
    expect(s.bullets[0].vx / BULLET_SPEED).toBeCloseTo(dx, 5);
    expect(s.bullets[0].vy / BULLET_SPEED).toBeCloseTo(dy, 5);
    expect(g.vx * dx + g.vy * dy).toBeLessThan(0);
    expect(canShoot(s, 0)).toBe(false);
  });

  it("the computer wins if you never shoot, and the result replays", () => {
    const { s, input, ms } = play(5, 1, () => false);
    expect(s.winner).toBe(1);
    expect(s.guns[0].lives).toBe(0);
    const v = duel.verify({ seed: 5, stage: 1, input, elapsedMs: ms });
    expect(v).toMatchObject({ valid: true, cleared: false, score: 0 });
  });

  it("a good player beats the early stages, and the server agrees", () => {
    let wins = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { s, input, ms } = play(seed, 1, (st) => bot(st));
      const v = duel.verify({ seed, stage: 1, input, elapsedMs: ms });
      expect(v.valid).toBe(true);
      expect(v.cleared).toBe(s.winner === 0);
      if (v.cleared) {
        wins++;
        expect(v.score).toBe(s.guns[0].hits * 100 + 500 + 200 * s.guns[0].lives);
        expect(s.guns[0].hits).toBe(LIVES);
      }
    }
    expect(wins).toBeGreaterThanOrEqual(12);
  });

  it("gets harder stage by stage", () => {
    const winsAt = (stage: number) => {
      let w = 0;
      for (let seed = 1; seed <= 30; seed++) if (play(seed, stage, (st) => bot(st)).s.winner === 0) w++;
      return w;
    };
    expect(winsAt(1)).toBeGreaterThan(winsAt(5));
  });

  it("rejects shots fired while reloading, too fast, or made up", () => {
    expect(duel.verify({ seed: 1, stage: 1, input: "1,2|end:10", elapsedMs: 10_000 }).valid).toBe(false);
    expect(duel.verify({ seed: 1, stage: 1, input: "5|end:9000", elapsedMs: 1000 }).valid).toBe(false);
    expect(duel.verify({ seed: 1, stage: 1, input: "garbage", elapsedMs: 1000 }).valid).toBe(false);
    expect(duel.verify({ seed: 1, stage: 1, input: "30,20|end:50", elapsedMs: 10_000 }).valid).toBe(false);
    const ok = duel.verify({ seed: 1, stage: 1, input: "1,30|end:60", elapsedMs: 10_000 });
    expect(ok).toMatchObject({ valid: true, cleared: false });
    expect(typeof replay(1, 1, [1, 30], 60)).toBe("object");
  });
});

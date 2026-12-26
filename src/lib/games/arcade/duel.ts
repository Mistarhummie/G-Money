import { mulberry32 } from "./rng";
import { invalid, type ArcadeGame, type LiveRules } from "./types";

/**
 * Pistol Duel. Two pistols float in an arena, slowly spinning. Tap to fire: the bullet flies out of
 * the barrel and the kick throws your pistol backwards and spins it. Gravity pulls both pistols down,
 * so shots also keep you in the air. Hit the other pistol 3 times to win.
 *
 * Side 0 is the blue pistol (the player), side 1 the red one (the computer, or a second person on the
 * same phone). The arena is 360 × 540 units; time runs in fixed 16 ms ticks.
 *
 * Input for a game against the computer is the list of ticks the player fired on, plus the tick the
 * game ended on, e.g. "40,95,130|end:900". The server replays it with the same computer and seed.
 *
 * Determinism: rotation is done by nudging the barrel's direction vector and rescaling it with sqrt,
 * so only + - * / and sqrt are used (all exact in every JavaScript engine). No sin, cos or atan.
 */

export const W = 360;
export const H = 540;
export const TICK_MS = 16;
export const LIVES = 3;
/** Radius of a pistol's hit area. */
export const GUN_R = 20;
/** From a pistol's centre to its muzzle. */
export const MUZZLE = 26;
export const BULLET_SPEED = 9;
const GRAVITY = 0.055;
const DRAG = 0.992;
const RECOIL = 3.1;
const SPIN_BASE = 0.042;
const SPIN_KICK = 0.11;
const SPIN_MAX = 0.26;
const BOUNCE = 0.62;
const KNOCKBACK = 2.2;
/** Ticks between a pistol's shots (about a third of a second). */
export const RELOAD_TICKS = 20;
/** A match ends after 3 minutes: more lives left wins, otherwise it's a draw. */
export const MATCH_TICKS = Math.floor((3 * 60 * 1000) / TICK_MS);

export type Gun = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Unit vector along the barrel. */
  dx: number;
  dy: number;
  /** Turn per tick, in radians; the sign is the way it spins. */
  spin: number;
  lives: number;
  /** Tick of the last shot. */
  lastShot: number;
  hits: number;
  shots: number;
};

export type Bullet = { x: number; y: number; vx: number; vy: number; owner: 0 | 1 };

/** Something that happened on a tick, for sound and sparks. Display only. */
export type DuelEvent =
  | { type: "shot"; side: 0 | 1; x: number; y: number; dx: number; dy: number }
  | { type: "hit"; side: 0 | 1; x: number; y: number }
  | { type: "wall"; side: 0 | 1; x: number; y: number; speed: number };

export type DuelState = {
  seed: number;
  stage: number;
  guns: [Gun, Gun];
  bullets: Bullet[];
  ticks: number;
  over: boolean;
  /** null while playing, or for a draw. */
  winner: 0 | 1 | null;
  /** The computer's own dice, so it plays the same way on replay. */
  rand: () => number;
};

type StageDef = {
  name: string;
  goal: string;
  /** How lined up (cosine of the angle) the computer's barrel must be before it shoots. */
  aim: number;
  /** Chance per tick it pulls the trigger once lined up (its reaction speed). */
  react: number;
  /** Its own pause between shots, in ticks (never quicker than the reload). */
  reload: number;
  /** Aims where you're going, not where you are. */
  lead: boolean;
  /** Fires to stay off the floor. */
  hops: boolean;
};

export const STAGES: StageDef[] = [
  { name: "Rookie", goal: "Hit the rookie 3 times before it hits you 3 times", aim: 0.992, react: 0.03, reload: 75, lead: false, hops: false },
  { name: "Deputy", goal: "Win a duel against the deputy", aim: 0.988, react: 0.06, reload: 55, lead: false, hops: true },
  { name: "Gunslinger", goal: "Win a duel against the gunslinger", aim: 0.985, react: 0.12, reload: 40, lead: false, hops: true },
  { name: "Sharpshooter", goal: "Win a duel against the sharpshooter", aim: 0.98, react: 0.2, reload: 30, lead: true, hops: true },
  { name: "Legend", goal: "Beat the legend: the fastest draw in town", aim: 0.975, react: 0.35, reload: 24, lead: true, hops: true },
];

const stageNumber = (stage: number) => Math.min(Math.max(stage, 1), STAGES.length);
export const stageConfig = (stage: number) => STAGES[stageNumber(stage) - 1];

const MAX_MS = 10 * 60 * 1000;

function unit(x: number, y: number): [number, number] {
  const l = Math.sqrt(x * x + y * y);
  return l > 0 ? [x / l, y / l] : [1, 0];
}

function gun(x: number, y: number, dx: number, dy: number, spin: number): Gun {
  const [ux, uy] = unit(dx, dy);
  return { x, y, vx: 0, vy: 0, dx: ux, dy: uy, spin, lives: LIVES, lastShot: -RELOAD_TICKS, hits: 0, shots: 0 };
}

/** A new duel. The seed moves the starting spots a little and picks which way each pistol spins. */
export function newDuel(seed: number, stage: number): DuelState {
  const rand = mulberry32(seed >>> 0);
  const jitter = () => Math.floor(rand() * 41) - 20;
  const way = () => (rand() < 0.5 ? -1 : 1);
  return {
    seed,
    stage: stageNumber(stage),
    guns: [gun(100 + jitter(), 400 + jitter(), 1, -0.6, SPIN_BASE * way()), gun(260 + jitter(), 140 + jitter(), -1, 0.6, SPIN_BASE * way())],
    bullets: [],
    ticks: 0,
    over: false,
    winner: null,
    rand,
  };
}

export const canShoot = (s: DuelState, side: 0 | 1) => !s.over && s.ticks - s.guns[side].lastShot >= RELOAD_TICKS;

function fire(s: DuelState, side: 0 | 1, events: DuelEvent[]) {
  const g = s.guns[side];
  const mx = g.x + g.dx * MUZZLE;
  const my = g.y + g.dy * MUZZLE;
  s.bullets.push({ x: mx, y: my, vx: g.dx * BULLET_SPEED, vy: g.dy * BULLET_SPEED, owner: side });
  // The kick: pushed back along the barrel, and the pistol flips up the way it already spins.
  g.vx -= g.dx * RECOIL;
  g.vy -= g.dy * RECOIL;
  const sign = g.spin < 0 ? -1 : 1;
  g.spin = sign * Math.min(SPIN_MAX, Math.abs(g.spin) + SPIN_KICK);
  g.lastShot = s.ticks;
  g.shots++;
  events.push({ type: "shot", side, x: mx, y: my, dx: g.dx, dy: g.dy });
}

/** What the computer (side 1) does this tick. Uses the duel's own dice, so replays match. */
export function computerFires(s: DuelState): boolean {
  const cfg = stageConfig(s.stage);
  const me = s.guns[1];
  const you = s.guns[0];
  const roll = s.rand();
  if (s.ticks - me.lastShot < Math.max(cfg.reload, RELOAD_TICKS)) return false;
  // About to hit the floor with the barrel pointing down: shoot to bounce up.
  if (cfg.hops && me.y > H - 70 && me.dy > 0.85 && me.vy > 0) return roll < 0.5;
  let tx = you.x - me.x;
  let ty = you.y - me.y;
  if (cfg.lead) {
    const t = Math.sqrt(tx * tx + ty * ty) / BULLET_SPEED;
    tx += you.vx * t;
    ty += you.vy * t;
  }
  const [ux, uy] = unit(tx, ty);
  return ux * me.dx + uy * me.dy >= cfg.aim && roll < cfg.react;
}

/**
 * Moves the duel on one tick. `fire0` / `fire1` say who pulled the trigger this tick (a trigger
 * pulled while reloading does nothing). Returns what happened, for effects.
 */
export function step(s: DuelState, fire0: boolean, fire1: boolean): DuelEvent[] {
  const events: DuelEvent[] = [];
  if (s.over) return events;
  s.ticks++;
  if (fire0 && canShoot(s, 0)) fire(s, 0, events);
  if (fire1 && canShoot(s, 1)) fire(s, 1, events);

  for (const side of [0, 1] as const) {
    const g = s.guns[side];
    // Spin: turn the barrel a little and rescale it; the spin settles back to its normal speed.
    const [nx, ny] = unit(g.dx - g.spin * g.dy, g.dy + g.spin * g.dx);
    g.dx = nx;
    g.dy = ny;
    const sign = g.spin < 0 ? -1 : 1;
    g.spin = g.spin * 0.97 + sign * SPIN_BASE * 0.03;
    g.vy += GRAVITY;
    g.vx *= DRAG;
    g.vy *= DRAG;
    g.x += g.vx;
    g.y += g.vy;
    const lo = GUN_R;
    let bumped = 0;
    if (g.x < lo) {
      g.x = lo;
      bumped = Math.abs(g.vx);
      g.vx = -g.vx * BOUNCE;
    } else if (g.x > W - lo) {
      g.x = W - lo;
      bumped = Math.abs(g.vx);
      g.vx = -g.vx * BOUNCE;
    }
    if (g.y < lo) {
      g.y = lo;
      bumped = Math.max(bumped, Math.abs(g.vy));
      g.vy = -g.vy * BOUNCE;
    } else if (g.y > H - lo) {
      g.y = H - lo;
      bumped = Math.max(bumped, Math.abs(g.vy));
      g.vy = -g.vy * BOUNCE;
      g.vx *= 0.9;
    }
    if (bumped > 1.2) events.push({ type: "wall", side, x: g.x, y: g.y, speed: bumped });
  }

  const kept: Bullet[] = [];
  for (const b of s.bullets) {
    b.x += b.vx;
    b.y += b.vy;
    if (b.x < -10 || b.x > W + 10 || b.y < -10 || b.y > H + 10) continue;
    const target = b.owner === 0 ? 1 : 0;
    const g = s.guns[target];
    const ex = b.x - g.x;
    const ey = b.y - g.y;
    if (ex * ex + ey * ey <= GUN_R * GUN_R) {
      g.lives--;
      s.guns[b.owner].hits++;
      g.vx += (b.vx / BULLET_SPEED) * KNOCKBACK;
      g.vy += (b.vy / BULLET_SPEED) * KNOCKBACK;
      g.spin = -g.spin;
      events.push({ type: "hit", side: target, x: b.x, y: b.y });
      if (g.lives <= 0) {
        s.over = true;
        s.winner = b.owner;
      }
      continue;
    }
    kept.push(b);
  }
  s.bullets = kept;

  if (!s.over && s.ticks >= MATCH_TICKS) {
    s.over = true;
    const [a, b] = s.guns;
    s.winner = a.lives > b.lives ? 0 : b.lives > a.lives ? 1 : null;
  }
  return events;
}

/** Points for a game against the computer: 100 a hit, and for a win 500 × stage plus 200 a life left. */
export function duelScore(s: DuelState): number {
  const me = s.guns[0];
  return me.hits * 100 + (s.winner === 0 ? 500 * s.stage + 200 * me.lives : 0);
}

export const encodeInput = (shots: number[], end: number) => `${shots.join(",")}|end:${end}`;

function parseInput(input: string): { shots: number[]; end: number } | string {
  const bar = input.indexOf("|");
  if (bar < 0) return "Invalid input";
  const m = /^end:(\d{1,6})$/.exec(input.slice(bar + 1));
  if (!m) return "Invalid input";
  const end = Number(m[1]);
  if (end > MATCH_TICKS) return "Game too long";
  const body = input.slice(0, bar);
  const shots: number[] = [];
  if (body) {
    let last = 0;
    for (const p of body.split(",")) {
      if (!/^\d{1,6}$/.test(p)) return "Invalid input";
      const t = Number(p);
      if (t <= last || t > end) return "Shots out of order";
      last = t;
      shots.push(t);
    }
  }
  return { shots, end };
}

/** Replays a game against the computer. A shot on tick t is fired during step t. Exported for tests. */
export function replay(seed: number, stage: number, shots: number[], end: number): DuelState | string {
  const s = newDuel(seed, stage);
  let i = 0;
  while (s.ticks < end) {
    if (s.over) return "Shots after the duel ended";
    const t = s.ticks + 1;
    const mine = i < shots.length && shots[i] === t;
    if (mine) {
      if (t - s.guns[0].lastShot < RELOAD_TICKS) return "Fired before reloading";
      i++;
    }
    step(s, mine, computerFires(s));
  }
  if (i < shots.length) return "Shots after the duel ended";
  return s;
}

const liveRules: LiveRules = {
  maxLogLength: 12_000,
  tickMs: TICK_MS,
  replay(seed, raw) {
    const log = parseLiveLog(raw);
    if (!log) return null;
    const s = replayLive(seed, log);
    if (!s) return null;
    const [a, b] = s.guns;
    const detail = !s.over ? "Unfinished" : s.ticks >= MATCH_TICKS ? "Time up" : `${a.hits}–${b.hits}`;
    return { turn: 0, over: s.over, winner: s.winner, detail, ticks: s.ticks };
  },
};

export const duel: ArcadeGame = {
  key: "duel",
  name: "Pistol Duel",
  tagline: "Tap to shoot. Every shot kicks your pistol. Three hits and you're out.",
  howToPlay:
    "Your pistol spins on its own. Tap to fire along the barrel: the kick knocks you back and spins you, and it keeps you off the floor. Hit the other pistol 3 times before it hits you 3 times.",
  kind: "versus",
  ranking: "score",
  scoreLabel: "points",
  stages: STAGES.map(({ name, goal }) => ({ name, goal })),
  timeLimitMs: MAX_MS,
  live: liveRules,
  verify({ seed, stage, input, elapsedMs }) {
    if (input.length > 8_000) return invalid("Input too long");
    const parsed = parseInput(input);
    if (typeof parsed === "string") return invalid(parsed);
    const { shots, end } = parsed;
    if (end * TICK_MS > elapsedMs + 2000) return invalid("Played faster than real time");
    const s = replay(seed, stage, shots, end);
    if (typeof s === "string") return invalid(s);
    const me = s.guns[0];
    const them = s.guns[1];
    return {
      valid: true,
      cleared: s.winner === 0,
      score: duelScore(s),
      flagged: false,
      detail: `${me.hits} hits to ${them.hits}${s.over ? "" : ", gave up"}`,
    };
  },
};

// ---------------------------------------------------------------- live duels, phone against phone

/**
 * Online duels run the same simulation on both phones in lockstep: each phone sends the ticks its
 * player pulled the trigger on, a few ticks ahead, and neither phone moves on until it has the other's
 * triggers for the next tick. At the end both phones hand in the whole match as
 * "<side 0 triggers>|<side 1 triggers>|end:<tick>", and the server replays it.
 */
export const LIVE_STAGE = 1;
export const LIVE_MAX_LOG = 12_000;

export type LiveLog = { triggers: [number[], number[]]; end: number };

function parseTicks(body: string, end: number): number[] | null {
  if (!body) return [];
  const out: number[] = [];
  let last = 0;
  for (const p of body.split(",")) {
    if (!/^\d{1,6}$/.test(p)) return null;
    const t = Number(p);
    if (t <= last || t > end) return null;
    last = t;
    out.push(t);
  }
  return out;
}

export function parseLiveLog(log: string): LiveLog | null {
  if (log.length > LIVE_MAX_LOG) return null;
  const parts = log.split("|");
  if (parts.length !== 3) return null;
  const m = /^end:(\d{1,6})$/.exec(parts[2]);
  if (!m) return null;
  const end = Number(m[1]);
  if (end > MATCH_TICKS) return null;
  const a = parseTicks(parts[0], end);
  const b = parseTicks(parts[1], end);
  if (!a || !b) return null;
  return { triggers: [a, b], end };
}

export const encodeLiveLog = (triggers: [number[], number[]], end: number) =>
  `${triggers[0].filter((t) => t <= end).join(",")}|${triggers[1].filter((t) => t <= end).join(",")}|end:${end}`;

/** Replays a live duel from both players' triggers. A trigger pulled while reloading does nothing. */
export function replayLive(seed: number, log: LiveLog): DuelState | null {
  const s = newDuel(seed, LIVE_STAGE);
  const [a, b] = log.triggers.map((list) => new Set(list));
  while (s.ticks < log.end) {
    if (s.over) return null;
    const t = s.ticks + 1;
    step(s, a.has(t), b.has(t));
  }
  return s;
}

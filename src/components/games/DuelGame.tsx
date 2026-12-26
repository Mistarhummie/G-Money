"use client";

import { useEffect, useRef, useState } from "react";
import {
  canShoot, computerFires, encodeInput, encodeLiveLog, GUN_R, H, LIVES, MATCH_TICKS, newDuel, step, TICK_MS, W, type DuelEvent, type DuelState, type Gun,
} from "@/lib/games/arcade/duel";
import type { GameComponentProps } from "@/lib/games/arcade/types";
import { drawSparks, sparks, toWorld, useCanvasLoop, useFixedStep, type Spark } from "./fx/canvas";
import { useGameFx } from "./fx/GameFx";
import { prefersReducedMotion, vibrate } from "./fx/motion";
import type { DuelLink, LinkState } from "./duel/link";
import { useReportProgress } from "./useProgress";

/** A tap this many ticks before the pistol has reloaded still fires, as soon as it can. */
const TAP_BUFFER = 6;
const COLORS = [
  { main: "#38bdf8", light: "#bae6fd", dark: "#0369a1", name: "Blue" },
  { main: "#f43f5e", light: "#fecdd3", dark: "#9f1239", name: "Red" },
] as const;

type Mode = "computer" | "local" | "online";
/** Waiting longer than this for the other phone shows "Waiting for…". */
const STALL_NOTICE_MS = 450;
type View = { lives: [number, number]; hits: number; over: boolean; winner: 0 | 1 | null; ticks: number };

/** Against the computer: the staged game the server checks. */
export default function DuelGame(props: GameComponentProps) {
  return <DuelArena mode="computer" {...props} />;
}

/**
 * The arena. "computer": you are blue, tap anywhere to fire. "local": two people on one phone, red
 * taps the top half and blue the bottom half (on a keyboard, Q fires red and P fires blue).
 * "online": each player on their own phone, kept in step by `link`; tap anywhere to fire.
 */
export function DuelArena({
  mode,
  seed,
  stage,
  onFinish,
  onProgress,
  timeUp,
  onLocalEnd,
  link,
  linkState,
  names,
  onOnlineEnd,
}: Partial<GameComponentProps> & {
  mode: Mode;
  seed: number;
  stage: number;
  onLocalEnd?: (winner: 0 | 1 | null) => void;
  link?: DuelLink;
  linkState?: LinkState;
  names?: [string, string];
  onOnlineEnd?: (log: string, winner: 0 | 1 | null) => void;
}) {
  const local = mode === "local";
  const online = mode === "online" && !!link;
  /** The side this screen's player controls (null: two players on one screen). */
  const me: 0 | 1 | null = local ? null : online ? link!.side : 0;
  const [waiting, setWaiting] = useState(false);
  const lastAdvance = useRef(0);
  const fx = useGameFx();
  const [preview] = useState(() => newDuel(seed, stage));
  const game = useRef<DuelState>(preview);
  const snapshot = (s: DuelState): View => ({ lives: [s.guns[0].lives, s.guns[1].lives], hits: s.guns[0].hits, over: s.over, winner: s.winner, ticks: s.ticks });
  const [view, setView] = useState<View>(() => snapshot(preview));
  const [started, setStarted] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  useReportProgress(onProgress, started && !local, view.hits * 100, `${LIVES - view.lives[1]} hits, ${view.lives[0]} lives`);

  const shots = useRef<number[]>([]);
  /** Online: the ticks this player's taps fire on. */
  const mineAt = useRef(new Set<number>());
  const wants = useRef<[number, number]>([-1, -1]);
  const finished = useRef(false);
  const finishRef = useRef(onFinish);
  const localEndRef = useRef(onLocalEnd);
  const onlineEndRef = useRef(onOnlineEnd);
  const fxRef = useRef(fx);
  useEffect(() => {
    finishRef.current = onFinish;
    localEndRef.current = onLocalEnd;
    onlineEndRef.current = onOnlineEnd;
    fxRef.current = fx;
  });
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visual = useRef({
    sparks: [] as Spark[],
    trails: [[], []] as { x: number; y: number }[][],
    flash: [0, 0] as [number, number],
    hurt: [0, 0] as [number, number],
    shake: 0,
  });

  function finish() {
    if (finished.current) return;
    finished.current = true;
    setOver(true);
    const s = game.current;
    if (local) localEndRef.current?.(s.winner);
    else if (online) {
      const l = link!;
      const both: [number[], number[]] = l.side === 0 ? [l.mine, l.opp] : [l.opp, l.mine];
      onlineEndRef.current?.(encodeLiveLog(both, s.ticks), s.winner);
    } else finishRef.current?.(encodeInput(shots.current, s.ticks));
  }
  useEffect(() => {
    if (timeUp) finish();
  }, [timeUp]); // eslint-disable-line react-hooks/exhaustive-deps

  function effects(events: DuelEvent[]) {
    const v = visual.current;
    const now = performance.now();
    const calm = prefersReducedMotion();
    for (const e of events) {
      if (e.type === "shot") {
        v.flash[e.side] = now;
        if (!calm) v.sparks.push(...sparks(e.x, e.y, now, "#fde68a", 6, 90, 220).map((p) => ({ ...p, g: 0 })));
      } else if (e.type === "hit") {
        v.hurt[e.side] = now;
        v.shake = now;
        if (!calm) v.sparks.push(...sparks(e.x, e.y, now, COLORS[e.side].main, 22, 220, 650), ...sparks(e.x, e.y, now, "#ffffff", 8, 140, 300));
        vibrate(e.side === me || local ? [20, 40, 30] : 12);
        const s = game.current;
        const left = s.guns[e.side].lives;
        const f = fxRef.current;
        if (left > 0) {
          if (local) f.pop(`${COLORS[e.side === 0 ? 1 : 0].name} hits!`, { tone: "info", emoji: "💥", sub: `${COLORS[e.side].name}: ${left} ${left === 1 ? "life" : "lives"} left`, ms: 900 });
          else if (e.side !== me) f.pop("Hit!", { tone: "good", emoji: "💥", sub: `${left} to go`, ms: 800 });
          else f.pop("You're hit", { tone: "bad", emoji: "🩸", sub: `${left} ${left === 1 ? "life" : "lives"} left`, ms: 900 });
        }
      } else if (e.type === "wall" && !calm) {
        v.sparks.push(...sparks(e.x, e.y, now, "#94a3b8", 4, 60 * e.speed, 260));
      }
    }
  }

  useFixedStep(started && !over, TICK_MS, () => {
    const s = game.current;
    if (finished.current) return false;
    const t = s.ticks + 1;
    let fire0: boolean;
    let fire1: boolean;
    if (online) {
      // Lockstep: only move on once the other phone has decided this tick.
      const l = link!;
      l.confirm(s.ticks + l.delay - 1);
      const nowMs = performance.now();
      if (l.oppConfirmed < t) {
        if (!lastAdvance.current) lastAdvance.current = nowMs;
        if (nowMs - lastAdvance.current > STALL_NOTICE_MS && !waiting) setWaiting(true);
        return true;
      }
      lastAdvance.current = nowMs;
      if (waiting) setWaiting(false);
      const mine = mineAt.current.has(t);
      const theirs = l.oppSet.has(t);
      fire0 = l.side === 0 ? mine : theirs;
      fire1 = l.side === 0 ? theirs : mine;
    } else {
      fire0 = wants.current[0] >= t - TAP_BUFFER && wants.current[0] >= 0;
      fire1 = local ? wants.current[1] >= t - TAP_BUFFER && wants.current[1] >= 0 : computerFires(s);
    }
    const events = step(s, fire0, fire1);
    for (const e of events) {
      if (e.type !== "shot") continue;
      if (e.side === 0) {
        shots.current.push(t);
        wants.current[0] = -1;
      } else if (local) wants.current[1] = -1;
    }
    effects(events);
    if (t % 2 === 0) {
      s.guns.forEach((g, i) => {
        const tr = visual.current.trails[i];
        tr.push({ x: g.x, y: g.y });
        if (tr.length > 26) tr.shift();
      });
    }
    if (events.some((e) => e.type === "hit") || t % 15 === 0 || s.over) setView(snapshot(s));
    if (s.over) {
      const f = fxRef.current;
      if (s.winner === null) f.pop("Draw", { tone: "warn", emoji: "🤝", sub: "Time's up with lives level" });
      else if (local) {
        f.pop(`${COLORS[s.winner].name} wins!`, { tone: "great", emoji: "🏆" });
        f.confetti(90);
      } else if (s.winner === me) {
        f.pop("You win the duel!", { tone: "great", emoji: "🏆" });
        f.confetti(90);
      } else f.pop("Shot down", { tone: "bad", emoji: "💀" });
      setTimeout(finish, 700);
      return false;
    }
    return true;
  });

  // Online: the 3-2-1 starts by itself once the other phone is connected.
  const oppReady = !!linkState?.oppReady;
  useEffect(() => {
    if (!online || !oppReady || started || countdown !== null) return;
    const id = setTimeout(() => setCountdown(3), 0);
    return () => clearTimeout(id);
  }, [online, oppReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // The 3-2-1 before a two-player duel.
  useEffect(() => {
    if (countdown === null) return;
    const id = setTimeout(() => {
      if (countdown > 1) setCountdown(countdown - 1);
      else {
        setStarted(true);
        setCountdown(null);
      }
    }, 650);
    return () => clearTimeout(id);
  }, [countdown]);

  useCanvasLoop(boxRef, canvasRef, W, H, (ctx, now, dt) => {
    const s = game.current;
    const v = visual.current;
    const calm = prefersReducedMotion();
    ctx.save();
    const sk = calm ? 0 : Math.max(0, 1 - (now - v.shake) / 260);
    if (sk > 0) ctx.translate((Math.random() - 0.5) * 9 * sk, (Math.random() - 0.5) * 9 * sk);

    // Arena.
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#1b1f33");
    bg.addColorStop(0.5, "#23263a");
    bg.addColorStop(1, "#1b1f33");
    ctx.fillStyle = bg;
    ctx.fillRect(-10, -10, W + 20, H + 20);
    ctx.strokeStyle = "rgba(255,255,255,0.035)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 30; x < W; x += 30) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
    }
    for (let y = 30; y < H; y += 30) {
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
    }
    ctx.stroke();
    if (local) {
      ctx.setLineDash([8, 10]);
      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.beginPath();
      ctx.moveTo(0, H / 2);
      ctx.lineTo(W, H / 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(244,63,94,0.05)";
      ctx.fillRect(0, 0, W, H / 2);
      ctx.fillStyle = "rgba(56,189,248,0.05)";
      ctx.fillRect(0, H / 2, W, H / 2);
    }

    // Smoke trails.
    v.trails.forEach((tr) => {
      for (let i = 1; i < tr.length; i++) {
        ctx.strokeStyle = `rgba(203,213,225,${(i / tr.length) * 0.22})`;
        ctx.lineWidth = 2 + (i / tr.length) * 4;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(tr[i - 1].x, tr[i - 1].y);
        ctx.lineTo(tr[i].x, tr[i].y);
        ctx.stroke();
      }
    });

    // Bullets: a bright head with a glowing streak.
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const b of s.bullets) {
      const c = COLORS[b.owner];
      const tail = ctx.createLinearGradient(b.x - b.vx * 6, b.y - b.vy * 6, b.x, b.y);
      tail.addColorStop(0, "rgba(255,255,255,0)");
      tail.addColorStop(1, c.main);
      ctx.strokeStyle = tail;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(b.x - b.vx * 6, b.y - b.vy * 6);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.shadowColor = c.main;
      ctx.shadowBlur = calm ? 0 : 10;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(b.x, b.y, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.restore();

    s.guns.forEach((g, i) => drawGun(ctx, g, i as 0 | 1, now, v.flash[i], v.hurt[i], !over && canShoot(s, i as 0 | 1), calm));
    v.sparks = drawSparks(ctx, v.sparks, now, dt);

    if (local) {
      drawLives(ctx, s.guns[1].lives, 1, W - 14, 16, true);
      drawLives(ctx, s.guns[0].lives, 0, 14, H - 16, false);
    }
    ctx.restore();
  });

  function press(side: 0 | 1) {
    if (over) return;
    if (online) {
      if (!started) return;
      mineAt.current.add(link!.trigger(game.current.ticks));
      return;
    }
    if (!started) {
      if (local) {
        if (countdown === null) setCountdown(3);
      } else setStarted(true);
      return;
    }
    wants.current[side] = game.current.ticks + 1;
  }
  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    const p = toWorld(e, e.currentTarget, W);
    press(local && p.y < H / 2 ? 1 : (me ?? 0));
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      if (local && k === "q") press(1);
      else if (local ? k === "p" : k === " " || k === "enter") {
        e.preventDefault();
        press(me ?? 0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const label = (side: 0 | 1) =>
    local ? COLORS[side].name : online ? (side === me ? `You (${COLORS[side].name.toLowerCase()})` : (names?.[side] ?? COLORS[side].name)) : side === 0 ? "You" : "Computer";
  const secondsLeft = Math.max(0, Math.ceil(((MATCH_TICKS - view.ticks) * TICK_MS) / 1000));
  const hearts = (n: number, side: 0 | 1) => (
    <span className="tracking-tight" aria-label={`${n} lives`} style={{ color: COLORS[side].main }}>
      {"♥".repeat(n)}
      <span className="text-white/20">{"♥".repeat(LIVES - n)}</span>
    </span>
  );

  return (
    <div className="flex select-none flex-col gap-3">
      <div className="flex items-center justify-between gap-2 text-sm text-white/80">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-sky-400" /> {label(0)} {hearts(view.lives[0], 0)}
        </span>
        <span className="font-mono text-xs text-white/50">
          {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
        </span>
        <span className="flex items-center gap-1.5">
          {hearts(view.lives[1], 1)} {label(1)} <span className="inline-block h-2.5 w-2.5 rounded-full bg-rose-500" />
        </span>
      </div>
      <div
        className="relative mx-auto w-full overflow-hidden rounded-2xl border border-brand-violet/30 shadow-[0_0_30px_rgba(124,58,237,0.25)]"
        style={{ touchAction: "none", aspectRatio: `${W} / ${H}`, maxWidth: fx.fullscreen ? "calc((100dvh - 9rem) * 2 / 3)" : "min(420px, calc((100dvh - 7rem) * 2 / 3))" }}
        onPointerDown={onPointerDown}
      >
        <div ref={boxRef} className="absolute inset-0">
          <canvas ref={canvasRef} className="block h-full w-full" role="img" aria-label="Duel arena with a blue pistol and a red pistol" />
        </div>
        {online && !started && !over && countdown === null && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/50 p-6 text-center text-white/90">
            <p className="animate-pulse text-xl font-bold">Connecting to {names?.[me === 0 ? 1 : 0] ?? "your opponent"}…</p>
            <p className="text-sm">
              You are the <strong style={{ color: COLORS[me ?? 0].main }}>{COLORS[me ?? 0].name.toLowerCase()}</strong> pistol. Tap anywhere to shoot.
            </p>
          </div>
        )}
        {online && started && waiting && !over && (
          <div className="pointer-events-none absolute inset-x-0 top-1/2 flex justify-center">
            <span className="rounded-full bg-black/70 px-3 py-1 text-sm text-white/90">Waiting for {names?.[me === 0 ? 1 : 0] ?? "opponent"}…</span>
          </div>
        )}
        {!online && !started && !over && countdown === null && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/40 p-6 text-center text-white/90">
            {local ? (
              <>
                <p className="rotate-180 text-lg font-bold text-rose-300">Red: tap the top half</p>
                <div className="my-6 h-px w-2/3 bg-white/20" />
                <p className="text-2xl font-black tracking-wide">TAP TO START</p>
                <p className="text-lg font-bold text-sky-300">Blue: tap the bottom half</p>
                <p className="text-xs text-white/60">Keyboard: Q fires red, P fires blue</p>
              </>
            ) : (
              <>
                <p className="text-2xl font-black tracking-wide">TAP TO START</p>
                <p>Tap anywhere to shoot along your barrel</p>
                <p className="text-xs text-white/60">Every shot kicks you back. Hit the red pistol 3 times.</p>
              </>
            )}
          </div>
        )}
        {countdown !== null && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
            <span key={countdown} className="animate-pop text-7xl font-black text-white drop-shadow-[0_0_20px_rgba(124,58,237,0.9)]">
              {countdown}
            </span>
          </div>
        )}
      </div>
      {mode === "computer" && (
        <div className="flex justify-between text-sm text-white/60">
          <span>Tap the arena (or press space) to shoot</span>
          <button type="button" className="underline" onClick={finish} disabled={over}>
            Give up
          </button>
        </div>
      )}
    </div>
  );
}

/** A chunky pistol, drawn along its barrel. The grip always hangs below the barrel. */
function drawGun(ctx: CanvasRenderingContext2D, g: Gun, side: 0 | 1, now: number, flashAt: number, hurtAt: number, ready: boolean, calm: boolean) {
  const c = COLORS[side];
  const hurt = Math.max(0, 1 - (now - hurtAt) / 220);
  const flash = Math.max(0, 1 - (now - flashAt) / 90);
  ctx.save();
  ctx.translate(g.x, g.y);
  ctx.rotate(Math.atan2(g.dy, g.dx));
  ctx.scale(1.65, g.dx < 0 ? -1.65 : 1.65);
  if (g.lives <= 0) ctx.globalAlpha = 0.45;

  // Glow under the pistol.
  ctx.shadowColor = c.main;
  ctx.shadowBlur = calm ? 0 : ready ? 14 : 6;

  const body = hurt > 0 ? "#ffffff" : c.main;
  // Barrel and slide.
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(-13, -9, 33, 10, 2);
  ctx.fill();
  // Grip.
  ctx.beginPath();
  ctx.moveTo(-13, 0);
  ctx.lineTo(-2, 0);
  ctx.lineTo(1, 15);
  ctx.lineTo(-10, 15);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  // Trigger guard.
  ctx.strokeStyle = body;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-2, 1);
  ctx.lineTo(5, 1);
  ctx.lineTo(5, 6);
  ctx.lineTo(0, 6);
  ctx.stroke();
  // Shine and shadow on the slide.
  ctx.fillStyle = hurt > 0 ? "#ffffff" : c.light;
  ctx.fillRect(-11, -8, 29, 2.5);
  ctx.fillStyle = c.dark;
  ctx.fillRect(-13, -1.5, 33, 1.5);
  // Muzzle.
  ctx.fillStyle = "#0b1020";
  ctx.fillRect(18, -6.5, 2, 4);
  ctx.restore();

  if (flash > 0) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const mx = g.x + g.dx * 37;
    const my = g.y + g.dy * 37;
    const rg = ctx.createRadialGradient(mx, my, 0, mx, my, 16 * flash + 4);
    rg.addColorStop(0, "rgba(255,255,255,0.95)");
    rg.addColorStop(0.4, "rgba(253,224,71,0.8)");
    rg.addColorStop(1, "rgba(253,224,71,0)");
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(mx, my, 16 * flash + 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  if (hurt > 0) {
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${hurt * 0.8})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(g.x, g.y, GUN_R + (1 - hurt) * 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

/** Lives as hearts in a corner of the arena, upside down for the player at the top. */
function drawLives(ctx: CanvasRenderingContext2D, lives: number, side: 0 | 1, x: number, y: number, flip: boolean) {
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.rotate(Math.PI);
  ctx.font = "700 16px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  for (let i = 0; i < LIVES; i++) {
    ctx.fillStyle = i < lives ? COLORS[side].main : "rgba(255,255,255,0.15)";
    ctx.fillText("♥", i * 18, 0);
  }
  ctx.restore();
}

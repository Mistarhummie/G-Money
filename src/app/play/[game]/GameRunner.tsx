"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { startGameAction, submitGameAction } from "@/app/actions";
import { GameFrame, useGameFx } from "@/components/games/fx/GameFx";
import { HowToPlay } from "@/components/games/guide/HowToPlay";
import { aspectOf, GAME_COMPONENTS } from "@/components/games/registry";
import type { ArcadeKey, GameComponentProps } from "@/lib/games/arcade/types";

type Props = {
  game: ArcadeKey;
  name: string;
  /** How two-player matches of this game work, for the guide. */
  pvp: "turns" | "race" | "live";
  /** The stage this runner plays: the game's one match setup, or a tournament's stage. */
  stage: number;
  ranking: "score" | "time";
  scoreLabel: string;
  kind: "solo" | "versus";
  /** Tournament attempts play the tournament's stage only. */
  tournament: { id: string; stage: number } | null;
  /** A match round against another player: one go, on the match's stage. */
  challenge?: { id: string; stage: number } | null;
  /** Live progress from the game while it is played (match rounds). */
  onProgress?: GameComponentProps["onProgress"];
  /** Starts the round by itself (after a match's 3-2-1 countdown). */
  autoStart?: boolean;
  /** Called once a round has started. */
  onStarted?: () => void;
  /** Extra effects that run inside the game frame, e.g. a match's popups. */
  children?: ReactNode;
  /** Free practice: "Play again" right on the result card. */
  demo?: boolean;
  /** A match against the bot: the bot's score in a race game, or null when the computer plays the board itself. */
  bot?: { name: string; score: number | null } | null;
  /** More buttons for the result card, e.g. "Find a real player". */
  extraActions?: ReactNode;
};

type Result = { valid: boolean; cleared: boolean; score: number; timeMs: number; flagged: boolean; detail?: string };

export function GameRunner({
  game,
  name,
  pvp,
  stage: fixedStage,
  ranking,
  scoreLabel,
  kind,
  tournament,
  challenge = null,
  onProgress,
  autoStart = false,
  onStarted,
  children,
  demo = false,
  bot = null,
  extraActions,
}: Props) {
  const router = useRouter();
  const [stage, setStage] = useState(challenge?.stage ?? tournament?.stage ?? fixedStage);
  const [session, setSession] = useState<{ id: string; seed: number; stage: number; startedAt: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const [pending, startTransition] = useTransition();
  const Game = GAME_COMPONENTS[game];
  const playing = !!session && !result;

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [playing]);

  function start(which: number) {
    setError(null);
    setResult(null);
    startTransition(async () => {
      const res = await startGameAction(game, which, tournament?.id ?? null, challenge?.id ?? null);
      if ("error" in res) return setError(res.error);
      setStage(res.stage);
      setSession({ id: res.sessionId, seed: res.seed, stage: res.stage, startedAt: Date.now() });
      setNow(Date.now());
      onStarted?.();
    });
  }

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || autoStarted.current || session) return;
    autoStarted.current = true;
    start(stage);
  }, [autoStart]); // eslint-disable-line react-hooks/exhaustive-deps

  function finish(input: string) {
    if (!session || result) return;
    const id = session.id;
    startTransition(async () => {
      const res = await submitGameAction(id, input);
      if ("error" in res) setError(res.error);
      else setResult(res);
      router.refresh();
    });
  }

  const elapsed = session ? ((result ? result.timeMs : now - session.startedAt) / 1000).toFixed(1) : "0.0";
  const outcome = result ? describe(result, { kind, ranking, scoreLabel, bot, tournament: !!tournament }) : null;
  const label = bot ? `vs ${bot.name}` : demo ? "Demo" : tournament ? "Tournament attempt" : challenge ? "Your round" : "";

  return (
    <div className="flex flex-col gap-4">
      <GameFrame
        aspect={aspectOf(game)}
        help={<HowToPlay game={game} name={name} pvp={pvp} />}
        toolbar={
          <div className="flex justify-between gap-2 font-mono text-sm text-white/80">
            <span className="truncate font-sans text-white/60">{label}</span>
            {session && <span>⏱ {elapsed}s</span>}
            {session && pending && !result && <span>Checking…</span>}
          </div>
        }
        overlay={
          result && outcome && !challenge ? (
            <div className={`flex flex-col gap-3 rounded-2xl border p-4 text-center shadow-2xl ${outcome.good ? "border-mint/40 bg-[#0b1d2e]/95" : "border-white/15 bg-[#0b1020]/95"}`}>
              <p className="text-2xl font-black">{outcome.title}</p>
              {outcome.text && <p className="text-sm text-white/75">{outcome.text}</p>}
              <button onClick={() => start(stage)} disabled={pending} className="btn-primary py-3 text-base font-bold">
                {pending ? "Loading…" : bot ? "Play the bot again" : "Play again"}
              </button>
              {extraActions}
            </div>
          ) : null
        }
      >
        <ResultFx result={result} outcome={outcome} sessionId={session?.id ?? null} />
        {children}
        {session ? (
          <div className={result ? "pointer-events-none opacity-60" : ""}>
            <Game key={session.id} seed={session.seed} stage={session.stage} onFinish={finish} onProgress={onProgress} />
          </div>
        ) : (
          <div className="flex aspect-square flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/15 bg-gradient-to-br from-emerald-500/10 via-sky-500/5 to-fuchsia-500/10 p-6 text-center text-white/70">
            {error && <p className="text-sm text-red-400">{error}</p>}
            {bot && <p className="text-sm">{bot.score != null ? `${bot.name} scored ${bot.score.toLocaleString()} ${scoreLabel}. Beat it!` : `${bot.name} is ready.`}</p>}
            {!(challenge && autoStart) && (
              <button onClick={() => start(stage)} disabled={pending} className="btn-primary px-8 py-3 text-base font-bold">
                {pending ? "Loading…" : challenge ? "Start my round" : "Start"}
              </button>
            )}
          </div>
        )}
      </GameFrame>

      {result && outcome && challenge && (
        <div className={`rounded-xl p-3 text-center ${outcome.good ? "bg-emerald-500/15 text-emerald-200" : "bg-amber-500/15 text-amber-200"}`}>
          {outcome.title} {outcome.text}
        </div>
      )}
      {error && <p className="text-center text-sm text-red-400">{error}</p>}
    </div>
  );
}

type Outcome = { title: string; text: string; good: boolean; tone: "great" | "warn" | "info" | "bad" };

/** What the result card says. */
function describe(
  r: Result,
  o: { kind: "solo" | "versus"; ranking: "score" | "time"; scoreLabel: string; bot: Props["bot"]; tournament: boolean },
): Outcome {
  if (!r.valid) return { title: "Didn't count", text: r.detail ?? "", good: false, tone: "bad" };
  const flag = r.flagged ? " It was flagged for review because it looked faster than a person can play." : "";
  const score = o.ranking === "score" ? `${r.score.toLocaleString()} ${o.scoreLabel}` : `${(r.timeMs / 1000).toFixed(1)}s`;
  if (o.kind === "versus") {
    const who = o.bot?.name ?? "The computer";
    return r.cleared
      ? { title: "You won! 🏆", text: (r.detail ?? "") + flag, good: true, tone: "great" }
      : { title: `${who} won`, text: (r.detail ?? "") + flag, good: false, tone: "warn" };
  }
  if (o.bot && o.bot.score != null) {
    const b = o.bot.score;
    const vs = `You: ${score} · ${o.bot.name}: ${b.toLocaleString()} ${o.scoreLabel}.`;
    if (r.score > b) return { title: "You beat the bot! 🏆", text: vs + flag, good: true, tone: "great" };
    if (r.score === b) return { title: "Draw", text: vs + flag, good: false, tone: "info" };
    return { title: `${o.bot.name} wins`, text: vs + flag, good: false, tone: "warn" };
  }
  return { title: score, text: (r.detail ? `${r.detail}.` : "") + flag, good: true, tone: "great" };
}

/** Celebrates or commiserates once a game's result comes back. */
function ResultFx({ result, outcome, sessionId }: { result: Result | null; outcome: Outcome | null; sessionId: string | null }) {
  const fx = useGameFx();
  useEffect(() => {
    if (sessionId) fx.pop("Go!", { tone: "good", emoji: "🚀", ms: 1000 });
  }, [sessionId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!result || !outcome) return;
    if (outcome.tone === "great") fx.confetti(70);
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

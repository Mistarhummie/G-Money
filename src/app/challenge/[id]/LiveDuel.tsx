"use client";

import { useEffect, useState } from "react";
import { DuelArena } from "@/components/games/DuelGame";
import { DuelLink, type LinkState } from "@/components/games/duel/link";
import { GameFrame } from "@/components/games/fx/GameFx";
import { HowToPlay } from "@/components/games/guide/HowToPlay";
import { aspectOf } from "@/components/games/registry";
import type { ChallengeView } from "@/lib/challenges";
import { LIVE_GONE_MS, LIVE_LIMIT_MS } from "@/lib/live-rules";
import { LIVE_STAGE } from "@/lib/games/arcade/duel";
import type { ArcadeKey, Stage } from "@/lib/games/arcade/types";

/** A live duel between two phones: connects them, plays the duel and hands in the result. */
export function LiveDuel({
  view,
  game,
  name,
  stages,
  onView,
}: {
  view: ChallengeView;
  game: ArcadeKey;
  name: string;
  stages: Stage[];
  onView: (v: ChallengeView) => void;
}) {
  const playing = view.status === "active" && view.mySide !== null;
  const [link, setLink] = useState<DuelLink | null>(null);
  const [state, setState] = useState<LinkState | null>(null);
  const [handedIn, setHandedIn] = useState<0 | 1 | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const side = view.mySide;

  useEffect(() => {
    if (!playing || side === null) return;
    const l = new DuelLink(view.id, side, (s) => setState(s));
    l.start();
    const id = setTimeout(() => setLink(l), 0);
    return () => {
      clearTimeout(id);
      l.stop();
    };
  }, [playing, view.id, side]);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [playing]);

  if (view.mySide === null) {
    return view.status === "active" ? (
      <p className="rounded-xl bg-white/5 p-3 text-center text-sm text-white/70">
        {view.names[0]} and {view.names[1]} are duelling right now.
      </p>
    ) : null;
  }
  if (!playing) return null;

  if (state?.stale) {
    return (
      <p className="rounded-xl bg-amber-500/15 p-3 text-center text-sm text-amber-200">
        This duel was already going on another page or before a reload, so it can&apos;t be picked up here. You can resign below, or
        wait for the result.
      </p>
    );
  }

  const opponent = view.names[side === 0 ? 1 : 0];
  const serverNow = now + (state?.serverSkew ?? 0);
  const seenAt = state?.oppSeenAt ?? null;
  const gone = handedIn === undefined && seenAt !== null ? serverNow - seenAt > LIVE_GONE_MS : false;
  const neverCame = handedIn === undefined && seenAt === null && state !== null && view.deadline !== null && serverNow - (view.deadline - LIVE_LIMIT_MS) > LIVE_GONE_MS + 10_000;

  async function handIn(log: string, winner: 0 | 1 | null) {
    if (!link) return;
    setHandedIn(winner);
    const res = await link.submit(log);
    if (res.error) setError(res.error);
    if (res.view) onView(res.view);
  }

  async function claim() {
    if (!link) return;
    const res = await link.claim();
    if (res.error) setError(res.error);
    if (res.view) onView(res.view);
  }

  const transport =
    state?.transport === "direct" ? "Direct connection" : state?.transport === "relay" ? "Connected through the server" : "Connecting…";

  return (
    <div className="flex flex-col gap-3">
      <GameFrame
        aspect={aspectOf(game)}
        help={<HowToPlay game={game} name={name} stages={stages} pvp="live" autoOpen={false} />}
        toolbar={
          <div className="flex items-center justify-between text-xs text-white/60">
            <span className="flex items-center gap-1.5">
              <span
                className={`inline-block h-2 w-2 rounded-full ${state?.transport === "direct" ? "bg-emerald-400" : state?.transport === "relay" ? "bg-amber-400" : "animate-pulse bg-white/40"}`}
              />
              {transport}
            </span>
            <span>vs {opponent}</span>
          </div>
        }
      >
        {link && (
          <DuelArena
            mode="online"
            seed={view.seed}
            stage={LIVE_STAGE}
            link={link}
            linkState={state ?? undefined}
            names={view.names}
            onOnlineEnd={handIn}
          />
        )}
      </GameFrame>
      {handedIn !== undefined && (
        <p className="rounded-xl bg-white/5 p-3 text-center text-sm text-white/80">
          {handedIn === side ? "You won the duel! " : handedIn === null ? "Draw. " : `${opponent} won the duel. `}
          Checking the result with {opponent}&apos;s phone…
        </p>
      )}
      {(gone || neverCame) && (
        <div className="flex flex-col gap-2 rounded-xl bg-amber-500/15 p-3 text-center text-sm text-amber-100">
          <p>{neverCame ? `${opponent} hasn't connected.` : `${opponent}'s phone has dropped out.`} You can wait, or take the win.</p>
          <button type="button" className="btn-primary" onClick={claim}>
            Claim the win
          </button>
        </div>
      )}
      {(error || state?.error) && <p className="text-center text-sm text-red-400">{error ?? state?.error}</p>}
    </div>
  );
}

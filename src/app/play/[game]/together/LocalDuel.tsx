"use client";

import { useState } from "react";
import { DuelArena } from "@/components/games/DuelGame";
import { GameFrame } from "@/components/games/fx/GameFx";
import { HowToPlay } from "@/components/games/guide/HowToPlay";
import { aspectOf } from "@/components/games/registry";
import type { Stage } from "@/lib/games/arcade/types";

const newSeed = () => Math.floor(Math.random() * 2 ** 31);

/** A two-player duel on one screen, with a running score across rematches. */
export function LocalDuel({ name, stages }: { name: string; stages: Stage[] }) {
  const [round, setRound] = useState(() => ({ n: 1, seed: newSeed() }));
  const [wins, setWins] = useState<[number, number]>([0, 0]);
  const [ended, setEnded] = useState<0 | 1 | null | undefined>(undefined);

  function rematch() {
    setEnded(undefined);
    setRound((r) => ({ n: r.n + 1, seed: newSeed() }));
  }

  return (
    <div className="flex flex-col gap-4">
      <GameFrame
        aspect={aspectOf("duel")}
        help={<HowToPlay game="duel" name={name} stages={stages} pvp="race" autoOpen={false} />}
        toolbar={
          <div className="flex justify-between text-sm text-white/80">
            <span>Round {round.n}</span>
            <span>
              <span className="font-semibold text-sky-300">Blue {wins[0]}</span>
              <span className="text-white/40"> – </span>
              <span className="font-semibold text-rose-300">{wins[1]} Red</span>
            </span>
          </div>
        }
      >
        <DuelArena
          key={round.n}
          mode="local"
          seed={round.seed}
          stage={1}
          onLocalEnd={(w) => {
            setEnded(w);
            if (w !== null) setWins((p) => (w === 0 ? [p[0] + 1, p[1]] : [p[0], p[1] + 1]));
          }}
        />
      </GameFrame>
      {ended !== undefined && (
        <div className={`rounded-xl p-3 text-center font-semibold ${ended === 0 ? "bg-sky-500/15 text-sky-200" : ended === 1 ? "bg-rose-500/15 text-rose-200" : "bg-amber-500/15 text-amber-200"}`}>
          {ended === null ? "Draw: time ran out with lives level." : `${ended === 0 ? "Blue" : "Red"} wins round ${round.n}!`}
        </div>
      )}
      <button type="button" onClick={rematch} className="btn-primary">
        {ended !== undefined ? "Rematch" : "Restart"}
      </button>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { botScoreAction } from "@/app/actions";
import type { ArcadeKey } from "@/lib/games/arcade/types";
import { GameRunner } from "../GameRunner";

type Props = {
  game: ArcadeKey;
  name: string;
  pvp: "turns" | "race" | "live";
  stage: number;
  ranking: "score" | "time";
  scoreLabel: string;
  kind: "solo" | "versus";
  botName: string;
};

/**
 * Against the computer (Pistol Duel) the bot plays the board itself. In race games the bot "has played"
 * already: its score comes from the server before you start, so there is something to beat.
 */
export function BotMatch(props: Props) {
  const { game, kind, botName } = props;
  const needsScore = kind !== "versus";
  const [score, setScore] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!needsScore) return;
    let live = true;
    botScoreAction(game).then((res) => {
      if (!live) return;
      if ("error" in res) setError(res.error);
      else setScore(res.score);
    });
    return () => {
      live = false;
    };
  }, [game, needsScore]);

  if (error) return <p className="text-center text-sm text-red-400">{error}</p>;
  if (needsScore && score === null) return <p className="py-10 text-center text-white/60">{botName} is warming up…</p>;

  return (
    <GameRunner
      {...props}
      tournament={null}
      bot={{ name: botName, score }}
      extraActions={
        <Link href={`/play/${game}`} className="btn-secondary text-center">
          ⚡ Find a real player
        </Link>
      }
    />
  );
}

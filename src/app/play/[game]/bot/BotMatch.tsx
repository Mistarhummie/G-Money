"use client";

import Link from "next/link";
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
  /** Entry for each match (0 = free). */
  stake: number;
};

/**
 * Against the computer (Pistol Duel) the bot plays the board itself. In race games the bot "has played"
 * already: the server fixes its score when the match starts, so there is something to beat.
 */
export function BotMatch({ botName, stake, ...props }: Props) {
  return (
    <GameRunner
      {...props}
      tournament={null}
      bot={{ name: botName, stake }}
      extraActions={
        <Link href={`/play/${props.game}`} className="btn-secondary text-center">
          ⚡ Find a real player
        </Link>
      }
    />
  );
}

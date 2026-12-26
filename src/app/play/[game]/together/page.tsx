import Link from "next/link";
import { notFound } from "next/navigation";
import { ARCADE } from "@/lib/games/arcade";
import { isShownGame } from "@/lib/games/visible";
import { LocalDuel } from "./LocalDuel";

/** Two people on one phone. Only Pistol Duel has this so far; nothing is recorded or staked. */
export default async function TogetherPage({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  if (game !== "duel" || !isShownGame(game)) notFound();
  const g = ARCADE.duel;
  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4">
      <div>
        <Link href="/play/duel" className="text-sm text-white/60 hover:text-white">← {g.name}</Link>
        <h1 className="text-2xl font-bold">{g.name}: 2 players</h1>
        <p className="text-sm text-white/70">
          One phone, two players. Put it flat between you: red taps the top half, blue taps the bottom half. First pistol hit 3
          times loses.
        </p>
      </div>
      <LocalDuel name={g.name} stages={g.stages} />
    </div>
  );
}

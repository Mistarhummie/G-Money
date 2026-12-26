import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { kindOf } from "@/lib/challenges";
import { ARCADE, isArcadeKey } from "@/lib/games/arcade";
import { matchStage } from "@/lib/games/match-setup";
import { isShownGame } from "@/lib/games/visible";
import { getCurrentUser } from "@/lib/session";
import { GameRunner } from "../GameRunner";

export const dynamic = "force-dynamic";

/** Demo: free practice on the same game you play online, as often as you like. Nothing staked. */
export default async function DemoPage({ params }: { params: Promise<{ game: string }> }) {
  const { game: key } = await params;
  if (!isArcadeKey(key) || !isShownGame(key)) notFound();
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/play/${key}/demo`);
  const game = ARCADE[key];
  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4">
      <div>
        <Link href={`/play/${key}`} className="text-sm text-white/60 hover:text-white">← {game.name}</Link>
        <h1 className="text-2xl font-bold">{game.name}: Demo</h1>
        <p className="text-sm text-white/70">Free practice {game.kind === "versus" ? "against the computer" : "on your own"}. Nothing to win or lose.</p>
      </div>
      <GameRunner
        game={key}
        name={game.name}
        pvp={kindOf(game)}
        stage={matchStage(key)}
        ranking={game.ranking}
        scoreLabel={game.scoreLabel}
        kind={game.kind}
        tournament={null}
        demo
        extraActions={
          <Link href={`/play/${key}`} className="btn-secondary text-center">
            ⚡ Play a real person
          </Link>
        }
      />
    </div>
  );
}

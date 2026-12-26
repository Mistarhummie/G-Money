import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { kindOf } from "@/lib/challenges";
import { ARCADE, isArcadeKey } from "@/lib/games/arcade";
import { BOT_NAME, matchStage } from "@/lib/games/match-setup";
import { isShownGame } from "@/lib/games/visible";
import { getCurrentUser } from "@/lib/session";
import { BotMatch } from "./BotMatch";

export const dynamic = "force-dynamic";

/** A match against the bot, offered when nobody joins "Play" in time. Free: no entry is taken. */
export default async function BotPage({ params }: { params: Promise<{ game: string }> }) {
  const { game: key } = await params;
  if (!isArcadeKey(key) || !isShownGame(key)) notFound();
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/play/${key}/bot`);
  const game = ARCADE[key];
  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4">
      <div>
        <Link href={`/play/${key}`} className="text-sm text-white/60 hover:text-white">← {game.name}</Link>
        <h1 className="text-2xl font-bold">{game.name}: vs {BOT_NAME}</h1>
        <p className="text-sm text-white/70">
          {game.kind === "versus" ? `${BOT_NAME} plays you live.` : `${BOT_NAME} has played its round. Beat its score.`} Bot matches are free: no
          entry is taken.
        </p>
      </div>
      <BotMatch
        game={key}
        name={game.name}
        pvp={kindOf(game)}
        stage={matchStage(key)}
        ranking={game.ranking}
        scoreLabel={game.scoreLabel}
        kind={game.kind}
        botName={BOT_NAME}
      />
    </div>
  );
}

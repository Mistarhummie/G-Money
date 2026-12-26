import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { kindOf, prizeFor, STAKES } from "@/lib/challenges";
import { config } from "@/lib/config";
import { ARCADE, isArcadeKey } from "@/lib/games/arcade";
import { BOT_NAME, matchStage } from "@/lib/games/match-setup";
import { isShownGame } from "@/lib/games/visible";
import { getCurrentUser } from "@/lib/session";
import { BotMatch } from "./BotMatch";

export const dynamic = "force-dynamic";

/**
 * A match against the bot, offered when nobody joins "Play" in time. On test sites it carries the entry the
 * player was searching with (?stake=); the server takes it when each match starts.
 */
export default async function BotPage({
  params,
  searchParams,
}: {
  params: Promise<{ game: string }>;
  searchParams: Promise<{ stake?: string }>;
}) {
  const { game: key } = await params;
  const { stake: rawStake } = await searchParams;
  if (!isArcadeKey(key) || !isShownGame(key)) notFound();
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/play/${key}/bot${rawStake ? `?stake=${encodeURIComponent(rawStake)}` : ""}`);
  const game = ARCADE[key];
  const entries = STAKES.filter((s) => s > 0) as number[];
  const asked = Math.trunc(Number(rawStake));
  const stake = config.testFunds() ? (entries.includes(asked) ? asked : entries[0]) : 0;
  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4">
      <div>
        <Link href={`/play/${key}`} className="text-sm text-white/60 hover:text-white">← {game.name}</Link>
        <h1 className="text-2xl font-bold">{game.name}: vs {BOT_NAME}</h1>
        <p className="text-sm text-white/60">
          {stake ? `Entry KES ${stake.toLocaleString()} · win KES ${prizeFor(stake).toLocaleString()}` : "Free"}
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
        stake={stake}
      />
    </div>
  );
}

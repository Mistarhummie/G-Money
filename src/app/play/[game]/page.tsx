import { eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { tournaments } from "@/db/schema";
import { kindOf, liveActivity, STAKE_FEE_PERCENT, STAKES } from "@/lib/challenges";
import { config } from "@/lib/config";
import { ARCADE, isArcadeKey } from "@/lib/games/arcade";
import { matchStage } from "@/lib/games/match-setup";
import { isShownGame } from "@/lib/games/visible";
import { getCurrentUser } from "@/lib/session";
import { GameRunner } from "./GameRunner";
import { InviteFriend } from "./InviteFriend";
import { PlayOnline } from "./Lobby";
import { LobbyChat } from "./LobbyChat";
import { chatRoom } from "@/lib/lobby-chat";

/**
 * A game's page: just Demo (free practice) and Play (a real person online, for an entry).
 * Tournament attempts (?t=) still open here, on the tournament's own stage.
 */
export default async function PlayGamePage({
  params,
  searchParams,
}: {
  params: Promise<{ game: string }>;
  searchParams: Promise<{ t?: string }>;
}) {
  const { game: key } = await params;
  const { t: tournamentId } = await searchParams;
  if (!isArcadeKey(key) || !isShownGame(key)) notFound();
  const game = ARCADE[key];
  const db = await getDb();
  const user = await getCurrentUser();
  const [t] = tournamentId ? await db.select().from(tournaments).where(eq(tournaments.id, tournamentId)) : [];
  const kind = kindOf(game);

  if (t) {
    return (
      <div className="mx-auto flex max-w-lg flex-col gap-4">
        <div>
          <Link href={`/tournaments/${t.id}`} className="text-sm text-white/60 hover:text-white">← {t.title}</Link>
          <h1 className="text-2xl font-bold">{game.name}</h1>
          <p className="mt-1 text-sm text-amber-200">Tournament attempt: you get {t.attemptsPerPlayer} attempts and your best one counts.</p>
        </div>
        {user ? (
          <GameRunner
            game={key}
            name={game.name}
            pvp={kind}
            stage={t.stage}
            ranking={game.ranking}
            scoreLabel={game.scoreLabel}
            kind={game.kind}
            tournament={{ id: t.id, stage: t.stage }}
          />
        ) : (
          <Link href={`/login?next=/play/${key}?t=${t.id}`} className="btn-primary text-center">Sign in to play</Link>
        )}
      </div>
    );
  }

  const activity = (await liveActivity(db, [key]))[key];
  const staking = config.testFunds() ? { stakes: STAKES, feePercent: STAKE_FEE_PERCENT } : null;
  const chat = await chatRoom(db, key, user);

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4">
      <div>
        <Link href="/play" className="text-sm text-white/60 hover:text-white">← All games</Link>
        <h1 className="text-2xl font-bold">{game.name}</h1>
        <p className="text-sm text-white/70">{game.howToPlay}</p>
      </div>

      <PlayOnline
        game={key}
        stage={matchStage(key)}
        race={kind === "race"}
        live={kind === "live"}
        signedIn={!!user}
        waiting={activity?.waiting ?? 0}
        playing={activity?.playing ?? 0}
        staking={staking}
      />

      <Link
        href={user ? `/play/${key}/demo` : `/login?next=/play/${key}/demo`}
        className="flex items-center justify-between gap-3 rounded-2xl border border-sky-300/25 bg-gradient-to-r from-sky-500/15 via-brand-violet/10 to-transparent p-4 transition hover:border-sky-300/50"
      >
        <span>
          <strong className="text-lg text-sky-100">🎮 Demo</strong>
          <span className="block text-sm text-white/70">
            Free practice {game.kind === "versus" ? "against the computer" : "on your own"}. Nothing to win or lose.
          </span>
        </span>
        <span className="shrink-0 font-semibold text-mint">Try it →</span>
      </Link>

      <section className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/5 p-4">
        <h2 className="font-semibold">👥 Play a friend</h2>
        {user ? (
          <InviteFriend game={key} stage={matchStage(key)} staking={staking} />
        ) : (
          <Link href={`/login?next=/play/${key}`} className="btn-secondary text-center text-sm">Sign in</Link>
        )}
      </section>

      <LobbyChat
        game={key}
        gameName={game.name}
        stage={matchStage(key)}
        initial={chat}
        signedIn={!!user}
        isAdmin={!!user?.isAdmin}
        staking={staking}
      />
    </div>
  );
}

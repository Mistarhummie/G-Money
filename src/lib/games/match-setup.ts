import type { ArcadeKey } from "./arcade/types";

/**
 * Players don't pick stages any more: every game is played on one setup, the same in Demo, in online
 * matches and against the bot. The stage machinery stays underneath (tournaments and old data use it),
 * so this picks which of a game's stages that one setup is.
 */
const MATCH_STAGE: Partial<Record<ArcadeKey, number>> = {
  // Pistol Duel against the computer: the gunslinger, a fair middle strength. Online duels don't use stages.
  duel: 3,
  // Block Stacker starts slow and speeds up every 20 seconds; the score decides.
  blocks: 1,
  // Darts: 9 darts, highest total wins.
  darts: 2,
};

export const matchStage = (game: ArcadeKey) => MATCH_STAGE[game] ?? 1;

/** How long "Play online" looks for a real opponent before offering a match against the bot. */
export const BOT_OFFER_MS = 30_000;

/** What the bot is called on screen. */
export const BOT_NAME = "G-Bot";

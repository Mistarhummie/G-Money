import { ARCADE_KEYS, type ArcadeKey } from "./arcade/types";

/**
 * The games players can see right now, in the order they are shown.
 * To bring a game back, add its key here ("ludo" or a key from ARCADE_KEYS).
 * Hidden games keep their code and data; their pages answer "not found".
 */
export const SHOWN_GAMES: readonly string[] = ["duel", "blocks", "darts"];

export function isShownGame(key: string): boolean {
  return SHOWN_GAMES.includes(key);
}

/** Our own games that are shown, in the SHOWN_GAMES order. */
export const SHOWN_ARCADE_KEYS: ArcadeKey[] = SHOWN_GAMES.filter((k): k is ArcadeKey => (ARCADE_KEYS as readonly string[]).includes(k));

/**
 * Weekly leaderboards are hidden for now (2026-12-26): each game is just Demo and Play. Their code and data
 * are kept; set this to true to bring the pages and the menu link back.
 */
export const LEADERBOARDS_SHOWN = false;

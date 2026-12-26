/** Timings for live (phone against phone) matches. Pure, so the browser can use the same numbers as the server. */

/** A live match nobody hands in is called off after this long. */
export const LIVE_LIMIT_MS = 8 * 60 * 1000;
/** After one phone hands in, the other has this long to hand in its copy. */
export const LIVE_SUBMIT_WAIT_MS = 30 * 1000;
/** A player whose phone hasn't checked in for this long has left: the other can claim the win. */
export const LIVE_GONE_MS = 20 * 1000;

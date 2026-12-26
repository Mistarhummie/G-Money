"use client";

import { useSyncExternalStore } from "react";

/**
 * Full screen is one setting for the whole page rather than for one game board, so it survives the board
 * going away: a match ending, the waiting screen, "Match again" opening the next match. The browser's real
 * full screen is asked for on the whole document (iPhone Safari has none: the game then fills the window).
 */
let on = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function set(next: boolean) {
  if (on === next) return;
  on = next;
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1 && typeof document !== "undefined") {
    document.addEventListener("fullscreenchange", onBrowserChange);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && typeof document !== "undefined") document.removeEventListener("fullscreenchange", onBrowserChange);
  };
}

/** The player left the browser's full screen (Esc, back gesture): leave ours too. */
function onBrowserChange() {
  if (!document.fullscreenElement && document.fullscreenEnabled) set(false);
}

export async function enterFullscreen() {
  set(true);
  const root = document.documentElement;
  if (document.fullscreenEnabled && !document.fullscreenElement) await root.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
}

export async function exitFullscreen() {
  set(false);
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
}

export function useFullscreen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => on,
    () => false,
  );
}

/** Classes for a layer that fills the screen while in full screen. */
export const FULLSCREEN_LAYER = "fixed inset-0 flex flex-col overflow-auto bg-gradient-to-b from-[#0b1d2e] via-[#07130e] to-[#1a0b26]";

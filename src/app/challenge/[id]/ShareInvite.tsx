"use client";

import { useState } from "react";

/** Send a match to a friend: WhatsApp, the phone's share sheet, or a copied link. */
export function ShareInvite({ id, game, stakeKes, siteKey }: { id: string; game: string; stakeKes: number; siteKey?: string }) {
  const [copied, setCopied] = useState(false);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  // Test sites sit behind a password; the key in the link lets the friend straight in.
  const url = `${origin}/challenge/${id}${siteKey ? `?key=${encodeURIComponent(siteKey)}` : ""}`;
  const text = `Play me at ${game} on G-Money${stakeKes > 0 ? ` for KES ${stakeKes.toLocaleString()}` : ""}! ${url}`;
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked (some in-app browsers): the link is still in the box to copy by hand.
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-primary text-center"
        >
          WhatsApp
        </a>
        {canShare ? (
          <button type="button" className="btn-secondary" onClick={() => navigator.share({ text, url }).catch(() => {})}>
            Share…
          </button>
        ) : (
          <button type="button" className="btn-secondary" onClick={copy}>
            {copied ? "Copied ✓" : "Copy link"}
          </button>
        )}
      </div>
      <div className="flex gap-2">
        <input readOnly value={url} className="input flex-1 font-mono text-xs" onFocus={(e) => e.target.select()} aria-label="Invite link" />
        {canShare && (
          <button type="button" className="btn-secondary" onClick={copy}>
            {copied ? "✓" : "Copy"}
          </button>
        )}
      </div>
    </div>
  );
}

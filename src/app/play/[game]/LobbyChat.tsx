"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { acceptChallengeAction } from "@/app/actions";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { deleteChatAction, newMatchAction, sendChatAction } from "@/app/chat-actions";
import type { ChatMessage, ChatRoom } from "@/lib/lobby-chat";
import { StakePicker } from "./Lobby";

const POLL_MS = 3000;
const MAX_CHARS = 280;

type StakeOptions = { stakes: readonly number[]; feePercent: number } | null;

const timeOf = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/**
 * The game lobby's chatroom: players talk, and every open match anyone creates shows up as a card
 * that others join with one tap. Tapping a name offers to challenge that player.
 */
export function LobbyChat({
  game,
  gameName,
  stage,
  initial,
  signedIn,
  isAdmin,
  staking,
}: {
  game: string;
  gameName: string;
  /** The one setup this game's matches are played on. */
  stage: number;
  initial: ChatRoom;
  signedIn: boolean;
  isAdmin: boolean;
  staking: StakeOptions;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(initial.messages);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<{ mode: "post" } | { mode: "challenge"; name: string } | null>(null);
  // Online matches always have an entry where stakes are on; free where they are off.
  const entries = staking ? staking.stakes.filter((s) => s > 0) : [];
  const [stake, setStake] = useState(entries[0] ?? 0);
  const [pending, startTransition] = useTransition();
  const listRef = useRef<HTMLDivElement>(null);
  const stuckToBottom = useRef(true);

  const apply = useCallback((room?: ChatRoom) => {
    if (room) setMessages(room.messages);
  }, []);

  // Poll while the page is visible.
  useEffect(() => {
    let stopped = false;
    async function tick() {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch(`/api/lobby/${game}/chat`, { cache: "no-store" });
        if (res.ok && !stopped) apply((await res.json()) as ChatRoom);
      } catch {
        // Offline for a moment: try again on the next tick.
      }
    }
    const id = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      stopped = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [game, apply]);

  // Keep the newest message in view, unless the player scrolled up to read.
  useEffect(() => {
    const el = listRef.current;
    if (el && stuckToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  function onScroll() {
    const el = listRef.current;
    if (el) stuckToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  }

  function send(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body || pending) return;
    setError(null);
    startTransition(async () => {
      const res = await sendChatAction(game, body);
      if (res.error) return setError(res.error);
      setText("");
      stuckToBottom.current = true;
      apply(res.room);
    });
  }

  function remove(id: string) {
    startTransition(async () => {
      const res = await deleteChatAction(game, id);
      if (res.error) setError(res.error);
      apply(res.room);
    });
  }

  function createMatch() {
    if (!panel) return;
    setError(null);
    startTransition(async () => {
      const res = await newMatchAction({
        game,
        stage,
        stake,
        mode: panel.mode,
        opponent: panel.mode === "challenge" ? panel.name : undefined,
      });
      if (res?.error) setError(res.error);
    });
  }

  return (
    <section className="flex flex-col gap-2 rounded-2xl border border-violet-400/25 bg-gradient-to-b from-violet-600/10 to-transparent p-3">
      <h2 className="font-semibold">💬 {gameName} chat</h2>

      <div
        ref={listRef}
        onScroll={onScroll}
        className="flex h-72 flex-col gap-1.5 overflow-y-auto rounded-xl border border-white/10 bg-black/25 p-2 text-sm"
        aria-live="polite"
      >
        {messages.length === 0 && (
          <p className="m-auto text-center text-white/50">Say hi 👋</p>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`group flex flex-col ${m.mine ? "items-end" : "items-start"}`}>
            <div className="flex items-center gap-1.5 text-[11px] text-white/45">
              {m.mine || !signedIn ? (
                <span className={m.mine ? "text-mint/80" : ""}>{m.mine ? "You" : m.user}</span>
              ) : (
                <button
                  type="button"
                  className="font-semibold text-violet-200 hover:underline"
                  title={`Challenge ${m.user}`}
                  onClick={() => setPanel({ mode: "challenge", name: m.user })}
                >
                  {m.user}
                </button>
              )}
              <span>{timeOf(m.at)}</span>
              {(m.mine || isAdmin) && (
                <button
                  type="button"
                  className="opacity-60 hover:text-red-300 hover:opacity-100"
                  onClick={() => remove(m.id)}
                  aria-label="Remove message"
                  title="Remove message"
                >
                  ✕
                </button>
              )}
            </div>
            {m.match ? (
              <MatchCard m={m} />
            ) : (
              <p
                className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-1.5 ${
                  m.mine ? "rounded-br-sm bg-violet-600/40" : "rounded-bl-sm bg-white/10"
                }`}
              >
                {m.body}
              </p>
            )}
          </div>
        ))}
      </div>

      {signedIn ? (
        <>
          <form onSubmit={send} className="flex gap-2">
            <input
              className="input flex-1"
              value={text}
              maxLength={MAX_CHARS}
              onChange={(e) => setText(e.target.value)}
              placeholder="Message…"
              aria-label="Message"
              autoComplete="off"
              enterKeyHint="send"
            />
            <button className="btn-primary px-4" disabled={pending || !text.trim()}>
              Send
            </button>
          </form>

          {panel ? (
            <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/5 p-3 text-sm">
              <p className="font-semibold">
                {panel.mode === "post" ? "New match" : `Challenge ${panel.name}`}
              </p>
              {staking && <StakePicker stakes={entries} value={stake} onChange={setStake} feePercent={staking.feePercent} />}
              <div className="flex gap-2">
                <button type="button" className="btn-primary flex-1" disabled={pending} onClick={createMatch}>
                  {pending ? "Creating…" : panel.mode === "post" ? "Post match" : "Challenge"}
                </button>
                <button type="button" className="btn-secondary" onClick={() => setPanel(null)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn-secondary text-sm" onClick={() => setPanel({ mode: "post" })}>
              ➕ Post a match
            </button>
          )}
        </>
      ) : (
        <Link href={`/login?next=/play/${game}`} className="btn-secondary text-center text-sm">
          Sign in to chat
        </Link>
      )}
      {error && <p className="text-center text-sm text-red-400">{error}</p>}
    </section>
  );
}

function MatchCard({ m }: { m: ChatMessage }) {
  const match = m.match!;
  const router = useRouter();
  const [joining, startJoin] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // One tap: accepts the match (paying the entry) and opens it.
  function join() {
    setError(null);
    startJoin(async () => {
      const res = await acceptChallengeAction(match.id);
      if (res.error) return setError(res.error);
      router.push(`/challenge/${match.id}`);
    });
  }

  const entry = match.stakeKes > 0 ? `KES ${match.stakeKes.toLocaleString()} · win KES ${match.prizeKes.toLocaleString()}` : "Free";
  const badge: Record<typeof match.state, string> = {
    open: "Open",
    playing: "In play",
    finished: "Finished",
    gone: "Closed",
  };
  return (
    <div
      className={`flex w-[85%] items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
        match.state === "open" ? "border-mint/40 bg-mint/10 shadow-[0_0_18px_-8px_rgb(34_211_166/0.9)]" : "border-white/10 bg-white/5 opacity-70"
      }`}
    >
      <div className="min-w-0">
        <p className="font-semibold">🎮 {match.mine ? "Your match" : m.user}</p>
        <p className="text-xs text-white/60">{entry}</p>
        {error && <p className="text-xs text-red-400">{error}</p>}
      </div>
      {match.canJoin ? (
        <button type="button" onClick={join} disabled={joining} className="btn-primary shrink-0 px-3 py-1.5 text-sm">
          {joining ? "…" : "Join"}
        </button>
      ) : match.mine && match.state === "open" ? (
        <Link href={`/challenge/${match.id}`} className="shrink-0 text-xs text-mint underline">
          Waiting…
        </Link>
      ) : (
        <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-xs text-white/60">{badge[match.state]}</span>
      )}
    </div>
  );
}

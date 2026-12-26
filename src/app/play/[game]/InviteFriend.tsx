"use client";

import { useState, useTransition } from "react";
import { newMatchAction } from "@/app/chat-actions";
import { StakePicker } from "./Lobby";

type StakeOptions = { stakes: readonly number[]; feePercent: number } | null;

/** Play a friend: make an invite link to send them, or challenge them by username. */
export function InviteFriend({ game, stage, staking }: { game: string; stage: number; staking: StakeOptions }) {
  // Online matches always have an entry where stakes are on; free where they are off.
  const entries = staking ? staking.stakes.filter((s) => s > 0) : [];
  const [stake, setStake] = useState(entries[0] ?? 0);
  const [opponent, setOpponent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function go(mode: "invite" | "challenge") {
    setError(null);
    startTransition(async () => {
      const res = await newMatchAction({ game, stage, stake, mode, opponent });
      if (res?.error) setError(res.error);
    });
  }

  return (
    <div className="flex flex-col gap-3 text-sm">
      {staking && <StakePicker stakes={entries} value={stake} onChange={setStake} feePercent={staking.feePercent} />}
      <button type="button" className="btn-primary" disabled={pending} onClick={() => go("invite")}>
        🔗 Invite a friend
      </button>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          go("challenge");
        }}
      >
        <input
          className="input flex-1"
          value={opponent}
          onChange={(e) => setOpponent(e.target.value)}
          placeholder="or their username"
          aria-label="Friend's username"
          autoComplete="off"
        />
        <button className="btn-secondary" disabled={pending || !opponent.trim()}>
          Challenge
        </button>
      </form>
      {error && <p className="text-red-400">{error}</p>}
    </div>
  );
}

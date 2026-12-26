"use client";

import type { ChallengeView, LiveSync } from "@/lib/challenges";

/**
 * The connection between the two phones in a live duel.
 *
 * Both phones run the same duel in lockstep. Each phone says which ticks its player pulled the trigger
 * on and how far ahead it has committed ("confirmed"); a phone only moves the duel on to tick t once
 * the other phone has confirmed t. Inputs go over a direct WebRTC data channel when one can be opened
 * (side 0 offers, side 1 answers, both through the server), and always also through the server, more
 * often while there is no direct channel. Messages carry the whole trigger list, so a lost or repeated
 * message never matters.
 */

/** Ticks ahead a tap is scheduled: covers the trip to the other phone. */
export const DELAY_DIRECT = 6;
export const DELAY_RELAY = 28;
const POLL_DIRECT_MS = 1000;
const POLL_RELAY_MS = 140;
/** Give up on a direct channel after this long and stay on the server relay. */
const DIRECT_TIMEOUT_MS = 12_000;
const ICE_SERVERS: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];

type Signal = { n: string; sdp: RTCSessionDescriptionInit };

export type LinkState = {
  transport: "connecting" | "direct" | "relay";
  /** The other phone has checked in with its inputs at least once. */
  oppReady: boolean;
  oppSeenAt: number | null;
  serverSkew: number;
  status: LiveSync["status"];
  /** This phone already sent inputs for this match before (a reload): it can't rejoin. */
  stale: boolean;
  error: string | null;
};

const parseList = (t: string) => (t ? t.split(",").map(Number) : []);

export class DuelLink {
  readonly id: string;
  readonly side: 0 | 1;
  mine: number[] = [];
  myConfirmed = -1;
  opp: number[] = [];
  oppSet = new Set<number>();
  oppConfirmed = -1;
  state: LinkState = { transport: "connecting", oppReady: false, oppSeenAt: null, serverSkew: 0, status: "active", stale: false, error: null };

  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private nonce = Math.random().toString(36).slice(2);
  private answered: string | null = null;
  private offerSent = false;
  private stopped = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private startedAt = Date.now();
  private sentDirect = "";
  private polls = 0;
  private onChange: (s: LinkState) => void;

  constructor(id: string, side: 0 | 1, onChange: (s: LinkState) => void) {
    this.id = id;
    this.side = side;
    this.onChange = onChange;
  }

  get delay() {
    return this.state.transport === "direct" ? DELAY_DIRECT : DELAY_RELAY;
  }

  start() {
    // Confirming tick 0 (nothing happens on it) tells the other phone this one is here and ready.
    this.myConfirmed = 0;
    if (this.side === 0) void this.offer();
    void this.poll();
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.dc?.close();
    this.pc?.close();
  }

  /** The player pulled the trigger; returns the tick it fires on. */
  trigger(currentTick: number): number {
    const at = Math.max(currentTick + this.delay, this.myConfirmed + 1, (this.mine[this.mine.length - 1] ?? 0) + 1);
    this.mine.push(at);
    this.confirm(at - 1);
    this.sendDirect();
    return at;
  }

  /** Everything up to `tick` is now decided on this phone. */
  confirm(tick: number) {
    if (tick <= this.myConfirmed) return;
    this.myConfirmed = tick;
    this.sendDirect();
  }

  private message() {
    return { c: this.myConfirmed, t: this.mine.join(",") };
  }

  private sendDirect() {
    if (this.dc?.readyState !== "open") return;
    const m = this.message();
    const key = `${m.c}|${m.t}`;
    if (key === this.sentDirect) return;
    this.sentDirect = key;
    try {
      this.dc.send(JSON.stringify(m));
    } catch {
      // The relay carries it.
    }
  }

  private takeInputs(c: number, t: string) {
    if (c <= this.oppConfirmed && t.length <= this.opp.join(",").length) return;
    const list = parseList(t);
    if (list.length >= this.opp.length) {
      this.opp = list;
      this.oppSet = new Set(list);
    }
    if (c > this.oppConfirmed) this.oppConfirmed = c;
    if (!this.state.oppReady) this.set({ oppReady: true });
  }

  private set(patch: Partial<LinkState>) {
    this.state = { ...this.state, ...patch };
    this.onChange(this.state);
  }

  // ------------------------------------------------ server: check-ins, relay, signalling

  private async poll() {
    if (this.stopped) return;
    const body: Record<string, unknown> = {};
    if (this.myConfirmed >= 0) Object.assign(body, this.message());
    try {
      const res = await fetch(`/api/challenges/${this.id}/live`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) this.set({ error: data.error ?? "Connection problem" });
      else this.onSync(data as LiveSync);
    } catch {
      // Network blip: try again.
    }
    this.polls++;
    if (this.state.transport === "connecting" && Date.now() - this.startedAt > DIRECT_TIMEOUT_MS) this.set({ transport: "relay" });
    if (!this.stopped && this.state.status === "active") {
      this.timer = setTimeout(() => void this.poll(), this.state.transport === "direct" ? POLL_DIRECT_MS : POLL_RELAY_MS);
    }
  }

  private onSync(s: LiveSync) {
    const patch: Partial<LinkState> = { oppSeenAt: s.oppSeenAt, serverSkew: s.serverNow - Date.now(), status: s.status, error: null };
    // On the very first check-in, inputs already on the server for this side mean the match was being played on another page.
    if (this.polls === 0 && s.myConfirmed > 0 && this.myConfirmed < 0) patch.stale = true;
    this.set(patch);
    if (s.opp) this.takeInputs(s.opp.c, s.opp.t);
    const theirs = s.rtc[this.side === 0 ? 1 : 0];
    if (!theirs) return;
    let sig: Signal | null = null;
    try {
      sig = JSON.parse(theirs) as Signal;
    } catch {
      return;
    }
    if (this.side === 0) {
      if (sig.n === this.nonce && this.pc && !this.pc.currentRemoteDescription) void this.pc.setRemoteDescription(sig.sdp).catch(() => {});
    } else if (sig.n !== this.answered) {
      this.answered = sig.n;
      void this.answer(sig);
    }
  }

  private async post(rtc: Signal) {
    await fetch(`/api/challenges/${this.id}/live`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rtc: JSON.stringify(rtc) }),
    }).catch(() => {});
  }

  // ------------------------------------------------ WebRTC

  private newPeer() {
    if (typeof RTCPeerConnection === "undefined") return null;
    this.pc?.close();
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;
    pc.onconnectionstatechange = () => {
      if ((pc.connectionState === "failed" || pc.connectionState === "disconnected") && this.state.transport === "direct") this.set({ transport: "relay" });
    };
    return pc;
  }

  private wire(dc: RTCDataChannel) {
    this.dc = dc;
    dc.onopen = () => {
      this.set({ transport: "direct" });
      this.sentDirect = "";
      this.sendDirect();
    };
    dc.onclose = () => {
      if (this.state.transport === "direct") this.set({ transport: "relay" });
    };
    dc.onmessage = (e) => {
      try {
        const m = JSON.parse(String(e.data)) as { c: number; t: string };
        if (typeof m.c === "number" && typeof m.t === "string") this.takeInputs(m.c, m.t);
      } catch {
        // Ignore anything that isn't ours.
      }
    };
  }

  private async gathered(pc: RTCPeerConnection) {
    if (pc.iceGatheringState === "complete") return;
    await new Promise<void>((done) => {
      const t = setTimeout(done, 2500);
      pc.addEventListener("icegatheringstatechange", () => {
        if (pc.iceGatheringState === "complete") {
          clearTimeout(t);
          done();
        }
      });
    });
  }

  private async offer() {
    if (this.offerSent) return;
    this.offerSent = true;
    const pc = this.newPeer();
    if (!pc) return;
    this.wire(pc.createDataChannel("duel", { ordered: true }));
    try {
      await pc.setLocalDescription(await pc.createOffer());
      await this.gathered(pc);
      if (pc.localDescription) await this.post({ n: this.nonce, sdp: pc.localDescription.toJSON() });
    } catch {
      this.set({ transport: "relay" });
    }
  }

  private async answer(sig: Signal) {
    const pc = this.newPeer();
    if (!pc) return;
    pc.ondatachannel = (e) => this.wire(e.channel);
    try {
      await pc.setRemoteDescription(sig.sdp);
      await pc.setLocalDescription(await pc.createAnswer());
      await this.gathered(pc);
      if (pc.localDescription) await this.post({ n: sig.n, sdp: pc.localDescription.toJSON() });
    } catch {
      // Stay on the relay.
    }
  }

  // ------------------------------------------------ results

  async submit(log: string): Promise<{ view?: ChallengeView; error?: string }> {
    return this.call({ log });
  }

  async claim(): Promise<{ view?: ChallengeView; error?: string }> {
    return this.call({ claim: true });
  }

  private async call(body: object): Promise<{ view?: ChallengeView; error?: string }> {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await fetch(`/api/challenges/${this.id}/live`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        if (!res.ok) return { error: data.error ?? "Something went wrong" };
        return data;
      } catch {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
    }
    return { error: "Couldn't reach the server. Check your connection." };
  }
}

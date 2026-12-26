import { beforeEach, describe, expect, it } from "vitest";
import { createPgliteDb, type Db } from "@/db";
import { users, type User } from "@/db/schema";
import { acceptChallenge, createChallenge, openChallenges, quickMatch } from "@/lib/challenges";
import { chatRoom, cleanBody, deleteChatMessage, sendChatMessage, CHAT_PER_MINUTE } from "@/lib/lobby-chat";

let db: Db;
let counter = 0;

async function makeUser(overrides: Partial<User> = {}): Promise<User> {
  counter++;
  const [u] = await db
    .insert(users)
    .values({ phone: `+2547${String(counter).padStart(8, "0")}`, username: `chat${counter}`, ...overrides })
    .returning();
  return u;
}

const T0 = new Date("2026-12-26T10:00:00Z");
const secs = (n: number) => new Date(T0.getTime() + n * 1000);

beforeEach(async () => {
  db = await createPgliteDb();
});

describe("lobby chat", () => {
  it("shows messages per game, oldest first, and lets writers and admins remove them", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const admin = await makeUser({ isAdmin: true });
    await sendChatMessage(db, a, "darts", "anyone up for darts?", secs(0));
    const reply = await sendChatMessage(db, b, "darts", "me!", secs(5));
    await sendChatMessage(db, b, "blocks", "wrong room", secs(8));

    let room = await chatRoom(db, "darts", a, secs(10));
    expect(room.messages.map((m) => [m.user, m.body, m.mine])).toEqual([
      [a.username, "anyone up for darts?", true],
      [b.username, "me!", false],
    ]);

    await expect(deleteChatMessage(db, a, reply.id)).rejects.toThrow("your own");
    await deleteChatMessage(db, admin, reply.id);
    room = await chatRoom(db, "darts", null, secs(10));
    expect(room.messages).toHaveLength(1);
  });

  it("rejects empty, long, too-fast messages and players without a username", async () => {
    const a = await makeUser();
    await expect(sendChatMessage(db, a, "darts", "   ", secs(0))).rejects.toThrow("Type a message");
    await expect(sendChatMessage(db, a, "darts", "x".repeat(281), secs(0))).rejects.toThrow("under 280");
    await sendChatMessage(db, a, "darts", "one", secs(0));
    await expect(sendChatMessage(db, a, "darts", "two", new Date(T0.getTime() + 500))).rejects.toThrow("Slow down");
    for (let i = 1; i < CHAT_PER_MINUTE; i++) await sendChatMessage(db, a, "darts", `m${i}`, secs(i * 2));
    await expect(sendChatMessage(db, a, "darts", "flood", secs(30))).rejects.toThrow("too fast");
    const anon = await makeUser({ username: null });
    await expect(sendChatMessage(db, anon, "darts", "hi", secs(0))).rejects.toThrow("username");
    await expect(sendChatMessage(db, a, "nope", "hi", secs(0))).rejects.toThrow("Unknown game");
  });

  it("strips control characters and squeezes blank lines", () => {
    expect(cleanBody("  hi\u0000\u202e there\n\n\n\nbye  ")).toBe("hi there\n\nbye");
  });

  it("posts open matches as cards others can join, and keeps invites and username challenges out", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const open = await createChallenge(db, a, { game: "darts" });
    await createChallenge(db, a, { game: "darts", linkOnly: true });
    await createChallenge(db, a, { game: "darts", opponent: b.username! });

    let room = await chatRoom(db, "darts", b, new Date());
    expect(room.messages).toHaveLength(1);
    expect(room.messages[0].match).toMatchObject({ id: open.id, state: "open", canJoin: true, mine: false });
    expect((await chatRoom(db, "darts", a, new Date())).messages[0].match).toMatchObject({ canJoin: false, mine: true });

    await acceptChallenge(db, b, open.id);
    room = await chatRoom(db, "darts", b, new Date());
    expect(room.messages[0].match).toMatchObject({ state: "playing", canJoin: false });
  });
});

describe("invite links", () => {
  it("stay out of open challenges and matchmaking, but anyone with the link can accept", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const c = await createChallenge(db, a, { game: "connect4", linkOnly: true, opponent: "ignored" });
    expect(c.linkOnly).toBe(true);
    expect(c.invitedUserId).toBeNull();
    expect(await openChallenges(db, "connect4", b)).toHaveLength(0);

    // Its creator watching the page must not make it a quick-match partner.
    await db.update((await import("@/db/schema")).challenges).set({ lastMoveAt: new Date() });
    const { matched } = await quickMatch(db, b, { game: "connect4" });
    expect(matched).toBe(false);

    const accepted = await acceptChallenge(db, b, c.id);
    expect(accepted.status).toBe("active");
  });
});

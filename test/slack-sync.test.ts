import { describe, it, expect } from "vitest";
import { templateToRegex, ownMatches, type SlackMsg } from "../lib/slack-sync";

describe("templateToRegex", () => {
  it("matches text rendered from the template with any time value", () => {
    const re = templateToRegex("signing in at {time}");
    expect(re.test("signing in at 09:11 am")).toBe(true);
    expect(re.test("signing in at 5:00 pm")).toBe(true);
  });

  it("does not match unrelated text or the wrong verb", () => {
    const re = templateToRegex("signing in at {time}");
    expect(re.test("signing out at 09:11 am")).toBe(false);
    expect(re.test("lunch break")).toBe(false);
  });

  it("requires the full message to match, not a substring", () => {
    const re = templateToRegex("signing in at {time}");
    expect(re.test("hey I am signing in at 09:11 am maybe")).toBe(false);
  });

  it("is case-insensitive and tolerant of surrounding whitespace", () => {
    const re = templateToRegex("signing in at {time}");
    expect(re.test("  Signing In at 09:11 AM ")).toBe(true);
  });

  it("escapes regex special characters in the template", () => {
    const re = templateToRegex("in (office) at {time} :)");
    expect(re.test("in (office) at 9am :)")).toBe(true);
    expect(re.test("in office at 9am :)")).toBe(false);
  });
});

describe("ownMatches", () => {
  const re = templateToRegex("signing in at {time}");
  const base: SlackMsg[] = [
    { ts: "300.3", user: "U1", text: "signing in at 11:00 am" },
    { ts: "100.1", user: "U1", text: "signing in at 09:00 am" },
    { ts: "200.2", user: "U2", text: "signing in at 10:00 am" },
  ];

  it("returns only the user's own matching messages, sorted by ts ascending", () => {
    const out = ownMatches(base, { userId: "U1", knownTs: new Set(), re });
    expect(out.map((m) => m.ts)).toEqual(["100.1", "300.3"]);
  });

  it("skips messages whose ts is already known to the DB", () => {
    const out = ownMatches(base, { userId: "U1", knownTs: new Set(["100.1"]), re });
    expect(out.map((m) => m.ts)).toEqual(["300.3"]);
  });

  it("includes broadcast replies (subtype thread_broadcast) — a genuine user message", () => {
    // broadcast_signout on tags the sign-out reply thread_broadcast in both
    // history and replies; it must still count or the session never closes.
    const msgs: SlackMsg[] = [
      { ts: "1.1", user: "U1", text: "signing in at 09:00 am", subtype: "thread_broadcast" },
      { ts: "3.3", user: "U1", text: "signing in at 09:30 am" },
    ];
    const out = ownMatches(msgs, { userId: "U1", knownTs: new Set(), re });
    expect(out.map((m) => m.ts)).toEqual(["1.1", "3.3"]);
  });

  it("skips system subtypes (joins, bot posts, tombstones) and messages without text", () => {
    const msgs: SlackMsg[] = [
      { ts: "1.1", user: "U1", text: "signing in at 09:00 am", subtype: "channel_join" },
      { ts: "2.2", user: "U1" },
      { ts: "3.3", user: "U1", text: "signing in at 09:30 am" },
    ];
    const out = ownMatches(msgs, { userId: "U1", knownTs: new Set(), re });
    expect(out.map((m) => m.ts)).toEqual(["3.3"]);
  });

  it("returns empty when nothing matches", () => {
    const out = ownMatches(base, { userId: "U9", knownTs: new Set(), re });
    expect(out).toEqual([]);
  });
});

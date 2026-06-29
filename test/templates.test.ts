import { describe, it, expect } from "vitest";
import { renderTemplate } from "../lib/templates";

describe("renderTemplate", () => {
  it("substitutes {time}", () => {
    expect(renderTemplate("signing in at {time}", { time: "09:00 am" })).toBe("signing in at 09:00 am");
  });
  it("leaves unknown placeholders intact", () => {
    expect(renderTemplate("hi {name}", { time: "x" })).toBe("hi {name}");
  });
});

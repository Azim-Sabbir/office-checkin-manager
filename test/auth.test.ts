import { describe, it, expect } from "vitest";
import { timingSafeEqual } from "../lib/auth";

describe("timingSafeEqual", () => {
  it("true for equal strings", () => expect(timingSafeEqual("abc123", "abc123")).toBe(true));
  it("false for different strings", () => expect(timingSafeEqual("abc123", "abc124")).toBe(false));
  it("false for different lengths", () => expect(timingSafeEqual("abc", "abcd")).toBe(false));
  it("false when one is empty", () => expect(timingSafeEqual("", "abc")).toBe(false));
});

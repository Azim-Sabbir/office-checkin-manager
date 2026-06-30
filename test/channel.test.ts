import { describe, it, expect } from "vitest";
import { isTestMode, resolveChannel } from "../lib/channel";

const base = { SLACK_TEST_CHANNEL_ID: "C_TEST", SLACK_CHANNEL_ID: "C_PROD" } as any;

describe("test mode + channel resolution (fail-safe)", () => {
  it("defaults to test mode when TEST_MODE is unset", () => {
    expect(isTestMode({ ...base })).toBe(true);
    expect(resolveChannel({ ...base })).toBe("C_TEST");
  });

  it("stays in test mode for ANY value except exactly 'false'", () => {
    for (const v of ["true", "TRUE", "yes", "", "0", "False "]) {
      expect(resolveChannel({ ...base, TEST_MODE: v })).toBe("C_TEST");
    }
  });

  it("uses the production channel only when TEST_MODE is exactly 'false'", () => {
    expect(isTestMode({ ...base, TEST_MODE: "false" })).toBe(false);
    expect(resolveChannel({ ...base, TEST_MODE: "false" })).toBe("C_PROD");
  });

  it("throws if the test channel is missing while in test mode", () => {
    expect(() => resolveChannel({ TEST_MODE: "true" } as any)).toThrow();
  });

  it("throws if the production channel is missing while test mode is off", () => {
    expect(() => resolveChannel({ TEST_MODE: "false", SLACK_TEST_CHANNEL_ID: "C_TEST" } as any)).toThrow();
  });
});

import type { Env } from "./env";

// Fail-safe: test mode is ON unless TEST_MODE is *exactly* the string "false".
// A missing, empty, or typo'd value keeps us on the test channel — never the
// real one. Flipping to production requires deliberately setting "false".
export function isTestMode(env: Env): boolean {
  return env.TEST_MODE !== "false";
}

// Resolve which Slack channel a post goes to. In test mode it is ALWAYS the
// test channel, regardless of any production channel value present.
export function resolveChannel(env: Env): string {
  if (isTestMode(env)) {
    if (!env.SLACK_TEST_CHANNEL_ID) {
      throw new Error("test mode is on but SLACK_TEST_CHANNEL_ID is unset");
    }
    return env.SLACK_TEST_CHANNEL_ID;
  }
  if (!env.SLACK_CHANNEL_ID) {
    throw new Error("test mode is off but SLACK_CHANNEL_ID (production) is unset");
  }
  return env.SLACK_CHANNEL_ID;
}

export interface Env {
  DB: D1Database;
  SETTINGS: KVNamespace;
  SLACK_USER_TOKEN: string;
  // Test mode is ON by default and only turns OFF when TEST_MODE is exactly "false".
  TEST_MODE?: string;
  // The channel used while in test mode (always used when test mode is on).
  SLACK_TEST_CHANNEL_ID: string;
  // Production channel — intentionally UNSET during testing. Only used when test mode is off.
  SLACK_CHANNEL_ID?: string;
  ACCESS_KEY: string;
}

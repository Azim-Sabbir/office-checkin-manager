import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";

export default defineWorkersConfig({
  test: {
    include: ["test/int/**/*.int.test.ts"],
    poolOptions: {
      workers: {
        miniflare: {
          compatibilityDate: "2025-01-01",
          compatibilityFlags: ["nodejs_compat"],
          d1Databases: ["DB"],
          kvNamespaces: ["SETTINGS"],
          bindings: {
            SLACK_USER_TOKEN: "xoxp-test-token",
            // TEST_MODE is left unset so tests exercise the fail-safe default (ON).
            SLACK_TEST_CHANNEL_ID: "C_TEST_CH",
            SLACK_CHANNEL_ID: "C_PROD_CH",
            ACCESS_KEY: "test-access-key",
          },
        },
      },
    },
  },
});

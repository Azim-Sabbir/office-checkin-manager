export interface Env {
  DB: D1Database;
  SETTINGS: KVNamespace;
  SLACK_USER_TOKEN: string;
  SLACK_CHANNEL_ID: string;
  ACCESS_KEY: string;
}

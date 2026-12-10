import { createRequire } from "node:module";
const require = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Client } = require("pg");
const client = new Client({ connectionString: process.env.DATABASE_URL });
try {
  await client.connect();
  await client.query(`CREATE TABLE IF NOT EXISTS qtone_content_observations (
    session_id uuid PRIMARY KEY,
    content_id uuid NOT NULL REFERENCES qtone_content(id) ON DELETE CASCADE,
    creator_id uuid NOT NULL REFERENCES qtone_creators(id) ON DELETE CASCADE,
    viewer_user_id text NOT NULL,
    platform text NOT NULL,
    source_url text,
    observed_seconds integer NOT NULL DEFAULT 0,
    completed boolean NOT NULL DEFAULT false,
    started_at timestamptz NOT NULL DEFAULT now(),
    last_event_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS qtone_observations_creator_started_idx
    ON qtone_content_observations(creator_id, started_at);`);
  console.log("Discovery observation table is ready; existing tables were not altered.");
} finally { await client.end(); }

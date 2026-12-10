import { createRequire } from "node:module";
const require = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Client } = require("pg");
const client = new Client({ connectionString: process.env.DATABASE_URL });
try {
  await client.connect();
  await client.query(`CREATE TABLE IF NOT EXISTS central_social_browser (
    id text PRIMARY KEY,
    revision uuid NOT NULL DEFAULT gen_random_uuid(),
    pending_erase_revision uuid,
    updated_at timestamptz NOT NULL DEFAULT now()
  ); ALTER TABLE central_social_browser ADD COLUMN IF NOT EXISTS pending_erase_revision uuid`);
  console.log("Central browser metadata is ready; existing tables were not altered.");
} finally { await client.end(); }

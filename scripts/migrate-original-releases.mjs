import { createRequire } from "node:module";
const require = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Client } = require("pg");
const client = new Client({ connectionString: process.env.DATABASE_URL });
try {
  await client.connect();
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(hashtext('qtone-original-release-schema'))");
  await client.query(`CREATE TABLE IF NOT EXISTS qtone_original_releases (
    content_id uuid PRIMARY KEY REFERENCES qtone_content(id) ON DELETE CASCADE,
    metadata jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`);
  await client.query("COMMIT");
  console.log("Original-release metadata is ready. Existing content and financial tables were not changed.");
} finally { await client.end(); }

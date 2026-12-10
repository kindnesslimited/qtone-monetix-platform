import { createRequire } from "node:module";
const require = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Client } = require("pg");
const client = new Client({ connectionString: process.env.DATABASE_URL });
try {
  await client.connect();
  await client.query(`ALTER TABLE qtone_utility_orders
    ADD COLUMN IF NOT EXISTS provider_fee_amount integer,
    ADD COLUMN IF NOT EXISTS provider_net_amount integer,
    ADD COLUMN IF NOT EXISTS payment_started_at timestamptz,
    ADD COLUMN IF NOT EXISTS payment_confirmed_at timestamptz,
    ADD COLUMN IF NOT EXISTS delivery_completed_at timestamptz`);
  console.log("Utility reporting columns are ready; existing orders and unrelated tables were not altered.");
} finally { await client.end(); }

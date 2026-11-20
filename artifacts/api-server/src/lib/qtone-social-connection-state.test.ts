import assert from "node:assert/strict";
import test from "node:test";
import { summarizeQtoneSocialConnections } from "./qtone-social-connection-state";

test("public social connection state defaults every provider to not connected", () => {
  const states = summarizeQtoneSocialConnections([]);
  assert.deepEqual(states, {
    youtube: "not_connected",
    instagram: "not_connected",
    tiktok: "not_connected",
    facebook: "not_connected",
    x: "not_connected",
    snapchat: "not_connected",
  });
});

test("an active account wins when a creator has multiple provider connections", () => {
  const states = summarizeQtoneSocialConnections([
    { provider: "instagram", status: "reconnect_required" },
    { provider: "instagram", status: "active", lastImportedAt: new Date() },
    { provider: "facebook", status: "select_page" },
    { provider: "x", status: "unexpected_status" },
    { provider: "untrusted-provider", status: "active" },
  ]);

  assert.equal(states.instagram, "active");
  assert.equal(states.facebook, "select_page");
  assert.equal(states.x, "reconnect_required");
  assert.equal(states.youtube, "not_connected");
  assert.equal("untrusted-provider" in states, false);
});

test("a connected account is distinct from one that has completed its first import", () => {
  const states = summarizeQtoneSocialConnections([
    { provider: "youtube", status: "active", lastImportedAt: null },
    { provider: "youtube", status: "active", lastImportedAt: new Date() },
    { provider: "x", status: "active", lastImportedAt: null },
  ]);

  assert.equal(states.youtube, "active");
  assert.equal(states.x, "connected_not_synced");
});

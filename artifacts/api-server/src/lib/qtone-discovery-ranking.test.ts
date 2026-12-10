import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_DISCOVERY_RULES as rules, discoveryScore, validDiscoveryLink } from "./qtone-discovery-ranking";

test("ranking uses documented weights and never invents activity", () => {
  assert.equal(discoveryScore({ qualifiedVisits: 0, likes: 0, comments: 0, followers: 0 }, rules), 0);
  assert.equal(discoveryScore({ qualifiedVisits: 10, likes: 2, comments: 3, followers: 4 }, rules), 27);
  assert.equal(discoveryScore({ qualifiedVisits: 10, likes: 2, comments: 3, followers: 4 },
    { ...rules, viewWeight: 0, likeWeight: 0, commentWeight: 0, followerWeight: 5 }), 20);
});

test("health validation never fetches arbitrary URLs and rejects unsafe saved destinations", () => {
  assert.equal(validDiscoveryLink("https://www.instagram.com/bbkigalifm/"), true);
  for (const url of ["http://example.com", "https://a:b@example.com", "https://localhost", "https://10.0.0.1/", "https://[::1]/", "https://host.internal/", "https://example.com:444"]) assert.equal(validDiscoveryLink(url), false, url);
});

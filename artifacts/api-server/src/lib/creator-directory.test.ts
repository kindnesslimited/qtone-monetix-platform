import assert from "node:assert/strict";
import test from "node:test";
import { approvedDirectoryLinks, reconcileDirectoryLinks, reviewDirectoryLink, safeDirectoryUrl } from "./creator-directory";
import { BB_KIGALI_OFFICIAL_LINKS, mergeOfficialLinks } from "./monetix-broadcaster-profiles";
import { ListQtoneAdminCreatorsResponse, UpdateQtoneCreatorStatusBody } from "@workspace/api-zod";

test("directory destinations require HTTPS and the selected provider", () => {
  assert.equal(safeDirectoryUrl("instagram", "https://www.instagram.com/creator/"), true);
  assert.equal(safeDirectoryUrl("spotify", "https://open.spotify.com/artist/example"), true);
  for (const url of ["javascript:alert(1)", "http://instagram.com/a", "https://instagram.com.evil.example/a",
    "https://user:password@instagram.com/a", "https://instagram.com:8443/a"]) {
    assert.equal(safeDirectoryUrl("instagram", url), false);
  }
  assert.equal(safeDirectoryUrl("website", "https://127.0.0.1/a"), false);
  assert.equal(safeDirectoryUrl("website", "https://host.internal/a"), false);
  assert.equal(safeDirectoryUrl("website", "https://example.org/a"), true);
});

test("valid creator-submitted links are public immediately, while rejected and revoked links are hidden", () => {
  assert.deepEqual(approvedDirectoryLinks([{ platform: "instagram", url: "https://instagram.com/a" }]), [
    { platform: "instagram", url: "https://instagram.com/a" },
  ]);
  assert.deepEqual(approvedDirectoryLinks([{
    platform: "instagram", url: "https://instagram.com/a",
    directoryReview: { status: "rejected", approvedUrl: "https://instagram.com/a" },
  }]), []);
  assert.deepEqual(approvedDirectoryLinks([{
    platform: "instagram", url: "https://instagram.com/a",
    directoryReview: { status: "revoked", approvedUrl: "https://instagram.com/a" },
  }]), []);
  assert.deepEqual(approvedDirectoryLinks([{
    platform: "instagram", url: "https://instagram.com/a",
    directoryReview: { status: "pending" },
  }]), [{ platform: "instagram", url: "https://instagram.com/a" }]);
});

test("approved websites and music destinations are eligible for the public creator row", () => {
  const website = {
    platform: "website", url: "https://example.org/creator",
    directoryReview: { status: "approved", approvedUrl: "https://example.org/creator" },
  } as const;
  const music = {
    platform: "spotify", url: "https://open.spotify.com/artist/example",
    directoryReview: { status: "approved", approvedUrl: "https://open.spotify.com/artist/example" },
  } as const;
  assert.deepEqual(approvedDirectoryLinks([website, music]), [
    { platform: "website", url: "https://example.org/creator" },
    { platform: "spotify", url: "https://open.spotify.com/artist/example" },
  ]);
});

test("a valid edited destination becomes public immediately without inheriting old review metadata", () => {
  const previous = [{
    platform: "instagram" as const, url: "https://instagram.com/original",
    directoryReview: { status: "approved" as const, approvedUrl: "https://instagram.com/original", evidence: "Verified" },
  }];
  assert.deepEqual(reconcileDirectoryLinks(previous, previous)[0].directoryReview, previous[0].directoryReview);
  const changed = reconcileDirectoryLinks(previous, [{ platform: "instagram", url: "https://instagram.com/changed" }]);
  assert.equal(changed[0].directoryReview?.status, "pending");
  assert.deepEqual(approvedDirectoryLinks(changed), [{ platform: "instagram", url: "https://instagram.com/changed" }]);
  assert.deepEqual(reconcileDirectoryLinks(previous, []), []);
});

test("Monetix adds B&B public channels without replacing creator-managed links", () => {
  const saved = [{
    platform: "youtube" as const,
    url: "https://www.youtube.com/@bbkigalifm-custom",
  }];
  const merged = mergeOfficialLinks(saved, BB_KIGALI_OFFICIAL_LINKS);
  assert.equal(merged[0].url, saved[0].url);
  for (const official of BB_KIGALI_OFFICIAL_LINKS) {
    assert.ok(merged.some(link => link.platform === official.platform && link.url === official.url));
  }
  assert.equal(merged.length, BB_KIGALI_OFFICIAL_LINKS.length + 1);
});

test("a malformed replacement never prevents revoking the existing approved URL", () => {
  const [changed] = reconcileDirectoryLinks([{
    platform: "instagram", url: "https://instagram.com/original",
    directoryReview: { status: "approved", approvedUrl: "https://instagram.com/original" },
  }], [{ platform: "instagram", url: "https://facebook.com/wrong-provider" }]);
  assert.equal(approvedDirectoryLinks([changed]).length, 1);
  assert.throws(() => reviewDirectoryLink(changed, "approve", "Review"));
  const revoked = reviewDirectoryLink(changed, "revoke", "Owner changed destination");
  assert.equal(revoked.directoryReview?.status, "revoked");
  assert.deepEqual(approvedDirectoryLinks([revoked]), []);
});

test("administrator listing and editing accept the same twenty-link limit", () => {
  const profile = {
    handle: "directory-test", displayName: "Directory Test", bio: "", countryCode: "RW",
    primaryCategory: "Music", avatarUrl: null,
    socialLinks: Array.from({ length: 20 }, (_, i) => ({ platform: "website", url: `https://example.org/${i}` })),
  };
  const creator = {
    ...profile, id: "11111111-1111-4111-8111-111111111111", status: "active",
    isVerified: false, profileViews: 0, createdAt: new Date().toISOString(),
  };
  assert.equal(ListQtoneAdminCreatorsResponse.safeParse([creator]).success, true);
  assert.equal(UpdateQtoneCreatorStatusBody.safeParse({ status: "active", note: "Review", profile }).success, true);
  assert.equal(UpdateQtoneCreatorStatusBody.safeParse({
    status: "active", note: "Review", profile: { ...profile, socialLinks: [...profile.socialLinks, profile.socialLinks[0]] },
  }).success, false);
});

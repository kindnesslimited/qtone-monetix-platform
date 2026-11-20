import assert from "node:assert/strict";
import test from "node:test";
import { GetQtoneAdminAccountsQueryParams, UpdateQtoneCreatorStatusBody, ShareQtoneExternalPostBody } from "@workspace/api-zod";

const profile = {
  handle: "efm-tanzania",
  displayName: "Example broadcaster",
  bio: "",
  countryCode: "TZ",
  primaryCategory: "Radio & TV",
  avatarUrl: null,
  socialLinks: [{ platform: "youtube", url: "https://www.youtube.com/@example" }],
};

test("admin profile edits preserve existing hyphenated broadcaster handles", () => {
  const result = UpdateQtoneCreatorStatusBody.safeParse({
    status: "active", note: "Correct official channels", profile,
  });
  assert.equal(result.success, true);
  if (result.success) assert.equal(result.data.profile?.handle, "efm-tanzania");
});

test("creator profiles can list Snapchat alongside their existing public social links", () => {
  const result = UpdateQtoneCreatorStatusBody.safeParse({
    status: "active", note: "Add official Snapchat profile", profile: {
      ...profile,
      socialLinks: [...profile.socialLinks, { platform: "snapchat", url: "https://www.snapchat.com/add/example" }],
    },
  });
  assert.equal(result.success, true);
});

test("admin member and creator account lists use separate validated filters", () => {
  assert.equal(GetQtoneAdminAccountsQueryParams.parse({}).accountType, "members");
  assert.equal(GetQtoneAdminAccountsQueryParams.parse({ accountType: "creators" }).accountType, "creators");
  assert.equal(GetQtoneAdminAccountsQueryParams.safeParse({ accountType: "all" }).success, false);
});

test("admin profile edits reject handles containing URLs or spaces", () => {
  for (const handle of ["https://example.com", "example broadcaster"]) {
    assert.equal(UpdateQtoneCreatorStatusBody.safeParse({
      status: "active", note: "Correct profile", profile: { ...profile, handle },
    }).success, false);
  }
});

test("email authorization and YouTube refresh remain explicit validated actions", () => {
  assert.equal(UpdateQtoneCreatorStatusBody.safeParse({
    status: "active", note: "Authorize email", accessEmail: "owner@example.test",
  }).success, true);
  assert.equal(UpdateQtoneCreatorStatusBody.safeParse({
    status: "active", note: "Authorize email", accessEmail: "not-an-email",
  }).success, false);
  assert.equal(UpdateQtoneCreatorStatusBody.safeParse({
    status: "active", note: "Import public videos", refreshYoutube: true,
  }).success, true);
  assert.equal(ShareQtoneExternalPostBody.safeParse({
    url: "https://www.youtube.com/watch?v=abcdefghijk", title: "Public video", contentType: "video",
  }).success, true);
});

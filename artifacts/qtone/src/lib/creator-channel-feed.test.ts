import assert from "node:assert/strict";
import test from "node:test";
import { prioritizeCreatorChannelPosts } from "./creator-channel-feed";

test("platform pages put native QTONE posts before matching imported posts", () => {
  const posts = [
    { id: "instagram-import", sourcePlatform: "instagram" },
    { id: "native-new", sourcePlatform: null },
    { id: "facebook-import", sourcePlatform: "facebook" },
    { id: "native-old", sourcePlatform: null },
  ];

  assert.deepEqual(
    prioritizeCreatorChannelPosts(posts, "instagram").map(post => post.id),
    ["native-new", "native-old", "instagram-import"],
  );
});

test("the main creator view preserves its complete chronological list", () => {
  const posts = [
    { id: "import", sourcePlatform: "youtube" },
    { id: "native", sourcePlatform: null },
  ];

  assert.deepEqual(prioritizeCreatorChannelPosts(posts, "all"), posts);
});

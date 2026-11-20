import test from "node:test";
import assert from "node:assert/strict";
import { navigationPolicy, addressDestination, historyAddress, appendHistory, providerForUrl } from "./policy.mjs";

test("opens actual creator pages and searches the selected social platform", () => {
  for (const host of ["instagram.com", "www.facebook.com", "m.tiktok.com", "youtube.com", "youtu.be", "x.com", "snapchat.com"]) {
    assert.equal(navigationPolicy(`https://${host}/creator/`), "allowed");
  }
  assert.equal(addressDestination("instagram.com/alynsano/"), "https://instagram.com/alynsano/");
  assert.equal(addressDestination("@another_creator", "instagram"), "https://www.instagram.com/another_creator/");
  assert.equal(addressDestination("Alyn Sano", "instagram"), "https://www.instagram.com/explore/search/keyword/?q=Alyn%20Sano");
  assert.equal(addressDestination("Alyn Sano", "facebook"), "https://www.facebook.com/search/top/?q=Alyn%20Sano");
  assert.equal(addressDestination("Alyn Sano", "snapchat"), null);
  assert.equal(addressDestination("another creator"), "https://www.youtube.com/results?search_query=another%20creator");
});

test("direct navigation identifies supported provider hosts only", () => {
  assert.equal(providerForUrl("https://www.instagram.com/alynsano/"), "instagram");
  assert.equal(providerForUrl("https://x.com/another_creator"), "x");
  assert.equal(providerForUrl("https://lookalike.instagram.com.evil.example/"), null);
});

test("rejects unsafe schemes, credentials, deceptive domains and ports", () => {
  for (const url of ["http://instagram.com/a", "javascript:alert(1)", "file:///etc/passwd", "intent://instagram.com", "https://instagram.com.evil.test", "https://user:secret@instagram.com", "https://x.com:444/a", "https://127.0.0.1", "https://notinstagram.com"]) {
    assert.equal(navigationPolicy(url), "blocked", url);
    assert.equal(addressDestination(url), null, url);
  }
  assert.equal(addressDestination(""), null);
});

test("Google authentication requires an explicit official-browser choice", () => {
  assert.equal(navigationPolicy("https://accounts.google.com/o/oauth2/auth"), "system-auth");
  assert.equal(navigationPolicy("https://accounts.google.com.evil.test"), "blocked");
});

test("history omits authentication paths and secrets", () => {
  assert.equal(historyAddress("https://instagram.com/accounts/login/?code=private"), null);
  assert.equal(historyAddress("https://x.com/oauth/callback?code=private"), null);
  assert.equal(historyAddress("https://instagram.com/creator/?token=private#private"), "https://instagram.com/creator/");
  assert.equal(historyAddress("https://www.youtube.com/watch?v=AbCdEf12345&token=private"), "https://www.youtube.com/watch?v=AbCdEf12345");
  const entries = Array.from({ length: 70 }, (_, i) => `https://instagram.com/creator${i}/`)
    .reduce((history, url) => appendHistory(history, url), []);
  assert.equal(entries.length, 50);
  assert.deepEqual(appendHistory(entries, entries[0]), entries);
});

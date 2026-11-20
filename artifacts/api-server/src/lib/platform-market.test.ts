import assert from "node:assert/strict";
import { test } from "node:test";
import type { Request } from "express";
import { resolvePlatformMarket } from "./platform-market";

function request(host: string, referer?: string) {
  return { headers: { host, referer }, hostname: host } as unknown as Request;
}

test("development hosting frame selects Monetix for same-origin API and media requests", () => {
  const previous = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "development";
    assert.equal(resolvePlatformMarket(request("preview.replit.dev", "https://preview.replit.dev/qtone/?platform=monetix")), "monetix");
    assert.equal(resolvePlatformMarket(request("preview.replit.dev", "https://evil.example/qtone/?platform=monetix")), "qtone");
    assert.equal(resolvePlatformMarket(request("preview.replit.dev", "https://preview.replit.dev/qtone/")), "qtone");
    assert.equal(resolvePlatformMarket(request("preview.replit.dev")), "qtone");
    assert.equal(resolvePlatformMarket(request("localhost", "http://localhost/qtone/?platform=monetix")), "monetix");
  } finally { process.env.NODE_ENV = previous; }
});

test("production market authority remains the real hostname, never the frame query", () => {
  const previous = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    assert.equal(resolvePlatformMarket(request("qtone.info", "https://qtone.info/qtone/?platform=monetix")), "qtone");
    assert.equal(resolvePlatformMarket(request("preview.replit.dev", "https://preview.replit.dev/qtone/?platform=monetix")), "qtone");
    assert.equal(resolvePlatformMarket(request("monetix.it", "https://qtone.info")), "monetix");
  } finally { process.env.NODE_ENV = previous; }
});

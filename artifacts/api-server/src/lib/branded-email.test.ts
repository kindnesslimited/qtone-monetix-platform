import assert from "node:assert/strict";
import test from "node:test";
import { buildBrandedEmail, buildSignInCodeBody } from "./branded-email";

for (const [market, brand] of [["qtone", "QTONE"], ["monetix", "MONETIX"]] as const) {
  test(`${brand} emails explicitly set the correct sender display name`, () => {
    const message = Buffer.from(buildBrandedEmail(market, "sender@example.com", "member@example.com", "Your sign-in code", "Example body"), "base64url").toString("utf8");
    assert.match(message, new RegExp(`^From: ${brand} <sender@example.com>\\r\\n`));
    assert.ok(!message.includes("Radio Hosting Portal"));
    assert.match(message, /To: member@example.com/);
    assert.equal(Buffer.from(message.split("\r\n\r\n")[1].replace(/\r\n/g, ""), "base64").toString("utf8"), "Example body");
  });
}
test("email addresses cannot inject sender headers", () => {
  assert.throws(() => buildBrandedEmail("qtone", "sender@example.com\r\nBcc: bad@example.com", "member@example.com", "Hello", "Text"));
  assert.throws(() => buildBrandedEmail("monetix", "sender@example.com", "member@example.com\r\nBcc: bad@example.com", "Hello", "Text"));
});
for (const brand of ["QTONE", "MONETIX"] as const) {
  test(`${brand} OTP email makes the six-digit code easy to recognize and copy`, () => {
    const body = buildSignInCodeBody(brand, "007809");
    assert.match(body, new RegExp(`^${brand} sign-in code\\n\\n007809\\n\\nCopy and paste this code into the ${brand} sign-in page\\.`));
    assert.match(body, /expires 10 minutes after you request it/);
    assert.match(body, /staff will never ask you to share this code/);
  });
}
test("OTP email refuses non-six-digit codes", () => {
  assert.throws(() => buildSignInCodeBody("QTONE", "123456\r\nBcc: bad@example.com"));
});

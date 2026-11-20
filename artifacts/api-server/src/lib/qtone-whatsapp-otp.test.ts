import assert from "node:assert/strict";
import test from "node:test";
import { checkWhatsappOtpTemplate, submitWhatsappOtp, whatsappOtpHealth } from "./qtone-whatsapp-otp";

test("QTONE template checks and OTP submission use the same approved Monetix sender", async (t) => {
  const values = {
    MONETIX_WHATSAPP_WABA_ID: "12345",
    MONETIX_WHATSAPP_PHONE_NUMBER_ID: "67890",
    MONETIX_WHATSAPP_ACCESS_TOKEN: "synthetic-test-token",
    MONETIX_WHATSAPP_OTP_TEMPLATE_NAME: "monetix_login_code",
    MONETIX_WHATSAPP_OTP_TEMPLATE_LANGUAGE: "en_US",
  };
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  let posts = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    assert.ok(url.startsWith("https://graph.facebook.com/v26.0/"));
    if (init?.method === "POST") {
      assert.ok(url.endsWith("/67890/messages"));
      const body = JSON.parse(String(init.body));
      assert.equal(body.template.name, "monetix_login_code");
      posts++;
      return Response.json({ messages: [{ id: "wamid.synthetic-test" }] });
    }
    if (url.includes("/phone_numbers")) return Response.json({ data: [{
      id: "67890", display_phone_number: "+1 202 555 0123",
      status: "CONNECTED", code_verification_status: "VERIFIED", name_status: "APPROVED",
    }] });
    return Response.json({ data: [{
      name: "monetix_login_code", language: "en_US", category: "AUTHENTICATION", status: "APPROVED",
    }] });
  });
  assert.equal((await checkWhatsappOtpTemplate()).status, "APPROVED");
  assert.equal((await whatsappOtpHealth()).available, true);
  assert.equal(await submitWhatsappOtp("+12025550124", "123456"), true);
  assert.equal(posts, 1);
});

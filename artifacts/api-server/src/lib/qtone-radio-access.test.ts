import test from "node:test";
import assert from "node:assert/strict";
import { qtoneRadioDeadline } from "./qtone-radio-access";
const now = 1_800_000_000_000;
const base = {
  market: "qtone" as const, now, existingDeadline: null,
  userId: async () => "verified-user", isAdmin: async () => true,
};
test("verified QTONE admin plays without a purchase/preview cookie", async () => {
  assert.equal((await qtoneRadioDeadline(base))?.getTime(), now + 21_600_000);
});
test("admin does not accidentally inherit the three-minute guest cutoff", async () => {
  assert.equal((await qtoneRadioDeadline({...base, existingDeadline:new Date(now + 180_000)}))?.getTime(), now + 21_600_000);
});
test("an unauthenticated visitor never receives the admin exemption", async () => {
  assert.equal(await qtoneRadioDeadline({...base,userId:async()=>undefined}), null);
});
test("ordinary unpaid user remains denied", async () => {
  assert.equal(await qtoneRadioDeadline({...base,isAdmin:async()=>false}), null);
});
test("Monetix does not inherit QTONE's admin exemption", async () => {
  assert.equal(await qtoneRadioDeadline({...base,market:"monetix"}), null);
});
test("a guest keeps the original preview deadline, not a fresh allowance", async () => {
  const deadline=new Date(now+42_000);
  assert.equal(await qtoneRadioDeadline({...base,userId:async()=>undefined,existingDeadline:deadline}), deadline);
});
test("a normal member keeps the existing paid deadline", async () => {
  const deadline=new Date(now+86400_000);
  assert.equal(await qtoneRadioDeadline({...base,isAdmin:async()=>false,existingDeadline:deadline}), deadline);
});
test("role verification failure cannot silently grant free access", async () => {
  await assert.rejects(qtoneRadioDeadline({...base,isAdmin:async()=>{throw Error("unavailable");}}));
});

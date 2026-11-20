import assert from "node:assert/strict";
import test from "node:test";
import { whatsappCampaignBlockReason } from "./whatsapp-campaign-limits";

test("Meta authorization and unregistered-sender failures stop bulk dispatch", () => {
  for (const code of [10, 190, 200, 131030, 131031, 131042, 133010]) {
    assert.match(whatsappCampaignBlockReason(code, 400)!, /authorization/);
  }
});
test("rate limits and restricted templates pause rather than bypass provider controls", () => {
  assert.match(whatsappCampaignBlockReason(undefined, 429)!, /limit/);
  assert.match(whatsappCampaignBlockReason(130429, 400)!, /limit/);
  assert.match(whatsappCampaignBlockReason(132015, 400)!, /template/);
});
test("ordinary recipient failures are not classified as account-wide blocks", () => {
  assert.equal(whatsappCampaignBlockReason(131026, 400), undefined);
});

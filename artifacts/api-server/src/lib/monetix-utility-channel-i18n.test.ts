import assert from "node:assert/strict";
import test from "node:test";
import {
  applyChannelMessageOverrides,
  currentChannelMessageCopy,
  tr,
  validateChannelMessageCopy,
} from "./monetix-utility-channel-i18n";

test("chat copy edits are complete, localized, and preserve interpolation placeholders", () => {
  const original = currentChannelMessageCopy();
  const draft = original.map(row => ({ ...row }));
  const welcome = draft.find(row => row.key === "welcome")!;
  welcome.rw = "Murakaza neza.";
  const update = validateChannelMessageCopy(draft);
  assert.ok(update);
  applyChannelMessageOverrides(update);
  assert.equal(tr("rw", "welcome"), "Murakaza neza.");
  assert.match(tr("en", "savingsPaid", { amount: "20", id: "MOMO-REF" }), /Savings in Ejoheza: 20 RWF\. Ref MOMO-REF\./);
  assert.match(tr("en", "cashbackProviderConfirmed", { amount: "2", id: "PROVIDER-REF" }),
    /provider confirms the 2 RWF cashback transfer; wallet receipt is not independently verified/);
  assert.match(tr("en", "receiptNotice"), /separate provider check confirms every transfer/);

  const missingPlaceholder = draft.map(row => ({ ...row }));
  missingPlaceholder.find(row => row.key === "savingsPaid")!.en = "Savings sent.";
  assert.equal(validateChannelMessageCopy(missingPlaceholder), null);

  const incomplete = draft.slice(1);
  assert.equal(validateChannelMessageCopy(incomplete), null);
  const blank = draft.map(row => ({ ...row }));
  blank.find(row => row.key === "welcome")!.fr = "  ";
  assert.equal(validateChannelMessageCopy(blank), null);

  applyChannelMessageOverrides({});
  assert.equal(tr("rw", "welcome"), original.find(row => row.key === "welcome")!.rw);
});

test("customer savings copy uses the safe label and never inserts the savings receiver", () => {
  const chosen = tr("en", "savingsChosen", { amount: "20" });
  const confirmed = tr("rw", "savingsPaid", { amount: "20", id: "TXN-REF" });
  assert.match(chosen, /Savings in Ejoheza/);
  assert.match(confirmed, /Savings in Ejoheza/);
  assert.doesNotMatch(`${chosen}\n${confirmed}`, /250794230137|250798875278/);
});

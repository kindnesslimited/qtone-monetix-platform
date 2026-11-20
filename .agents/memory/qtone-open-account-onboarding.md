---
name: QTONE open account onboarding
description: QTONE account, profile, and publishing approval rules.
---

QTONE members may register and log in using either a verified phone number or verified email. A verified email member must not be forced to verify a phone before using the account, purchasing access, or activating Creator Mode. Payment/receipt possession alone must not grant ownership of a phone account.

**Why:** The user's later platform-improvement brief explicitly replaced mandatory-phone onboarding with "register using only a phone number or email" and one account with Member and Creator modes.

**How to apply:** Default new accounts to members; creator activation reuses that identity and history. Keep optional identity-linking screens reachable, require OTP before adding/replacing identities, and never automatically merge conflicting phone/email accounts.

Admin account deletion removes public access and blocks sign-in while retaining transaction history, unpaid financial entitlements, and audit records. Keep the removed identity reserved instead of allowing a new signup to take over historical funds.

**Why:** The user requested admin deletion of both creators and members; retaining financial records avoids erasing purchases or creator earnings.

**How to apply:** Require deliberate admin confirmation and a reason, prohibit deleting protected administrators, revoke sessions and hide content, and reject later attempts to reactivate the deleted account through ordinary moderation or OTP sign-in.

The signed-in purchasing member supplies the number to receive airtime or a bundle. It need not be the buyer's account phone or the paying wallet. Do not require or auto-create a recipient membership. The order and access belong to the purchasing member.

**Why:** The user clarified: “the member in purchasing he provide number to receive.” Do not silently create or take over a recipient's account on the strength of a payment.

**How to apply:** Preserve existing identities; verify phone control before linking, never merge conflicting accounts automatically, and activate the existing 30-day utility entitlement only after confirmed payment and delivery.

Once verified, users may create or update their own public creator profile, upload or change a profile image, and publish content without routine administrator approval. Admin moderation is for safety enforcement: warnings, suspension, or permanent blocking when content or conduct violates QTONE rules.

**Why:** The user explicitly asked for an open public platform where account verification is the only routine onboarding gate, while admins retain authority to act on violent, illegal, or otherwise prohibited content.

**How to apply:** Keep branded phone and alternate email-code flows. Do not reintroduce approval queues for profile creation, edits, photos, or ordinary publishing. Preserve server-side ownership checks and allow moderation restrictions to override account self-service.

Administrator creator access should use a separate, server-authorized management view: admins can inspect and edit public profile fields, manage verification and safety status, and review audit history. Do not impersonate creators or expose their sign-in credentials, OTPs, or private login sessions; record admin profile changes with a reason.

**Why:** the user asked administrators to manage every creator account. A dedicated audited admin surface provides that control without sharing account credentials or bypassing account ownership.

**How to apply:** keep admin endpoints behind the QTONE admin role check, return only the account information needed for management, and audit edits and moderation separately from creator self-service.

On a verified QTONE sign-in, accounts without a username go through a one-time username setup. Once saved, display the username in Account settings, skip setup on future sign-ins, and let the account owner edit it there at any time. Accept mixed-case input but store the canonical username in lowercase.

**Why:** the user requested a username during account opening that remains saved and visible, with self-service editing and no repeat prompt after it is set.

**How to apply:** after authentication, check the signed-in member profile; route only accounts with no saved username to setup, and keep all username writes scoped to the authenticated account.

Member profile photos in Account settings are private to the signed-in account owner; members can add, replace, or remove their own photo.

**Why:** the user asked for a private member profile area with self-service photo management.

**How to apply:** store photo bytes in private object storage, save only the owned media path, and enforce owner-only reads; do not reuse member photos as public creator avatars automatically.

Account settings must reuse a creator's saved handle, display name, and bio when the corresponding member-profile fields are empty. A creator who already supplied these details must not be sent through blank setup again. Members and creators can change a linked phone from Account settings; verify the new number with OTP before replacing the old identity, without changing the account ID, access entitlements, or creator data.

**Why:** the user explicitly said existing creators were being asked to provide registered details again and asked for number changes without being blocked from account access.

**How to apply:** scope creator-profile fallback to the current product market, keep Account settings available even when content access is inactive, and replace only the phone identity after successful verification. Do not merge accounts based only on a matching phone number.

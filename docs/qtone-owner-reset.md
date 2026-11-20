# QTONE owner-run operational reset

This is an **operational database reset, not a complete erasure of every historical record**. It has not been run on production by the agent.

## Scope

The reviewed batch contains eight Rwanda creator profiles, 10,089 content rows and twelve QTONE-only account identities. The previously unclassified account was explicitly identified by the owner as QTONE.

The owner-run SQL removes the reviewed QTONE identities and their local sign-in links/sessions, creator profiles, imported/content database rows, interactions, Rwanda membership/utility orders, associated payment records, Rwanda reward sales/periods, creator verification payments and associated company settlement/ledger rows.

It preserves:

- The confirmed administrator identity, verified email login records and sessions.
- Monetix-only and shared Monetix identities, its creator content, financial records and all radio/listener data.
- Payment/API configuration, SMS configuration, commission rules and other system settings.
- The protected company financial audit. It currently contains six entries, including transfer history. No trigger or constraint is disabled.
- Unrelated/global administrative records, shared support records and settings-notification history.
- Files in object storage, third-party identities and payment-provider records. This script does not refund money, cancel a provider debit/subscription, delete an external social account or physically delete uploaded files.

The two shared identities that own Rwanda profiles retain their Monetix login records; only their reviewed QTONE creator profiles are reset. They are not new global identities. The twelve QTONE-only identities are removed so their local phone/email identities can register anew.

## Before running

1. Obtain a private, restorable **production** backup/export. A default project Shell database connection can point to development: it is not proof of a production backup. Do not put a backup containing authentication/payment data into a public Library or Git.
2. Stop new QTONE purchases and imports, and let in-flight requests finish. Check/cancel unresolved provider requests before applying a reset. Deleting a local record does not cancel a Mobile Money request or pending checkout.
3. Do not stop Monetix or its radios. The script allows reads and locks only its planned database tables against competing writes. It fails after a short lock wait rather than waiting indefinitely.
4. Open **Database → Production Database → My Data → SQL console**.
5. Open `scripts/qtone-owner-reset.sql` in project Files and copy its **entire contents** into a new SQL console query. Do not append it to an old query.
6. Verify `admin_email` contains the confirmed administrator's email. This is an email, not a password or OTP.

## First run: rehearsal

Leave these values unchanged:

```sql
dry_run boolean := true;
production_backup_confirmed boolean := false;
qtone_payment_and_import_activity_stopped boolean := false;
```

Enable editing in your database console only for this owner-run operation. Click inside the editor, select **all** the SQL, and click the main **Run** button, not Explain. The console wraps the selected statements in one transaction. The script starts with `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`; do not add an outer BEGIN or COMMIT. It exercises the scoped deletes inside a subtransaction and intentionally rolls them back. The console's final commit therefore commits no customer-data deletions in dry-run mode.

The owner confirmed the console's selected-batch behavior using a harmless `SET TRANSACTION`, `DO` safety check and `SELECT` returning `RESET_CHECK_READY`. That confirms execution format, not a completed reset. If using a standalone PostgreSQL client instead, that client must supply one explicit BEGIN/COMMIT around the entire script; otherwise the script's isolation guard rejects execution.

Expected result:

```text
DRY_RUN_PASSED_NOT_APPLIED
```

The returned `row_counts` are the simulated removal counts. The script also compares fingerprints of every retained public row, including the administrator, Monetix and radio records. No protected financial-audit row is modified.

**Any other error means stop.** Do not remove guards, disable triggers, add CASCADE, or widen predicates. Run `ROLLBACK;` to clear an aborted console transaction if needed, then share the error text without credentials. If the inventory changed, the batch must be reviewed again.

## Apply only after a successful rehearsal

After verifying your backup and that QTONE payment/import activity has stopped, change only:

```sql
dry_run boolean := false;
production_backup_confirmed boolean := true;
qtone_payment_and_import_activity_stopped boolean := true;
```

Run the **entire script** again. It repeats all checks, deletes only the frozen row sets and commits only if retained-row fingerprints and reset postconditions pass. Expected result:

```text
APPLIED
```

If the counts, account ownership, external subscriptions, triggers or dependencies differ from the reviewed batch, it stops and rolls back. Do not change the expected sizes to force it through.

Then:

1. Turn **Enable Editing** off.
2. Reload QTONE and verify creator discovery and operational payment reports are empty.
3. Keep the administrator signed in; check its admin page still opens.
4. Check a Monetix station still plays for an authorized listener.
5. Restore the intended QTONE payment options and allow new registrations.
6. Check one fresh phone registration and a separately authorized new payment. No live test charge is part of this script.

## Boundaries of verification

The script is designed for the inspected production schema and reviewed batch, not as a reusable "delete all" utility. Local fixture tests do not prove production execution succeeded. Only the production result `APPLIED` plus post-reset checks establish that.

Historical provider records and the protected administrative audit remain. Do not describe this operation as a complete privacy erasure, a refund or the cancellation of outstanding payment requests.

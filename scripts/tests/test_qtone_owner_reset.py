"""Exercise the maintenance SQL on disposable local PostgreSQL, never app DBs.

Requires schema-only JSON exported by the read-only production metadata query.
All fixture row values are synthetic; no production rows or credentials are used.
"""
import argparse
import json
import pathlib
import re
import subprocess
import uuid

ROOT = pathlib.Path(__file__).resolve().parents[2]
SQL = (ROOT / "scripts/qtone-owner-reset.sql").read_text()
ADMIN = re.search(r"expected_admin text := '([^']+)'", SQL).group(1)
EMAIL = "admin@example.invalid"


def fixed_ids(table):
    body = re.search(rf"INSERT INTO {table} VALUES(.*?);", SQL, re.S).group(1)
    return re.findall(r"\('([^']+)'\)", body)


USERS = fixed_ids("qt_reset_users")
KEEP = fixed_ids("qt_reset_keep_users")
CREATORS = fixed_ids("qt_reset_creators")


def uid(label):
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "qtone-reset-fixture:" + label))


def literal(value):
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(value)
    if isinstance(value, (dict, list)):
        value = json.dumps(value)
    return "'" + value.replace("'", "''") + "'"


def insert(table, **values):
    assert re.fullmatch(r"[a-z_]+", table)
    assert all(re.fullmatch(r"[a-z_]+", key) for key in values)
    return (f'INSERT INTO "{table}" (' +
            ",".join(f'"{key}"' for key in values) + ") VALUES (" +
            ",".join(literal(value) for value in values.values()) + ");")


def fixture(metadata):
    tables = {}
    for col in metadata["columns"]:
        tables.setdefault(col["table"], []).append(f'"{col["column"]}" {col["type"]}')
    commands = ["DROP SCHEMA public CASCADE; CREATE SCHEMA public;"]
    commands.extend(f'CREATE TABLE "{name}" ({",".join(cols)});' for name, cols in tables.items())
    for kind in ("p", "u", "f"):
        commands.extend(
            f'ALTER TABLE "{c["table"]}" ADD CONSTRAINT "{c["name"]}" {c["definition"]};'
            for c in metadata["constraints"] if c["kind"] == kind)
    commands.append((ROOT / "lib/db/src/schema/company-finance-audit.sql").read_text())

    for user in USERS:
        commands.append(insert("qtone_users", clerk_user_id=user, role="viewer", country_code="RW"))
    for user in KEEP:
        commands.append(insert("qtone_users", clerk_user_id=user, role="viewer",
                               country_code="TZ" if user == ADMIN else ("IT" if user != KEEP[3] else None)))
    for index, user in enumerate(USERS + KEEP):
        h = f"synthetic-identity-{index}"
        commands.append(insert("qtone_creator_identities", id=uid(h), user_id=user,
                               method="email", identity_hash=h))
        commands.append(insert("qtone_auth_challenges", id=uid(h + "-challenge"), method="email",
                               identifier=EMAIL if user == ADMIN else f"person{index}@example.invalid",
                               identifier_hash=h, status="verified"))
        commands.append(insert("qtone_creator_sessions", id=uid(h + "-session"), user_id=user,
                               session_token_hash=f"synthetic-session-{index}"))
        commands.append(insert("qtone_member_profiles", user_id=user, display_name="Synthetic member"))
    owners = USERS[:6] + [KEEP[2], KEEP[3]]
    for index, creator in enumerate(CREATORS):
        commands.append(insert("qtone_creators", id=creator, user_id=owners[index],
                               handle=f"fixture-qtone-{index}", country_code="RW", status="active"))
    commands.append(insert("qtone_creators", id=uid("monetix-creator"), user_id="monetix-only-owner",
                           handle="fixture-monetix", country_code="TZ", status="active"))
    for market, creator, owner in (("qtone", CREATORS[0], USERS[0]),
                                    ("monetix", uid("monetix-creator"), "monetix-only-owner")):
        asset, content = uid(market + "-asset"), uid(market + "-content")
        commands.append(insert("qtone_media_assets", id=asset, owner_user_id=owner,
                               object_path=f"/synthetic/{market}"))
        commands.append(insert("qtone_content", id=content, creator_id=creator,
                               media_asset_id=asset, title="Synthetic content"))
        connection = uid(market + "-social")
        commands.append(insert("qtone_social_connections", id=connection, creator_id=creator,
                               provider="youtube", provider_account_id=market))
        commands.append(insert("qtone_imported_posts", id=uid(market + "-post"), creator_id=creator,
                               connection_id=connection, content_id=content, provider="youtube",
                               external_post_id=market))
        commands.append(insert("qtone_view_events", id=uid(market + "-view"),
                               view_id=uid(market + "-view-id"), creator_id=creator, content_id=content,
                               viewer_user_id=KEEP[1], target_type="content", target_id=content))
        commands.append(insert("qtone_playback_sessions", id=uid(market + "-play"),
                               view_id=uid(market + "-play-view"), creator_id=creator,
                               content_id=content, viewer_user_id=KEEP[1]))
    for index in range(52):
        commands.append(insert("qtone_utility_orders", id=uid(f"order-{index}"), user_id=USERS[0],
                               currency_code="RWF", amount=100, status="delivered",
                               payment_status="succeeded", efashe_transaction_id=f"synthetic-{index}"))
        if index < 11:
            commands.append(insert("company_utility_ledger", order_id=uid(f"order-{index}"), status="confirmed"))
        if index < 15:
            commands.append(insert("besoft_collections",
                                   request_key="qtone-utility-" + uid(f"order-{index}"),
                                   debit_status="succeeded", credit_status="succeeded"))
    commands.append(insert("qtone_receipt_sms", id=uid("sms"), order_id=uid("order-0")))
    commands.append(insert("qtone_membership_orders", id=uid("membership"), user_id=USERS[1],
                           idempotency_key=uid("membership-idempotency"), method="stripe"))
    commands.append(insert("qtone_membership_allocations", id=uid("allocation"),
                           order_id=uid("membership"), beneficiary="creator", amount_rwf=500))
    for index in range(4):
        commands.append(insert("company_settlements", id=uid(f"settlement-{index}"),
                               idempotency_key=f"synthetic-settlement-{index}", amount=100))
    for index in range(6):
        fee = uid(f"fee-{index}")
        commands.append(insert("qtone_creator_fee_payments", id=fee, user_id=owners[index],
                               country_code="RW", idempotency_key=f"synthetic-fee-{index}"))
        commands.append(insert("qtone_creator_payout_verifications", id=uid(f"verification-{index}"),
                               user_id=owners[index], country_code="RW", fee_payment_id=fee))
    for index, country in enumerate(["RW"] * 13 + ["IT", "TZ"]):
        commands.append(insert("qtone_eligible_sales", id=uid(f"sale-{index}"), country_code=country,
                               provider_transaction_id=f"synthetic-sale-{index}"))
    commands.append(insert("qtone_reward_periods", id=uid("period"), country_code="RW"))
    for index in range(2):
        commands.append(insert("paypal_commerce", id=uid(f"paypal-{index}"), market="qtone",
                               kind="utility", user_id=USERS[0], subject_id=uid(f"order-{index}")))
    commands.append(insert("creator_api_apps", id=uid("app"), creator_id=CREATORS[0], market="qtone"))
    commands.append(insert("creator_api_accounts", creator_id=CREATORS[0]))
    commands.append(insert("creator_api_keys", id=uid("key"), app_id=uid("app"), key_hash="synthetic"))
    commands.append(insert("creator_api_payments", id=uid("payment"), app_id=uid("app"),
                           environment="sandbox", idempotency_key="synthetic"))
    commands.append(insert("creator_api_audit", id=uid("api-audit"), app_id=uid("app")))
    commands.append(insert("qtone_admin_audit", id=uid("qtone-audit"), actor_id=ADMIN,
                           entity_id=CREATORS[0], action="synthetic_creator_update"))
    commands.append(insert("qtone_admin_audit", id=uid("global-audit"), actor_id=ADMIN,
                           entity_id="settings", action="synthetic_settings_update"))
    for index in range(6):
        commands.append(insert("company_finance_audit", id=uid(f"immutable-{index}"),
                               scope="qtone-rwanda", action="synthetic_audit", actor_id=ADMIN))
    commands.append(insert("company_payment_settings", id="qtone-rwanda", version=1, active=True))
    commands.append(insert("radio_stations", id=uid("radio"), owner_id=ADMIN,
                           station_name="Synthetic protected radio", stream_id=1))
    commands.append(insert("radio_server_configs", owner_id=ADMIN, server_host="example.invalid"))
    commands.append(insert("published_radio_stations", slug="synthetic-radio", enabled=True))
    commands.append(insert("monetix_card_passes", id=uid("pass"), user_id=KEEP[2],
                           checkout_session_id="synthetic-checkout", status="paid"))
    commands.append(insert("monetix_free_trials", user_id=KEEP[3]))
    return "\n".join(commands)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--socket", required=True)
    parser.add_argument("--schema", required=True)
    args = parser.parse_args()
    if not args.socket.startswith("/tmp/qtone-reset-") or not pathlib.Path(args.socket).is_dir():
        raise SystemExit("Only a disposable /tmp/qtone-reset-* Unix socket directory is permitted.")
    cmd = ["psql", "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1",
           "-h", args.socket, "-p", "55449", "-U", "reset_test", "-d", "qtone_reset_fixture"]

    def run(sql, good=True):
        result = subprocess.run(cmd, input=sql, text=True, capture_output=True)
        if good and result.returncode:
            raise AssertionError(result.stderr)
        if not good and result.returncode == 0:
            raise AssertionError("Expected rollback/failure but statement succeeded.")
        return result

    assert run("SELECT current_database();").stdout.strip() == "qtone_reset_fixture"
    metadata = json.loads(pathlib.Path(args.schema).read_text())
    seed = fixture(metadata)
    fixture_sql = re.sub(r"admin_email text := '[^']*';",
                         f"admin_email text := '{EMAIL}';", SQL, count=1)
    # Emulate the transaction wrapper supplied by the owner's SQL console.
    script = "BEGIN;\n" + fixture_sql + "\nCOMMIT;"
    apply_script = script.replace("dry_run boolean := true", "dry_run boolean := false").replace(
        "production_backup_confirmed boolean := false", "production_backup_confirmed boolean := true").replace(
        "qtone_payment_and_import_activity_stopped boolean := false",
        "qtone_payment_and_import_activity_stopped boolean := true")

    fingerprint_sql = "SELECT " + " || ".join(
        f"(SELECT md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')) FROM {table} t)"
        for table in sorted({col["table"] for col in metadata["columns"]})) + ";"

    def fingerprint():
        return run(fingerprint_sql).stdout.strip()

    def unchanged_failure(candidate, expected):
        before = fingerprint()
        result = run(candidate, good=False)
        assert expected in result.stderr, result.stderr
        assert fingerprint() == before, "Failed run changed persistent fixture rows!"

    run(seed)
    before = fingerprint()
    report = json.loads(run(script).stdout.strip())
    assert report["status"] == "DRY_RUN_PASSED_NOT_APPLIED"
    assert report["row_counts"]["qtone_users"] == 12
    assert report["row_counts"]["qtone_creators"] == 8
    assert report["row_counts"]["qtone_utility_orders"] == 52
    assert fingerprint() == before, "Dry run changed fixture rows!"
    print("PASS dry run rolls back all changes and reports removal counts")

    unchanged_failure(fixture_sql, "one console transaction batch")
    print("PASS missing console transaction wrapper blocks reset")

    unchanged_failure(script.replace(EMAIL, "wrong@example.invalid"), "Administrator verification failed")
    print("PASS wrong administrator fails without changes")
    unchanged_failure(script.replace("dry_run boolean := true", "dry_run boolean := false"), "Apply blocked")
    print("PASS live mode requires backup and activity confirmations")

    run(insert("qtone_users", clerk_user_id="new-unreviewed", role="viewer"))
    unchanged_failure(apply_script, "Account scope changed")
    print("PASS unreviewed registration blocks reset")
    run(seed)
    run(insert("creator_api_apps", id=uid("cross-app"), creator_id=CREATORS[0], market="monetix"))
    unchanged_failure(apply_script, "Cross-market finance")
    print("PASS cross-market API dependency blocks reset")
    run(seed)
    run(insert("qtone_playback_sessions", id=uid("foreign-play"), view_id=uid("foreign-view"),
               creator_id=uid("monetix-creator"), content_id=uid("monetix-content"), viewer_user_id=USERS[0]))
    unchanged_failure(apply_script, "Protected records changed")
    print("PASS unintended FK cascade on Monetix data rolls back entire reset")
    run(seed)
    report = json.loads(run(apply_script).stdout.strip())
    assert report["status"] == "APPLIED"
    assert run("SELECT count(*) FROM qtone_users;").stdout.strip() == "5"
    assert run("SELECT count(*) FROM qtone_creators WHERE country_code='RW';").stdout.strip() == "0"
    assert run("SELECT count(*) FROM qtone_content;").stdout.strip() == "1"
    assert run("SELECT count(*) FROM qtone_utility_orders;").stdout.strip() == "0"
    assert run("SELECT count(*) FROM company_finance_audit;").stdout.strip() == "6"
    assert run("SELECT count(*) FROM radio_stations;").stdout.strip() == "1"
    assert run("SELECT count(*) FROM qtone_creator_identities;").stdout.strip() == "5"
    assert run("SELECT count(*) FROM qtone_eligible_sales;").stdout.strip() == "2"
    assert run("SELECT count(*) FROM qtone_admin_audit;").stdout.strip() == "1"
    assert run("SELECT count(*) FROM pg_trigger WHERE tgname='company_finance_audit_immutable' AND tgenabled='O';").stdout.strip() == "1"
    print("PASS apply clears scoped data and preserves admin, Monetix, radios, settings and audit guard")
    unchanged_failure(apply_script, "Account scope changed")
    print("PASS repeat execution cannot erase new registrations")


if __name__ == "__main__":
    main()

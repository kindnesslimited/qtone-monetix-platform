-- OWNER-RUN MAINTENANCE ONLY. Never run from app startup or deployment.
-- Select this ENTIRE file and Run as ONE SQL-console batch.
-- The console supplies BEGIN/COMMIT. Do not add another outer transaction.
-- Defaults to a dry run: deletes are exercised and then rolled back.
-- See docs/qtone-owner-reset.md before changing the three switches below.
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '90s';
SET LOCAL search_path = public, pg_catalog;

DO $reset$
DECLARE
  dry_run boolean := true;
  production_backup_confirmed boolean := false;
  qtone_payment_and_import_activity_stopped boolean := false;
  admin_email text := 'bepayapp@gmail.com';
  expected_admin text := 'qtone-otp:26c87f41-5f60-47e0-949e-e66b2115a872';
  r record;
  n bigint;
  kept_count bigint;
  kept_hash text;
  condition_sql text;
  deleted_counts jsonb := '{}'::jsonb;
  result_status text;
BEGIN
  IF current_setting('transaction_isolation') <> 'repeatable read' THEN
    RAISE EXCEPTION 'Select the entire file and Run as one console transaction batch.';
  END IF;
  IF NOT dry_run AND NOT (production_backup_confirmed AND qtone_payment_and_import_activity_stopped) THEN
    RAISE EXCEPTION 'Apply blocked: first back up production and stop/reconcile QTONE payment and import activity. Do not stop Monetix radios.';
  END IF;
  IF position('@' IN admin_email)=0 THEN
    RAISE EXCEPTION 'Enter the confirmed administrator sign-in email in admin_email.';
  END IF;

  CREATE TEMP TABLE qt_reset_users (id text PRIMARY KEY) ON COMMIT DROP;
  INSERT INTO qt_reset_users VALUES
    ('qtone-otp:00d5e23b-1da3-4e10-be20-71549944e803'),
    ('qtone-otp:7622a2b2-ca0c-457d-8bd0-7a7565a0eb80'),
    ('qtone-otp:532507a7-ac81-41d4-9e7a-247ff3b928c4'),
    ('qtone-otp:582c63ce-37a2-4538-b64d-477107fb23d1'),
    ('qtone-otp:f2d8dea0-c0a0-4d1a-9348-3f5864c78a39'),
    ('qtone-otp:472789e8-f83e-45c9-9031-04878ffe32b3'),
    ('qtone-otp:de991e75-4a8e-4f6d-9e03-953d9078de34'),
    ('qtone-otp:e88320fd-aa21-46ea-9658-b13164314839'),
    ('qtone-otp:25181956-d147-41de-b1fc-ba4e8a4d5640'),
    ('qtone-otp:d6dbc9ad-c0e8-4b33-acc0-7c52348807a9'),
    ('qtone-otp:9b25a41e-40b4-4bec-be2f-5b8f5a0435f4'),
    ('qtone-otp:2da9ea9f-6652-4228-8be2-bd639add79b0');

  CREATE TEMP TABLE qt_reset_keep_users (id text PRIMARY KEY) ON COMMIT DROP;
  INSERT INTO qt_reset_keep_users VALUES
    ('qtone-otp:26c87f41-5f60-47e0-949e-e66b2115a872'),
    ('user_3Ksjd30Jq95vzVGCEMejo5lF3ah'),
    ('qtone-otp:75f09bb8-5503-4441-bf7c-94d4d57b8473'),
    ('qtone-otp:a18b065a-0b6a-4858-a01a-321e64cea9b4'),
    ('qtone-otp:4782fd49-9edb-4acb-a225-306f29ce28fc');

  CREATE TEMP TABLE qt_reset_creators (id uuid PRIMARY KEY) ON COMMIT DROP;
  INSERT INTO qt_reset_creators VALUES
    ('727fb0fb-7651-4720-b2b3-e21638f08930'),
    ('89d1f47b-e322-49b1-b3e3-b0eb29c76239'),
    ('16ad50b2-71e7-49cb-bbcb-736e51a73058'),
    ('244ac8b7-6cf1-4446-adc1-7b525dbfec7b'),
    ('2ffef092-771c-4387-9682-477cf59f0e86'),
    ('b42f7852-fdac-48dd-a1eb-2e5457211145'),
    ('7ed27efc-43ea-4f7a-94ef-9ec7944c2765'),
    ('7fdb5b21-c363-4447-9517-1d67c123eee7');

  -- Every write is an explicit, frozen row set. No TRUNCATE, CASCADE command,
  -- trigger changes, persistent schema changes, or external provider calls.
  CREATE TEMP TABLE qt_reset_plan (
    seq integer PRIMARY KEY, table_name text UNIQUE, key_column text, predicate text
  ) ON COMMIT DROP;
  INSERT INTO qt_reset_plan VALUES
    (10,'fund_exchange_proofs','id',$p$t.exchange_id IN (SELECT id FROM fund_exchanges WHERE market='qtone')$p$),
    (20,'fund_exchanges','id',$p$t.market='qtone'$p$),
    (30,'qtone_creator_cashout_allocations','id',$p$t.cashout_request_id IN (SELECT id FROM qtone_creator_cashout_requests WHERE creator_id IN (SELECT id FROM qt_reset_creators)) OR t.reward_id IN (SELECT id FROM qtone_creator_period_rewards WHERE creator_id IN (SELECT id FROM qt_reset_creators))$p$),
    (40,'qtone_creator_cashout_requests','id',$p$t.creator_id IN (SELECT id FROM qt_reset_creators)$p$),
    (50,'qtone_creator_period_rewards','id',$p$t.creator_id IN (SELECT id FROM qt_reset_creators) OR t.period_id IN (SELECT id FROM qtone_reward_periods WHERE country_code='RW')$p$),
    (60,'qtone_reward_periods','id',$p$t.country_code='RW'$p$),
    (70,'qtone_eligible_sales','id',$p$t.country_code='RW'$p$),
    (80,'qtone_receipt_sms','id',$p$t.order_id IN (SELECT id FROM qtone_utility_orders)$p$),
    (90,'company_utility_ledger','order_id',$p$t.order_id IN (SELECT id FROM qtone_utility_orders)$p$),
    (100,'qtone_membership_allocations','id',$p$t.order_id IN (SELECT id FROM qtone_membership_orders)$p$),
    (110,'besoft_collections','request_key',$p$t.request_key IN (SELECT 'qtone-utility-'||id::text FROM qtone_utility_orders UNION ALL SELECT 'qtone-membership:'||id::text FROM qtone_membership_orders UNION ALL SELECT idempotency_key FROM qtone_creator_fee_payments WHERE country_code='RW')$p$),
    (120,'paypal_commerce','id',$p$t.market='qtone'$p$),
    (130,'qtone_creator_payout_verifications','id',$p$t.country_code='RW'$p$),
    (140,'qtone_creator_fee_payments','id',$p$t.country_code='RW'$p$),
    (150,'qtone_utility_orders','id',$p$true$p$),
    (160,'qtone_membership_orders','id',$p$true$p$),
    (170,'company_settlements','id',$p$true$p$),
    (180,'creator_api_payments','id',$p$t.app_id IN (SELECT id FROM creator_api_apps WHERE creator_id IN (SELECT id FROM qt_reset_creators) AND market='qtone')$p$),
    (190,'creator_api_keys','id',$p$t.app_id IN (SELECT id FROM creator_api_apps WHERE creator_id IN (SELECT id FROM qt_reset_creators) AND market='qtone')$p$),
    (200,'creator_api_audit','id',$p$t.app_id IN (SELECT id FROM creator_api_apps WHERE creator_id IN (SELECT id FROM qt_reset_creators) AND market='qtone')$p$),
    (210,'creator_api_apps','id',$p$t.creator_id IN (SELECT id FROM qt_reset_creators) AND t.market='qtone'$p$),
    (220,'creator_api_accounts','creator_id',$p$t.creator_id IN (SELECT id FROM qt_reset_creators)$p$),
    (230,'qtone_admin_communication_deliveries','id',$p$t.creator_id IN (SELECT id FROM qt_reset_creators)$p$),
    (240,'qtone_creator_communication_preferences','creator_id',$p$t.creator_id IN (SELECT id FROM qt_reset_creators)$p$),
    (250,'qtone_creator_profile_change_requests','id',$p$t.creator_id IN (SELECT id FROM qt_reset_creators)$p$),
    (260,'qtone_creator_invitations','id',$p$t.country_code='RW' OR t.creator_id IN (SELECT id FROM qt_reset_creators)$p$),
    (270,'qtone_whatsapp_announcement_deliveries','id',$p$t.content_id IN (SELECT id FROM qtone_content WHERE creator_id IN (SELECT id FROM qt_reset_creators)) OR t.subscription_id IN (SELECT id FROM qtone_whatsapp_subscriptions WHERE creator_id IN (SELECT id FROM qt_reset_creators))$p$),
    (280,'qtone_whatsapp_subscriptions','id',$p$t.creator_id IN (SELECT id FROM qt_reset_creators)$p$),
    (290,'qtone_comments','id',$p$t.content_id IN (SELECT id FROM qtone_content WHERE creator_id IN (SELECT id FROM qt_reset_creators))$p$),
    (300,'qtone_reactions','id',$p$t.content_id IN (SELECT id FROM qtone_content WHERE creator_id IN (SELECT id FROM qt_reset_creators))$p$),
    (310,'qtone_follows','id',$p$t.creator_id IN (SELECT id FROM qt_reset_creators)$p$),
    (320,'qtone_playback_sessions','id',$p$t.creator_id IN (SELECT id FROM qt_reset_creators)$p$),
    (330,'qtone_view_events','id',$p$t.creator_id IN (SELECT id FROM qt_reset_creators)$p$),
    (340,'qtone_imported_posts','id',$p$t.creator_id IN (SELECT id FROM qt_reset_creators)$p$),
    (350,'qtone_social_connections','id',$p$t.creator_id IN (SELECT id FROM qt_reset_creators)$p$),
    (360,'qtone_live_streams','id',$p$t.creator_id IN (SELECT id FROM qt_reset_creators)$p$),
    (370,'qtone_content','id',$p$t.creator_id IN (SELECT id FROM qt_reset_creators)$p$),
    (380,'qtone_media_assets','id',$p$(t.owner_user_id IN (SELECT id FROM qt_reset_users) OR t.id IN (SELECT media_asset_id FROM qtone_content WHERE creator_id IN (SELECT id FROM qt_reset_creators) UNION ALL SELECT thumbnail_asset_id FROM qtone_content WHERE creator_id IN (SELECT id FROM qt_reset_creators))) AND NOT EXISTS (SELECT 1 FROM qtone_content c WHERE c.creator_id NOT IN (SELECT id FROM qt_reset_creators) AND (c.media_asset_id=t.id OR c.thumbnail_asset_id=t.id))$p$),
    (390,'qtone_event_rsvps','id',$p$t.event_id IN (SELECT id FROM qtone_events WHERE country_code='RW')$p$),
    (400,'qtone_events','id',$p$t.country_code='RW'$p$),
    (410,'qtone_oauth_states','id',$p$t.user_id IN (SELECT id FROM qt_reset_users)$p$),
    (420,'qtone_creator_sessions','id',$p$t.user_id IN (SELECT id FROM qt_reset_users)$p$),
    (430,'qtone_auth_challenges','id',$p$(t.link_user_id IN (SELECT id FROM qt_reset_users) OR EXISTS (SELECT 1 FROM qtone_creator_identities i WHERE i.user_id IN (SELECT id FROM qt_reset_users) AND i.method=t.method AND i.identity_hash=t.identifier_hash) OR t.fee_payment_id IN (SELECT id FROM qtone_creator_fee_payments WHERE country_code='RW') OR t.utility_order_id IN (SELECT id FROM qtone_utility_orders)) AND NOT EXISTS (SELECT 1 FROM qtone_creator_identities i WHERE i.user_id NOT IN (SELECT id FROM qt_reset_users) AND i.method=t.method AND i.identity_hash=t.identifier_hash)$p$),
    (440,'qtone_creator_identities','id',$p$t.user_id IN (SELECT id FROM qt_reset_users)$p$),
    (450,'qtone_messages','id',$p$t.sender_user_id IN (SELECT id FROM qt_reset_users) OR t.recipient_user_id IN (SELECT id FROM qt_reset_users)$p$),
    (460,'qtone_member_profiles','user_id',$p$t.user_id IN (SELECT id FROM qt_reset_users)$p$),
    (470,'qtone_account_removals','user_id',$p$t.user_id IN (SELECT id FROM qt_reset_users)$p$),
    (480,'qtone_creators','id',$p$t.id IN (SELECT id FROM qt_reset_creators)$p$),
    (490,'qtone_users','clerk_user_id',$p$t.clerk_user_id IN (SELECT id FROM qt_reset_users)$p$);

  -- Permit readers, including radios, but reject competing writes to reset
  -- tables. Timeout rather than holding up another transaction indefinitely.
  FOR r IN SELECT table_name FROM qt_reset_plan ORDER BY table_name LOOP
    EXECUTE format('LOCK TABLE public.%I IN SHARE ROW EXCLUSIVE MODE',r.table_name);
  END LOOP;

  IF (SELECT count(DISTINCT i.user_id)
      FROM qtone_creator_identities i
      JOIN qtone_auth_challenges a ON a.method=i.method AND a.identifier_hash=i.identity_hash
      WHERE i.method='email' AND a.status='verified' AND lower(a.identifier)=lower(admin_email)) <> 1
    OR NOT EXISTS (
      SELECT 1 FROM qtone_creator_identities i JOIN qtone_auth_challenges a
        ON a.method=i.method AND a.identifier_hash=i.identity_hash
      WHERE i.user_id=expected_admin AND i.method='email' AND a.status='verified'
        AND lower(a.identifier)=lower(admin_email))
    OR NOT EXISTS (SELECT 1 FROM qtone_users WHERE clerk_user_id=expected_admin)
    OR EXISTS (SELECT 1 FROM qtone_account_removals WHERE user_id=expected_admin)
    OR EXISTS (SELECT 1 FROM qt_reset_users WHERE id=expected_admin)
  THEN RAISE EXCEPTION 'Administrator verification failed. No reset performed.'; END IF;

  IF (SELECT count(*) FROM qtone_users WHERE clerk_user_id IN (SELECT id FROM qt_reset_users)) <> 12
    OR (SELECT count(*) FROM qtone_users WHERE clerk_user_id IN (SELECT id FROM qt_reset_keep_users)) <> 5
    OR EXISTS (SELECT 1 FROM qtone_users WHERE clerk_user_id NOT IN (SELECT id FROM qt_reset_users UNION ALL SELECT id FROM qt_reset_keep_users))
    OR (SELECT count(*) FROM qtone_creators WHERE id IN (SELECT id FROM qt_reset_creators) AND country_code='RW') <> 8
    OR EXISTS (SELECT 1 FROM qtone_creators WHERE country_code='RW' AND id NOT IN (SELECT id FROM qt_reset_creators))
    OR EXISTS (SELECT 1 FROM qtone_users WHERE country_code='RW' AND clerk_user_id<>expected_admin AND clerk_user_id NOT IN (SELECT id FROM qt_reset_users))
  THEN RAISE EXCEPTION 'Account scope changed or reset already ran. Re-inventory; do not widen the deletion.'; END IF;

  -- Exact reviewed batch sizes. Any new payment requires a new review.
  IF (SELECT count(*) FROM qtone_utility_orders) <> 52
    OR (SELECT count(*) FROM qtone_membership_orders) <> 1
    OR (SELECT count(*) FROM company_settlements) <> 4
    OR (SELECT count(*) FROM company_utility_ledger) <> 11
    OR (SELECT count(*) FROM qtone_creator_fee_payments WHERE country_code='RW') <> 6
    OR (SELECT count(*) FROM qtone_eligible_sales WHERE country_code='RW') <> 13
    OR (SELECT count(*) FROM paypal_commerce WHERE market='qtone') <> 2
    OR EXISTS (SELECT 1 FROM qtone_cashout_batches)
    OR EXISTS (SELECT 1 FROM qtone_utility_settlements)
    OR EXISTS (SELECT 1 FROM qtone_creator_cashout_requests)
  THEN RAISE EXCEPTION 'Payment inventory changed. Stop and review the new records; no deletion performed.'; END IF;

  IF EXISTS (
    SELECT 1 FROM (
      SELECT user_id FROM monetix_card_passes UNION ALL SELECT user_id FROM monetix_mobile_passes
      UNION ALL SELECT user_id FROM monetix_free_trials
      UNION ALL SELECT user_id FROM paypal_commerce WHERE market='monetix'
      UNION ALL SELECT owner_id FROM radio_stations
      UNION ALL SELECT owner_id FROM radio_server_configs
      UNION ALL SELECT user_id FROM qtone_creators WHERE country_code<>'RW'
      UNION ALL SELECT clerk_user_id FROM qtone_users WHERE country_code IS NOT NULL AND country_code<>'RW'
      UNION ALL SELECT requested_by FROM fund_exchanges WHERE market='monetix'
      UNION ALL SELECT approved_by FROM fund_exchanges WHERE market='monetix'
      UNION ALL SELECT completed_by FROM fund_exchanges WHERE market='monetix'
    ) p WHERE p.user_id IN (SELECT id FROM qt_reset_users)
  ) THEN RAISE EXCEPTION 'A deletion candidate now owns Monetix/radio data. No deletion performed.'; END IF;

  IF EXISTS (SELECT 1 FROM creator_api_apps WHERE creator_id IN (SELECT id FROM qt_reset_creators) AND market<>'qtone')
    OR EXISTS (SELECT 1 FROM creator_api_accounts WHERE creator_id IN (SELECT id FROM qt_reset_creators) AND stripe_subscription_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM fund_exchanges WHERE market<>'qtone' AND creator_id IN (SELECT id FROM qt_reset_creators))
    OR EXISTS (SELECT 1 FROM qtone_creator_period_rewards reward_row JOIN qtone_reward_periods p ON p.id=reward_row.period_id WHERE (p.country_code='RW') <> (reward_row.creator_id IN (SELECT id FROM qt_reset_creators)))
    OR EXISTS (SELECT 1 FROM paypal_commerce WHERE market<>'qtone' AND subject_id IN (SELECT id::text FROM qtone_utility_orders UNION ALL SELECT id::text FROM qtone_membership_orders))
  THEN RAISE EXCEPTION 'Cross-market finance or external subscription dependency found. No deletion performed.'; END IF;

  IF EXISTS (SELECT 1 FROM qtone_creator_fee_payments WHERE country_code='RW' AND (user_id IS NULL OR user_id NOT IN (SELECT user_id FROM qtone_creators WHERE id IN (SELECT id FROM qt_reset_creators))))
    OR EXISTS (SELECT 1 FROM qtone_creator_fee_payments WHERE country_code<>'RW' AND user_id IN (SELECT id FROM qt_reset_users))
    OR EXISTS (SELECT 1 FROM qtone_creator_payout_verifications WHERE country_code<>'RW' AND user_id IN (SELECT id FROM qt_reset_users))
    OR EXISTS (SELECT 1 FROM qtone_creator_invitations WHERE country_code<>'RW' AND user_id IN (SELECT id FROM qt_reset_users))
  THEN RAISE EXCEPTION 'Unclassified or cross-market creator verification/invitation. Review before resetting.'; END IF;

  -- Non-FK cross-market relationships must also remain intact.
  IF EXISTS (SELECT 1 FROM qtone_follows WHERE follower_user_id IN (SELECT id FROM qt_reset_users) AND creator_id NOT IN (SELECT id FROM qt_reset_creators))
    OR EXISTS (SELECT 1 FROM qtone_whatsapp_subscriptions WHERE subscriber_user_id IN (SELECT id FROM qt_reset_users) AND creator_id NOT IN (SELECT id FROM qt_reset_creators))
    OR EXISTS (SELECT 1 FROM qtone_comments x JOIN qtone_content c ON c.id=x.content_id WHERE x.user_id IN (SELECT id FROM qt_reset_users) AND c.creator_id NOT IN (SELECT id FROM qt_reset_creators))
    OR EXISTS (SELECT 1 FROM qtone_reactions x JOIN qtone_content c ON c.id=x.content_id WHERE x.user_id IN (SELECT id FROM qt_reset_users) AND c.creator_id NOT IN (SELECT id FROM qt_reset_creators))
    OR EXISTS (SELECT 1 FROM qtone_media_assets a JOIN qtone_content c ON c.media_asset_id=a.id OR c.thumbnail_asset_id=a.id WHERE a.owner_user_id IN (SELECT id FROM qt_reset_users) AND c.creator_id NOT IN (SELECT id FROM qt_reset_creators))
    OR EXISTS (SELECT 1 FROM qtone_messages WHERE (sender_user_id IN (SELECT id FROM qt_reset_users) AND recipient_user_id<>expected_admin AND recipient_user_id NOT IN (SELECT id FROM qt_reset_users) AND recipient_user_id NOT IN (SELECT user_id FROM qtone_creators WHERE id IN (SELECT id FROM qt_reset_creators))) OR (recipient_user_id IN (SELECT id FROM qt_reset_users) AND sender_user_id<>expected_admin AND sender_user_id NOT IN (SELECT id FROM qt_reset_users) AND sender_user_id NOT IN (SELECT user_id FROM qtone_creators WHERE id IN (SELECT id FROM qt_reset_creators))))
  THEN RAISE EXCEPTION 'Shared engagement or messaging dependency found. Review instead of deleting.'; END IF;

  IF EXISTS (SELECT 1 FROM pg_trigger g JOIN pg_class c ON c.oid=g.tgrelid JOIN pg_namespace s ON s.oid=c.relnamespace WHERE s.nspname='public' AND c.relname IN (SELECT table_name FROM qt_reset_plan) AND NOT g.tgisinternal AND g.tgenabled<>'D')
    OR EXISTS (SELECT 1 FROM pg_constraint f JOIN pg_class p ON p.oid=f.confrelid JOIN pg_namespace ps ON ps.oid=p.relnamespace JOIN pg_class c ON c.oid=f.conrelid JOIN pg_namespace cs ON cs.oid=c.relnamespace WHERE f.contype='f' AND ps.nspname='public' AND p.relname IN (SELECT table_name FROM qt_reset_plan) AND cs.nspname<>'public')
  THEN RAISE EXCEPTION 'Unreviewed trigger or external-schema dependency. No safeguards will be disabled.'; END IF;

  CREATE TEMP TABLE qt_reset_targets (
    table_name text, row_key text, PRIMARY KEY(table_name,row_key)
  ) ON COMMIT DROP;
  FOR r IN SELECT * FROM qt_reset_plan ORDER BY seq LOOP
    EXECUTE format('INSERT INTO qt_reset_targets SELECT %L,t.%I::text FROM public.%I t WHERE %s',r.table_name,r.key_column,r.table_name,r.predicate);
  END LOOP;
  -- Audit rows tied to deleted QTONE entities can be removed. Global settings
  -- history and the protected company_finance_audit table are never touched.
  INSERT INTO qt_reset_targets
    SELECT 'qtone_admin_audit',a.id::text FROM qtone_admin_audit a
    WHERE a.entity_id IN (SELECT row_key FROM qt_reset_targets);
  INSERT INTO qt_reset_plan VALUES (5,'qtone_admin_audit','id','false');
  LOCK TABLE qtone_admin_audit IN SHARE ROW EXCLUSIVE MODE;

  CREATE TEMP TABLE qt_reset_keep (
    table_name text PRIMARY KEY,key_column text,row_count bigint,fingerprint text
  ) ON COMMIT DROP;
  -- Fingerprint EVERY retained public row, not merely the Monetix table counts.
  -- Values/tokens are hashed inside PostgreSQL, never printed in the report.
  FOR r IN SELECT t.table_name,p.key_column FROM information_schema.tables t
    LEFT JOIN qt_reset_plan p ON p.table_name=t.table_name
    WHERE t.table_schema='public' AND t.table_type='BASE TABLE' ORDER BY t.table_name LOOP
    condition_sql := CASE WHEN r.key_column IS NULL THEN 'true' ELSE
      format('NOT EXISTS (SELECT 1 FROM qt_reset_targets x WHERE x.table_name=%L AND x.row_key=t.%I::text)',r.table_name,r.key_column) END;
    EXECUTE format('SELECT count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'''' ORDER BY md5(to_jsonb(t)::text)),'''')) FROM public.%I t WHERE %s',r.table_name,condition_sql)
      INTO kept_count,kept_hash;
    INSERT INTO qt_reset_keep VALUES(r.table_name,r.key_column,kept_count,kept_hash);
  END LOOP;

  CREATE TEMP TABLE qt_reset_result (result jsonb) ON COMMIT DROP;
  BEGIN
    FOR r IN SELECT * FROM qt_reset_plan ORDER BY seq LOOP
      EXECUTE format('DELETE FROM public.%I t USING qt_reset_targets x WHERE x.table_name=%L AND x.row_key=t.%I::text',r.table_name,r.table_name,r.key_column);
      GET DIAGNOSTICS n = ROW_COUNT;
      deleted_counts := deleted_counts || jsonb_build_object(r.table_name,n);
    END LOOP;

    FOR r IN SELECT * FROM qt_reset_plan LOOP
      EXECUTE format('SELECT count(*) FROM public.%I t JOIN qt_reset_targets x ON x.table_name=%L AND x.row_key=t.%I::text',r.table_name,r.table_name,r.key_column) INTO n;
      IF n<>0 THEN RAISE EXCEPTION 'Target rows remain in %. Rolling back.',r.table_name; END IF;
    END LOOP;
    FOR r IN SELECT * FROM qt_reset_keep LOOP
      condition_sql := CASE WHEN r.key_column IS NULL THEN 'true' ELSE
        format('NOT EXISTS (SELECT 1 FROM qt_reset_targets x WHERE x.table_name=%L AND x.row_key=t.%I::text)',r.table_name,r.key_column) END;
      EXECUTE format('SELECT count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'''' ORDER BY md5(to_jsonb(t)::text)),'''')) FROM public.%I t WHERE %s',r.table_name,condition_sql)
        INTO kept_count,kept_hash;
      IF kept_count<>r.row_count OR kept_hash<>r.fingerprint THEN
        RAISE EXCEPTION 'Protected records changed in %. Entire reset rolled back.',r.table_name;
      END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM qtone_creators WHERE country_code='RW')
      OR EXISTS (SELECT 1 FROM qtone_users WHERE country_code='RW' AND clerk_user_id<>expected_admin)
      OR EXISTS (SELECT 1 FROM qtone_utility_orders)
      OR EXISTS (SELECT 1 FROM qtone_membership_orders)
      OR EXISTS (SELECT 1 FROM company_utility_ledger)
      OR EXISTS (SELECT 1 FROM company_settlements)
      OR EXISTS (SELECT 1 FROM qtone_eligible_sales WHERE country_code='RW')
    THEN RAISE EXCEPTION 'QTONE reset postconditions failed. Entire reset rolled back.'; END IF;
    IF dry_run THEN
      RAISE EXCEPTION USING ERRCODE='PQT01',MESSAGE='Intentional dry-run rollback';
    END IF;
    result_status := 'APPLIED';
  EXCEPTION WHEN SQLSTATE 'PQT01' THEN
    result_status := 'DRY_RUN_PASSED_NOT_APPLIED';
  END;

  INSERT INTO qt_reset_result VALUES(jsonb_build_object(
    'status',result_status,'database',current_database(),
    'administrator_preserved',true,'retained_public_rows_unchanged',true,
    'row_counts',deleted_counts,
    'retained_company_audit_entries',(SELECT count(*) FROM company_finance_audit),
    'note','Shared Monetix identities, all radio records, system configuration and protected audit history remain. No provider refunds, cancellations, external identity deletion or stored-file deletion were performed.'
  ));
END
$reset$;

SELECT result FROM pg_temp.qt_reset_result;

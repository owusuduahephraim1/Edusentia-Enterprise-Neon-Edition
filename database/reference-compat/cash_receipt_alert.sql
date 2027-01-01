-- The existing family_payment trigger enqueues eligible recipients on payment insertion.
-- Finalise the inbox text only after allocations, under the existing student lock.
-- Do not generate another delivery, change preferences, or backfill historical balances.
DO $patch$
DECLARE fn regprocedure := 'public.finance_record_payment(uuid,uuid,numeric,text,text,date,text)'::regprocedure;
 src text:=pg_get_functiondef(fn);
 anchor text:=$anchor$return jsonb_build_object('transaction_id',tx.id,'receipt_no',receipt,$anchor$;
 block_sql text:=$body$-- family_cash_receipt_v1
 if tx.payment_method='cash' and tx.entry_type='payment' and tx.reversal_of_id is null
    and tx.credit_amount>0 and nullif(btrim(tx.receipt_no),'') is not null then
   update public.family_alerts as a
   set detail='Cash received: GHS '||round(tx.credit_amount::numeric,2)::text||
              ' · Receipt: '||tx.receipt_no||
              ' · Outstanding balance after payment: GHS '||
              round(public.finance_student_outstanding(tx.student_id)::numeric,2)::text
   where a.tenant_id=app.current_tenant_id() and a.student_id=tx.student_id
     and a.kind='payment' and a.source_id=tx.id and a.revision='received';
 end if;
 $body$;
BEGIN
 IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.finance_fee_transactions'::regclass
    AND tgname='family_payment' AND tgfoid='public.family_event()'::regprocedure AND tgenabled IN ('O','A'))
 OR to_regprocedure('public.finance_student_outstanding(uuid)') IS NULL
 OR strpos(src,'FEE_PAYMENT_POSTED')=0 OR strpos(src,'FEE_PAYMENT_POSTED')>=strpos(src,anchor)
 OR array_length(string_to_array(src,anchor),1)<>2 THEN RAISE EXCEPTION 'PAYMENT_CONTRACT_CHANGED'; END IF;
 IF strpos(src,block_sql||anchor)=0 THEN
   IF strpos(src,'family_cash_receipt_v1')<>0 THEN RAISE EXCEPTION 'CASH_RECEIPT_DRIFT'; END IF;
   EXECUTE replace(src,anchor,block_sql||anchor);
 END IF;
 IF strpos(pg_get_functiondef(fn),block_sql||anchor)=0 THEN RAISE EXCEPTION 'CASH_RECEIPT_NOT_INSTALLED'; END IF;
END $patch$;
INSERT INTO app.schema_migrations(version) VALUES ('family_cash_receipt_v1') ON CONFLICT(version) DO NOTHING;

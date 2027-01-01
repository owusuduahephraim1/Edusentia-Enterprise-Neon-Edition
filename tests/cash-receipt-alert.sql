-- Runs inside the disposable family-alerts transaction, with the actual payment routine.
ALTER TABLE academic_years ADD COLUMN start_date date;
ALTER TABLE finance_fee_transactions ALTER COLUMN id SET DEFAULT gen_random_uuid(),
 ADD COLUMN payment_method text, ADD COLUMN payment_reference text, ADD COLUMN receipt_no text,
 ADD COLUMN transaction_date date, ADD COLUMN notes text, ADD COLUMN created_by uuid;
CREATE TABLE finance_fee_allocations(transaction_id uuid,account_id uuid,amount numeric,primary key(transaction_id,account_id));
CREATE TABLE test_accounts(id uuid, student_id uuid, academic_year_id uuid,term_id uuid,amount numeric);
CREATE VIEW finance_fee_account_balances AS SELECT a.*,now() created_at,
 a.amount-coalesce((select sum(amount) from finance_fee_allocations where account_id=a.id),0) balance FROM test_accounts a;
CREATE TABLE audit_log(actor_id uuid,table_name text,record_id uuid,action text,new_data jsonb,reason text);
CREATE FUNCTION finance_require_access(text,boolean) RETURNS void LANGUAGE plpgsql AS $$BEGIN RETURN; END$$;
CREATE FUNCTION finance_require_capability(text) RETURNS void LANGUAGE plpgsql AS $$BEGIN RETURN; END$$;
CREATE SEQUENCE test_receipts;
CREATE FUNCTION finance_generate_receipt_no() RETURNS text LANGUAGE sql AS $$SELECT 'TEST-'||nextval('test_receipts')$$;
CREATE FUNCTION finance_student_statement(uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;
-- SCENARIO
DO $test$
DECLARE t uuid:=gen_random_uuid();u uuid:=gen_random_uuid();v uuid:=gen_random_uuid();other uuid:=gen_random_uuid();
 child uuid:=gen_random_uuid();sibling uuid:=gen_random_uuid();account uuid:=gen_random_uuid();
 yr uuid:=gen_random_uuid();term uuid:=gen_random_uuid();sid uuid:=gen_random_uuid();result jsonb;
BEGIN
 PERFORM set_config('test.tenant',t::text,true),set_config('test.uid',gen_random_uuid()::text,true),set_config('test.role','accountant',true);
 INSERT INTO app.tenants VALUES(t,'active');
 INSERT INTO app.tenant_memberships SELECT t,x,'parent_guardian','active',false FROM unnest(array[u,v,other]) x;
 INSERT INTO authn.users SELECT x,x::text||'@example.invalid',null FROM unnest(array[u,v,other]) x;
 INSERT INTO authn.sessions VALUES(sid,t,u,'parent_guardian',2,null,now()+interval '1 hour');
 INSERT INTO smart_push_devices VALUES(gen_random_uuid(),t,u,sid,'digest','test','sealed',now(),now()+interval '1 day',null,'00:00','00:00');
 INSERT INTO students VALUES(child,'active',null,'Test','Child'),(sibling,'active',null,'Test','Sibling');
 INSERT INTO guardian_links VALUES
 (gen_random_uuid(),child,gen_random_uuid(),u,now(),true,true),
 (gen_random_uuid(),child,gen_random_uuid(),u,now(),true,true),
 (gen_random_uuid(),child,gen_random_uuid(),v,now(),true,true),
 (gen_random_uuid(),child,gen_random_uuid(),other,null,true,true),
 (gen_random_uuid(),sibling,gen_random_uuid(),other,now(),true,true);
 INSERT INTO academic_years(id,start_date) VALUES(yr,current_date);
 INSERT INTO terms(id,academic_year_id,sequence) VALUES(yr,yr,1),(term,yr,2);
 INSERT INTO test_accounts VALUES(gen_random_uuid(),child,yr,yr,100),(account,child,yr,term,900),(gen_random_uuid(),sibling,yr,term,700);
 result:=finance_record_payment(child,account,400,'cash');
 IF (SELECT count(*) FROM family_alerts)<>2 OR (SELECT count(*) FROM family_delivery)<>1
 OR EXISTS(SELECT FROM family_alerts WHERE recipient NOT IN (u,v) OR student_id<>child OR detail IS DISTINCT FROM
 'Cash received: GHS 400.00 · Receipt: TEST-1 · Outstanding balance after payment: GHS 600.00')
 OR (SELECT count(*) FROM finance_fee_allocations)<>2 THEN RAISE EXCEPTION 'SPLIT_OR_SCOPE'; END IF;
 PERFORM set_config('test.role','parent_guardian',true),set_config('test.uid',u::text,true);
 IF (family_portal('inbox','{}')->'items'->0->>'detail') IS DISTINCT FROM
 'Cash received: GHS 400.00 · Receipt: TEST-1 · Outstanding balance after payment: GHS 600.00' THEN RAISE EXCEPTION 'INBOX'; END IF;
 PERFORM set_config('test.role','accountant',true),set_config('test.uid',gen_random_uuid()::text,true);
 INSERT INTO family_settings(tenant_id,recipient,categories) VALUES(t,v,ARRAY['report']);
 PERFORM finance_record_payment(child,account,600,'cash');
 IF (SELECT count(*) FROM family_alerts)<>3 OR NOT EXISTS(SELECT FROM family_alerts WHERE recipient=u AND detail LIKE '%TEST-2%GHS 0.00')
 OR (SELECT count(*) FROM family_alerts WHERE detail LIKE '%TEST-1%GHS 600.00')<>2 THEN RAISE EXCEPTION 'FULL_OR_HISTORY'; END IF;
 BEGIN
   PERFORM finance_record_payment(child,account,2,'cash');
   RAISE EXCEPTION 'simulate rollback' USING ERRCODE='ZX001';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL; END;
 IF (SELECT count(*) FROM family_alerts)<>3 THEN RAISE EXCEPTION 'ROLLBACK'; END IF;
 PERFORM finance_record_payment(child,account,4,'bank_transfer');
 IF (SELECT count(*) FROM family_alerts WHERE detail='A fee payment was recorded. Check your statement for details.')<>1 THEN RAISE EXCEPTION 'NONCASH'; END IF;
END $test$;
ROLLBACK;

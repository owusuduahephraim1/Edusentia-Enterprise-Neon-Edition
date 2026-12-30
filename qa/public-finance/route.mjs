import test from 'node:test';
import assert from 'node:assert/strict';
import {financeSector,isStudentBilling} from '../../worker/src/public-finance.ts';
test('billing boundary does not disable accounts, payroll, subscriptions or report access',async()=>{
 for(const p of ['finance/invoices','school-fees','fee-destinations','compat/finance-guardian-rpc/finance_guardian_follow_up','compat/rpc/finance_record_payment','compat/rpc/finance_invoice_detail','compat/rpc/finance_save_fee_schedule','compat/rpc/finance_set_hold_override'])assert.ok(isStudentBilling('/api/'+p),p);
 for(const p of ['billing/paystack/webhook','compat/rpc/finance_portal_report_detail','compat/rpc/finance_payroll_console','compat/rpc/finance_save_accounts_staff','public-funds'])assert.equal(isStudentBilling('/api/'+p),false,p);
 const ctx={tenantId:'qa',databaseName:'test'};
 for(const value of ['government','private',null])assert.equal(await financeSector(async()=>[{verified_ownership:value,requested_ownership:value}],ctx,'/api/bootstrap'),value);
 await assert.rejects(()=>financeSector(async()=>[],ctx,'/api/public-funds'));
 await assert.rejects(()=>financeSector(async()=>[{requested_ownership:'government'}],ctx,'/api/school-fees'));
});

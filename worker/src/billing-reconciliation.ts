// Internal ledger-to-licence consistency checks for the protected Super Admin.
// This is NOT a gateway settlement statement. Only provider re-verification
// and bank reconciliation can prove final cash settlement.
type ReconciliationRecord={
  id?:string;reference?:string;status?:string;amount_minor?:number|string;
  currency?:string;verified_at?:string|null;provider_transaction_id?:string|null;
  authorization_id?:string|null;authorization_status?:string|null;
  authorized_plan?:string|null;authorized_period?:string|null;
  plan_code?:string|null;period_type?:string|null;authorized_at?:string|null;
  created_at?:string|null;
};
export function reconcileBillingLedger(rows:ReconciliationRecord[],now:Date=new Date()){
  const issues:Array<{orderId:string;reference:string;severity:"review"|"critical";codes:string[]}>=[],
    statuses:Record<string,number>={};
  let confirmedMinor=0,unconfirmedMinor=0,exceptionCount=0;
  for(const o of rows){
    const status=String(o.status||"unknown"),codes:string[]=[];
    statuses[status]=(statuses[status]||0)+1;
    const amount=Number(o.amount_minor);
    if(!Number.isSafeInteger(amount)||amount<0)codes.push("invalid_amount");
    if(o.currency!=="GHS")codes.push("unexpected_currency");
    if(["paid_awaiting_approval","activation_issued","active"].includes(status)){
      if(!o.verified_at)codes.push("missing_verified_timestamp");
      if(!o.provider_transaction_id)codes.push("missing_provider_transaction_id");
      if(Number.isSafeInteger(amount)&&amount>=0)confirmedMinor+=amount;
    }else if(["initiating","pending_payment","failed"].includes(status)){
      if(Number.isSafeInteger(amount)&&amount>=0)unconfirmedMinor+=amount;
      const age=now.getTime()-new Date(String(o.created_at||"")).getTime();
      if(Number.isFinite(age)&&age>24*3600*1000)codes.push("unresolved_payment_over_24h");
    }
    if(["activation_issued","active"].includes(status)&&!o.authorization_id)
      codes.push("missing_authorization");
    if(status==="activation_issued"&&!["issued","expired"].includes(String(o.authorization_status)))
      codes.push("authorization_not_issuable");
    if(status==="active"&&o.authorization_status!=="used")
      codes.push("activation_not_redeemed");
    if(["refunded","disputed"].includes(status)&&o.authorization_status==="used")
      codes.push("reversed_payment_has_redeemed_licence");
    if(o.authorization_id&&o.authorized_plan&&o.plan_code!==o.authorized_plan)
      codes.push("authorized_plan_mismatch");
    if(o.authorization_id&&o.authorized_period&&o.period_type!==o.authorized_period)
      codes.push("authorized_period_mismatch");
    if(codes.length){
      exceptionCount++;
      const critical=codes.some(c=>["reversed_payment_has_redeemed_licence","activation_not_redeemed","authorized_plan_mismatch","authorized_period_mismatch"].includes(c));
      issues.push({orderId:String(o.id||""),reference:String(o.reference||""),severity:critical?"critical":"review",codes});
    }
  }
  return {
    sampledOrders:rows.length,confirmedRecordedMinor:confirmedMinor,unconfirmedRecordedMinor:unconfirmedMinor,
    exceptionCount,criticalCount:issues.filter(i=>i.severity==="critical").length,statuses,issues,
    source:"internal_ledger_only",providerSettlementVerified:false
  };
}

(() => {
  "use strict";
  const params=new URLSearchParams(window.location.search);
  const refs=[...params.getAll("reference"),...params.getAll("trxref")];
  const reference=refs.length&&refs.every(value=>value===refs[0])?refs[0]:"";
  // Remove the provider's transaction reference from the browser address bar.
  window.history.replaceState(null,"",window.location.pathname);
  const title=document.getElementById("edsPaymentTitle");
  const message=document.getElementById("edsPaymentMessage");
  const icon=document.getElementById("edsPaymentSymbol");
  const retry=document.getElementById("edsPaymentRetry");
  const pattern=/^EDS-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
  let busy=false;
  function view(heading,body,state,allowRetry=false){
    title.textContent=heading;
    message.textContent=body;
    icon.className="eds-payment-symbol "+state;
    icon.textContent=state==="success"?"✓":state==="pending"?"…":state==="error"?"!":"✓";
    retry.hidden=!allowRetry;
  }
  const kind=document.getElementById("edsPaymentKind");
  const fee=/^SFEE-([A-Z]{3}-[0-9]{6})-[a-f0-9]{32}$/.exec(reference);
  async function verifyFee(){
    if(busy||!fee)return;
    busy=true;retry.disabled=true;
    view("Checking school fees","Looking for this payment in your school account.","pending");
    try{
      // A redirect cannot authorize a payment or establish that it succeeded.
      // Use only the authenticated, tenant-scoped read operation.
      const url=window.EDS_MASTER_CONFIG.apiBaseUrl.replace(/\/+$/,"")+"/api/school-fees";
      const response=await window.fetch(url,{method:"POST",credentials:"include",redirect:"error",cache:"no-store",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({op:"list"}),signal:AbortSignal.timeout(12000)});
      if(response.status===401||response.status===403){
        view("Sign in to check school fees","Open Fees in the account used for checkout. Do not pay again.","pending",true);
        return;
      }
      if(!response.ok)throw Error();
      const data=await response.json();
      const order=data.code===fee[1]&&Array.isArray(data.orders)&&data.orders.find(o=>o.ref===reference);
      if(!order){
        view("Check your school fee history","We could not match this payment to the current account. Check Fees before paying again.","pending",true);
      }else if(order.state==="posted"&&Number.isSafeInteger(Number(order.amount))&&Number(order.amount)>0){
        const total="GHS "+(Number(order.amount)/100).toFixed(2);
        if(Number(order.refunded)>0){
          view("School fee refund recorded","Check Fees for the updated balance and refund details.","pending");
        }else{
          const receipts=Array.isArray(order.receipts)?order.receipts.map(x=>x.receipt).filter(Boolean):[];
          view("School fees received",total+" was credited to your school fee account."+
            (receipts.length?" Receipt"+(receipts.length>1?"s":"")+" "+receipts.join(", ")+".":""),"success");
        }
      }else if(order.state==="pending"){
        view("School payment processing","Your payment is awaiting confirmation. Check again shortly. Do not pay twice.","pending",true);
      }else{
        view("Check with the accounts office","We cannot confirm a school fee credit. If your wallet was debited, contact the school before trying again.","error",true);
      }
    }catch{
      view("Unable to check school fees","Check your connection or sign in again and open Fees. Do not repeat the payment.","pending",true);
    }finally{busy=false;retry.disabled=false;}
  }
  if(fee){
    kind.textContent="School fees";
    document.getElementById("edsFeeNote").hidden=false;
    retry.addEventListener("click",verifyFee);
    void verifyFee();
    return;
  }
  if(!pattern.test(reference)){
    view("Check your payment history","Sign in and open Fees for school payments or Upgrade Plan for subscriptions. Do not repeat a payment that may already have succeeded.","pending");
    return;
  }
  kind.textContent="School subscription management";
  document.getElementById("edsSubscriptionNote").hidden=false;
  async function verify(){
    if(busy||!pattern.test(reference))return;
    busy=true;retry.disabled=true;
    view("Checking your payment","Contacting Edusentia for independent provider verification.","",false);
    try{
      const response=await window.EdusentiaApi.verifyBillingPayment(reference);
      const order=response?.order||{};
      switch(order.status){
        case "paid_awaiting_approval":
          view("Payment verified","Your payment was confirmed securely. The Platform Super Administrator will review the order and issue your activation code.","success");
          break;
        case "activation_issued":
          view("Activation code issued","Payment is verified and the one-time activation code has been issued. Contact your school administrator and activate it from Upgrade Plan.","success");
          break;
        case "active":
          view("Subscription activated","Your paid subscription has been activated. Return to Edusentia to use the authorized school features.","success");
          break;
        case "pending_payment":case "initiating":
          view("Payment still processing","Paystack has not confirmed this payment yet. Do not pay twice. Check the status again, or return to Upgrade Plan later.","pending",true);
          break;
        default:
          view("Payment needs review","This order has not been confirmed as paid. Review your purchase status in Upgrade Plan or contact Edusentia support.","error",false);
      }
    }catch(err){
      const unauthenticated=Number(err?.status)===401||err?.code==="mfa_required";
      view(unauthenticated?"Sign in to check payment":"Could not verify payment",
        unauthenticated?"Your school administrator session has expired or requires verification. Sign in again, then visit Upgrade Plan to verify this purchase. Do not pay again.":"We could not contact the payment verification service. Your transaction may still be processing. Try checking again. Do not make a duplicate payment.",
        unauthenticated?"pending":"error",!unauthenticated);
    }finally{busy=false;retry.disabled=false;}
  }
  retry.addEventListener("click",verify);
  void verify();
})();

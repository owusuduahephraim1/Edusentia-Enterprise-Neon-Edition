(() => {
  "use strict";
  const params=new URLSearchParams(window.location.search);
  const reference=String(params.get("reference")||"").trim();
  // Remove the provider's transaction reference from the browser address bar.
  window.history.replaceState(null,"",window.location.pathname+window.location.hash);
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
  if(!pattern.test(reference))view("Return to Upgrade Plan","No valid Edusentia payment reference was provided. Sign in and open Upgrade Plan to review your subscription purchases.","pending");
  else void verify();
})();
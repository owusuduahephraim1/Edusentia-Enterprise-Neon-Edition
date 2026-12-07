#!/usr/bin/env node
/**
 * One verified-owner inbox QA send, directly via Resend, never via Cloudflare
 * Worker, applicant/onboarding, Neon or a school mailbox.
 * The GitHub environment gates secret access before this process starts.
 */
import {runResendDomainSmoke} from './resend-domain-inbox-smoke.mjs';
import {pathToFileURL} from 'node:url';

export const CONTROLLED_RECIPIENT='info@edusentia.com';
export const CONTROLLED_REPOSITORY='owusuduahephraim1/Edusentia-Enterprise-Neon-Edition';

export function validateJobContext(env){
  if(env.GITHUB_REPOSITORY!==CONTROLLED_REPOSITORY)throw Error('Wrong repository: QA email blocked');
  if(env.GITHUB_REF!=='refs/heads/main')throw Error('Only main may send the controlled QA message');
  if(env.GITHUB_EVENT_NAME!=='workflow_dispatch')throw Error('Manual workflow dispatch required');
  if(env.EDUSENTIA_QA_CONFIRM!=='SEND_ONE_QA_EMAIL')throw Error('Explicit single-mail approval required');
  if(!/^[0-9]{8,20}$/.test(String(env.GITHUB_RUN_ID||'')))throw Error('GitHub run identity missing');
  if(String(env.RESEND_API_KEY||'').length<12)throw Error('Protected Resend credential is missing');
  return {nonce:'prod-'+String(env.GITHUB_RUN_ID)};
}
export async function sendControlledQa({env=process.env,fetchImpl=fetch}={}){
  const {nonce}=validateJobContext(env);
  const safeEnv={
    RESEND_API_KEY:env.RESEND_API_KEY,
    EDUSENTIA_QA_RECIPIENT:CONTROLLED_RECIPIENT,
    EDUSENTIA_QA_SEND_APPROVED:'YES'
  };
  return runResendDomainSmoke({env:safeEnv,nonce,send:true,fetchImpl});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  sendControlledQa().then(result=>{
    console.log(JSON.stringify({
      category:'OWNER_INBOX_PROVIDER_ONLY_QA',
      recipient:result.to,
      sender:result.from,
      requested:result.requested,
      accepted:result.providerAccepted===true,
      provider_delivery_confirmed:false,
      worker_secret_installed:false,
      public_onboarding_enabled:false,
      payment_enabled:false
    }));
  }).catch(e=>{
    // Do not print any environment variable, key, HTTP body or provider response.
    console.error('One-shot production-key provider smoke blocked/failed: '+String(e?.message||'unavailable').slice(0,180));
    process.exitCode=1;
  });
}

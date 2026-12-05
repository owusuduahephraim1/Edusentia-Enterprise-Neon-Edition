// Shared server-side licence activation protection.
// Never overwrite an active licence with a future-dated or expired window.
export type LicenseActivationWindowFailure="invalid"|"not_started"|"expired"|null;
export function licenseActivationWindowFailure(
  startsAt:unknown,expiresAt:unknown,nowMs:number=Date.now()
):LicenseActivationWindowFailure{
  const asTime=(value:unknown):number=>{
    if(!(typeof value==="string"||value instanceof Date))return NaN;
    const text=String(value).trim();
    return text?Date.parse(text):NaN;
  };
  const start=asTime(startsAt),end=asTime(expiresAt);
  if(!Number.isFinite(start)||!Number.isFinite(end)||
      !Number.isFinite(nowMs)||end<=start)return "invalid";
  if(nowMs<start)return "not_started";
  if(nowMs>=end)return "expired";
  return null;
}

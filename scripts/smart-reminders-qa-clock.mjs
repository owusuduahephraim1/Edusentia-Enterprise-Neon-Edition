// A disposable PostgreSQL CI-only clock adapter.
// The source migration remains immutable and uses the genuine current time.
// No synthetic clock path is installed in any tenant or template.
import {readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
const original=readFileSync("database/reference-compat/0110_smart_reminder_preview.sql","utf8");
const start=original.indexOf("CREATE OR REPLACE FUNCTION public.smart_reminder_preview()");
const end=original.indexOf("\nREVOKE ALL ON FUNCTION",start);
if(start<0||end<start)throw new Error("SMART_REMINDER_SOURCE_FORMAT_CHANGED");
const base=original.slice(start,end);
const dateNeedle="v_day date := (now() AT TIME ZONE 'Africa/Accra')::date;";
const timeNeedle="v_time time := (now() AT TIME ZONE 'Africa/Accra')::time;";
if(!base.includes(dateNeedle)||!base.includes(timeNeedle))
  throw new Error("SMART_REMINDER_CLOCK_CONTRACT_CHANGED");
function generate(day,dayExpression){
  return base
    .replace("public.smart_reminder_preview()","public.smart_reminder_preview_"+day+"_test()")
    .replace(dateNeedle,"v_day date := "+dayExpression+";")
    .replace(timeNeedle,"v_time time := TIME '16:00';");
}
const iso="extract(isodow FROM current_date)::int";
const weekday=generate("weekday","current_date + ((8-("+iso+"))%7)");
const weekend=generate("weekend","current_date + ((6-("+iso+")+7)%7)");
const destination=resolve(process.argv[2]||"/tmp/edusentia-smart-reminder-synthetic-clock.sql");
writeFileSync(destination,"-- SYNTHETIC TEMPORARY QA ONLY. NEVER SHIP OR MIGRATE.\n"+weekday+"\n"+weekend+"\n");
console.log("SMART_REMINDER_SYNTHETIC_WEEKDAY_AND_WEEKEND_CLOCK_READY");

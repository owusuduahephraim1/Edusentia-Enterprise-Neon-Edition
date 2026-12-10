// Pure preflight validation for permanent short student IDs in encrypted
// school restore packages. No database, network, or R2 operations here.
// Call BEFORE user reconciliation, pre-restore backup, and destructive clear.
const SCHOOL=/^[A-Z]{3}[0-9]{2}(?:-[0-9]{2,6})?$/;
const PREFIX=/^[A-Z0-9]{1,12}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX=999999999;
function reject(){throw Error("Permanent student admission archive integrity failed");}

export function assertPermanentStudentAliasRestoreInventory(tables,existingPublicSchoolCode){
  const code=String(existingPublicSchoolCode||"");
  const schoolRows=tables?.school_settings;
  if(!Array.isArray(schoolRows)||schoolRows.length!==1)reject();
  const archivedCode=String(schoolRows[0]?.public_school_code||"");
  // Never convert a legacy school's historical identity into a short-code school.
  if(archivedCode!==code)reject();
  if(!code)return true;
  if(!SCHOOL.test(code))reject();

  const sequences=tables?.student_public_alias_sequences;
  const aliases=tables?.student_public_aliases;
  if(!Array.isArray(sequences)||!Array.isArray(aliases))reject();

  const highWatermarks=new Map();
  for(const s of sequences){
    const prefix=s?.class_prefix,serial=s?.last_number;
    if(typeof prefix!=="string"||!PREFIX.test(prefix)
      ||typeof serial!=="number"||!Number.isInteger(serial)||serial<0||serial>MAX
      ||s?.last_number===null||s?.last_number===undefined
      ||highWatermarks.has(prefix))reject();
    highWatermarks.set(prefix,serial);
  }

  const seenStudents=new Set(),seenNumbers=new Set();
  for(const a of aliases){
    const prefix=a?.class_prefix,serial=a?.serial_no;
    const studentId=a?.student_id,number=a?.public_admission_no;
    if(typeof prefix!=="string"||!PREFIX.test(prefix)
      ||typeof studentId!=="string"||!UUID.test(studentId)
      ||typeof number!=="string"
      ||a?.school_code!==code
      ||typeof serial!=="number"||!Number.isInteger(serial)||serial<1||serial>MAX
      ||a?.serial_no===null||a?.serial_no===undefined
      ||number!==code+"-STU-"+prefix+String(serial)
      ||!highWatermarks.has(prefix)||highWatermarks.get(prefix)<serial
      ||seenStudents.has(studentId.toLowerCase())||seenNumbers.has(number))reject();
    seenStudents.add(studentId.toLowerCase());
    seenNumbers.add(number);
  }
  return true;
}

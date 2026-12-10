/**
 * Streaming AES-256-GCM wrapper for an isolated tenant full PostgreSQL custom-format dump.
 * Format: EDPG01 (6 bytes) | random 12-byte IV | ciphertext | 16-byte tag.
 *
 * This codec does not run pg_dump/pg_restore or use production credentials.
 * The calling, separately reviewed executor must:
 *  - obtain a cryptographically random 32-byte key from a secret manager;
 *  - use only a verified isolated recovery target and pg_restore --single-transaction;
 *  - authenticate the complete archive before streaming it to a restore client;
 *  - independently validate its source, schema and protected R2 inventory.
 *
 * Do NOT treat this as a full Edusentia recovery certificate or a replacement
 * for the existing NISB2 portable backup file.
 */
import {createCipheriv,createDecipheriv,createHash,randomBytes} from "node:crypto";
import {open,link,unlink,stat} from "node:fs/promises";
import {createReadStream,createWriteStream} from "node:fs";
import {Writable,Transform} from "node:stream";
import {pipeline} from "node:stream/promises";
import {dirname,basename,join} from "node:path";

const MAGIC=Buffer.from("EDPG01","ascii");
const HEADER_LENGTH=MAGIC.length+12;
const TAG_LENGTH=16;
const MAX_ARCHIVE_BYTES=8*1024*1024*1024;

export class FullPgEnvelopeError extends Error{
 constructor(code){super(code);this.code=code;this.name="FullPgEnvelopeError";}
}
const fail=code=>{throw new FullPgEnvelopeError(code);};
function keyBytes(keyHex){
 if(typeof keyHex!=="string"||!/^[a-f0-9]{64}$/i.test(keyHex))
  fail("FULL_PG_32_BYTE_KEY_REQUIRED");
 return Buffer.from(keyHex,"hex");
}
function hashTap(hasher){
 return new Transform({
  transform(chunk,encoding,callback){
   hasher.update(chunk);
   callback(null,chunk);
  }
 });
}
function rejectLarge(maxBytes){
 let count=0;
 return new Transform({
  transform(chunk,encoding,callback){
   count+=chunk.length;
   if(count>maxBytes)callback(new FullPgEnvelopeError("FULL_PG_ARCHIVE_TOO_LARGE"));
   else callback(null,chunk);
  }
 });
}
function sink(){
 return new Writable({write(_chunk,_encoding,callback){callback();}});
}
function requirePath(file){
 if(typeof file!=="string"||!file||file.includes("\0")||file.includes("\n"))
  fail("FULL_PG_ARCHIVE_PATH_INVALID");
 return file;
}
async function digestFile(file){
 const hash=createHash("sha256");
 await pipeline(createReadStream(file),hashTap(hash),sink());
 return hash.digest("hex");
}
async function metadata(file){
 requirePath(file);
 const fh=await open(file,"r");
 try{
  const size=(await fh.stat()).size;
  if(!Number.isSafeInteger(size)||size<=HEADER_LENGTH+TAG_LENGTH||
     size>MAX_ARCHIVE_BYTES+HEADER_LENGTH+TAG_LENGTH)
   fail("FULL_PG_ENVELOPE_SIZE_INVALID");
  const header=Buffer.alloc(HEADER_LENGTH);
  const tail=Buffer.alloc(TAG_LENGTH);
  if((await fh.read(header,0,header.length,0)).bytesRead!==header.length ||
     (await fh.read(tail,0,tail.length,size-TAG_LENGTH)).bytesRead!==tail.length ||
     !header.subarray(0,MAGIC.length).equals(MAGIC))
   fail("FULL_PG_ENVELOPE_FORMAT_INVALID");
  return {size,iv:header.subarray(MAGIC.length),tag:tail,
   fileStart:HEADER_LENGTH,fileEnd:size-TAG_LENGTH-1};
 }finally{await fh.close();}
}
function sanitized(error){
 if(error instanceof FullPgEnvelopeError)return error;
 return new FullPgEnvelopeError("FULL_PG_ENVELOPE_PROCESSING_FAILED");
}

/**
 * Writes only ciphertext to a private temporary file, then hard-links the
 * verified complete file to outputPath without overwriting an existing backup.
 */
export async function sealFullPgStream({input,outputPath,keyHex,verifySourceCompleted}={}){
 const key=keyBytes(keyHex);
 requirePath(outputPath);
 if(!input||typeof input.pipe!=="function")fail("FULL_PG_SOURCE_STREAM_REQUIRED");
 const iv=randomBytes(12),header=Buffer.concat([MAGIC,iv]);
 const temp=join(dirname(outputPath),"."+basename(outputPath)+
   ".partial-"+randomBytes(8).toString("hex"));
 let published=false,completed=false,plainBytes=0;
 const plainHash=createHash("sha256");
 const counter=new Transform({transform(chunk,encoding,callback){
  plainBytes+=chunk.length;
  if(plainBytes>MAX_ARCHIVE_BYTES)
   callback(new FullPgEnvelopeError("FULL_PG_ARCHIVE_TOO_LARGE"));
  else callback(null,chunk);
 }});
 try{
  const created=await open(temp,"wx",0o600);
  try{await created.write(header,0,header.length,0);}
  finally{await created.close();}
  const cipher=createCipheriv("aes-256-gcm",key,iv);
  await pipeline(input,counter,hashTap(plainHash),cipher,
   createWriteStream(temp,{flags:"r+",start:HEADER_LENGTH,mode:0o600}));
  if(!plainBytes)fail("FULL_PG_ARCHIVE_EMPTY");
  // A pg_dump process can exit nonzero after emitting a well-formed prefix.
  // Never publish an authenticated envelope unless its source process exited 0.
  if(verifySourceCompleted!==undefined){
   if(typeof verifySourceCompleted!=="function")fail("FULL_PG_SOURCE_COMPLETION_CHECK_INVALID");
   await verifySourceCompleted();
  }
  const tag=cipher.getAuthTag();
  const fh=await open(temp,"r+");
  try{
   const size=(await fh.stat()).size;
   await fh.write(tag,0,tag.length,size);
   await fh.sync();
  }finally{await fh.close();}
  // link is atomic and refuses destination collisions (rename overwrites).
  await link(temp,outputPath);
  published=true;
  const result={
   format:"EDPG01",
   unencryptedSourceSha256:plainHash.digest("hex"),
   encryptedArtifactSha256:await digestFile(outputPath),
   unencryptedSourceBytes:plainBytes,
   encryptedArtifactBytes:(await stat(outputPath)).size,
   containsR2Files:false,
   productionDatabaseRestored:false,
   realRestorationCertified:false
  };
  completed=true;
  return result;
 }catch(error){throw sanitized(error);}
 finally{
  await unlink(temp).catch(()=>{});
  // Only a new file published by this invocation may be cleaned up.
  // An earlier existing destination is never unlinked.
  if(published && !completed)await unlink(outputPath).catch(()=>{});
 }
}

/**
 * First-pass authentication discards every decrypted byte. The second pass,
 * if the caller explicitly requests it, can stream to a single-transaction
 * restore process. Its hash is compared with the verified first pass.
 */
export async function authenticateFullPgArchive({encryptedPath,keyHex}={}){
 const key=keyBytes(keyHex),meta=await metadata(encryptedPath);
 const hash=createHash("sha256");let byteCount=0;
 try{
  const decipher=createDecipheriv("aes-256-gcm",key,meta.iv);
  decipher.setAuthTag(meta.tag);
  const track=new Transform({transform(chunk,encoding,callback){
   byteCount+=chunk.length;
   if(byteCount>MAX_ARCHIVE_BYTES)
    callback(new FullPgEnvelopeError("FULL_PG_ARCHIVE_TOO_LARGE"));
   else callback(null,chunk);
  }});
  await pipeline(createReadStream(encryptedPath,
    {start:meta.fileStart,end:meta.fileEnd}),decipher,
    track,hashTap(hash),sink());
  if(byteCount===0)fail("FULL_PG_ARCHIVE_EMPTY");
  return {
   format:"EDPG01",authenticated:true,
   plaintextSha256:hash.digest("hex"),
   plaintextBytes:byteCount,
   artifactSha256:await digestFile(encryptedPath),
   realRestorationCertified:false
  };
 }catch(error){throw sanitized(error);}
}

/**
 * Input must be authenticated in a previous pass. Re-reads the same file
 * and enforces a second digest. Callers MUST use a disposable isolated target
 * and single-transaction pg_restore because authentication fails at stream end
 * and a maliciously modified file could otherwise emit untrusted bytes.
 */
export async function unsealVerifiedFullPgToWritable({
 encryptedPath,keyHex,verified,writable
}={}){
 const key=keyBytes(keyHex);
 if(!verified||verified.authenticated!==true||verified.format!=="EDPG01"||
    typeof verified.artifactSha256!=="string"||
    !/^[a-f0-9]{64}$/i.test(verified.artifactSha256)||
    typeof verified.plaintextSha256!=="string"||
    !/^[a-f0-9]{64}$/i.test(verified.plaintextSha256))
  fail("FULL_PG_AUTHENTICATION_REQUIRED");
 if(!writable||typeof writable.write!=="function")
  fail("FULL_PG_DESTINATION_STREAM_REQUIRED");
 const before=await digestFile(encryptedPath);
 if(before!==verified.artifactSha256)
  fail("FULL_PG_ARTIFACT_CHANGED_AFTER_VERIFY");
 const meta=await metadata(encryptedPath),hash=createHash("sha256");
 try{
  const decipher=createDecipheriv("aes-256-gcm",key,meta.iv);
  decipher.setAuthTag(meta.tag);
  await pipeline(createReadStream(encryptedPath,{start:meta.fileStart,end:meta.fileEnd}),
    decipher,rejectLarge(MAX_ARCHIVE_BYTES),hashTap(hash),writable);
  if(hash.digest("hex")!==verified.plaintextSha256)
   fail("FULL_PG_SECOND_PASS_HASH_MISMATCH");
  return {authenticatedTwice:true,
   realRestorationCertified:false,plaintextArchiveDelivered:true};
 }catch(error){throw sanitized(error);}
}

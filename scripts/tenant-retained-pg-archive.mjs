import {createHash, createHmac, timingSafeEqual} from "node:crypto";
import {open, unlink} from "node:fs/promises";
import {tenantObjectPrefix, tenantDatabaseForCode} from "./tenant-recovery-scope.mjs";
import {authenticateFullPgArchive} from "./tenant-full-pg-archive-envelope.mjs";

const chunkBytes = 8 * 1024 * 1024;
const maxBytes = 8 * 1024 ** 3 + 34;
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

function archiveScope({tenantId, tenantCode, databaseName, runId}) {
  if (tenantDatabaseForCode(tenantCode) !== databaseName ||
      !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(runId)) {
    throw new Error("Invalid retained archive identity");
  }
  return tenantObjectPrefix(tenantId) + "pg-archives/v1/" + runId + "/";
}

function signature(payload, manifestKey, archiveKey) {
  if (![manifestKey, archiveKey].every(key => /^[0-9a-f]{64}$/i.test(key)) ||
      manifestKey.toLowerCase() === archiveKey.toLowerCase()) {
    throw new Error("Independent archive and manifest keys required");
  }
  return createHmac("sha256", Buffer.from(manifestKey, "hex")).update(payload).digest("hex");
}

export async function retainPgArchive({identity, file, store, manifestKey, archiveKey, capturedAt}) {
  const prefix = archiveScope(identity);
  signature("", manifestKey, archiveKey);
  if (!Number.isFinite(Date.parse(capturedAt))) throw new Error("Capture time required");
  const proof = await authenticateFullPgArchive({encryptedPath: file, keyHex: archiveKey});
  const handle = await open(file, "r");
  const chunks = [];
  const hash = createHash("sha256");
  try {
    const {size} = await handle.stat();
    for (let offset = 0; offset < size; offset += chunkBytes) {
      const bytes = Buffer.alloc(Math.min(chunkBytes, size - offset));
      if ((await handle.read(bytes, 0, bytes.length, offset)).bytesRead !== bytes.length)
        throw new Error("Incomplete archive read");
      hash.update(bytes);
      const checksum = digest(bytes);
      const key = prefix + checksum;
      await store.putNew(key, bytes);
      if (digest(await store.get(key)) !== checksum) throw new Error("Archive readback mismatch");
      chunks.push(checksum);
    }
    if (hash.digest("hex") !== proof.artifactSha256) throw new Error("Archive changed during upload");
    const payload = JSON.stringify({format:1, identity, capturedAt, size, chunks, sha256:proof.artifactSha256});
    const manifest = Buffer.from(JSON.stringify({payload, mac:signature(payload, manifestKey, archiveKey)}));
    await store.putNew(prefix + "manifest.json", manifest);
    if (!manifest.equals(await store.get(prefix + "manifest.json"))) throw new Error("Manifest readback mismatch");
  } finally {
    await handle.close();
  }
}

// The reader requires only the recovery store and keys. It never opens a source connection.
export async function retrievePgArchive({identity, file, store, manifestKey, archiveKey}) {
  const prefix = archiveScope(identity);
  const raw = await store.get(prefix + "manifest.json");
  if (raw.length > 150000) throw new Error("Oversized archive manifest");
  const {payload, mac} = JSON.parse(Buffer.from(raw).toString("utf8"));
  const expected = signature(payload, manifestKey, archiveKey);
  if (!/^[a-f0-9]{64}$/.test(mac) || !timingSafeEqual(Buffer.from(mac), Buffer.from(expected)))
    throw new Error("Archive manifest authentication failed");
  const m = JSON.parse(payload);
  if (m.format !== 1 || !Object.keys(identity).every(k => m.identity[k] === identity[k]) ||
      !Number.isSafeInteger(m.size) || m.size <= 34 || m.size > maxBytes ||
      !Array.isArray(m.chunks) || m.chunks.length !== Math.ceil(m.size / chunkBytes) ||
      !m.chunks.every(h => /^[a-f0-9]{64}$/.test(h))) throw new Error("Invalid archive manifest");
  const handle = await open(file, "wx", 0o600);
  let complete = false;
  try {
    for (const [index, checksum] of m.chunks.entries()) {
      const bytes = await store.get(prefix + checksum);
      if (bytes.length !== Math.min(chunkBytes, m.size - index * chunkBytes) || digest(bytes) !== checksum)
        throw new Error("Retained archive chunk mismatch");
      await handle.writeFile(bytes);
    }
    await handle.sync();
    const proof = await authenticateFullPgArchive({encryptedPath:file, keyHex:archiveKey});
    if (proof.artifactSha256 !== m.sha256) throw new Error("Retained envelope mismatch");
    complete = true;
    return {proof, capturedAt:m.capturedAt};
  } finally {
    await handle.close();
    if (!complete) await unlink(file);
  }
}

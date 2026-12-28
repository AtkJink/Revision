import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { get, list, put } from "@vercel/blob";
import { LearnerSet } from "@/types/revision";

export interface StoredAccountRecord {
  username: string;
  passwordSalt: string;
  passwordHash: string;
  sets: LearnerSet[];
  deletedSetIds: Record<string, string>;
  updatedAt: string;
}

export type StorageBackendKind = "vercel-blob" | "upstash-redis" | "local-file" | "unconfigured";

function findBlobConfig(): {
  token?: string;
  storeId?: string;
  hasOidcStore?: boolean;
} | null {
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    return { token: process.env.BLOB_READ_WRITE_TOKEN };
  }
  const prefixedTokenKey = Object.keys(process.env).find(
    (k) => k.endsWith("_BLOB_READ_WRITE_TOKEN") && Boolean(process.env[k])
  );
  if (prefixedTokenKey) {
    return { token: process.env[prefixedTokenKey] };
  }
  if (process.env.BLOB_STORE_ID) {
    return { storeId: process.env.BLOB_STORE_ID, hasOidcStore: true };
  }
  const prefixedStoreKey = Object.keys(process.env).find(
    (k) => k.endsWith("_BLOB_STORE_ID") && Boolean(process.env[k])
  );
  if (prefixedStoreKey) {
    return { storeId: process.env[prefixedStoreKey], hasOidcStore: true };
  }
  return null;
}

function getRedisCreds(): { url: string; token: string } {
  if (
    process.env.UPSTASH_REDIS_REST_URL &&
    process.env.UPSTASH_REDIS_REST_TOKEN
  ) {
    return {
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN,
    };
  }
  if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
    return {
      url: process.env.KV_REST_API_URL,
      token: process.env.KV_REST_API_TOKEN,
    };
  }
  const urlKey = Object.keys(process.env).find(
    (k) =>
      (k.endsWith("_REDIS_REST_URL") || k.endsWith("_KV_REST_API_URL")) &&
      Boolean(process.env[k])
  );
  if (urlKey) {
    const prefix = urlKey.replace(/(REDIS_REST_URL|KV_REST_API_URL)$/, "");
    const tokenVal =
      process.env[`${prefix}REDIS_REST_TOKEN`] ||
      process.env[`${prefix}KV_REST_API_TOKEN`] ||
      "";
    if (tokenVal) {
      return { url: process.env[urlKey] || "", token: tokenVal };
    }
  }
  return { url: "", token: "" };
}

export function detectStorageBackend(): StorageBackendKind {
  if (findBlobConfig()) {
    return "vercel-blob";
  }
  const redis = getRedisCreds();
  if (redis.url && redis.token) {
    return "upstash-redis";
  }
  if (!process.env.VERCEL || process.env.NODE_ENV !== "production") {
    return "local-file";
  }
  return "unconfigured";
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
}

export function hashPassword(password: string, salt?: string) {
  const actualSalt = salt || randomBytes(16).toString("hex");
  const derived = scryptSync(password, actualSalt, 64).toString("hex");
  return { salt: actualSalt, hash: derived };
}

export function verifyPassword(
  password: string,
  salt: string,
  expectedHash: string
): boolean {
  const derivedBuf = scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, "hex");
  if (derivedBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(derivedBuf, expectedBuf);
}

/**
 * Encrypts vault JSON using AES-256-GCM so study data stays private
 * regardless of whether the user configured a Public or Private Vercel Blob store.
 */
function getVaultCipherKey(usernameSlug: string): Buffer {
  const secretSeed =
    process.env.SYNC_ENCRYPTION_SECRET ||
    process.env.BLOB_READ_WRITE_TOKEN ||
    process.env.BLOB_STORE_ID ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    process.env.GEMINI_API_KEY ||
    "revision-local-dev-key";
  return createHash("sha256")
    .update(`revision-vault-v1:${usernameSlug}:${secretSeed}`)
    .digest();
}

function encryptVaultPayload(usernameSlug: string, record: StoredAccountRecord): string {
  const key = getVaultCipherKey(usernameSlug);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plaintext = JSON.stringify(record);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ct: encrypted.toString("base64"),
  });
}

function decryptVaultPayload(
  usernameSlug: string,
  rawPayload: string
): StoredAccountRecord {
  const parsed = JSON.parse(rawPayload) as {
    v?: number;
    iv?: string;
    tag?: string;
    ct?: string;
    username?: string;
  };

  // Unencrypted fallback
  if (parsed.username && !parsed.ct) {
    return parsed as unknown as StoredAccountRecord;
  }

  if (!parsed.iv || !parsed.tag || !parsed.ct) {
    throw new Error("Corrupted account vault payload.");
  }

  const key = getVaultCipherKey(usernameSlug);
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(parsed.iv, "base64")
  );
  decipher.setAuthTag(Buffer.from(parsed.tag, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(parsed.ct, "base64")),
    decipher.final(),
  ]).toString("utf8");

  return JSON.parse(decrypted) as StoredAccountRecord;
}

// --- Backend 1: Vercel Blob (supports both Private and Public stores) ---
async function readFromVercelBlob(
  usernameSlug: string
): Promise<StoredAccountRecord | null> {
  const blobCfg = findBlobConfig();
  const pathname = `revision-accounts/${usernameSlug}.enc.json`;
  const listed = await list({
    prefix: pathname,
    limit: 5,
    token: blobCfg?.token,
    storeId: blobCfg?.storeId,
  });
  const exact = listed.blobs.find((b) => b.pathname === pathname);
  if (!exact) return null;

  // Try private origin read first; fall back to cache-busted URL if store is public
  try {
    const priv = await get(exact.url, {
      access: "private",
      useCache: false,
      token: blobCfg?.token,
      storeId: blobCfg?.storeId,
    });
    if (priv && priv.statusCode === 200 && priv.stream) {
      const text = await new Response(priv.stream).text();
      return decryptVaultPayload(usernameSlug, text);
    }
  } catch {
    // Public store fallback
  }

  const sep = exact.downloadUrl.includes("?") ? "&" : "?";
  const res = await fetch(`${exact.downloadUrl}${sep}ts=${Date.now()}`, {
    cache: "no-store",
  });
  if (!res.ok) return null;
  const text = await res.text();
  return decryptVaultPayload(usernameSlug, text);
}

async function writeToVercelBlob(
  usernameSlug: string,
  record: StoredAccountRecord
): Promise<void> {
  const blobCfg = findBlobConfig();
  const pathname = `revision-accounts/${usernameSlug}.enc.json`;
  const encrypted = encryptVaultPayload(usernameSlug, record);

  try {
    await put(pathname, encrypted, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
      cacheControlMaxAge: 60,
      token: blobCfg?.token,
      storeId: blobCfg?.storeId,
    });
  } catch {
    await put(pathname, encrypted, {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
      cacheControlMaxAge: 60,
      token: blobCfg?.token,
      storeId: blobCfg?.storeId,
    });
  }
}

// --- Backend 2: Upstash Redis / Vercel KV ---

async function readFromRedis(
  usernameSlug: string
): Promise<StoredAccountRecord | null> {
  const { url, token } = getRedisCreds();
  const key = `revision:account:${usernameSlug}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(["GET", key]),
    cache: "no-store",
  });
  if (!res.ok) throw new Error("Failed to read from Redis sync store.");
  const data = (await res.json()) as { result?: string | null };
  if (!data.result) return null;
  return decryptVaultPayload(usernameSlug, data.result);
}

async function writeToRedis(
  usernameSlug: string,
  record: StoredAccountRecord
): Promise<void> {
  const { url, token } = getRedisCreds();
  const key = `revision:account:${usernameSlug}`;
  const encrypted = encryptVaultPayload(usernameSlug, record);
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(["SET", key, encrypted]),
    cache: "no-store",
  });
  if (!res.ok) throw new Error("Failed to save to Redis sync store.");
}

// --- Backend 3: Local Dev File Fallback ---
const LOCAL_VAULT_FILE = path.join(process.cwd(), ".local-sync-vault.json");

async function readFromLocalFile(
  usernameSlug: string
): Promise<StoredAccountRecord | null> {
  try {
    const raw = await fs.readFile(LOCAL_VAULT_FILE, "utf8");
    const map = JSON.parse(raw) as Record<string, string>;
    if (!map[usernameSlug]) return null;
    return decryptVaultPayload(usernameSlug, map[usernameSlug]);
  } catch {
    return null;
  }
}

async function writeToLocalFile(
  usernameSlug: string,
  record: StoredAccountRecord
): Promise<void> {
  let map: Record<string, string> = {};
  try {
    const raw = await fs.readFile(LOCAL_VAULT_FILE, "utf8");
    map = JSON.parse(raw) as Record<string, string>;
  } catch {
    map = {};
  }
  map[usernameSlug] = encryptVaultPayload(usernameSlug, record);
  await fs.writeFile(LOCAL_VAULT_FILE, JSON.stringify(map, null, 2), "utf8");
}

// --- Unified Read / Write ---
export async function loadAccountRecord(
  usernameSlug: string
): Promise<StoredAccountRecord | null> {
  const backend = detectStorageBackend();
  if (backend === "vercel-blob") return readFromVercelBlob(usernameSlug);
  if (backend === "upstash-redis") return readFromRedis(usernameSlug);
  if (backend === "local-file") return readFromLocalFile(usernameSlug);
  throw new Error("CLOUD_STORAGE_UNCONFIGURED");
}

export async function saveAccountRecord(
  usernameSlug: string,
  record: StoredAccountRecord
): Promise<void> {
  const backend = detectStorageBackend();
  if (backend === "vercel-blob") return writeToVercelBlob(usernameSlug, record);
  if (backend === "upstash-redis") return writeToRedis(usernameSlug, record);
  if (backend === "local-file") return writeToLocalFile(usernameSlug, record);
  throw new Error("CLOUD_STORAGE_UNCONFIGURED");
}

/**
 * Timestamp- and deletion-aware two-way merge between Desktop & Mobile learner sets.
 */
export function mergeLearnerSets(
  cloudSets: LearnerSet[],
  cloudDeleted: Record<string, string>,
  clientSets: LearnerSet[],
  clientDeleted: Record<string, string>
): { sets: LearnerSet[]; deletedSetIds: Record<string, string> } {
  const mergedDeleted: Record<string, string> = { ...cloudDeleted };
  for (const [id, ts] of Object.entries(clientDeleted || {})) {
    if (!mergedDeleted[id] || ts > mergedDeleted[id]) {
      mergedDeleted[id] = ts;
    }
  }

  const byId = new Map<string, LearnerSet>();

  for (const s of [...cloudSets, ...clientSets]) {
    if (!s?.id) continue;
    const deletedAt = mergedDeleted[s.id];
    if (deletedAt && deletedAt >= (s.updatedAt || "")) {
      continue;
    }
    const existing = byId.get(s.id);
    if (!existing || (s.updatedAt || "") >= (existing.updatedAt || "")) {
      byId.set(s.id, s);
      // If re-saved after deletion timestamp, clear deletion tombstone
      if (deletedAt && (s.updatedAt || "") > deletedAt) {
        delete mergedDeleted[s.id];
      }
    }
  }

  const mergedList = Array.from(byId.values()).sort((a, b) =>
    (b.updatedAt || "").localeCompare(a.updatedAt || "")
  );

  return { sets: mergedList, deletedSetIds: mergedDeleted };
}

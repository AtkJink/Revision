import { networkInterfaces } from "node:os";
import { NextRequest, NextResponse } from "next/server";
import {
  detectStorageBackend,
  hashPassword,
  loadAccountRecord,
  mergeLearnerSets,
  normalizeUsername,
  saveAccountRecord,
  verifyPassword,
} from "@/lib/cloud-vault";
import { LearnerSet } from "@/types/revision";

export const maxDuration = 60;

function getLanUrls(req: NextRequest): string[] {
  if (process.env.VERCEL) return [];
  const hostHeader = req.headers.get("host") || "localhost:3000";
  const port = hostHeader.includes(":") ? hostHeader.split(":")[1] : "3000";
  const nets = networkInterfaces();
  const urls: string[] = [];

  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === "IPv4" && !net.internal) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  return urls;
}

export async function GET(req: NextRequest) {
  const backend = detectStorageBackend();
  return NextResponse.json({
    configured: backend !== "unconfigured",
    backend,
    lanUrls: backend === "local-file" ? getLanUrls(req) : [],
  });
}

export async function POST(req: NextRequest) {
  try {
    const backend = detectStorageBackend();
    if (backend === "unconfigured") {
      return NextResponse.json(
        {
          error:
            "Cloud storage is not connected on Vercel yet. Open your Vercel Project → Storage → Create Database → select 'Blob' (Free) → Connect & Redeploy.",
          code: "CLOUD_STORAGE_UNCONFIGURED",
        },
        { status: 503 }
      );
    }

    const body = await req.json();
    const {
      action,
      username,
      password,
      sets = [],
      deletedSetIds = {},
    } = body as {
      action?: "register" | "login" | "sync";
      username?: string;
      password?: string;
      sets?: LearnerSet[];
      deletedSetIds?: Record<string, string>;
    };

    const slug = normalizeUsername(username || "");
    if (!slug || slug.length < 3) {
      return NextResponse.json(
        {
          error:
            "Username must be at least 3 characters (letters, numbers, - or _).",
        },
        { status: 400 }
      );
    }

    if (!password || password.length < 4) {
      return NextResponse.json(
        { error: "Passcode / password must be at least 4 characters." },
        { status: 400 }
      );
    }

    const existing = await loadAccountRecord(slug);

    if (action === "register") {
      if (existing) {
        return NextResponse.json(
          {
            error: `Username "${slug}" already exists. Switch to Sign In if this is your account.`,
          },
          { status: 409 }
        );
      }

      const { salt, hash } = hashPassword(password);
      const now = new Date().toISOString();
      const record = {
        username: slug,
        passwordSalt: salt,
        passwordHash: hash,
        sets: Array.isArray(sets) ? sets : [],
        deletedSetIds: deletedSetIds || {},
        updatedAt: now,
      };

      await saveAccountRecord(slug, record);

      return NextResponse.json({
        username: slug,
        sets: record.sets,
        deletedSetIds: record.deletedSetIds,
        syncedAt: now,
      });
    }

    // "login" or "sync"
    if (!existing) {
      return NextResponse.json(
        {
          error: `Account "${slug}" was not found. Check spelling or create the account first.`,
        },
        { status: 404 }
      );
    }

    const valid = verifyPassword(
      password,
      existing.passwordSalt,
      existing.passwordHash
    );
    if (!valid) {
      return NextResponse.json(
        { error: "Incorrect password for this account." },
        { status: 401 }
      );
    }

    const merged = mergeLearnerSets(
      existing.sets || [],
      existing.deletedSetIds || {},
      Array.isArray(sets) ? sets : [],
      deletedSetIds || {}
    );

    const now = new Date().toISOString();
    const updatedRecord = {
      ...existing,
      sets: merged.sets,
      deletedSetIds: merged.deletedSetIds,
      updatedAt: now,
    };

    await saveAccountRecord(slug, updatedRecord);

    return NextResponse.json({
      username: slug,
      sets: merged.sets,
      deletedSetIds: merged.deletedSetIds,
      syncedAt: now,
    });
  } catch (error) {
    console.error("sync error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to sync account.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

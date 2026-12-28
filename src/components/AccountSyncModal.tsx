"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  authenticateOrSyncAccount,
  exportSetsAsJsonBlob,
  getSyncStatus,
  importSetsFromJsonString,
  loadAccountSession,
  saveAccountSession,
  SyncAccountSession,
  syncAccountNow,
  SyncState,
} from "@/lib/storage";
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Download,
  LogOut,
  RefreshCw,
  Upload,
  User,
  X,
} from "lucide-react";

interface AccountSyncButtonProps {
  onSynced?: () => void;
}

export function AccountSyncButton({ onSynced }: AccountSyncButtonProps) {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState<SyncAccountSession | null>(null);
  const [syncState, setSyncState] = useState<SyncState>("idle");
  const [syncError, setSyncError] = useState<string | null>(null);

  // Storage health check
  const [cloudConfigured, setCloudConfigured] = useState<boolean | null>(null);
  const [backendType, setBackendType] = useState<string | null>(null);
  const [lanUrls, setLanUrls] = useState<string[]>([]);

  // Form state
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const existing = loadAccountSession();
      setSession(existing);
      const current = getSyncStatus();
      setSyncState(current.state);
      setSyncError(current.error);

      if (existing) {
        syncAccountNow()
          .then(() => {
            setSession(loadAccountSession());
            onSynced?.();
          })
          .catch(() => {});
      }
    });

    function handleStatusEvent(e: Event) {
      const detail = (
        e as CustomEvent<{ state: SyncState; error: string | null }>
      ).detail;
      setSyncState(detail.state);
      setSyncError(detail.error);
      setSession(loadAccountSession());
    }

    function handleVisibility() {
      if (document.visibilityState === "visible" && loadAccountSession()) {
        syncAccountNow()
          .then(() => {
            setSession(loadAccountSession());
            onSynced?.();
          })
          .catch(() => {});
      }
    }

    window.addEventListener("revision:sync-status", handleStatusEvent);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("revision:sync-status", handleStatusEvent);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [onSynced]);

  useEffect(() => {
    if (!open || cloudConfigured !== null) return;
    fetch("/api/sync")
      .then((r) => r.json())
      .then(
        (d: { configured?: boolean; backend?: string; lanUrls?: string[] }) => {
          setCloudConfigured(Boolean(d.configured));
          setBackendType(d.backend || null);
          setLanUrls(Array.isArray(d.lanUrls) ? d.lanUrls : []);
        }
      )
      .catch(() => setCloudConfigured(false));
  }, [open, cloudConfigured]);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password.trim() || submitting) return;
    setSubmitting(true);
    setNotice(null);
    setSyncError(null);

    try {
      await authenticateOrSyncAccount(authMode, username, password);
      setSession(loadAccountSession());
      setUsername("");
      setPassword("");
      setNotice(
        authMode === "register"
          ? "Account created! Your sets are now synced across desktop & mobile."
          : "Signed in and synced all learner sets!"
      );
      onSynced?.();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleManualSync() {
    setSubmitting(true);
    setNotice(null);
    try {
      await syncAccountNow();
      setSession(loadAccountSession());
      setNotice("All learner sets synced with cloud.");
      onSynced?.();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "Sync failed.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleSignOut() {
    saveAccountSession(null);
    setSession(null);
    setNotice("Signed out on this device. Local sets remain stored in browser.");
  }

  function handleExportFile() {
    const blob = exportSetsAsJsonBlob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `revision-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const merged = importSetsFromJsonString(text);
      setNotice(`Imported backup (${merged.length} total learner sets).`);
      onSynced?.();
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : "Could not read backup file."
      );
    } finally {
      e.target.value = "";
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setNotice(null);
          setOpen(true);
        }}
        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
          session
            ? syncState === "error"
              ? "border-rose-500/40 bg-rose-500/15 text-rose-200"
              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20"
            : "border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-zinc-600 hover:bg-zinc-800"
        }`}
      >
        {syncState === "syncing" ? (
          <RefreshCw className="h-3.5 w-3.5 animate-spin text-indigo-300" />
        ) : session ? (
          <Cloud className="h-3.5 w-3.5 text-emerald-400" />
        ) : (
          <User className="h-3.5 w-3.5 text-indigo-400" />
        )}
        <span className="max-w-[96px] truncate sm:max-w-none">
          {session ? `@${session.username}` : "Sync / Account"}
        </span>
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl sm:rounded-3xl"
            >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                  <Cloud className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-zinc-100">
                    Desktop &amp; Mobile Sync
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Access your learner sets &amp; progress on any device
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-xl p-2 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {backendType === "local-file" && (
              <div className="mt-4 rounded-2xl border border-indigo-500/30 bg-indigo-500/10 p-4 text-xs leading-relaxed text-indigo-200">
                <p className="font-bold text-indigo-100">
                  Private PC Sync Active (No Public Cloud Needed)
                </p>
                <p className="mt-1 text-indigo-200/90">
                  Your account &amp; sets are stored privately on your PC in{" "}
                  <code className="rounded bg-indigo-950/80 px-1.5 py-0.5 font-mono text-[11px]">
                    .local-sync-vault.json
                  </code>
                  . Sign in with the same username &amp; passcode on your phone
                  over the same Wi-Fi (or Tailscale).
                </p>
                {lanUrls.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-indigo-300">
                      Open on phone:
                    </span>
                    {lanUrls.map((u) => (
                      <code
                        key={u}
                        className="rounded-lg border border-indigo-400/30 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-100 select-all"
                      >
                        {u}
                      </code>
                    ))}
                  </div>
                )}
              </div>
            )}

            {cloudConfigured === false && (
              <div className="mt-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-200">
                <p className="font-bold text-amber-100">
                  One-time Vercel Setup for Cloud Accounts (Free, 30 seconds):
                </p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-amber-200/90">
                  <li>
                    Open your project on Vercel → click the{" "}
                    <span className="font-semibold">Storage</span> tab.
                  </li>
                  <li>
                    Click <span className="font-semibold">Create Database</span>{" "}
                    → select <span className="font-semibold">Vercel Blob</span>{" "}
                    (or Upstash Redis) → Connect to Project.
                  </li>
                  <li>
                    Redeploy once so Vercel injects the token—then create your
                    username &amp; passcode below!
                  </li>
                </ol>
                <p className="mt-2 text-[11px] text-amber-300/80">
                  You can also transfer sets right now using the Backup File
                  Export / Import section below.
                </p>
              </div>
            )}

            {notice && (
              <div className="mt-4 flex items-start gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>{notice}</span>
              </div>
            )}

            {syncError && (
              <div className="mt-4 flex items-start gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{syncError}</span>
              </div>
            )}

            {session ? (
              <div className="mt-5 space-y-4">
                <div className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs text-zinc-400">Signed in as</p>
                      <p className="text-base font-bold text-zinc-100">
                        @{session.username}
                      </p>
                    </div>
                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                      Auto-Sync On
                    </span>
                  </div>
                  {session.lastSyncedAt && (
                    <p className="mt-2 text-[11px] text-zinc-500">
                      Last synced:{" "}
                      {new Date(session.lastSyncedAt).toLocaleString()}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleManualSync}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${submitting ? "animate-spin" : ""}`}
                    />
                    {submitting ? "Syncing..." : "Sync Now"}
                  </button>

                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-sm font-medium text-zinc-200 hover:bg-zinc-700"
                  >
                    <LogOut className="h-4 w-4" />
                    Sign Out
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleAuthSubmit} className="mt-5 space-y-4">
                <div className="grid grid-cols-2 rounded-xl border border-zinc-800 bg-zinc-950 p-1">
                  <button
                    type="button"
                    onClick={() => setAuthMode("login")}
                    className={`rounded-lg py-2 text-xs font-semibold transition ${
                      authMode === "login"
                        ? "bg-indigo-600 text-white"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMode("register")}
                    className={`rounded-lg py-2 text-xs font-semibold transition ${
                      authMode === "register"
                        ? "bg-indigo-600 text-white"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Username
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. atkjink"
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none sm:text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Passcode / Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 4 characters"
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none sm:text-sm"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-500 disabled:opacity-50"
                >
                  {submitting
                    ? "Connecting..."
                    : authMode === "register"
                    ? "Create Account & Upload Sets"
                    : "Sign In & Sync Sets"}
                </button>
                <p className="text-[11px] leading-relaxed text-zinc-500">
                  Signing in merges your existing sets on this device with your
                  cloud vault using timestamps—nothing gets overwritten.
                </p>
              </form>
            )}

            {/* Direct Backup / File Transfer */}
            <div className="mt-6 border-t border-zinc-800 pt-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Manual Backup File (Export / Import)
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleExportFile}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-xs font-semibold text-zinc-200 hover:border-zinc-700 hover:bg-zinc-800"
                >
                  <Download className="h-3.5 w-3.5 text-indigo-400" />
                  Export .json
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-xs font-semibold text-zinc-200 hover:border-zinc-700 hover:bg-zinc-800"
                >
                  <Upload className="h-3.5 w-3.5 text-emerald-400" />
                  Import .json
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportFile}
                  className="hidden"
                />
              </div>
            </div>
          </div>
        </div>,
          document.body
        )}
    </>
  );
}

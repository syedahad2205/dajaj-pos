"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// ─────────────────────────────────────────────────────────────────────────
// Debounced, change-only autosave for Daily Closing drafts.
//
// - Saves only when the draft differs from what was last saved (a blur or a
//   re-type of the same value costs no Firestore write).
// - Waits `delayMs` after the last edit, so typing across several fields
//   becomes one request instead of one per field.
// - One request at a time; edits made while a save is running are queued and
//   saved next — they are never dropped and never overwritten by the reply.
// - `scope` (e.g. the date) is captured with each edit, so a pending save
//   still goes to the day it was typed on even if the page has moved on.
// - Failed saves keep the draft, retry, and warn before the tab is closed.
// Call `flush()` before anything that relies on the saved data (Save Closing,
// reloading). Call `reset(baseline, scope)` right after loading server data.
// ─────────────────────────────────────────────────────────────────────────

export type AutosaveStatus = "idle" | "pending" | "saving" | "error";

interface Job<T> {
  scope: string;
  value: T;
  json: string;
}

const RETRY_MS = 5000;

export function useAutosave<T>({
  value,
  scope,
  enabled,
  save,
  delayMs = 5000,
}: {
  value: T;
  scope: string;
  enabled: boolean;
  save: (value: T, scope: string) => Promise<void>;
  delayMs?: number;
}) {
  const saveRef = useRef(save);
  saveRef.current = save;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;

  const baselineScope = useRef<string | null>(null);
  const lastSavedJson = useRef<string | null>(null);
  const pending = useRef<Job<T> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const [error, setError] = useState("");

  const json = JSON.stringify(value);

  const clearTimer = () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const runSave = useCallback((): Promise<void> => {
    const run = chain.current.then(async () => {
      const job = pending.current;
      if (!job) return;
      pending.current = null;
      if (job.scope === baselineScope.current && job.json === lastSavedJson.current) {
        setStatus("idle");
        return;
      }
      setStatus("saving");
      try {
        await saveRef.current(job.value, job.scope);
        if (job.scope === baselineScope.current) lastSavedJson.current = job.json;
        setError("");
        setStatus(pending.current ? "pending" : "idle");
      } catch (err) {
        // Keep the unsaved draft (unless a newer edit already replaced it) and retry.
        if (!pending.current) pending.current = job;
        setError(err instanceof Error ? err.message : "Couldn't save.");
        setStatus("error");
        if (!timer.current) {
          timer.current = setTimeout(() => {
            timer.current = null;
            void runSave().catch(() => {});
          }, RETRY_MS);
        }
        throw err;
      }
    });
    chain.current = run.catch(() => {});
    return run;
  }, []);

  // Queue a save whenever the draft changes.
  useEffect(() => {
    if (!enabled || baselineScope.current === null) return;
    if (json === lastSavedJson.current && scopeRef.current === baselineScope.current) {
      // Edited back to what's saved — nothing to write.
      if (pending.current?.scope === scopeRef.current) {
        pending.current = null;
        clearTimer();
        setStatus("idle");
      }
      return;
    }
    pending.current = { scope: scopeRef.current, value, json };
    setStatus("pending");
    clearTimer();
    timer.current = setTimeout(() => {
      timer.current = null;
      void runSave().catch(() => {});
    }, delayMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [json, enabled]);

  /** Save anything pending right now; resolves once it's on the server, throws if it failed. */
  const flush = useCallback(async () => {
    clearTimer();
    await runSave();
  }, [runSave]);

  /** Mark freshly loaded server data as the saved baseline (no save is triggered for it). */
  const reset = useCallback((baseline: T, baselineScopeKey: string) => {
    baselineScope.current = baselineScopeKey;
    lastSavedJson.current = JSON.stringify(baseline);
    if (pending.current?.scope === baselineScopeKey) {
      pending.current = null;
      clearTimer();
    }
    setError("");
    setStatus("idle");
  }, []);

  const dirty = status === "pending" || status === "saving" || status === "error";

  // Save when the tab is hidden (phone locked / app switched); warn before closing with unsaved edits.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden" && pending.current) void flush().catch(() => {});
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!pending.current && !timer.current) return;
      void flush().catch(() => {});
      e.preventDefault();
      e.returnValue = "";
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [flush]);

  // Don't lose a pending edit if the component unmounts (e.g. switching days).
  useEffect(
    () => () => {
      if (pending.current) {
        clearTimer();
        void runSave().catch(() => {});
      }
    },
    [runSave],
  );

  return { status, error, dirty, flush, reset };
}

export function autosaveLabel(status: AutosaveStatus, error: string): string {
  if (status === "pending") return "Unsaved changes…";
  if (status === "saving") return "Saving…";
  if (status === "error") return `Couldn't save — retrying. ${error}`.trim();
  return "";
}

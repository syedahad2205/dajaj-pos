"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Calendar, History, Plus, Trash2 } from "lucide-react";
import { requireFinanceAccess } from "@/lib/roleGuard";
import { firebaseAuthedFetch } from "@/lib/firebaseAuthFetch";
import { formatCurrency, formatDateDisplay, todayDateKey } from "@/lib/financeFormat";
import { roundCurrency, SUPPORTED_CASH_DEPOSIT_TYPES, CASH_DEPOSIT_TYPE_LABELS, nextDateKey, type CashDepositType, type FinanceExpenseSubcategory } from "@/lib/finance";
import FinanceNav from "@/components/finance/FinanceNav";
import Modal from "@/components/finance/Modal";
import NativeSelectField from "@/components/ui/NativeSelectField";
import ReadClosingFromImageModal from "@/components/finance/ReadClosingFromImageModal";
import DailyStockSection from "@/components/finance/DailyStockSection";
import { autosaveLabel, useAutosave } from "@/lib/useAutosave";

interface SalesPayload {
  upiSales: number;
  zomatoSales: number;
  swiggySales: number;
  otherIncome: number;
  juiceLabRevenue: number;
  juiceLabCollected: number;
}

type SalesDraft = Record<keyof SalesPayload, string>;

const salesPayloadFrom = (d: SalesDraft): SalesPayload => ({
  upiSales: Number(d.upiSales) || 0,
  zomatoSales: Number(d.zomatoSales) || 0,
  swiggySales: Number(d.swiggySales) || 0,
  otherIncome: Number(d.otherIncome) || 0,
  juiceLabRevenue: Number(d.juiceLabRevenue) || 0,
  juiceLabCollected: Number(d.juiceLabCollected) || 0,
});

interface ExpenseEntry {
  id: string;
  categoryId: string;
  categoryName: string;
  subcategoryId: string | null;
  subcategoryName: string | null;
  amount: number;
  remarks: string;
}

interface ExpenseDraftRow {
  key: string;
  categoryId: string;
  subcategoryId: string;
  amount: string;
  remarks: string;
}

interface DepositEntry {
  id: string;
  type: CashDepositType;
  typeLabel: string;
  amount: number;
  remarks: string;
}

interface DailyClosing {
  date: string;
  openingCash: number;
  openingCashSource: "chained" | "manual";
  externalCashAdjustment?: number;
  expenses: ExpenseEntry[];
  cashExpenseTotal: number;
  deposits: DepositEntry[];
  depositTotal: number;
  totalCashOut: number;
  upiSales: number;
  zomatoSales: number;
  swiggySales: number;
  otherIncome: number;
  juiceLabRevenue?: number;
  juiceLabCollected?: number;
  juiceLabPending?: number;
  upiNetSales?: number;
  closingCash: number | null;
  cashRevenue: number;
  totalRevenue: number;
  locked: boolean;
  closingTime: string | null;
  closedByName: string | null;
  reopenCount: number;
  postingWarnings: string[];
}

interface ExpenseCategoryOption {
  id: string;
  name: string;
  active: boolean;
}

async function readJson(response: Response) {
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) throw new Error(payload?.message || "Request failed.");
  return payload;
}

function SummaryRow({ label, value, emphasis, muted }: { label: string; value: string; emphasis?: boolean; muted?: boolean }) {
  return (
    <div className={`flex items-center justify-between border-b border-slate-50 py-2 text-sm last:border-0 ${emphasis ? "text-base" : ""}`}>
      <span className={muted ? "text-slate-400" : "text-slate-600"}>{label}</span>
      <span className={`font-bold ${emphasis ? "text-slate-900" : muted ? "text-slate-400" : "text-slate-800"}`}>{value}</span>
    </div>
  );
}

function FinanceClosingContent() {
  const { authenticated, loading, role } = requireFinanceAccess({ allowManager: true });
  const hasFinanceAccess = authenticated && (role === "admin" || role === "financeManager" || role === "manager");
  const canQuery = hasFinanceAccess;
  const today = todayDateKey();
  const searchParams = useSearchParams();

  const [date, setDate] = useState(searchParams?.get("date") || "");
  const [workDate, setWorkDate] = useState("");
  const [closing, setClosing] = useState<DailyClosing | null>(null);
  const [categories, setCategories] = useState<ExpenseCategoryOption[]>([]);
  const [subcategories, setSubcategories] = useState<FinanceExpenseSubcategory[]>([]);
  const [fetching, setFetching] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // Bumped to make the Stock section reload (e.g. after Read from Image applied stock counts).
  const [stockRefreshKey, setStockRefreshKey] = useState(0);
  // The day's POS bill totals (Admin / Manager only — bills are staff-only).
  const [posSummary, setPosSummary] = useState<{ billCount: number; voidCount: number; total: number; cash: number; upi: number; card: number; cashOnUpiBills: number } | null>(null);

  // Local, instantly-reactive drafts so the summary card updates as the manager types,
  // without waiting on a round trip for every keystroke.
  const [salesDraft, setSalesDraft] = useState<SalesDraft>({
    upiSales: "0",
    zomatoSales: "0",
    swiggySales: "0",
    otherIncome: "0",
    juiceLabRevenue: "0",
    juiceLabCollected: "0",
  });
  const [closingCashDraft, setClosingCashDraft] = useState("");
  const [openingCashDraft, setOpeningCashDraft] = useState("0");

  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expenseRows, setExpenseRows] = useState<ExpenseDraftRow[]>([{ key: "row-0", categoryId: "", subcategoryId: "", amount: "", remarks: "" }]);
  const [expenseSaving, setExpenseSaving] = useState(false);
  const [expenseError, setExpenseError] = useState("");

  const [depositModalOpen, setDepositModalOpen] = useState(false);
  const [depositForm, setDepositForm] = useState<{ type: CashDepositType; amount: string; remarks: string }>({
    type: SUPPORTED_CASH_DEPOSIT_TYPES[0],
    amount: "",
    remarks: "",
  });
  const [depositSaving, setDepositSaving] = useState(false);
  const [depositError, setDepositError] = useState("");

  const [imageModalOpen, setImageModalOpen] = useState(false);
  // The "Read from Image" modal's Closing/Outstanding guess is a pure client
  // draft (never persisted). Applying its expenses/deposits calls load() to
  // refresh from Firestore, which re-hydrates closingCashDraft from the
  // server's *unrelated, unchanged* saved closingCash — wiping the guess
  // out from under the user right as the modal closes. This ref survives
  // that refresh so the guess can be reapplied afterward.
  const pendingClosingCashRef = useRef<string | null>(null);

  // In-app dialogs (native prompt()/confirm() don't work in in-app browsers / webviews).
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<{ kind: "expense" | "deposit"; id: string; label: string } | null>(null);
  const [removing, setRemoving] = useState(false);

  const dateRef = useRef(date);
  dateRef.current = date;
  const stockFlushRef = useRef<(() => Promise<void>) | null>(null);

  // Sales + Juice Lab and manual Opening Cash save on their own a moment after
  // typing stops, and only when a value actually changed (see lib/useAutosave).
  const salesAutosave = useAutosave<SalesPayload>({
    value: salesPayloadFrom(salesDraft),
    scope: date,
    enabled: !!closing && !closing.locked,
    save: async (body, scope) => {
      const payload = await readJson(
        await firebaseAuthedFetch(`/api/finance/closing/${scope}/sales`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
      if (scope === dateRef.current) setClosing(payload.closing);
    },
  });
  const openingAutosave = useAutosave<number>({
    value: Number(openingCashDraft) || 0,
    scope: date,
    enabled: !!closing && !closing.locked && closing.openingCashSource === "manual",
    save: async (openingCash, scope) => {
      const payload = await readJson(
        await firebaseAuthedFetch(`/api/finance/closing/${scope}/opening-cash`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ openingCash }),
        }),
      );
      if (scope === dateRef.current) setClosing(payload.closing);
    },
  });

  /** Push every pending edit (sales, opening cash, stock) to the server; throws if any failed. */
  const flushAll = async () => {
    await salesAutosave.flush();
    await openingAutosave.flush();
    if (stockFlushRef.current) await stockFlushRef.current();
  };

  const load = async () => {
    // Save anything still being typed before (re)loading, so it isn't lost or shown stale.
    await Promise.allSettled([salesAutosave.flush(), openingAutosave.flush(), stockFlushRef.current?.() ?? Promise.resolve()]);
    setFetching(true);
    setError("");
    try {
      const [closingRes, categoriesRes, subcategoriesRes] = await Promise.all([
        firebaseAuthedFetch(`/api/finance/closing/${date}`),
        firebaseAuthedFetch("/api/finance/expense-categories"),
        firebaseAuthedFetch("/api/finance/expense-subcategories"),
      ]);
      const [closingPayload, categoriesPayload, subcategoriesPayload] = await Promise.all([
        readJson(closingRes),
        readJson(categoriesRes),
        readJson(subcategoriesRes),
      ]);
      const c: DailyClosing = closingPayload.closing;
      setClosing(c);
      setCategories(categoriesPayload.categories);
      setSubcategories(subcategoriesPayload.subcategories ?? []);
      const loadedSales: SalesDraft = {
        upiSales: String(c.upiSales),
        zomatoSales: String(c.zomatoSales),
        swiggySales: String(c.swiggySales),
        otherIncome: String(c.otherIncome),
        juiceLabRevenue: String(c.juiceLabRevenue ?? 0),
        juiceLabCollected: String(c.juiceLabCollected ?? 0),
      };
      // Loaded values are the saved baseline — no autosave fires for them.
      salesAutosave.reset(salesPayloadFrom(loadedSales), c.date);
      openingAutosave.reset(Number(c.openingCash) || 0, c.date);
      setSalesDraft(loadedSales);
      setClosingCashDraft(c.closingCash !== null ? String(c.closingCash) : "");
      setOpeningCashDraft(String(c.openingCash));
      // POS totals are a reference card; failures (e.g. Finance Manager can't read bills) just hide it.
      setPosSummary(null);
      firebaseAuthedFetch(`/api/finance/closing/${date}/pos-summary`)
        .then(readJson)
        .then((p) => setPosSummary(p.summary))
        .catch(() => setPosSummary(null));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Daily Closing.");
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => {
    if (!canQuery) return;
    void (async () => {
      try {
        const res = await firebaseAuthedFetch("/api/finance/closing/work-date");
        const payload = await readJson(res);
        const nextWork = payload.workDate as string;
        setWorkDate(nextWork);
        const requested = searchParams?.get("date");
        setDate((current) => {
          const candidate = requested || current;
          if (candidate && candidate <= nextWork) return candidate;
          return nextWork;
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load Daily Closing.");
        setFetching(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canQuery]);

  useEffect(() => {
    if (!canQuery || !date || !workDate) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canQuery, date, workDate]);

  if (loading) {
    return <main className="min-h-screen bg-[#fff8ed] px-4 py-10 text-slate-900">Checking your session…</main>;
  }
  if (!hasFinanceAccess) return null;

  const activeCategories = categories.filter((c) => c.active);

  // Subcategories available for a given category (only shown in the popup when non-empty).
  const subcategoriesFor = (categoryId: string): FinanceExpenseSubcategory[] =>
    subcategories.filter((s) => s.categoryId === categoryId && s.active);

  // Live preview numbers — mirrors services/financeClosingService.ts computeDerivedTotals().
  const previewClosingCash = closingCashDraft === "" ? null : Number(closingCashDraft);
  const previewOpeningCash = closing?.openingCashSource === "manual" ? Number(openingCashDraft) || 0 : closing?.openingCash ?? 0;
  const previewSales = {
    upi: Number(salesDraft.upiSales) || 0,
    zomato: Number(salesDraft.zomatoSales) || 0,
    swiggy: Number(salesDraft.swiggySales) || 0,
    other: Number(salesDraft.otherIncome) || 0,
  };
  // JUICE LAB INVARIANT — live preview mirroring computeDailyClosingTotals() in
  // lib/finance.ts (change both together): collected cash already left the
  // drawer; the pending part is paid out of UPI, so only UPI − pending is ours.
  // upiNetSales may go negative — that's valid, don't clamp it.
  const juiceLabRevenue = Number(salesDraft.juiceLabRevenue) || 0;
  const juiceLabCollected = Number(salesDraft.juiceLabCollected) || 0;
  const juiceLabPending = roundCurrency(Math.max(0, juiceLabRevenue - juiceLabCollected));
  const upiNetSales = roundCurrency(previewSales.upi - juiceLabPending);
  const cashExpenseTotal = closing?.cashExpenseTotal ?? 0;
  const depositTotal = closing?.depositTotal ?? 0;
  const totalCashOut = closing?.totalCashOut ?? 0;
  const cashRevenue =
    previewClosingCash !== null ? roundCurrency(previewClosingCash - previewOpeningCash + cashExpenseTotal + depositTotal) : null;
  const totalRevenue = cashRevenue !== null ? roundCurrency(cashRevenue + upiNetSales + previewSales.zomato + previewSales.swiggy + previewSales.other) : null;

  const openExpenseModal = () => {
    setExpenseRows([{ key: `row-${Date.now()}`, categoryId: "", subcategoryId: "", amount: "", remarks: "" }]);
    setExpenseError("");
    setExpenseModalOpen(true);
  };

  const updateExpenseRow = (key: string, patch: Partial<ExpenseDraftRow>) => {
    setExpenseRows((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const addExpenseRow = () => {
    setExpenseRows((rows) => [...rows, { key: `row-${Date.now()}-${rows.length}`, categoryId: "", subcategoryId: "", amount: "", remarks: "" }]);
  };

  const removeExpenseRow = (key: string) => {
    setExpenseRows((rows) => (rows.length > 1 ? rows.filter((r) => r.key !== key) : rows));
  };

  const handleSaveExpenses = async () => {
    setExpenseError("");
    const valid = expenseRows
      .map((r) => ({ ...r, amountNum: Number(r.amount) }))
      .filter((r) => r.categoryId && Number.isFinite(r.amountNum) && r.amountNum > 0);
    if (valid.length === 0) {
      setExpenseError("Add at least one expense with a category and an amount greater than zero.");
      return;
    }
    // Guard against a row that has a subcategory selection but no parent category.
    const orphanSubcat = expenseRows.find((r) => r.subcategoryId && !r.categoryId);
    if (orphanSubcat) {
      setExpenseError("Pick a category before choosing a subcategory.");
      return;
    }
    setExpenseSaving(true);
    try {
      const response = await firebaseAuthedFetch(`/api/finance/closing/${date}/expenses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expenses: valid.map((r) => {
            const subs = subcategoriesFor(r.categoryId);
            const chosen = r.subcategoryId ? subs.find((s) => s.id === r.subcategoryId) : undefined;
            return {
              categoryId: r.categoryId,
              amount: r.amountNum,
              remarks: r.remarks,
              subcategoryId: chosen ? chosen.id : null,
              subcategoryName: chosen ? chosen.name : null,
            };
          }),
        }),
      });
      const payload = await readJson(response);
      setClosing(payload.closing);
      setExpenseModalOpen(false);
    } catch (err) {
      setExpenseError(err instanceof Error ? err.message : "Failed to save expenses.");
    } finally {
      setExpenseSaving(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (!confirmRemove) return;
    const { kind, id } = confirmRemove;
    setRemoving(true);
    try {
      const path = kind === "expense" ? "expenses" : "deposits";
      const response = await firebaseAuthedFetch(`/api/finance/closing/${date}/${path}/${id}`, { method: "DELETE" });
      const payload = await readJson(response);
      setClosing(payload.closing);
      setConfirmRemove(null);
    } catch (err) {
      setConfirmRemove(null);
      setError(err instanceof Error ? err.message : `Failed to remove ${kind}.`);
    } finally {
      setRemoving(false);
    }
  };

  const handleAddDeposit = async () => {
    setDepositError("");
    const amountNum = Number(depositForm.amount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setDepositError("Enter a valid amount.");
      return;
    }
    setDepositSaving(true);
    try {
      const response = await firebaseAuthedFetch(`/api/finance/closing/${date}/deposits`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: depositForm.type, amount: amountNum, remarks: depositForm.remarks }),
      });
      const payload = await readJson(response);
      setClosing(payload.closing);
      setDepositModalOpen(false);
      setDepositForm({ type: SUPPORTED_CASH_DEPOSIT_TYPES[0], amount: "", remarks: "" });
    } catch (err) {
      setDepositError(err instanceof Error ? err.message : "Failed to add deposit.");
    } finally {
      setDepositSaving(false);
    }
  };


  const handleSaveDailyClosing = async () => {
    setError("");
    if (closingCashDraft === "" || Number.isNaN(Number(closingCashDraft))) {
      setError("Count the cash drawer and enter Closing Cash before saving.");
      return;
    }
    setSaving(true);
    try {
      // Every pending edit (sales, opening cash, stock) must be on the server before locking.
      await flushAll();
      const response = await firebaseAuthedFetch(`/api/finance/closing/${date}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ closingCash: Number(closingCashDraft) }),
      });
      const payload = await readJson(response);
      setClosing(payload.closing);
      const following = nextDateKey(date);
      if (following <= today) {
        setWorkDate(following);
        setDate(following);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save Daily Closing.");
    } finally {
      setSaving(false);
    }
  };

  const openReopen = () => {
    setReopenReason("");
    setReopenOpen(true);
  };

  const handleReopen = async () => {
    const reason = reopenReason.trim();
    if (!reason) return;
    setReopenOpen(false);
    setSaving(true);
    setError("");
    try {
      await readJson(
        await firebaseAuthedFetch(`/api/finance/closing/${date}/reopen`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason }),
        }),
      );
      setWorkDate(date);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reopen the day.");
    } finally {
      setSaving(false);
    }
  };

  const locked = closing?.locked ?? false;
  const pageSaveStatus =
    autosaveLabel(salesAutosave.status, salesAutosave.error) || autosaveLabel(openingAutosave.status, openingAutosave.error);
  const numericInputClass =
    "w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-slate-50";

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-[#fff8ed] text-slate-900">
      {/* Fixed header */}
      <header className="flex-shrink-0 border-b border-orange-100 bg-white px-3 py-2.5 sm:px-6 sm:py-4">
        <div className="mx-auto flex max-w-2xl items-center gap-2 sm:gap-3">
          <Link
            href={role === "manager" ? "/pos" : "/admin/finance"}
            aria-label={role === "manager" ? "Back to POS" : "Back to Finance"}
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 active:bg-slate-200 sm:h-10 sm:w-10"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-black leading-tight sm:text-2xl">Daily Closing</h1>
            <p className="truncate text-xs text-slate-400">
              {formatDateDisplay(date)}
              {date === today ? " · Today" : ""}
            </p>
          </div>
          <Link
            href="/admin/finance/closing/history"
            aria-label="Daily Closing history"
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full border border-slate-300 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 active:bg-slate-200 sm:h-10 sm:w-10"
          >
            <History className="h-4 w-4" />
          </Link>
          {/* Fixed-size icon trigger — its width never competes with the title, regardless of
              the selected date's string length. The real <input type="date"> sits invisibly
              on top so tapping the icon opens the native picker. */}
          <div className="relative flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full border border-slate-300 text-slate-500 sm:h-10 sm:w-10">
            <Calendar className="h-4 w-4" />
            <input
              type="date"
              value={date}
              max={workDate || today}
              onChange={(e) => setDate(e.target.value)}
              aria-label="Choose date"
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </div>
        </div>

        {locked ? (
          <div className="mx-auto mt-2 flex max-w-2xl items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 py-2">
            <p className="truncate text-xs font-semibold text-emerald-700">
              Closed at {closing?.closingTime} by {closing?.closedByName}
            </p>
            {/* Reopening is part of Finance Manager's full Daily Closing access
                now — always logged (who, when, why) and visible to Admin on
                the Finance Audit Log page. */}
            <button
              type="button"
              disabled={saving}
              onClick={openReopen}
              className="flex-shrink-0 rounded-full px-2 py-1 text-xs font-semibold text-slate-500 underline hover:bg-emerald-100 hover:text-slate-800"
            >
              Reopen
            </button>
          </div>
        ) : null}

        <div className="mx-auto hidden max-w-2xl md:mt-4 md:block">
          <FinanceNav role={role} />
        </div>
      </header>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto max-w-2xl space-y-3 px-3 py-3 sm:space-y-4 sm:px-6 sm:py-5">
          {error ? <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{error}</p> : null}
          {workDate && workDate < today && !locked ? (
            <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Close {formatDateDisplay(workDate)} next. Later dates stay empty until this day is locked so opening cash can chain.
            </p>
          ) : null}

          {closing?.postingWarnings && closing.postingWarnings.length > 0 ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              <p className="font-semibold">Some amounts weren&apos;t posted to an account automatically:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {closing.postingWarnings.map((warning, i) => (
                  <li key={i}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {fetching || !closing ? (
            <p className="py-10 text-center text-sm text-slate-500">Loading…</p>
          ) : (
            <>
              {/* Opening Cash */}
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">1. Opening Cash</p>
                {closing.openingCashSource === "chained" ? (
                  <>
                    <p className={`text-2xl font-black ${closing.openingCash < 0 ? "text-rose-600" : "text-slate-900"}`}>
                      {formatCurrency(closing.openingCash)}{" "}
                      <span className="text-sm font-normal text-slate-400">
                        {closing.externalCashAdjustment
                          ? `(yesterday ${formatCurrency(roundCurrency(closing.openingCash - closing.externalCashAdjustment))} ${closing.externalCashAdjustment >= 0 ? "+" : "−"} today's cash transfer ${formatCurrency(Math.abs(closing.externalCashAdjustment))})`
                          : "(yesterday's closing cash)"}
                      </span>
                    </p>
                    {closing.openingCash < 0 ? (
                      <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-700">
                        ⚠ Opening with cash deficit: {formatCurrency(Math.abs(closing.openingCash))}
                      </p>
                    ) : null}
                  </>
                ) : (
                  <div>
                    <p className="mb-2 text-xs text-slate-500">No previous closed day found — enter today&apos;s starting cash once.</p>
                    <input
                      type="number"
                      inputMode="decimal"
                      disabled={locked}
                      value={openingCashDraft}
                      onChange={(e) => setOpeningCashDraft(e.target.value)}
                      className="w-full max-w-xs rounded-2xl border border-slate-300 px-4 py-3 text-base outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-slate-50"
                    />
                    {Number(openingCashDraft) < 0 ? (
                      <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-700">
                        ⚠ Opening with cash deficit: {formatCurrency(Math.abs(Number(openingCashDraft)))}
                      </p>
                    ) : null}
                    <p className="mt-1 text-xs text-slate-400">A negative value is fine — it means the drawer starts today already short. It will be carried forward in today&apos;s calculations.</p>
                  </div>
                )}
              </section>

              {/* Cash Expenses */}
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">2. Cash Expenses</p>
                  {!locked ? (
                    <div className="flex flex-shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setImageModalOpen(true)}
                        className="flex flex-shrink-0 items-center gap-1.5 rounded-xl border border-orange-300 bg-orange-50 px-3.5 py-2.5 text-xs font-semibold text-orange-700 transition active:scale-[0.97] hover:bg-orange-100"
                      >
                        📷 Read from Image
                      </button>
                      <button
                        type="button"
                        onClick={openExpenseModal}
                        className="flex flex-shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2.5 text-xs font-semibold text-white transition active:scale-[0.97] hover:bg-slate-800"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add Expenses
                      </button>
                    </div>
                  ) : null}
                </div>

                {closing.expenses.length === 0 ? (
                  <p className="py-4 text-center text-sm text-slate-400">No expenses added yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {closing.expenses.map((e) => (
                      <li key={e.id} className="flex items-center justify-between gap-2 rounded-2xl bg-slate-50 px-4 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-800">
                            {e.categoryName}
                            {e.subcategoryName ? <span className="font-normal text-slate-500"> · {e.subcategoryName}</span> : null}
                          </p>
                          {e.remarks ? <p className="truncate text-xs text-slate-400">{e.remarks}</p> : null}
                        </div>
                        <div className="flex flex-shrink-0 items-center gap-1">
                          <p className="text-sm font-bold text-rose-600">{formatCurrency(e.amount)}</p>
                          {!locked ? (
                            <button
                              type="button"
                              onClick={() => setConfirmRemove({ kind: "expense", id: e.id, label: `${e.categoryName} · ${formatCurrency(e.amount)}` })}
                              className="rounded-full p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                              aria-label="Remove"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-4 border-t border-slate-100 pt-3">
                  <SummaryRow label="Cash Expense Total" value={formatCurrency(cashExpenseTotal)} emphasis />
                </div>
              </section>

              {/* Cash Deposits */}
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">3. Cash Deposits</p>
                    <p className="mt-0.5 text-xs text-slate-400">Cash moving out of the drawer — not a business expense.</p>
                  </div>
                  {!locked ? (
                    <button
                      type="button"
                      onClick={() => setDepositModalOpen(true)}
                      className="flex flex-shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2.5 text-xs font-semibold text-white transition active:scale-[0.97] hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Deposit
                    </button>
                  ) : null}
                </div>

                {closing.deposits.length === 0 ? (
                  <p className="py-4 text-center text-sm text-slate-400">No deposits added yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {closing.deposits.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-2 rounded-2xl bg-slate-50 px-4 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-800">{d.typeLabel}</p>
                          {d.remarks ? <p className="truncate text-xs text-slate-400">{d.remarks}</p> : null}
                        </div>
                        <div className="flex flex-shrink-0 items-center gap-1">
                          <p className="text-sm font-bold text-sky-600">{formatCurrency(d.amount)}</p>
                          {!locked ? (
                            <button
                              type="button"
                              onClick={() => setConfirmRemove({ kind: "deposit", id: d.id, label: `${d.typeLabel} · ${formatCurrency(d.amount)}` })}
                              className="rounded-full p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                              aria-label="Remove"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-4 space-y-1 border-t border-slate-100 pt-3">
                  <SummaryRow label="Cash Deposit Total" value={formatCurrency(depositTotal)} emphasis />
                  <SummaryRow label="Total Cash Out (Expenses + Deposits)" value={formatCurrency(totalCashOut)} muted />
                </div>
              </section>

              {/* Sales */}
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">4. Today&apos;s Sales</p>
                <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-500">UPI Sales</label>
                    <input
                      type="number"
                      inputMode="decimal"
                      disabled={locked}
                      value={salesDraft.upiSales}
                      onChange={(e) => setSalesDraft((s) => ({ ...s, upiSales: e.target.value }))}
                      className={numericInputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-500">Zomato Sales</label>
                    <input
                      type="number"
                      inputMode="decimal"
                      disabled={locked}
                      value={salesDraft.zomatoSales}
                      onChange={(e) => setSalesDraft((s) => ({ ...s, zomatoSales: e.target.value }))}
                      className={numericInputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-500">Swiggy Sales</label>
                    <input
                      type="number"
                      inputMode="decimal"
                      disabled={locked}
                      value={salesDraft.swiggySales}
                      onChange={(e) => setSalesDraft((s) => ({ ...s, swiggySales: e.target.value }))}
                      className={numericInputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-500">Other Income</label>
                    <input
                      type="number"
                      inputMode="decimal"
                      disabled={locked}
                      value={salesDraft.otherIncome}
                      onChange={(e) => setSalesDraft((s) => ({ ...s, otherIncome: e.target.value }))}
                      className={numericInputClass}
                    />
                  </div>
                </div>
                <p className="mt-2 text-xs text-slate-400">No need to say which bank — that gets reconciled later.</p>
              </section>

              {/* Juice Lab — sold through our till/UPI, but not our revenue */}
              <section className="rounded-2xl border border-lime-200 bg-white p-4 shadow-sm sm:p-5">
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-lime-700">5. Juice Lab</p>
                <p className="mb-3 text-xs text-slate-400">Kept out of our revenue. Enter today&apos;s Juice Lab sales and how much they took in cash.</p>
                <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-500">Revenue</label>
                    <input
                      type="number"
                      inputMode="decimal"
                      disabled={locked}
                      value={salesDraft.juiceLabRevenue}
                      onChange={(e) => setSalesDraft((s) => ({ ...s, juiceLabRevenue: e.target.value }))}
                      className={numericInputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-500">Collected (cash)</label>
                    <input
                      type="number"
                      inputMode="decimal"
                      disabled={locked}
                      value={salesDraft.juiceLabCollected}
                      onChange={(e) => setSalesDraft((s) => ({ ...s, juiceLabCollected: e.target.value }))}
                      className={numericInputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-500">Pending (UPI)</label>
                    <div className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-base font-semibold text-slate-700">
                      {formatCurrency(juiceLabPending)}
                    </div>
                  </div>
                </div>
                {juiceLabCollected > juiceLabRevenue ? (
                  <p className="mt-2 text-xs font-semibold text-rose-600">Collected can&apos;t be more than Juice Lab revenue.</p>
                ) : juiceLabRevenue > 0 ? (
                  <p className="mt-2 text-xs text-slate-500">
                    {juiceLabCollected > 0 ? `${formatCurrency(juiceLabCollected)} taken from the drawer (already out of the cash count). ` : ""}
                    {juiceLabPending > 0
                      ? `${formatCurrency(juiceLabPending)} paid to Juice Lab from the UPI account — our UPI is ${formatCurrency(upiNetSales)}${
                          upiNetSales < 0 ? " (more than today's UPI, so the rest comes from the UPI balance)" : ""
                        }.`
                      : ""}
                  </p>
                ) : null}
              </section>

              {/* POS bills for the day — reference, with one tap to use the POS UPI total */}
              {posSummary && posSummary.billCount + posSummary.voidCount > 0 ? (
                <section className="rounded-2xl border border-orange-200 bg-white p-4 shadow-sm sm:p-5">
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-orange-600">From POS bills</p>
                  <p className="mb-3 text-xs text-slate-400">
                    {posSummary.billCount} bill{posSummary.billCount === 1 ? "" : "s"} today{posSummary.voidCount ? ` · ${posSummary.voidCount} void (not counted)` : ""}. A cross-check — your counted cash and PhonePe stay the source of truth.
                  </p>
                  <SummaryRow label="Cash" value={formatCurrency(posSummary.cash + posSummary.cashOnUpiBills)} />
                  <SummaryRow label="UPI" value={formatCurrency(posSummary.upi)} />
                  <SummaryRow label="Card" value={formatCurrency(posSummary.card)} />
                  <SummaryRow label="Total billed" value={formatCurrency(posSummary.total)} emphasis />
                  {!locked && posSummary.upi > 0 && Number(salesDraft.upiSales) !== posSummary.upi ? (
                    <button
                      type="button"
                      onClick={() => setSalesDraft((s) => ({ ...s, upiSales: String(posSummary.upi) }))}
                      className="mt-3 rounded-xl border border-orange-300 bg-orange-50 px-3.5 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-100"
                    >
                      Use POS UPI ({formatCurrency(posSummary.upi)}) as UPI Sales
                    </button>
                  ) : null}
                </section>
              ) : null}

              {/* Stock + shawarmas → estimated sales vs Total Revenue */}
              <DailyStockSection
                date={date}
                locked={locked}
                isAdmin={role === "admin"}
                totalRevenue={totalRevenue}
                zomatoSales={previewSales.zomato}
                swiggySales={previewSales.swiggy}
                refreshKey={stockRefreshKey}
                sectionNumber={6}
                flushRef={stockFlushRef}
              />

              {/* Closing Cash */}
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">7. Count the Drawer</p>
                <label className="mb-1 block text-sm font-semibold text-slate-700">Closing Cash</label>
                <input
                  type="number"
                  inputMode="decimal"
                  disabled={locked}
                  value={closingCashDraft}
                  onChange={(e) => setClosingCashDraft(e.target.value)}
                  placeholder="Physical cash counted"
                  className="w-full max-w-xs rounded-2xl border border-slate-300 px-4 py-3 text-base outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-slate-50"
                />
              </section>

              {/* Daily Summary */}
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Daily Summary</p>
                <SummaryRow label="Opening Cash" value={formatCurrency(previewOpeningCash)} />
                <SummaryRow label="Cash Expenses" value={formatCurrency(cashExpenseTotal)} />
                <SummaryRow label="Cash Deposits" value={formatCurrency(depositTotal)} muted />
                <SummaryRow label="Total Cash Out" value={formatCurrency(totalCashOut)} />
                <SummaryRow label="Cash Revenue" value={cashRevenue !== null ? formatCurrency(cashRevenue) : "—"} emphasis />
                {juiceLabPending > 0 ? (
                  <>
                    <SummaryRow label="UPI Received" value={formatCurrency(previewSales.upi)} muted />
                    <SummaryRow label="− Juice Lab Pending (paid from UPI)" value={formatCurrency(juiceLabPending)} muted />
                    <SummaryRow label="UPI Sales (ours)" value={formatCurrency(upiNetSales)} muted />
                  </>
                ) : (
                  <SummaryRow label="UPI Sales" value={formatCurrency(previewSales.upi)} muted />
                )}
                <SummaryRow label="Zomato Sales" value={formatCurrency(previewSales.zomato)} muted />
                <SummaryRow label="Swiggy Sales" value={formatCurrency(previewSales.swiggy)} muted />
                <SummaryRow label="Other Income" value={formatCurrency(previewSales.other)} muted />
                <SummaryRow label="Total Revenue" value={totalRevenue !== null ? formatCurrency(totalRevenue) : "—"} emphasis />
                <SummaryRow label="Closing Cash" value={previewClosingCash !== null ? formatCurrency(previewClosingCash) : "—"} />
                {juiceLabRevenue > 0 ? (
                  <div className="mt-2 border-t border-slate-100 pt-2">
                    <SummaryRow label="Juice Lab Revenue (not ours)" value={formatCurrency(juiceLabRevenue)} muted />
                    <SummaryRow label="Collected from drawer" value={formatCurrency(juiceLabCollected)} muted />
                    <SummaryRow label="Pending — paid from UPI" value={formatCurrency(juiceLabPending)} muted />
                  </div>
                ) : null}
              </section>
            </>
          )}
        </div>
      </div>

      {/* Fixed bottom action bar */}
      {!fetching && closing ? (
        <footer
          className="flex-shrink-0 border-t border-slate-200 bg-white px-3 pt-3 shadow-[0_-6px_16px_-8px_rgba(15,23,42,0.15)] sm:px-6"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        >
          <div className="mx-auto max-w-2xl">
            {locked ? (
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-emerald-50 px-4 py-3">
                <p className="min-w-0 truncate text-sm font-semibold text-emerald-700">This day is closed and locked.</p>
                {/* Reopening is part of Finance Manager's full Daily Closing access —
                    always logged (who, when, why) and visible to Admin on the Finance
                    Audit Log page. Kept here in the action bar, not just the small link
                    up top, so it's actually easy to find. */}
                <button
                  type="button"
                  disabled={saving}
                  onClick={openReopen}
                  className="flex-shrink-0 rounded-2xl border border-emerald-600 px-4 py-2 text-sm font-bold text-emerald-700 transition active:scale-[0.98] hover:bg-emerald-100 disabled:opacity-50"
                >
                  Reopen
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[10px] font-semibold uppercase tracking-wide text-slate-400">Total Revenue</p>
                  <p className="truncate text-base font-black text-slate-900 sm:text-lg">{totalRevenue !== null ? formatCurrency(totalRevenue) : "—"}</p>
                  {pageSaveStatus ? (
                    <p className={`truncate text-[11px] ${salesAutosave.status === "error" || openingAutosave.status === "error" ? "font-medium text-rose-600" : "text-slate-400"}`}>
                      {pageSaveStatus}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveDailyClosing}
                  className="flex-shrink-0 rounded-2xl bg-slate-900 px-5 py-3 text-sm font-bold text-white transition active:scale-[0.98] hover:bg-slate-800 disabled:opacity-50 sm:px-6 sm:py-3.5 sm:text-base"
                >
                  {saving ? "Saving…" : "Save Closing"}
                </button>
              </div>
            )}
          </div>
        </footer>
      ) : null}

      {reopenOpen ? (
        <Modal title="Reopen this day?" subtitle={`${formatDateDisplay(date)} will be unlocked for editing. The reason is saved in the audit log.`} onClose={() => setReopenOpen(false)}>
          <div className="space-y-4">
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-slate-700">Reason for reopening</span>
              <input
                autoFocus
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && reopenReason.trim()) void handleReopen();
                }}
                maxLength={200}
                placeholder="e.g. Missed salary entries"
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100"
              />
            </label>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setReopenOpen(false)} className="rounded-2xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
              <button
                type="button"
                disabled={!reopenReason.trim()}
                onClick={() => void handleReopen()}
                className="rounded-2xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Reopen
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {confirmRemove ? (
        <Modal title={confirmRemove.kind === "expense" ? "Remove this expense?" : "Remove this deposit?"} subtitle={confirmRemove.label} onClose={() => !removing && setConfirmRemove(null)}>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={removing}
              onClick={() => setConfirmRemove(null)}
              className="rounded-2xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={removing}
              onClick={() => void handleConfirmRemove()}
              className="rounded-2xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              {removing ? "Removing…" : "Remove"}
            </button>
          </div>
        </Modal>
      ) : null}

      {expenseModalOpen ? (
        <Modal
          title="Add Cash Expenses"
          subtitle="Add as many lines as you need, then save them all at once."
          onClose={() => setExpenseModalOpen(false)}
          maxWidthClassName="max-w-3xl"
        >
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl border border-slate-200">
              <div className="hidden grid-cols-[1.4fr_1.2fr_0.9fr_1.4fr_auto] gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400 sm:grid">
                <span>Category</span>
                <span>Subcategory</span>
                <span>Amount</span>
                <span>Remarks</span>
                <span className="sr-only">Remove</span>
              </div>
              <div className="divide-y divide-slate-100">
                {expenseRows.map((row) => {
                  const subs = subcategoriesFor(row.categoryId);
                  return (
                    <div
                      key={row.key}
                      className="grid grid-cols-1 gap-2 px-3 py-3 sm:grid-cols-[1.4fr_1.2fr_0.9fr_1.4fr_auto] sm:items-center sm:gap-2"
                    >
                      <NativeSelectField
                        value={row.categoryId}
                        onChange={(e) => updateExpenseRow(row.key, { categoryId: e.target.value, subcategoryId: "" })}
                        displayValue={activeCategories.find((c) => c.id === row.categoryId)?.name ?? "Category…"}
                        placeholder={!row.categoryId}
                      >
                        <option value="">Category…</option>
                        {activeCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </NativeSelectField>
                      <NativeSelectField
                        value={row.subcategoryId}
                        disabled={!row.categoryId || subs.length === 0}
                        onChange={(e) => updateExpenseRow(row.key, { subcategoryId: e.target.value })}
                        displayValue={
                          subs.find((s) => s.id === row.subcategoryId)?.name ??
                          (!row.categoryId ? "—" : subs.length === 0 ? "None" : "Subcategory…")
                        }
                        placeholder={!row.subcategoryId}
                      >
                        <option value="">{!row.categoryId ? "—" : subs.length === 0 ? "None" : "Subcategory…"}</option>
                        {subs.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </NativeSelectField>
                      <input
                        type="number"
                        inputMode="decimal"
                        value={row.amount}
                        onChange={(e) => updateExpenseRow(row.key, { amount: e.target.value })}
                        placeholder="0"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100"
                      />
                      <input
                        value={row.remarks}
                        onChange={(e) => updateExpenseRow(row.key, { remarks: e.target.value })}
                        placeholder="Remarks (optional)"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100"
                      />
                      <button
                        type="button"
                        onClick={() => removeExpenseRow(row.key)}
                        disabled={expenseRows.length === 1}
                        className="flex items-center justify-center rounded-xl p-2.5 text-slate-400 hover:text-rose-600 disabled:opacity-30 sm:p-1.5"
                        aria-label="Remove row"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={addExpenseRow}
              className="flex items-center gap-1.5 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-600 transition hover:border-slate-400 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" /> Add another line
            </button>

            {expenseError ? <p className="text-sm font-medium text-rose-600">{expenseError}</p> : null}
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setExpenseModalOpen(false)}
                className="rounded-2xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 sm:py-2.5"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={expenseSaving}
                onClick={handleSaveExpenses}
                className="rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 sm:py-2.5"
              >
                {expenseSaving ? "Saving…" : `Save ${expenseRows.filter((r) => r.categoryId && Number(r.amount) > 0).length || ""} Expense(s)`.trim()}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {depositModalOpen ? (
        <Modal title="Add Deposit" onClose={() => setDepositModalOpen(false)}>
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Deposit Type</label>
              <NativeSelectField
                value={depositForm.type}
                onChange={(e) => setDepositForm((f) => ({ ...f, type: e.target.value as CashDepositType }))}
                displayValue={CASH_DEPOSIT_TYPE_LABELS[depositForm.type]}
              >
                {SUPPORTED_CASH_DEPOSIT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {CASH_DEPOSIT_TYPE_LABELS[t]}
                  </option>
                ))}
              </NativeSelectField>
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Amount</label>
              <input
                type="number"
                inputMode="decimal"
                value={depositForm.amount}
                onChange={(e) => setDepositForm((f) => ({ ...f, amount: e.target.value }))}
                className="w-full rounded-2xl border border-slate-300 px-4 py-3 text-base outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Remarks (optional)</label>
              <input
                value={depositForm.remarks}
                onChange={(e) => setDepositForm((f) => ({ ...f, remarks: e.target.value }))}
                className="w-full rounded-2xl border border-slate-300 px-4 py-3 text-base outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100"
              />
            </div>
            {depositError ? <p className="text-sm font-medium text-rose-600">{depositError}</p> : null}
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setDepositModalOpen(false)}
                className="rounded-2xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 sm:py-2.5"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={depositSaving}
                onClick={handleAddDeposit}
                className="rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 sm:py-2.5"
              >
                {depositSaving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {imageModalOpen ? (
        <ReadClosingFromImageModal
          date={date}
          categories={activeCategories}
          appOpeningCash={closing?.openingCash ?? null}
          onClose={() => setImageModalOpen(false)}
          onApplied={() => {
            setStockRefreshKey((k) => k + 1);
            void (async () => {
              await load();
              // Reapply the AI's Closing/Outstanding guess after the
              // refresh clobbers it — see pendingClosingCashRef above.
              if (pendingClosingCashRef.current !== null) {
                setClosingCashDraft(pendingClosingCashRef.current);
                pendingClosingCashRef.current = null;
              }
            })();
          }}
          onDateDetected={(detectedDate) => {
            if (workDate && detectedDate > workDate) setDate(workDate);
            else setDate(detectedDate);
          }}
          onClosingCashSuggested={(value) => {
            pendingClosingCashRef.current = value;
            setClosingCashDraft(value);
          }}
        />
      ) : null}
    </main>
  );
}

export default function FinanceClosingPage() {
  return (
    <Suspense>
      <FinanceClosingContent />
    </Suspense>
  );
}

"use client";

/**
 * Passbook / Account Statement table: Date (date + time on two lines) |
 * Description (max two lines) | Debit | Credit | Balance; amounts always show
 * in full and the description gives way. Tap a row to see the whole entry. Newest first, opening balance at the bottom.
 * On phones Debit/Credit/Balance fold into one Amount column. The app's
 * Passbook (mobile/src/modules/admin/finance/PassbookTable.tsx) matches.
 */
import { useState } from "react";
import Modal from "@/components/finance/Modal";
import { formatCurrency, formatDateDisplay, formatDateShort } from "@/lib/financeFormat";

export interface StatementRow {
  transactionId: string;
  date: string;
  time: string;
  type: "income" | "expense" | "transfer";
  label: string;
  remarks: string;
  debit: number;
  credit: number;
  runningBalance: number;
}

export interface Statement {
  accountId: string;
  accountName: string;
  dateFrom: string;
  dateTo: string;
  openingBalance: number;
  closingBalance: number;
  totalDebits: number;
  totalCredits: number;
  rows: StatementRow[];
}

export default function StatementTable({ statement }: { statement: Statement }) {
  const [openRow, setOpenRow] = useState<StatementRow | null>(null);
  return (
    <>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            <th className="w-px whitespace-nowrap py-3 pl-3 pr-2 sm:px-4">Date</th>
            <th className="px-1 py-3 sm:px-4">Description</th>
            <th className="hidden w-px whitespace-nowrap px-4 py-3 text-right sm:table-cell">Debit</th>
            <th className="hidden w-px whitespace-nowrap px-4 py-3 text-right sm:table-cell">Credit</th>
            <th className="w-px whitespace-nowrap py-3 pl-2 pr-3 text-right sm:hidden">Amount</th>
            <th className="hidden w-px whitespace-nowrap px-4 py-3 text-right sm:table-cell">Balance</th>
          </tr>
        </thead>
        <tbody>
          {[...statement.rows].reverse().map((row) => (
            <tr
              key={row.transactionId + row.date + row.time}
              onClick={() => setOpenRow(row)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setOpenRow(row);
                }
              }}
              tabIndex={0}
              role="button"
              aria-label={`${row.label}, ${formatDateShort(row.date)} — show full entry`}
              className="cursor-pointer border-b border-slate-50 align-top outline-none hover:bg-slate-50 focus-visible:bg-sky-50"
            >
              <td className="whitespace-nowrap py-3 pl-3 pr-2 sm:px-4">
                <span className="block whitespace-nowrap font-bold text-slate-800">{formatDateShort(row.date)}</span>
                <span className="block text-xs text-slate-500">{row.time || ""}</span>
              </td>
              <td className="px-1 py-3 sm:px-4">
                <p className="line-clamp-2 text-slate-700">
                  <span className="font-semibold text-slate-900">{row.label}</span>
                  {row.remarks ? <span className="text-slate-500"> · {row.remarks}</span> : null}
                </p>
              </td>
              <td className="hidden whitespace-nowrap px-4 py-3 text-right font-semibold text-rose-600 sm:table-cell">{row.debit > 0 ? formatCurrency(row.debit) : "—"}</td>
              <td className="hidden whitespace-nowrap px-4 py-3 text-right font-semibold text-emerald-600 sm:table-cell">{row.credit > 0 ? formatCurrency(row.credit) : "—"}</td>
              <td className="whitespace-nowrap py-3 pl-2 pr-3 text-right sm:hidden">
                <span className={`block text-[13px] font-bold ${row.credit > 0 ? "text-emerald-600" : "text-slate-900"}`}>
                  {row.credit > 0 ? `+${formatCurrency(row.credit)}` : `−${formatCurrency(row.debit)}`}
                </span>
                <span className={`block text-[11px] ${row.runningBalance < 0 ? "text-rose-600" : "text-slate-500"}`}>bal {formatCurrency(row.runningBalance)}</span>
              </td>
              <td className={`hidden whitespace-nowrap px-4 py-3 text-right font-bold sm:table-cell ${row.runningBalance < 0 ? "text-rose-600" : "text-slate-900"}`}>{formatCurrency(row.runningBalance)}</td>
            </tr>
          ))}
          <tr className="bg-slate-50/60">
            <td className="whitespace-nowrap py-2.5 pl-3 pr-2 text-xs font-bold text-slate-500 sm:px-4">{formatDateShort(statement.dateFrom)}</td>
            <td className="px-1 py-2.5 text-xs text-slate-500 sm:px-4">
              Opening balance
            </td>
            <td className="hidden sm:table-cell" colSpan={2} />
            <td className="whitespace-nowrap py-2.5 pl-2 pr-3 text-right text-sm font-bold text-slate-700 sm:px-4">{formatCurrency(statement.openingBalance)}</td>
          </tr>
        </tbody>
      </table>
      {openRow ? (
        <Modal title="Passbook entry" onClose={() => setOpenRow(null)}>
          <div className="space-y-3 text-sm">
            <div>
              <p className="font-bold text-slate-900">{openRow.label}</p>
              {openRow.remarks ? <p className="mt-1 whitespace-pre-wrap text-slate-600">{openRow.remarks}</p> : null}
            </div>
            <dl className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
              {[
                ["Date", `${formatDateDisplay(openRow.date)}${openRow.time ? `, ${openRow.time}` : ""}`],
                ["Type", openRow.type[0].toUpperCase() + openRow.type.slice(1)],
                openRow.credit > 0 ? ["Money in", `+${formatCurrency(openRow.credit)}`] : ["Money out", `−${formatCurrency(openRow.debit)}`],
                ["Balance after", formatCurrency(openRow.runningBalance)],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 px-4 py-2.5">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="font-semibold text-slate-900">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

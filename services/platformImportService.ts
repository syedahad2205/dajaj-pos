/**
 * Importing a Zomato or Swiggy report CSV, end to end, in one place:
 * parse (shared/platforms/*Csv) → work out the report dates → check for
 * imports covering the same dates → either stop with the conflicts, or
 * replace them and import. Used by the app's import API; the website's
 * import pages follow the same steps.
 */
import type { Firestore } from "firebase/firestore";
import { parseZomatoCsv } from "@/shared/platforms/zomatoCsv";
import { parseSwiggyCsv } from "@/shared/platforms/swiggyCsv";
import { checkDateOverlap, deleteImportAndData, importZomatoCsv } from "@/services/zomatoService";
import { checkSwiggyDateOverlap, deleteSwiggyImportAndData, importSwiggyCsv, resolveSwiggyItems } from "@/services/swiggyService";

export type Platform = "zomato" | "swiggy";

export interface PlatformImportRequest {
  fileName: string;
  csvText: string;
  /** Override the dates read from the file (YYYY-MM-DD). */
  startDate?: string;
  endDate?: string;
  /** true = delete imports that cover the same dates, then import. */
  replaceOverlapping?: boolean;
}

export type PlatformImportResult =
  | { status: "conflict"; startDate: string; endDate: string; conflicts: Array<{ id: string; fileName?: string; reportStartDate?: string; reportEndDate?: string }> }
  | { status: "imported"; importId: string; startDate: string; endDate: string; summary: string; warnings: string[] };

export async function importPlatformCsv(platform: Platform, req: PlatformImportRequest, db: Firestore): Promise<PlatformImportResult> {
  const parsed = platform === "zomato" ? parseZomatoCsv(req.csvText) : parseSwiggyCsv(req.csvText);
  if (parsed.items.length === 0) throw new Error(parsed.errors.join("\n") || "No items found in this file.");
  const startDate = req.startDate || parsed.reportStartDate || "";
  const endDate = req.endDate || parsed.reportEndDate || "";
  if (!startDate || !endDate) throw new Error("Couldn't read the report dates from the file — enter them.");
  if (startDate > endDate) throw new Error("Start date must be before end date.");

  const overlap = platform === "zomato" ? await checkDateOverlap(startDate, endDate, db) : await checkSwiggyDateOverlap(startDate, endDate, db);
  if (overlap.type !== "none") {
    if (!req.replaceOverlapping) {
      return { status: "conflict", startDate, endDate, conflicts: overlap.conflictingImports.map((i) => ({ id: i.id, fileName: i.fileName, reportStartDate: i.reportStartDate, reportEndDate: i.reportEndDate })) };
    }
    for (const imp of overlap.conflictingImports) {
      if (platform === "zomato") await deleteImportAndData(imp.id, db);
      else await deleteSwiggyImportAndData(imp.id, db);
    }
  }
  const overriddenImportId = overlap.conflictingImports[0]?.id;

  if (platform === "zomato") {
    const items = parseZomatoCsv(req.csvText).items;
    const imp = await importZomatoCsv({ fileName: req.fileName, reportStartDate: startDate, reportEndDate: endDate, items, ...(overriddenImportId ? { overriddenImportId } : {}), db });
    return { status: "imported", importId: imp.id, startDate, endDate, summary: `${items.length} items`, warnings: parsed.errors };
  }
  const sw = parseSwiggyCsv(req.csvText);
  const items = await resolveSwiggyItems(sw.items, db);
  const imp = await importSwiggyCsv({
    fileName: req.fileName, reportStartDate: startDate, reportEndDate: endDate, items, ordersParsed: sw.ordersParsed, ordersSkipped: sw.ordersSkipped,
    ...(overriddenImportId ? { overriddenImportId } : {}), db,
  });
  return { status: "imported", importId: imp.id, startDate, endDate, summary: `${sw.ordersParsed} orders`, warnings: parsed.errors };
}

import { withMobileFeature } from "@/lib/mobilePosRoute";
import { importPlatformCsv, type Platform } from "@/services/platformImportService";
import {
  deleteImportAndData, getAggregatedAnalytics, getCategorySummaryForImport, getItemSummaryForImport, getSettlementReport, getZomatoImports, saveSettlement,
} from "@/services/zomatoService";
import {
  deleteSwiggyImportAndData, getSwiggyCategorySummaryForImport, getSwiggyImports, getSwiggyItemSummaryForImport, getSwiggySettlementReport, saveSwiggySettlement,
} from "@/services/swiggyService";
import { getAllSwiggyItemCategories, upsertSwiggyItemCategory } from "@/services/swiggyCategoryMapService";

export const dynamic = "force-dynamic";

/**
 * Zomato / Swiggy for the app (Admin only). Every rule lives in the services
 * the website already uses; this route only picks which one to call.
 *
 * GET  ?view=imports                    → { imports }
 * GET  ?view=report&importId=…          → { report | null, categories, items }
 * GET  ?view=analytics&importIds=a,b    → { analytics }        (Zomato)
 * GET  ?view=categories                 → { categories }       (Swiggy item → category map)
 * POST { action: "import", fileName, csvText, startDate?, endDate?, replaceOverlapping? }
 * POST { action: "settle", importId, … }   Zomato: netOrderValue, finalPayout
 *                                          Swiggy: totalCustomerPaid, netPayout, totalFees?, complaintCancellationCharges?, totalTaxes?, adsSpend?, otherChargesRefunds?
 * POST { action: "delete", importId }
 * POST { action: "category", itemName, category, subCategory }   (Swiggy)
 */
/** Zomato and Swiggy are separate role features (read = reports, write = import/payouts). */
function platformOf(params: { platform: string }): Platform {
  if (params.platform !== "zomato" && params.platform !== "swiggy") throw new Error("Unknown platform.");
  return params.platform;
}

export async function GET(request: Request, { params }: { params: { platform: string } }) {
  const url = new URL(request.url);
  const view = url.searchParams.get("view") ?? "imports";
  const importId = url.searchParams.get("importId") ?? "";
  return withMobileFeature(request, [[platformOf(params), "read"]], async ({ firestore }) => {
    const p = platformOf(params);
    if (view === "imports") return { imports: p === "zomato" ? await getZomatoImports(firestore) : await getSwiggyImports(firestore) };
    if (view === "report") {
      const [report, categories, items] =
        p === "zomato"
          ? await Promise.all([getSettlementReport(importId, firestore), getCategorySummaryForImport(importId, firestore), getItemSummaryForImport(importId, firestore)])
          : await Promise.all([getSwiggySettlementReport(importId, firestore), getSwiggyCategorySummaryForImport(importId, firestore), getSwiggyItemSummaryForImport(importId, firestore)]);
      return { report, categories, items };
    }
    if (view === "analytics" && p === "zomato") {
      const ids = (url.searchParams.get("importIds") ?? "").split(",").filter(Boolean);
      return { analytics: await getAggregatedAnalytics(ids, firestore) };
    }
    if (view === "categories" && p === "swiggy") return { categories: await getAllSwiggyItemCategories(firestore) };
    throw new Error("Unknown view.");
  });
}

export async function POST(request: Request, { params }: { params: { platform: string } }) {
  const body = (await request.json()) as Record<string, unknown> & { action?: string; importId?: string };
  return withMobileFeature(request, [[platformOf(params), "write"]], async ({ firestore }) => {
    const p = platformOf(params);
    const num = (k: string) => (body[k] === undefined || body[k] === null || body[k] === "" ? undefined : Number(body[k]));
    switch (body.action) {
      case "import":
        return { result: await importPlatformCsv(p, body as never, firestore) };
      case "settle":
        if (p === "zomato") await saveSettlement(String(body.importId), num("netOrderValue") ?? 0, num("finalPayout") ?? 0, firestore);
        else
          await saveSwiggySettlement({
            importId: String(body.importId), totalCustomerPaid: num("totalCustomerPaid") ?? 0, netPayout: num("netPayout") ?? 0,
            totalFees: num("totalFees"), complaintCancellationCharges: num("complaintCancellationCharges"), totalTaxes: num("totalTaxes"),
            adsSpend: num("adsSpend"), otherChargesRefunds: num("otherChargesRefunds"), db: firestore,
          });
        return {};
      case "delete":
        if (p === "zomato") await deleteImportAndData(String(body.importId), firestore);
        else await deleteSwiggyImportAndData(String(body.importId), firestore);
        return {};
      case "category":
        if (p !== "swiggy") throw new Error("Categories are Swiggy-only.");
        await upsertSwiggyItemCategory(String(body.itemName ?? ""), String(body.category ?? ""), String(body.subCategory ?? ""), firestore);
        return {};
      default:
        throw new Error("Unknown action.");
    }
  });
}

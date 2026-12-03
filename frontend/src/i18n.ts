import { createContext, useContext } from "react";
import translations from "./locales/tr.json";

export type Language = "en" | "tr";
export const LanguageContext = createContext<Language>("en");
const turkish: Record<string, string> = translations;
const displayCodes = new Set([
  "NEW",
  "CONFIRMED",
  "PREPARING",
  "READY_TO_SHIP",
  "SHIPPED",
  "COMPLETED",
  "DELIVERED",
  "CANCELLED",
  "RETURN_REQUESTED",
  "RETURNED",
  "UNKNOWN",
  "REQUESTED",
  "AWAITING_RECEIPT",
  "RECEIVED",
  "INSPECTED",
  "RESTOCKED",
  "UNSELLABLE",
  "CLOSED",
  "INITIAL_STOCK",
  "ORDER_RESERVATION",
  "RESERVATION_RELEASE",
  "SHIPMENT",
  "RETURN_RESTOCK",
  "MANUAL_ADJUSTMENT",
  "PURCHASE_RECEIPT",
]);

export function useLocale(language?: Language) {
  const active = useContext(LanguageContext);
  const lang = language ?? active;
  const locale = lang === "tr" ? "tr-TR" : "en-US";
  function translate(message: string): string {
    if (lang === "en")
      return displayCodes.has(message)
        ? message[0] + message.slice(1).toLowerCase().replaceAll("_", " ")
        : message;
    if (Object.hasOwn(turkish, message)) return turkish[message];
    const patterns: [RegExp, string][] = [
      [/^(\d+) orders are overdue$/, "$1 sipariş gecikti"],
      [
        /^(\d+) orders have unknown statuses$/,
        "$1 siparişin durumu bilinmiyor",
      ],
      [
        /^(\d+) SKUs are at or below minimum stock$/,
        "$1 ürün stok alt sınırına ulaştı",
      ],
      [/^Missing mappings: (.+)$/, "Eksik sütun eşleştirmeleri: $1"],
      [/^Conflicting order header: (.+)$/, "Sipariş bilgileri tutarsız: $1"],
      [
        /^Conflicting or incomplete order: (.+)$/,
        "Sipariş bilgileri çelişkili veya eksik: $1",
      ],
      [
        /^Order (.+) has reserved stock; review quantity or SKU changes manually$/,
        "$1 için stok ayrılmış. Adet veya stok kodu değişikliğini inceleyin.",
      ],
      [
        /^Insufficient available stock: (.+)$/,
        "Kullanılabilir stok yetersiz: $1",
      ],
      [/^SKU (.+) is missing from inventory$/, "Stokta bulunamayan ürün: $1"],
    ];
    for (const [pattern, replacement] of patterns) {
      if (pattern.test(message)) return message.replace(pattern, replacement);
    }
    return message;
  }
  function date(iso: string) {
    if (!iso) return translate("Unknown");
    return new Intl.DateTimeFormat(locale, { timeZone: "UTC" }).format(
      new Date(iso),
    );
  }
  function currency(minor: number, code: string) {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
    }).format(minor / 100);
  }
  return { tr: translate, locale, date, currency };
}

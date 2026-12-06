/**
 * Merchant normalization: "WOLT*TLV 4421" and "Wolt" map to the same key so
 * learned categories and recurring-payment detection work across variants.
 */
export function normalizeMerchant(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‎‏‪-‮]/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\b(www\.)|(\.com|\.co\.il|\.io)\b/g, "")
    .replace(/[*#_|/\\]+/g, " ")
    .replace(/(^|\s)(ltd|inc|llc|בע"מ|בע״מ|בעמ)(?=\s|$)/g, " ")
    .replace(/\d{3,}/g, "")
    .replace(/[^\p{L}\p{N}\s&'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .slice(0, 3)
    .join(" ");
}

/** Short display version of a raw merchant string. */
export function displayMerchant(raw: string | null | undefined): string {
  if (!raw) return "ללא שם";
  const trimmed = raw.replace(/\s+/g, " ").trim();
  return trimmed.length > 40 ? `${trimmed.slice(0, 38)}…` : trimmed;
}

/** True when two normalized keys refer to the same merchant ("wolt" vs "wolt tlv"). */
export function sameMerchant(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  return a.startsWith(`${b} `) || b.startsWith(`${a} `);
}

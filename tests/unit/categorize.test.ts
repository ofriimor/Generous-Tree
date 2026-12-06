import { describe, expect, it } from "vitest";
import { categorize, categorizeDeterministic, learnedRuleFromCorrection } from "@/lib/domain/categorize";
import { normalizeMerchant } from "@/lib/domain/merchant";
import type { Category, MerchantRule } from "@/lib/domain/types";
import { tx, USER } from "./helpers";

const cat = (id: string, name: string, kind: "expense" | "income" = "expense"): Category => ({
  id, userId: USER, name, icon: "circle", color: "#000", kind, isEssential: false, parentId: null, sortOrder: 0, isArchived: false,
});
const categories = [cat("food", "אוכל ומסעדות"), cat("groc", "סופר וקניות לבית"), cat("fun", "בילויים"), cat("sal", "משכורת", "income")];

describe("merchant normalization", () => {
  it("collapses variants", () => {
    expect(normalizeMerchant("WOLT* 44213")).toBe(normalizeMerchant("Wolt"));
    expect(normalizeMerchant("  שופרסל דיל בע\"מ  ")).toBe("שופרסל דיל");
  });
});

describe("categorization pipeline", () => {
  it("uses keywords against the user's own category names", () => {
    const r = categorizeDeterministic({ merchant: "WOLT*TLV", kind: "expense" }, { categories, rules: [], history: [] });
    expect(r.categoryId).toBe("food");
    expect(r.method).toBe("keyword");
  });

  it("learned corrections beat keywords", () => {
    const rule = learnedRuleFromCorrection("Wolt", "fun", null)!;
    const rules: MerchantRule[] = [{ ...rule, id: "r1", userId: USER, hits: 1, updatedAt: "" }];
    const r = categorizeDeterministic({ merchant: "WOLT*TLV 1234", kind: "expense" }, { categories, rules, history: [] });
    expect(r.categoryId).toBe("fun");
    expect(r.method).toBe("learned");
  });

  it("user rules beat learned rules", () => {
    const rules: MerchantRule[] = [
      { id: "1", userId: USER, pattern: "wolt", matchType: "exact", categoryId: "fun", subcategoryId: null, origin: "learned", hits: 1, updatedAt: "" },
      { id: "2", userId: USER, pattern: "wol", matchType: "contains", categoryId: "groc", subcategoryId: null, origin: "user", hits: 1, updatedAt: "" },
    ];
    expect(categorizeDeterministic({ merchant: "Wolt", kind: "expense" }, { categories, rules, history: [] }).categoryId).toBe("groc");
  });

  it("learns from consistent history", () => {
    const history = [tx({ kind: "expense", amount: "1", merchant: "Mystery Shop", categoryId: "fun" }), tx({ kind: "expense", amount: "1", merchant: "MYSTERY SHOP 22", categoryId: "fun" })];
    const r = categorizeDeterministic({ merchant: "Mystery shop", kind: "expense" }, { categories, rules: [], history });
    expect(r.categoryId).toBe("fun");
    expect(r.method).toBe("history");
  });

  it("only accepts AI answers that point to the user's categories", async () => {
    const ai = async () => ({ category_id: "someone_elses", subcategory_id: null, confidence: 0.99, normalized_merchant: "x", explanation: "x", requires_review: false });
    const r = await categorize({ merchant: "Unknown Place", kind: "expense" }, { categories, rules: [], history: [], ai });
    expect(r.categoryId).toBeNull();
    expect(r.requiresReview).toBe(true);
  });

  it("rejects malformed AI output and survives AI failures", async () => {
    const bad = async () => ({ category_id: "food", confidence: "very" }) as never;
    const r1 = await categorize({ merchant: "Unknown Place", kind: "expense" }, { categories, rules: [], history: [], ai: bad });
    expect(r1.method).toBe("none");
    const failing = async () => {
      throw new Error("provider down");
    };
    const r2 = await categorize({ merchant: "Unknown Place", kind: "expense" }, { categories, rules: [], history: [], ai: failing });
    expect(r2.method).toBe("none");
  });

  it("accepts valid AI output and flags low confidence for review", async () => {
    const ai = async () => ({ category_id: "fun", subcategory_id: null, confidence: 0.55, normalized_merchant: "x", explanation: "בילוי", requires_review: false });
    const r = await categorize({ merchant: "Unknown Place", kind: "expense" }, { categories, rules: [], history: [], ai });
    expect(r.categoryId).toBe("fun");
    expect(r.requiresReview).toBe(true);
  });

  it("does not call the AI when deterministic rules are confident", async () => {
    let called = false;
    const ai = async () => {
      called = true;
      return null;
    };
    await categorize({ merchant: "Shufersal", kind: "expense" }, { categories, rules: [], history: [], ai });
    expect(called).toBe(false);
  });
});

import { parseCsv, parseDate, splitCsv } from "@/lib/csv";
describe("CSV import parsing", () => {
  it("handles Hebrew semicolon exports with quotes", () => {
    const text = '﻿תאריך;בית עסק;סכום\n01/11/2026;"שופרסל, דיל";-123,40\n02/11/2026;משכורת;"15,000.00"\n';
    expect(splitCsv(text)[1]).toEqual(["01/11/2026", "שופרסל, דיל", "-123,40"]);
    const rows = parseCsv(text, { date: 0, merchant: 1, amount: 2, dateFormat: "dmy", negativeIsExpense: true, hasHeader: true });
    expect(rows[0]).toMatchObject({ amount: "123.4", isExpense: true });
    expect(rows[1]).toMatchObject({ amount: "15000", isExpense: false });
  });
  it("maps columns and expense sign", () => {
    const text = "date,desc,amount\n2026-11-01,Wolt,-89.90\n2026-11-02,Salary,15000\n2026-13-01,Bad,1\n";
    const rows = parseCsv(text, { date: 0, merchant: 1, amount: 2, dateFormat: "ymd", negativeIsExpense: true, hasHeader: true });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ date: "2026-11-01", amount: "89.9", isExpense: true, merchant: "Wolt" });
    expect(rows[1]).toMatchObject({ isExpense: false });
  });
  it("validates dates", () => {
    expect(parseDate("31/02/2026", "dmy")).toBeNull();
    expect(parseDate("5.1.26", "dmy")).toBe("2026-01-05");
  });
});

import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, Type } from "@google/genai";
import { z } from "zod";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

// Reusable per-user sliding-window rate limiter factory
function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return function check(key: string): { allowed: boolean; retryAfterSec: number; remaining: number } {
    const now = Date.now();
    const windowStart = now - windowMs;
    const history = (hits.get(key) ?? []).filter((ts) => ts > windowStart);
    if (history.length >= maxRequests) {
      const oldest = history[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      hits.set(key, history);
      return { allowed: false, retryAfterSec, remaining: 0 };
    }
    history.push(now);
    hits.set(key, history);
    return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, maxRequests - history.length) };
  };
}

const checkScanRateLimit = createRateLimiter(15, 10 * 60 * 1000);
const checkInsightsRateLimit = createRateLimiter(15, 10 * 60 * 1000);
const checkVoiceAiRateLimit = createRateLimiter(30, 10 * 60 * 1000);

function getUserRateKey(req: express.Request): string {
  return typeof req.headers["x-user-uid"] === "string" && req.headers["x-user-uid"].trim().length > 0
    ? req.headers["x-user-uid"].trim().slice(0, 128)
    : req.ip || "anonymous";
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured. Add it in Settings > Secrets.");
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      apiVersion: "v1beta",
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function stripJsonFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();
}

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

const VALID_CATEGORIES = [
  "Food & Dining",
  "Groceries",
  "Transport",
  "Shopping",
  "Bills & Utilities",
  "Health",
  "Entertainment",
  "Education",
  "Rent",
  "Other",
] as const;

const receiptRequestSchema = z.object({
  imageBase64: z.string().min(100, "No valid receipt image provided.").max(5_500_000, "Image is too large."),
  mimeType: z.string().optional().default("image/jpeg"),
});

const insightsRequestSchema = z.object({
  currency: z.string().trim().min(1).max(10),
  monthLabel: z.string().trim().min(1).max(40),
  totalIncome: z.number().finite().min(0).max(1_000_000_000),
  totalExpense: z.number().finite().min(0).max(1_000_000_000),
  monthlyLimit: z.number().finite().min(0).max(1_000_000_000).default(0),
  topCategories: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(60),
        amount: z.number().finite().min(0).max(1_000_000_000),
        percent: z.number().finite().min(0).max(100).optional(),
      }),
    )
    .max(15)
    .default([]),
  topMerchants: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(100),
        amount: z.number().finite().min(0).max(1_000_000_000),
        count: z.number().int().min(1).max(10000).optional(),
      }),
    )
    .max(15)
    .default([]),
});

const voiceParseRequestSchema = z.object({
  transcript: z.string().trim().min(1, "Please provide a spoken or typed phrase.").max(500),
  expenseCategories: z.array(z.string().trim().min(1).max(50)).min(1).max(40),
  incomeCategories: z.array(z.string().trim().min(1).max(50)).min(1).max(40),
  todayIso: z
    .string()
    .regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/)
    .optional(),
});

function sanitizeExtractedDate(rawDate: unknown): string {
  if (typeof rawDate !== "string") return "";
  const trimmed = rawDate.trim();
  if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(trimmed)) return trimmed;
  // Convert DD/MM/YYYY or DD-MM-YYYY to YYYY-MM-DD if returned
  const dmy = trimmed.match(/^([0-3]?\d)[/-]([0-1]?\d)[/-](20\d{2})$/);
  if (dmy) {
    const [, dd, mm, yyyy] = dmy;
    return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
  }
  return "";
}

async function handleReceiptScan(req: express.Request, res: express.Response): Promise<void> {
  try {
    const userKeyHeader = getUserRateKey(req);

    const rate = checkScanRateLimit(userKeyHeader);
    res.setHeader("X-RateLimit-Remaining", String(rate.remaining));
    if (!rate.allowed) {
      res.status(429).json({
        error: `You've reached the receipt scan limit. Please wait ${rate.retryAfterSec}s before scanning again.`,
      });
      return;
    }

    const validation = receiptRequestSchema.safeParse(req.body);
    if (!validation.success) {
      const msg = validation.error.issues[0]?.message ?? "Invalid receipt payload.";
      const status = msg.includes("too large") ? 413 : 400;
      res.status(status).json({ error: msg });
      return;
    }

    const rawMime = validation.data.mimeType.toLowerCase();
    const mimeType = ALLOWED_MIME_TYPES.has(rawMime) ? rawMime : "image/jpeg";
    const base64Data = validation.data.imageBase64;
    const cleanBase64 = base64Data.includes(",") ? base64Data.split(",")[1] : base64Data;

    const ai = getGeminiClient();
    const todayIso = new Date().toISOString().slice(0, 10);

    const runVisionExtraction = async () =>
      ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: cleanBase64,
              },
            },
            {
              text:
                `You are a precise receipt OCR engine. Today is ${todayIso}. ` +
                "Inspect the bill/receipt image and return structured JSON with: " +
                "readable (boolean: false if too blurry, dark, cropped, or not a receipt/invoice), " +
                "confidence ('high' | 'medium' | 'low'), " +
                "qualityTip (concise tip if blurry/low-light, else empty string), " +
                "merchant (store/restaurant/vendor name cleanly formatted), " +
                "totalAmount (final grand total amount paid as a positive number, 0 if unreadable), " +
                "tax (GST/VAT/tax numeric amount if shown else 0), " +
                "date (printed receipt date formatted strictly as YYYY-MM-DD, else empty string), " +
                `suggestedCategory (strictly one of: ${VALID_CATEGORIES.map((c) => `'${c}'`).join(", ")}), ` +
                "items (array of up to 12 detected line items with name and numeric price).",
            },
          ],
        },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              readable: { type: Type.BOOLEAN },
              confidence: { type: Type.STRING },
              qualityTip: { type: Type.STRING },
              merchant: { type: Type.STRING },
              totalAmount: { type: Type.NUMBER },
              tax: { type: Type.NUMBER },
              date: { type: Type.STRING },
              suggestedCategory: { type: Type.STRING },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    price: { type: Type.NUMBER },
                  },
                  required: ["name", "price"],
                },
              },
            },
            required: ["readable", "merchant", "totalAmount", "suggestedCategory"],
          },
        },
      });

    let response;
    try {
      response = await runVisionExtraction();
    } catch (firstErr) {
      const msg = firstErr instanceof Error ? firstErr.message : "";
      // Single brief retry on transient 5xx/network hiccup
      if (msg.includes("503") || msg.includes("500") || msg.includes("ECONNRESET")) {
        await new Promise((r) => setTimeout(r, 700));
        response = await runVisionExtraction();
      } else {
        throw firstErr;
      }
    }

    const rawText = stripJsonFences(response.text ?? "{}");

    const parsedRaw = JSON.parse(rawText) as Record<string, unknown>;
    const suggestedCat =
      typeof parsedRaw.suggestedCategory === "string" &&
      (VALID_CATEGORIES as readonly string[]).includes(parsedRaw.suggestedCategory)
        ? parsedRaw.suggestedCategory
        : "Other";

    const parsed = {
      readable: Boolean(parsedRaw.readable),
      confidence:
        parsedRaw.confidence === "high" || parsedRaw.confidence === "medium" || parsedRaw.confidence === "low"
          ? parsedRaw.confidence
          : parsedRaw.readable
            ? "medium"
            : "low",
      qualityTip: typeof parsedRaw.qualityTip === "string" ? parsedRaw.qualityTip.trim() : "",
      merchant: typeof parsedRaw.merchant === "string" ? parsedRaw.merchant.trim().slice(0, 100) : "",
      totalAmount:
        typeof parsedRaw.totalAmount === "number" && Number.isFinite(parsedRaw.totalAmount) && parsedRaw.totalAmount > 0
          ? Math.round(parsedRaw.totalAmount * 100) / 100
          : 0,
      tax:
        typeof parsedRaw.tax === "number" && Number.isFinite(parsedRaw.tax) && parsedRaw.tax >= 0
          ? Math.round(parsedRaw.tax * 100) / 100
          : 0,
      date: sanitizeExtractedDate(parsedRaw.date),
      suggestedCategory: suggestedCat,
      items: Array.isArray(parsedRaw.items)
        ? parsedRaw.items
            .filter(
              (item): item is { name: string; price: number } =>
                typeof item === "object" &&
                item !== null &&
                typeof (item as { name?: unknown }).name === "string" &&
                typeof (item as { price?: unknown }).price === "number",
            )
            .slice(0, 12)
        : [],
    };

    res.json({ parsed });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to scan receipt.";
    const status = message.includes("GEMINI_API_KEY")
      ? 503
      : message.includes("429") || message.includes("RESOURCE_EXHAUSTED")
        ? 429
        : 500;
    res.status(status).json({ error: message });
  }
}

async function handleAiInsights(req: express.Request, res: express.Response): Promise<void> {
  try {
    const rate = checkInsightsRateLimit(getUserRateKey(req));
    res.setHeader("X-RateLimit-Remaining", String(rate.remaining));
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSec));
      res.status(429).json({
        error: `AI Coach rate limit reached. Please wait ${rate.retryAfterSec}s before refreshing insights.`,
      });
      return;
    }

    const validation = insightsRequestSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({
        error: validation.error.issues[0]?.message ?? "Invalid spending summary payload.",
      });
      return;
    }

    const data = validation.data;
    const ai = getGeminiClient();

    const promptPayload = JSON.stringify({
      currency: data.currency,
      period: data.monthLabel,
      totalIncome: data.totalIncome,
      totalExpense: data.totalExpense,
      netSavings: Math.round((data.totalIncome - data.totalExpense) * 100) / 100,
      monthlyBudgetLimit: data.monthlyLimit,
      topCategories: data.topCategories.slice(0, 8),
      topMerchants: data.topMerchants.slice(0, 8),
    });

    const runInsights = async () =>
      ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents:
          "You are SpendWise's friendly, concise personal finance coach. " +
          "Analyze this user's real spending summary and provide practical, encouraging, specific guidance using their exact currency and numbers (never invent transactions). " +
          "Return JSON with: " +
          "headline (short punchy 4-9 word takeaway), " +
          "summary (2 concise sentences summarizing cashflow and biggest driver), " +
          "tips (array of exactly 3 short, actionable, specific savings tips under 140 chars each), " +
          "budgetAlert (short warning string ONLY if monthlyBudgetLimit > 0 and spending is >= 80% of limit or exceeds income, else empty string).\n\n" +
          `Spending Summary JSON:\n${promptPayload}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              summary: { type: Type.STRING },
              tips: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              budgetAlert: { type: Type.STRING },
            },
            required: ["headline", "summary", "tips", "budgetAlert"],
          },
        },
      });

    let response;
    try {
      response = await runInsights();
    } catch (firstErr) {
      const msg = firstErr instanceof Error ? firstErr.message : "";
      if (msg.includes("503") || msg.includes("500") || msg.includes("ECONNRESET")) {
        await new Promise((r) => setTimeout(r, 600));
        response = await runInsights();
      } else {
        throw firstErr;
      }
    }

    const rawText = stripJsonFences(response.text ?? "{}");
    const parsedRaw = JSON.parse(rawText) as Record<string, unknown>;

    const insights = {
      headline:
        typeof parsedRaw.headline === "string" && parsedRaw.headline.trim().length > 0
          ? parsedRaw.headline.trim().slice(0, 120)
          : `${data.monthLabel} Spending Snapshot`,
      summary:
        typeof parsedRaw.summary === "string"
          ? parsedRaw.summary.trim().slice(0, 420)
          : "",
      tips: Array.isArray(parsedRaw.tips)
        ? parsedRaw.tips
            .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
            .map((t) => t.trim().slice(0, 220))
            .slice(0, 4)
        : [],
      budgetAlert:
        typeof parsedRaw.budgetAlert === "string"
          ? parsedRaw.budgetAlert.trim().slice(0, 220)
          : "",
    };

    res.json({ insights });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to generate AI spending insights.";
    const status = message.includes("GEMINI_API_KEY")
      ? 503
      : message.includes("429") || message.includes("RESOURCE_EXHAUSTED")
        ? 429
        : 500;
    res.status(status).json({ error: message });
  }
}

async function handleAiParseVoice(req: express.Request, res: express.Response): Promise<void> {
  try {
    const rate = checkVoiceAiRateLimit(getUserRateKey(req));
    res.setHeader("X-RateLimit-Remaining", String(rate.remaining));
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSec));
      res.status(429).json({
        error: `AI Smart Parse limit reached. Please wait ${rate.retryAfterSec}s before trying again.`,
      });
      return;
    }

    const validation = voiceParseRequestSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({
        error: validation.error.issues[0]?.message ?? "Invalid voice parse payload.",
      });
      return;
    }

    const { transcript, expenseCategories, incomeCategories } = validation.data;
    const todayIso = validation.data.todayIso ?? new Date().toISOString().slice(0, 10);
    const ai = getGeminiClient();

    const runVoiceParse = async () =>
      ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents:
          `You are a smart personal finance transaction parser supporting English, Hindi, and Hinglish. Today's date is ${todayIso}. ` +
          "Parse the user's spoken/typed transaction phrase into structured JSON:\n" +
          "- type: strictly 'expense', 'income', or 'transfer'\n" +
          "- amount: numeric amount (positive number, or 0 if not mentioned; interpret spoken Hindi/English numbers like 'dedh sau' = 150, 'dhai hazar' = 2500, '50k' = 50000)\n" +
          `- category: if type is 'expense', choose the SINGLE closest match strictly from [${expenseCategories.map((c) => JSON.stringify(c)).join(", ")}]. ` +
          `If type is 'income', choose the SINGLE closest match strictly from [${incomeCategories.map((c) => JSON.stringify(c)).join(", ")}]. ` +
          "If type is 'transfer', return 'Transfer'.\n" +
          "- merchant: clean short title/merchant/payer (max 60 chars, e.g. 'Chai', 'Swiggy Dinner', 'Monthly Salary')\n" +
          "- note: concise cleaned note preserving any #tags if mentioned (max 240 chars)\n" +
          `- date: strictly YYYY-MM-DD resolved relative to ${todayIso} (e.g. 'kal'/'yesterday' = -1 day, 'parso' = -2 days, default '${todayIso}').\n\n` +
          `User phrase: ${JSON.stringify(transcript)}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              type: { type: Type.STRING },
              amount: { type: Type.NUMBER },
              category: { type: Type.STRING },
              merchant: { type: Type.STRING },
              note: { type: Type.STRING },
              date: { type: Type.STRING },
            },
            required: ["type", "amount", "category", "merchant", "note", "date"],
          },
        },
      });

    let response;
    try {
      response = await runVoiceParse();
    } catch (firstErr) {
      const msg = firstErr instanceof Error ? firstErr.message : "";
      if (msg.includes("503") || msg.includes("500") || msg.includes("ECONNRESET")) {
        await new Promise((r) => setTimeout(r, 600));
        response = await runVoiceParse();
      } else {
        throw firstErr;
      }
    }

    const rawText = stripJsonFences(response.text ?? "{}");
    const parsedRaw = JSON.parse(rawText) as Record<string, unknown>;

    const txType: "expense" | "income" | "transfer" =
      parsedRaw.type === "income" || parsedRaw.type === "transfer" || parsedRaw.type === "expense"
        ? parsedRaw.type
        : "expense";

    const allowedForType = txType === "income" ? incomeCategories : expenseCategories;
    const rawCat = typeof parsedRaw.category === "string" ? parsedRaw.category.trim() : "";
    const matchedCat =
      txType === "transfer"
        ? "Transfer"
        : allowedForType.find((c) => c.toLowerCase() === rawCat.toLowerCase()) ??
          allowedForType[allowedForType.length - 1] ??
          (txType === "income" ? "Other Income" : "Other");

    const parsed = {
      type: txType,
      amount:
        typeof parsedRaw.amount === "number" && Number.isFinite(parsedRaw.amount) && parsedRaw.amount > 0
          ? Math.round(parsedRaw.amount * 100) / 100
          : 0,
      category: matchedCat,
      merchant:
        typeof parsedRaw.merchant === "string" && parsedRaw.merchant.trim().length > 0
          ? parsedRaw.merchant.trim().slice(0, 100)
          : matchedCat,
      note:
        typeof parsedRaw.note === "string" && parsedRaw.note.trim().length > 0
          ? parsedRaw.note.trim().slice(0, 300)
          : transcript.slice(0, 300),
      date: sanitizeExtractedDate(parsedRaw.date) || todayIso,
    };

    res.json({ parsed });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to smart-parse voice entry.";
    const status = message.includes("GEMINI_API_KEY")
      ? 503
      : message.includes("429") || message.includes("RESOURCE_EXHAUSTED")
        ? 429
        : 500;
    res.status(status).json({ error: message });
  }
}

const assistantRequestSchema = z.object({
  message: z.string().trim().min(1, "Please enter a question or request.").max(600),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().trim().min(1).max(600),
      }),
    )
    .max(12)
    .default([]),
  context: z.object({
    currency: z.string().trim().min(1).max(10),
    todayIso: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/),
    totalNetWorth: z.number().finite().min(-1_000_000_000).max(1_000_000_000),
    monthlyBudgetLimit: z.number().finite().min(0).max(1_000_000_000).default(0),
    thisMonthIncome: z.number().finite().min(0).max(1_000_000_000),
    thisMonthExpense: z.number().finite().min(0).max(1_000_000_000),
    categoryTotals: z
      .array(
        z.object({
          category: z.string().trim().min(1).max(60),
          amount: z.number().finite().min(0).max(1_000_000_000),
        }),
      )
      .max(20)
      .default([]),
    accounts: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(60),
          type: z.string().trim().min(1).max(20),
          balance: z.number().finite().min(-1_000_000_000).max(1_000_000_000),
        }),
      )
      .max(20)
      .default([]),
    upcomingBills: z
      .array(
        z.object({
          title: z.string().trim().min(1).max(80),
          amount: z.number().finite().min(0).max(1_000_000_000),
          dueDate: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/),
        }),
      )
      .max(20)
      .default([]),
    pendingLendBorrow: z
      .array(
        z.object({
          personName: z.string().trim().min(1).max(80),
          direction: z.enum(["lent", "borrowed"]),
          remainingAmount: z.number().finite().min(0).max(1_000_000_000),
        }),
      )
      .max(20)
      .default([]),
    expenseCategories: z.array(z.string().trim().min(1).max(50)).min(1).max(40),
    incomeCategories: z.array(z.string().trim().min(1).max(50)).min(1).max(40),
  }),
});

async function handleAiAssistant(req: express.Request, res: express.Response): Promise<void> {
  try {
    const rate = checkScanRateLimit(getUserRateKey(req));
    res.setHeader("X-RateLimit-Remaining", String(rate.remaining));
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSec));
      res.status(429).json({
        error: `AI Assistant limit reached. Please wait ${rate.retryAfterSec}s before sending another message.`,
      });
      return;
    }

    const validation = assistantRequestSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({
        error: validation.error.issues[0]?.message ?? "Invalid assistant request payload.",
      });
      return;
    }

    const { message, history, context } = validation.data;
    const ai = getGeminiClient();

    const conversationText =
      history.length > 0
        ? history
            .slice(-8)
            .map((h) => `${h.role === "user" ? "User" : "Assistant"}: ${h.text}`)
            .join("\n")
        : "None";

    const snapshotJson = JSON.stringify(context);

    const runAssistant = async () =>
      ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents:
          "You are Budget Buddy, a concise, friendly personal finance AI assistant inside SpendWise. " +
          "You support English and Hinglish seamlessly — match the user's language/tone naturally. " +
          "Use ONLY the provided anonymized finance snapshot below; never invent transactions, accounts, or balances.\n\n" +
          "Return JSON with:\n" +
          "1. reply: a clear, concise, helpful answer (2-5 short sentences or compact bullet lines, using the user's exact currency).\n" +
          "2. suggestedTransaction: null UNLESS the user explicitly asks to log, add, record, or enter an expense, income, or transfer in chat. " +
          "When returning suggestedTransaction, populate:\n" +
          "   - type: strictly 'expense', 'income', or 'transfer'\n" +
          "   - amount: positive numeric amount\n" +
          `   - category: for expense pick strictly from [${context.expenseCategories.map((c) => JSON.stringify(c)).join(", ")}]; ` +
          `for income pick strictly from [${context.incomeCategories.map((c) => JSON.stringify(c)).join(", ")}]; for transfer use 'Transfer'\n` +
          "   - merchant: clean short title/merchant (max 60 chars)\n" +
          "   - note: brief note preserving any #tags (max 240 chars)\n" +
          `   - date: strictly YYYY-MM-DD resolved relative to ${context.todayIso}\n` +
          "   - accountName: matching account name from snapshot if mentioned, else empty string.\n\n" +
          `User Finance Snapshot JSON:\n${snapshotJson}\n\n` +
          `Recent Conversation:\n${conversationText}\n\n` +
          `Current User Message:\n${JSON.stringify(message)}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: { type: Type.STRING },
              suggestedTransaction: {
                type: Type.OBJECT,
                nullable: true,
                properties: {
                  type: { type: Type.STRING },
                  amount: { type: Type.NUMBER },
                  category: { type: Type.STRING },
                  merchant: { type: Type.STRING },
                  note: { type: Type.STRING },
                  date: { type: Type.STRING },
                  accountName: { type: Type.STRING },
                },
                required: ["type", "amount", "category", "merchant", "note", "date", "accountName"],
              },
            },
            required: ["reply"],
          },
        },
      });

    let response;
    try {
      response = await runAssistant();
    } catch (firstErr) {
      const msg = firstErr instanceof Error ? firstErr.message : "";
      if (msg.includes("503") || msg.includes("500") || msg.includes("ECONNRESET")) {
        await new Promise((r) => setTimeout(r, 600));
        response = await runAssistant();
      } else {
        throw firstErr;
      }
    }

    const rawText = stripJsonFences(response.text ?? "{}");
    const parsedRaw = JSON.parse(rawText) as Record<string, unknown>;

    const reply =
      typeof parsedRaw.reply === "string" && parsedRaw.reply.trim().length > 0
        ? parsedRaw.reply.trim().slice(0, 1200)
        : "I checked your numbers — let me know what you'd like to explore or log next.";

    let suggestedTransaction: {
      type: "expense" | "income" | "transfer";
      amount: number;
      category: string;
      merchant: string;
      note: string;
      date: string;
      accountName: string;
    } | null = null;

    if (
      parsedRaw.suggestedTransaction &&
      typeof parsedRaw.suggestedTransaction === "object" &&
      parsedRaw.suggestedTransaction !== null
    ) {
      const st = parsedRaw.suggestedTransaction as Record<string, unknown>;
      const rawAmount =
        typeof st.amount === "number" && Number.isFinite(st.amount) && st.amount > 0
          ? Math.round(st.amount * 100) / 100
          : 0;

      if (rawAmount > 0) {
        const txType: "expense" | "income" | "transfer" =
          st.type === "income" || st.type === "transfer" || st.type === "expense"
            ? st.type
            : "expense";
        const allowedForType =
          txType === "income" ? context.incomeCategories : context.expenseCategories;
        const rawCat = typeof st.category === "string" ? st.category.trim() : "";
        const matchedCat =
          txType === "transfer"
            ? "Transfer"
            : allowedForType.find((c) => c.toLowerCase() === rawCat.toLowerCase()) ??
              allowedForType[allowedForType.length - 1] ??
              (txType === "income" ? "Other Income" : "Other");

        suggestedTransaction = {
          type: txType,
          amount: rawAmount,
          category: matchedCat,
          merchant:
            typeof st.merchant === "string" && st.merchant.trim().length > 0
              ? st.merchant.trim().slice(0, 100)
              : matchedCat,
          note: typeof st.note === "string" ? st.note.trim().slice(0, 300) : "",
          date: sanitizeExtractedDate(st.date) || context.todayIso,
          accountName:
            typeof st.accountName === "string" ? st.accountName.trim().slice(0, 60) : "",
        };
      }
    }

    res.json({ reply, suggestedTransaction });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to reach Budget Buddy AI.";
    const status = message.includes("GEMINI_API_KEY")
      ? 503
      : message.includes("429") || message.includes("RESOURCE_EXHAUSTED")
        ? 429
        : 500;
    res.status(status).json({ error: message });
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "6mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "spendwise" });
  });

  app.post("/api/ai/parse-receipt", (req, res) => {
    void handleReceiptScan(req, res);
  });
  app.post("/api/receipts/scan", (req, res) => {
    void handleReceiptScan(req, res);
  });
  app.post("/api/ai/insights", (req, res) => {
    void handleAiInsights(req, res);
  });
  app.post("/api/ai/parse-voice", (req, res) => {
    void handleAiParseVoice(req, res);
  });
  app.post("/api/ai/assistant", (req, res) => {
    void handleAiAssistant(req, res);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexHtml = path.join(distDir, "index.html");
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send("Build artifacts not found. Run npm run build first.");
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`SpendWise server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Server failed to start:", err);
  process.exit(1);
});

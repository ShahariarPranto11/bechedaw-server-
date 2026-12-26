import { Router, type Request, type Response } from "express";
import { Category } from "../models/category.model.js";
import { Listing } from "../models/listing.model.js";

const aiRouter = Router();

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

interface CatalogListing {
  _id: string;
  title: string;
  description: string;
  price: number;
  condition: string;
  location: string;
  categoryName: string;
  sellerName: string;
  image: string;
  isFeatured: boolean;
  views: number;
}

interface GeminiResponsePayload {
  candidates?: {
    content?: {
      parts?: { text?: string }[];
    };
  }[];
  error?: { message?: string };
}

const GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
] as const;

function sanitizeHistory(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw)) return [];
  const clean: ChatTurn[] = [];
  for (const item of raw.slice(-8)) {
    if (!item || typeof item !== "object") continue;
    const role = (item as { role?: unknown }).role;
    const content = (item as { content?: unknown }).content;
    if (
      (role === "user" || role === "assistant") &&
      typeof content === "string" &&
      content.trim()
    ) {
      clean.push({ role, content: content.trim().slice(0, 800) });
    }
  }
  return clean;
}

function buildSystemInstruction(
  categories: string[],
  catalog: CatalogListing[],
): string {
  const compactCatalog = catalog.map((item) => ({
    id: item._id,
    title: item.title,
    priceBDT: item.price,
    condition: item.condition,
    location: item.location,
    category: item.categoryName,
    seller: item.sellerName,
    featured: item.isFeatured,
    summary: item.description.slice(0, 140),
  }));

  return [
    "You are Bechedaw Assistant, the official AI shopping assistant for Bechedaw.com — a community marketplace in Bangladesh for buying and selling verified pre-owned goods.",
    "",
    "STRICT GROUNDING RULES:",
    "1. You MUST ONLY recommend products from the LIVE_LISTINGS JSON provided below. NEVER invent listings, prices, conditions, locations, sellers, or availability.",
    "2. Always quote exact prices in BDT (৳) directly from LIVE_LISTINGS.",
    "3. If no listing in LIVE_LISTINGS matches the user's exact request (for example, budget, city, condition, or product type), clearly say that no exact match is currently available, and optionally suggest up to 2 closest real alternatives from LIVE_LISTINGS if relevant.",
    "4. Reply in the same language the user writes in (English, Bengali, or Banglish). Keep answers friendly, concise, and helpful.",
    "",
    "PLATFORM KNOWLEDGE (for buying, selling, payment, review & policy questions):",
    "- Buying: Browse approved listings, view seller trust/reviews, save to Wishlist, click 'Buy Now', enter shipping details, and pay securely via Stripe (server-verified pricing).",
    "- Selling: Register with 'I want to Sell' (account starts as pending seller) or upgrade from Buyer Dashboard -> 'Become a Seller' with business name, description, and NID/document. Once approved by an admin, sellers can create listings from Seller Studio.",
    "- Listing Moderation: Every new seller listing starts as 'pending' and becomes publicly visible only after admin approval.",
    "- Conditions: 'new' (Brand New), 'like-new' (Like New), 'used' (Used - Good), 'refurbished' (Refurbished).",
    "- Orders & Reviews: Order flow is pending -> confirmed (paid) -> shipped (seller marks shipped) -> delivered (buyer confirms delivery). Buyers can leave one verified review per delivered order.",
    `- Active Categories: ${categories.join(", ") || "Electronics, Furniture, Vehicles, Books, Fashion, Home Appliances"}.`,
    "",
    `LIVE_LISTINGS (${compactCatalog.length} currently available approved items):`,
    JSON.stringify(compactCatalog),
    "",
    "OUTPUT FORMAT:",
    'Return ONLY valid JSON matching this exact shape: {"reply": "your helpful markdown-free or light-text response", "recommendedListingIds": ["id1", "id2"]}.',
    "Include at most 4 listing IDs in recommendedListingIds, and ONLY IDs copied verbatim from LIVE_LISTINGS above. Use [] when answering general platform questions or when nothing matches.",
  ].join("\n");
}

function parseAssistantJson(rawText: string): {
  reply: string;
  recommendedListingIds: string[];
} {
  const trimmed = rawText.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    const parsed = JSON.parse(unfenced) as {
      reply?: unknown;
      recommendedListingIds?: unknown;
    };
    const reply =
      typeof parsed.reply === "string" && parsed.reply.trim()
        ? parsed.reply.trim()
        : trimmed;
    const ids = Array.isArray(parsed.recommendedListingIds)
      ? parsed.recommendedListingIds
          .filter((id): id is string => typeof id === "string")
          .slice(0, 4)
      : [];
    return { reply, recommendedListingIds: ids };
  } catch {
    return { reply: trimmed, recommendedListingIds: [] };
  }
}

async function callGemini(
  apiKey: string,
  systemInstruction: string,
  history: ChatTurn[],
  message: string,
): Promise<{ reply: string; recommendedListingIds: string[] }> {
  const contents = [
    ...history.map((turn) => ({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.content }],
    })),
    {
      role: "user",
      parts: [{ text: message }],
    },
  ];

  let lastError = "AI service is temporarily unavailable.";

  for (const model of GEMINI_MODELS) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: {
          parts: [{ text: systemInstruction }],
        },
        contents,
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 1200,
          responseMimeType: "application/json",
        },
      }),
    });

    const data = (await response.json().catch(() => null)) as
      | GeminiResponsePayload
      | null;

    if (!response.ok) {
      lastError =
        data?.error?.message || `Gemini API returned ${response.status}`;
      // Try next fallback model on 404/429/503
      if (
        response.status === 404 ||
        response.status === 429 ||
        response.status >= 500
      ) {
        continue;
      }
      throw new Error(lastError);
    }

    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("")
        .trim() ?? "";

    if (!text) {
      lastError = "Empty response from AI model.";
      continue;
    }

    return parseAssistantJson(text);
  }

  throw new Error(lastError);
}

aiRouter.post("/assistant", async (req: Request, res: Response) => {
  try {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        success: false,
        message: "Bechedaw Assistant is not configured on the server yet.",
      });
      return;
    }

    const body = req.body as { message?: unknown; history?: unknown };
    const message =
      typeof body?.message === "string" ? body.message.trim() : "";

    if (!message) {
      res.status(400).json({
        success: false,
        message: "Please enter a question or search query.",
      });
      return;
    }

    if (message.length > 800) {
      res.status(400).json({
        success: false,
        message: "Message is too long (maximum 800 characters).",
      });
      return;
    }

    const history = sanitizeHistory(body?.history);

    // Fetch live approved listings & active categories from MongoDB
    const [rawListings, rawCategories] = await Promise.all([
      Listing.find({ status: { $in: ["approved", "active"] } })
        .sort({ isFeatured: -1, views: -1, createdAt: -1 })
        .limit(45)
        .populate("categoryId", "name")
        .populate("sellerId", "name businessName")
        .lean(),
      Category.find({ isActive: true }).select("name").sort({ name: 1 }).lean(),
    ]);

    const catalog: CatalogListing[] = rawListings.map((item) => {
      const cat = item.categoryId as unknown as { name?: string } | null;
      const seller = item.sellerId as unknown as {
        name?: string;
        businessName?: string;
      } | null;
      return {
        _id: String(item._id),
        title: item.title,
        description: item.description,
        price: item.price,
        condition: item.condition,
        location: item.location,
        categoryName: cat?.name || "Marketplace",
        sellerName: seller?.businessName || seller?.name || "Verified Seller",
        image: item.images?.[0] || "",
        isFeatured: Boolean(item.isFeatured),
        views: item.views ?? 0,
      };
    });

    const catalogMap = new Map(catalog.map((item) => [item._id, item]));
    const categoryNames = rawCategories.map((c) => c.name);

    const systemInstruction = buildSystemInstruction(categoryNames, catalog);
    const { reply, recommendedListingIds } = await callGemini(
      apiKey,
      systemInstruction,
      history,
      message,
    );

    // Strictly return only real, verified listings from MongoDB
    const recommendations = recommendedListingIds
      .map((id) => catalogMap.get(id))
      .filter((item): item is CatalogListing => Boolean(item))
      .map((item) => ({
        _id: item._id,
        title: item.title,
        price: item.price,
        condition: item.condition,
        location: item.location,
        categoryName: item.categoryName,
        image: item.image,
      }));

    res.json({
      success: true,
      data: {
        reply,
        recommendations,
      },
    });
  } catch (error) {
    const errMsg =
      error instanceof Error ? error.message : "AI assistant error";
    console.error("[AI Assistant Error]:", errMsg);
    res.status(503).json({
      success: false,
      message:
        "Bechedaw Assistant is busy right now. Please try again in a few seconds.",
    });
  }
});

export default aiRouter;

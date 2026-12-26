import { Router, type Request, type Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import mongoose, { type SortOrder } from "mongoose";
import { auth } from "../lib/auth.js";
import {
  requireApprovedSeller,
  requireAuth,
} from "../middlewares/auth.middleware.js";
import { Category } from "../models/category.model.js";
import {
  LISTING_CONDITIONS,
  LISTING_STATUSES,
  Listing,
  type ListingCondition,
} from "../models/listing.model.js";
import { Order } from "../models/order.model.js";
import { Review } from "../models/review.model.js";

const listingRouter = Router();

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getSingleParam = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? (value[0] ?? "") : (value ?? "");

const SORT_MAP: Record<string, Record<string, SortOrder>> = {
  newest: { createdAt: -1 },
  price_asc: { price: 1, createdAt: -1 },
  price_desc: { price: -1, createdAt: -1 },
  popular: { views: -1, createdAt: -1 },
};

const VALID_CONDITIONS = new Set<string>(LISTING_CONDITIONS);

const isValidHttpUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
};

// Public browse endpoint — Challenge 2: pure MongoDB search, filter, sort & pagination
listingRouter.get("/", async (req: Request, res: Response, next) => {
  try {
    const filter: Record<string, unknown> = {
      status: { $in: ["approved", "active"] },
    };

    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";
    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      filter.$or = [{ title: regex }, { description: regex }];
    }

    const rawCategory =
      typeof req.query.categoryId === "string"
        ? req.query.categoryId.trim()
        : typeof req.query.category === "string"
          ? req.query.category.trim()
          : "";
    if (rawCategory) {
      if (mongoose.isValidObjectId(rawCategory)) {
        filter.categoryId = new mongoose.Types.ObjectId(rawCategory);
      } else {
        const spaced = escapeRegex(rawCategory.replace(/[-_]+/g, " "));
        const catDoc = await Category.findOne(
          { name: new RegExp(`^${spaced}$`, "i") },
          { _id: 1 },
        ).lean();
        if (!catDoc) {
          res.json({
            success: true,
            data: [],
            meta: { page: 1, limit: 12, total: 0, totalPages: 0 },
          });
          return;
        }
        filter.categoryId = catDoc._id;
      }
    }

    const condition =
      typeof req.query.condition === "string"
        ? req.query.condition.trim().toLowerCase()
        : "";
    if (condition && VALID_CONDITIONS.has(condition)) {
      filter.condition = condition as ListingCondition;
    }

    const location =
      typeof req.query.location === "string" ? req.query.location.trim() : "";
    if (location) {
      filter.location = new RegExp(escapeRegex(location), "i");
    }

    const minPriceRaw = Number(req.query.minPrice);
    const maxPriceRaw = Number(req.query.maxPrice);
    const priceRange: Record<string, number> = {};
    if (
      req.query.minPrice !== undefined &&
      req.query.minPrice !== "" &&
      Number.isFinite(minPriceRaw) &&
      minPriceRaw >= 0
    ) {
      priceRange.$gte = minPriceRaw;
    }
    if (
      req.query.maxPrice !== undefined &&
      req.query.maxPrice !== "" &&
      Number.isFinite(maxPriceRaw) &&
      maxPriceRaw >= 0
    ) {
      priceRange.$lte = maxPriceRaw;
    }
    if (Object.keys(priceRange).length > 0) {
      filter.price = priceRange;
    }

    if (req.query.featured === "true") {
      filter.isFeatured = true;
    }

    const sellerIdParam =
      typeof req.query.sellerId === "string" ? req.query.sellerId.trim() : "";
    if (sellerIdParam && mongoose.isValidObjectId(sellerIdParam)) {
      filter.sellerId = new mongoose.Types.ObjectId(sellerIdParam);
    }

    const sortKey =
      typeof req.query.sort === "string" ? req.query.sort.trim() : "newest";
    const sort = SORT_MAP[sortKey] ?? SORT_MAP.newest;

    const pageRaw = Number(req.query.page);
    const limitRaw = Number(req.query.limit);
    const page =
      Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
    const limit =
      Number.isFinite(limitRaw) && limitRaw >= 1
        ? Math.min(Math.floor(limitRaw), 50)
        : 12;
    const skip = (page - 1) * limit;

    const [total, listings] = await Promise.all([
      Listing.countDocuments(filter),
      Listing.find(filter)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .populate("categoryId", "_id name")
        .populate("sellerId", "_id name sellerStatus profileImage businessName")
        .lean(),
    ]);

    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    res.json({
      success: true,
      data: listings,
      meta: {
        page,
        limit,
        total,
        totalPages,
      },
    });
  } catch (error) {
    next(error);
  }
});

// Seller's own listings (all statuses) — approved sellers only
listingRouter.get(
  "/mine",
  requireAuth,
  requireApprovedSeller,
  async (req: Request, res: Response, next) => {
    try {
      const filter: Record<string, unknown> = {
        sellerId: new mongoose.Types.ObjectId(req.user!.id),
      };
      const statusParam =
        typeof req.query.status === "string" ? req.query.status.trim() : "";
      if (
        statusParam &&
        (LISTING_STATUSES as readonly string[]).includes(statusParam)
      ) {
        filter.status = statusParam;
      }

      const listings = await Listing.find(filter)
        .sort({ createdAt: -1 })
        .populate("categoryId", "_id name")
        .lean();

      res.json({ success: true, data: listings });
    } catch (error) {
      next(error);
    }
  },
);

listingRouter.get(
  "/mine/:id",
  requireAuth,
  requireApprovedSeller,
  async (req: Request, res: Response, next) => {
    try {
      const id = getSingleParam(req.params.id).trim();
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({ success: false, message: "Invalid listing ID." });
        return;
      }

      const listing = await Listing.findOne({
        _id: id,
        sellerId: req.user!.id,
      })
        .populate("categoryId", "_id name")
        .lean();

      if (!listing) {
        res.status(404).json({ success: false, message: "Listing not found." });
        return;
      }

      res.json({ success: true, data: listing });
    } catch (error) {
      next(error);
    }
  },
);

// Single listing details — increments views on public view and attaches seller rating stats
listingRouter.get("/:id", async (req: Request, res: Response, next) => {
  try {
    const id = getSingleParam(req.params.id).trim();
    if (!mongoose.isValidObjectId(id)) {
      res.status(400).json({
        success: false,
        message: "Invalid listing ID.",
      });
      return;
    }

    const listing = await Listing.findById(id)
      .populate("categoryId", "_id name")
      .populate(
        "sellerId",
        "_id name sellerStatus profileImage image businessName businessDescription address",
      )
      .lean();

    if (!listing) {
      res.status(404).json({
        success: false,
        message: "Listing not found.",
      });
      return;
    }

    const isPublic = listing.status === "approved" || listing.status === "active";
    const sellerRef = listing.sellerId as unknown as {
      _id?: mongoose.Types.ObjectId;
    };
    const sellerObjectId = sellerRef?._id;

    if (!isPublic) {
      const session = await auth.api
        .getSession({ headers: fromNodeHeaders(req.headers) })
        .catch(() => null);
      const viewerId = session?.user?.id;
      const viewerRole = session?.user?.role;
      const isOwner =
        Boolean(viewerId) &&
        sellerObjectId &&
        String(sellerObjectId) === viewerId;
      const isAdmin = viewerRole === "admin";

      if (!isOwner && !isAdmin) {
        res.status(404).json({
          success: false,
          message: "Listing not found.",
        });
        return;
      }
    } else {
      await Listing.updateOne({ _id: listing._id }, { $inc: { views: 1 } });
      listing.views += 1;
    }

    let sellerRating = { averageRating: 0, reviewCount: 0 };
    if (sellerObjectId) {
      const [stats] = await Review.aggregate<{
        averageRating: number;
        reviewCount: number;
      }>([
        { $match: { sellerId: sellerObjectId } },
        {
          $group: {
            _id: "$sellerId",
            averageRating: { $avg: "$rating" },
            reviewCount: { $sum: 1 },
          },
        },
      ]);
      if (stats) {
        sellerRating = {
          averageRating: Number(stats.averageRating.toFixed(1)),
          reviewCount: stats.reviewCount,
        };
      }
    }

    res.json({
      success: true,
      data: {
        ...listing,
        sellerRating,
      },
    });
  } catch (error) {
    next(error);
  }
});

// Create listing (approved sellers only; saved as pending for admin moderation)
listingRouter.post(
  "/",
  requireAuth,
  requireApprovedSeller,
  async (req: Request, res: Response, next) => {
    try {
      const body = req.body as {
        title?: unknown;
        description?: unknown;
        images?: unknown;
        price?: unknown;
        categoryId?: unknown;
        condition?: unknown;
        location?: unknown;
      };

      const title = typeof body?.title === "string" ? body.title.trim() : "";
      const description =
        typeof body?.description === "string" ? body.description.trim() : "";
      const location =
        typeof body?.location === "string" ? body.location.trim() : "";
      const categoryId =
        typeof body?.categoryId === "string" ? body.categoryId.trim() : "";
      const condition =
        typeof body?.condition === "string"
          ? body.condition.trim().toLowerCase()
          : "";
      const price = Number(body?.price);
      const images = Array.isArray(body?.images)
        ? body.images
            .filter((img): img is string => typeof img === "string")
            .map((img) => img.trim())
            .filter(isValidHttpUrl)
        : [];

      if (title.length < 3) {
        res.status(400).json({
          success: false,
          message: "Title must be at least 3 characters.",
        });
        return;
      }
      if (description.length < 10) {
        res.status(400).json({
          success: false,
          message: "Description must be at least 10 characters.",
        });
        return;
      }
      if (!Number.isFinite(price) || price <= 0) {
        res.status(400).json({
          success: false,
          message: "Price must be a positive number.",
        });
        return;
      }
      if (!mongoose.isValidObjectId(categoryId)) {
        res.status(400).json({
          success: false,
          message: "Please select a valid category.",
        });
        return;
      }
      if (!VALID_CONDITIONS.has(condition)) {
        res.status(400).json({
          success: false,
          message: "Please select a valid condition.",
        });
        return;
      }
      if (!location) {
        res.status(400).json({
          success: false,
          message: "Location is required.",
        });
        return;
      }
      if (images.length === 0) {
        res.status(400).json({
          success: false,
          message: "At least one valid image URL is required.",
        });
        return;
      }

      const categoryExists = await Category.exists({ _id: categoryId });
      if (!categoryExists) {
        res.status(404).json({
          success: false,
          message: "Selected category does not exist.",
        });
        return;
      }

      const created = await Listing.create({
        title,
        description,
        images,
        price,
        categoryId,
        condition: condition as ListingCondition,
        location,
        sellerId: req.user!.id,
        status: "pending",
        isFeatured: false,
        views: 0,
      });

      res.status(201).json({
        success: true,
        data: created,
      });
    } catch (error) {
      next(error);
    }
  },
);

// Update listing (owner approved seller only)
listingRouter.patch(
  "/:id",
  requireAuth,
  requireApprovedSeller,
  async (req: Request, res: Response, next) => {
    try {
      const id = getSingleParam(req.params.id).trim();
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid listing ID.",
        });
        return;
      }

      const listing = await Listing.findById(id);
      if (!listing) {
        res.status(404).json({
          success: false,
          message: "Listing not found.",
        });
        return;
      }

      if (String(listing.sellerId) !== req.user!.id) {
        res.status(403).json({
          success: false,
          message: "You can only edit your own listings.",
        });
        return;
      }

      if (listing.status === "sold") {
        res.status(409).json({
          success: false,
          message: "Sold listings cannot be edited to protect order history.",
        });
        return;
      }

      const body = req.body as {
        title?: unknown;
        description?: unknown;
        images?: unknown;
        price?: unknown;
        categoryId?: unknown;
        condition?: unknown;
        location?: unknown;
      };

      if (typeof body?.title === "string" && body.title.trim().length >= 3) {
        listing.title = body.title.trim();
      }
      if (
        typeof body?.description === "string" &&
        body.description.trim().length >= 10
      ) {
        listing.description = body.description.trim();
      }
      if (typeof body?.location === "string" && body.location.trim()) {
        listing.location = body.location.trim();
      }
      if (body?.price !== undefined) {
        const price = Number(body.price);
        if (!Number.isFinite(price) || price <= 0) {
          res.status(400).json({
            success: false,
            message: "Price must be a positive number.",
          });
          return;
        }
        listing.price = price;
      }
      if (typeof body?.categoryId === "string" && body.categoryId.trim()) {
        if (!mongoose.isValidObjectId(body.categoryId.trim())) {
          res.status(400).json({
            success: false,
            message: "Invalid category ID.",
          });
          return;
        }
        const categoryExists = await Category.exists({
          _id: body.categoryId.trim(),
        });
        if (!categoryExists) {
          res.status(404).json({
            success: false,
            message: "Selected category does not exist.",
          });
          return;
        }
        listing.categoryId = new mongoose.Types.ObjectId(
          body.categoryId.trim(),
        );
      }
      if (typeof body?.condition === "string") {
        const condition = body.condition.trim().toLowerCase();
        if (!VALID_CONDITIONS.has(condition)) {
          res.status(400).json({
            success: false,
            message: "Invalid condition.",
          });
          return;
        }
        listing.condition = condition as ListingCondition;
      }
      if (Array.isArray(body?.images)) {
        const validImages = body.images
          .filter((img): img is string => typeof img === "string")
          .map((img) => img.trim())
          .filter(isValidHttpUrl);
        if (validImages.length === 0) {
          res.status(400).json({
            success: false,
            message: "At least one valid image URL is required.",
          });
          return;
        }
        listing.images = validImages;
      }

      // Rejected listings are resubmitted for moderation after edits
      if (listing.status === "rejected") {
        listing.status = "pending";
      }

      await listing.save();

      res.json({
        success: true,
        data: listing,
      });
    } catch (error) {
      next(error);
    }
  },
);

// Delete listing (owner approved seller only; blocks if active/confirmed orders exist)
listingRouter.delete(
  "/:id",
  requireAuth,
  requireApprovedSeller,
  async (req: Request, res: Response, next) => {
    try {
      const id = getSingleParam(req.params.id).trim();
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid listing ID.",
        });
        return;
      }

      const listing = await Listing.findById(id);
      if (!listing) {
        res.status(404).json({
          success: false,
          message: "Listing not found.",
        });
        return;
      }

      if (String(listing.sellerId) !== req.user!.id) {
        res.status(403).json({
          success: false,
          message: "You can only delete your own listings.",
        });
        return;
      }

      const activeOrders = await Order.countDocuments({
        listingId: listing._id,
        status: { $in: ["confirmed", "shipped"] },
      });
      if (activeOrders > 0) {
        res.status(409).json({
          success: false,
          message:
            "Cannot delete a listing with active confirmed or shipped orders.",
        });
        return;
      }

      await listing.deleteOne();

      res.json({
        success: true,
        message: "Listing deleted successfully.",
      });
    } catch (error) {
      next(error);
    }
  },
);

export default listingRouter;

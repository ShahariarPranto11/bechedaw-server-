import { Router, type Request, type Response } from "express";
import mongoose from "mongoose";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { Order } from "../models/order.model.js";
import { Review } from "../models/review.model.js";

const reviewRouter = Router();

interface PopulatedReviewer {
  name?: string;
  profileImage?: string | null;
  image?: string | null;
  address?: string;
}

interface PopulatedListing {
  title?: string;
}

// Public testimonials / seller / listing reviews
reviewRouter.get("/", async (req: Request, res: Response, next) => {
  try {
    const filter: Record<string, unknown> = {};

    const sellerId =
      typeof req.query.sellerId === "string" ? req.query.sellerId.trim() : "";
    if (sellerId && mongoose.isValidObjectId(sellerId)) {
      filter.sellerId = new mongoose.Types.ObjectId(sellerId);
    }

    const listingId =
      typeof req.query.listingId === "string" ? req.query.listingId.trim() : "";
    if (listingId && mongoose.isValidObjectId(listingId)) {
      filter.listingId = new mongoose.Types.ObjectId(listingId);
    }

    const limitRaw = Number(req.query.limit);
    const limit =
      Number.isFinite(limitRaw) && limitRaw > 0
        ? Math.min(Math.floor(limitRaw), 50)
        : 20;

    const reviews = await Review.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate("reviewerId", "name profileImage image address")
      .populate("listingId", "title")
      .lean();

    const formatted = reviews.map((review) => {
      const reviewer = review.reviewerId as unknown as PopulatedReviewer | null;
      const listing = review.listingId as unknown as PopulatedListing | null;

      return {
        _id: String(review._id),
        orderId: String(review.orderId),
        rating: review.rating,
        comment: review.comment,
        createdAt: review.createdAt,
        reviewerName: reviewer?.name || "Verified Buyer",
        reviewerImage: reviewer?.profileImage ?? reviewer?.image ?? null,
        reviewerLocation: reviewer?.address || undefined,
        listingTitle: listing?.title || undefined,
      };
    });

    res.json({
      success: true,
      data: formatted,
    });
  } catch (error) {
    next(error);
  }
});

// Logged-in buyer's own submitted reviews
reviewRouter.get(
  "/me",
  requireAuth,
  async (req: Request, res: Response, next) => {
    try {
      const reviews = await Review.find({ reviewerId: req.user!.id })
        .sort({ createdAt: -1 })
        .populate("listingId", "_id title images price")
        .populate("sellerId", "_id name businessName")
        .lean();

      res.json({
        success: true,
        data: reviews,
      });
    } catch (error) {
      next(error);
    }
  },
);

// Leave a single review for a delivered order
reviewRouter.post(
  "/",
  requireAuth,
  async (req: Request, res: Response, next) => {
    try {
      const body = req.body as {
        orderId?: unknown;
        rating?: unknown;
        comment?: unknown;
      };

      const orderId =
        typeof body?.orderId === "string" ? body.orderId.trim() : "";
      const rating = Number(body?.rating);
      const comment =
        typeof body?.comment === "string" ? body.comment.trim() : "";

      if (!mongoose.isValidObjectId(orderId)) {
        res.status(400).json({
          success: false,
          message: "Invalid order ID.",
        });
        return;
      }

      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        res.status(400).json({
          success: false,
          message: "Rating must be a whole number between 1 and 5.",
        });
        return;
      }

      if (comment.length < 5) {
        res.status(400).json({
          success: false,
          message: "Review comment must be at least 5 characters.",
        });
        return;
      }

      const order = await Order.findById(orderId).lean();
      if (!order) {
        res.status(404).json({
          success: false,
          message: "Order not found.",
        });
        return;
      }

      if (String(order.buyerId) !== req.user!.id) {
        res.status(403).json({
          success: false,
          message: "You can only review orders you purchased.",
        });
        return;
      }

      if (order.status !== "delivered") {
        res.status(400).json({
          success: false,
          message: "You can only leave a review after the order is delivered.",
        });
        return;
      }

      const existing = await Review.exists({ orderId: order._id });
      if (existing) {
        res.status(409).json({
          success: false,
          message: "You have already reviewed this order.",
        });
        return;
      }

      const created = await Review.create({
        orderId: order._id,
        reviewerId: req.user!.id,
        sellerId: order.sellerId,
        listingId: order.listingId,
        rating,
        comment,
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

export default reviewRouter;

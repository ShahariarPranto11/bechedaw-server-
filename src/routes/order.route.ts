import { Router, type Request, type Response } from "express";
import mongoose from "mongoose";
import {
  requireApprovedSeller,
  requireAuth,
} from "../middlewares/auth.middleware.js";
import { Listing } from "../models/listing.model.js";
import {
  ORDER_STATUSES,
  Order,
  type OrderStatus,
} from "../models/order.model.js";
import { Payment } from "../models/payment.model.js";
import { Review } from "../models/review.model.js";

const orderRouter = Router();

const getSingleParam = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? (value[0] ?? "") : (value ?? "");

const VALID_ORDER_STATUSES = new Set<string>(ORDER_STATUSES);

// Buyer's purchase orders
orderRouter.get(
  "/my-purchases",
  requireAuth,
  async (req: Request, res: Response, next) => {
    try {
      const orders = await Order.find({ buyerId: req.user!.id })
        .sort({ createdAt: -1 })
        .populate("sellerId", "_id name email businessName profileImage")
        .populate("listingId", "_id title images status")
        .lean();

      const orderIds = orders.map((order) => order._id);
      const [reviews, payments] = await Promise.all([
        Review.find({ orderId: { $in: orderIds } })
          .select("orderId rating comment")
          .lean(),
        Payment.find({ orderId: { $in: orderIds } })
          .select("orderId transactionId method status")
          .lean(),
      ]);

      const reviewMap = new Map(
        reviews.map((rev) => [String(rev.orderId), rev]),
      );
      const paymentMap = new Map(
        payments.map((pay) => [String(pay.orderId), pay]),
      );

      const enriched = orders.map((order) => {
        const key = String(order._id);
        const payment = paymentMap.get(key) ?? null;
        const review = reviewMap.get(key) ?? null;
        return {
          ...order,
          transactionId: payment?.transactionId ?? null,
          paymentMethod: payment?.method ?? null,
          hasReview: Boolean(review),
          review,
        };
      });

      res.json({
        success: true,
        data: enriched,
      });
    } catch (error) {
      next(error);
    }
  },
);

// Seller's received sales orders
orderRouter.get(
  "/my-sales",
  requireAuth,
  requireApprovedSeller,
  async (req: Request, res: Response, next) => {
    try {
      const orders = await Order.find({ sellerId: req.user!.id })
        .sort({ createdAt: -1 })
        .populate("buyerId", "_id name email phone profileImage")
        .populate("listingId", "_id title images status")
        .lean();

      const orderIds = orders.map((order) => order._id);
      const payments = await Payment.find({ orderId: { $in: orderIds } })
        .select("orderId transactionId method status")
        .lean();
      const paymentMap = new Map(
        payments.map((pay) => [String(pay.orderId), pay]),
      );

      const enriched = orders.map((order) => {
        const payment = paymentMap.get(String(order._id)) ?? null;
        return {
          ...order,
          transactionId: payment?.transactionId ?? null,
          paymentMethod: payment?.method ?? null,
        };
      });

      res.json({
        success: true,
        data: enriched,
      });
    } catch (error) {
      next(error);
    }
  },
);

// Single order details (strict IDOR protection: buyer, seller, or admin only)
orderRouter.get(
  "/:id",
  requireAuth,
  async (req: Request, res: Response, next) => {
    try {
      const id = getSingleParam(req.params.id).trim();
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid order ID.",
        });
        return;
      }

      const order = await Order.findById(id)
        .populate("buyerId", "_id name email phone profileImage")
        .populate("sellerId", "_id name email phone businessName profileImage")
        .populate("listingId", "_id title images status condition location")
        .lean();

      if (!order) {
        res.status(404).json({
          success: false,
          message: "Order not found.",
        });
        return;
      }

      const buyerRef = order.buyerId as unknown as {
        _id?: mongoose.Types.ObjectId;
      };
      const sellerRef = order.sellerId as unknown as {
        _id?: mongoose.Types.ObjectId;
      };

      const isBuyer = String(buyerRef?._id ?? order.buyerId) === req.user!.id;
      const isSeller =
        String(sellerRef?._id ?? order.sellerId) === req.user!.id;
      const isAdmin = req.user!.role === "admin";

      if (!isBuyer && !isSeller && !isAdmin) {
        res.status(403).json({
          success: false,
          message: "You do not have permission to view this order.",
        });
        return;
      }

      const [payment, review] = await Promise.all([
        Payment.findOne({ orderId: order._id }).lean(),
        Review.findOne({ orderId: order._id }).lean(),
      ]);

      res.json({
        success: true,
        data: {
          ...order,
          payment: payment ?? null,
          review: review ?? null,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

// Update order status with role-based lifecycle rules
orderRouter.patch(
  "/:id/status",
  requireAuth,
  async (req: Request, res: Response, next) => {
    try {
      const id = getSingleParam(req.params.id).trim();
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid order ID.",
        });
        return;
      }

      const body = req.body as { status?: unknown };
      const nextStatus =
        typeof body?.status === "string"
          ? body.status.trim().toLowerCase()
          : "";

      if (!VALID_ORDER_STATUSES.has(nextStatus)) {
        res.status(400).json({
          success: false,
          message: "Invalid order status.",
        });
        return;
      }

      const order = await Order.findById(id);
      if (!order) {
        res.status(404).json({
          success: false,
          message: "Order not found.",
        });
        return;
      }

      const isBuyer = String(order.buyerId) === req.user!.id;
      const isSeller = String(order.sellerId) === req.user!.id;
      const isAdmin = req.user!.role === "admin";

      if (!isBuyer && !isSeller && !isAdmin) {
        res.status(403).json({
          success: false,
          message: "You do not have permission to update this order.",
        });
        return;
      }

      const target = nextStatus as OrderStatus;

      if (isAdmin) {
        order.status = target;
        if (target === "refunded") {
          order.paymentStatus = "refunded";
          await Payment.updateMany(
            { orderId: order._id },
            { $set: { status: "refunded" } },
          );
          await Listing.updateOne(
            { _id: order.listingId, status: "sold" },
            { $set: { status: "approved" } },
          );
        }
      } else if (isSeller) {
        const allowedSellerMove =
          (order.status === "confirmed" && target === "shipped") ||
          (order.status === "shipped" && target === "delivered");
        if (!allowedSellerMove) {
          res.status(400).json({
            success: false,
            message: `Sellers cannot move an order from ${order.status} to ${target}.`,
          });
          return;
        }
        order.status = target;
      } else if (isBuyer) {
        const allowedBuyerMove =
          (order.status === "shipped" && target === "delivered") ||
          (order.status === "pending" &&
            order.paymentStatus === "unpaid" &&
            target === "cancelled");
        if (!allowedBuyerMove) {
          res.status(400).json({
            success: false,
            message: `Buyers cannot move an order from ${order.status} to ${target}.`,
          });
          return;
        }
        order.status = target;
      }

      await order.save();

      res.json({
        success: true,
        data: order,
      });
    } catch (error) {
      next(error);
    }
  },
);

export default orderRouter;

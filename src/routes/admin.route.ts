import { Router, type Request, type Response } from "express";
import mongoose from "mongoose";
import { requireAuth, requireRole } from "../middlewares/auth.middleware.js";
import { Listing } from "../models/listing.model.js";
import { Order } from "../models/order.model.js";
import { Payment } from "../models/payment.model.js";
import { Review } from "../models/review.model.js";
import { SellerApplication } from "../models/seller-application.model.js";
import { User } from "../models/user.model.js";

const adminRouter = Router();

adminRouter.use(requireAuth, requireRole("admin"));

const getSingleParam = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? (value[0] ?? "") : (value ?? "");

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* -------------------------------------------------------------------------- */
/*                                Manage Users                                */
/* -------------------------------------------------------------------------- */

adminRouter.get("/users", async (req: Request, res: Response, next) => {
  try {
    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";
    const role =
      typeof req.query.role === "string" ? req.query.role.trim() : "";

    const filter: Record<string, unknown> = {};
    if (role && ["user", "seller", "admin"].includes(role)) {
      filter.role = role;
    }
    if (search) {
      const pattern = new RegExp(escapeRegex(search), "i");
      filter.$or = [{ name: pattern }, { email: pattern }];
    }

    const users = await User.find(filter)
      .sort({ createdAt: -1 })
      .select("-__v")
      .lean();

    const userIds = users.map((u) => u._id);
    const [orderCounts, listingCounts] = await Promise.all([
      Order.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        { $match: { buyerId: { $in: userIds } } },
        { $group: { _id: "$buyerId", count: { $sum: 1 } } },
      ]),
      Listing.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        { $match: { sellerId: { $in: userIds } } },
        { $group: { _id: "$sellerId", count: { $sum: 1 } } },
      ]),
    ]);

    const orderMap = new Map(orderCounts.map((c) => [String(c._id), c.count]));
    const listingMap = new Map(
      listingCounts.map((c) => [String(c._id), c.count]),
    );

    const enriched = users.map((u) => ({
      ...u,
      ordersCount: orderMap.get(String(u._id)) ?? 0,
      listingsCount: listingMap.get(String(u._id)) ?? 0,
    }));

    res.json({ success: true, data: enriched });
  } catch (error) {
    next(error);
  }
});

adminRouter.patch(
  "/users/:id/ban",
  async (req: Request, res: Response, next) => {
    try {
      const id = getSingleParam(req.params.id).trim();
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({ success: false, message: "Invalid user ID." });
        return;
      }

      if (id === req.user!.id) {
        res.status(400).json({
          success: false,
          message: "You cannot ban your own admin account.",
        });
        return;
      }

      const user = await User.findById(id);
      if (!user) {
        res.status(404).json({ success: false, message: "User not found." });
        return;
      }

      if (user.role === "admin") {
        res.status(403).json({
          success: false,
          message: "Admin accounts cannot be banned.",
        });
        return;
      }

      const body = req.body as { isBanned?: unknown };
      user.isBanned =
        typeof body?.isBanned === "boolean" ? body.isBanned : !user.isBanned;
      await user.save();

      res.json({ success: true, data: user });
    } catch (error) {
      next(error);
    }
  },
);

adminRouter.patch(
  "/users/:id/promote",
  async (req: Request, res: Response, next) => {
    try {
      const id = getSingleParam(req.params.id).trim();
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({ success: false, message: "Invalid user ID." });
        return;
      }

      const user = await User.findById(id);
      if (!user) {
        res.status(404).json({ success: false, message: "User not found." });
        return;
      }

      if (user.role === "admin") {
        res.status(400).json({
          success: false,
          message: "Admin accounts cannot be converted to sellers.",
        });
        return;
      }

      user.role = "seller";
      user.sellerStatus = "approved";
      await user.save();

      await SellerApplication.updateMany(
        { userId: user._id, status: "pending" },
        {
          $set: {
            status: "approved",
            reviewedBy: new mongoose.Types.ObjectId(req.user!.id),
            reviewedAt: new Date(),
          },
        },
      );

      res.json({ success: true, data: user });
    } catch (error) {
      next(error);
    }
  },
);

/* -------------------------------------------------------------------------- */
/*                     Manage Sellers & Seller Applications                   */
/* -------------------------------------------------------------------------- */

adminRouter.get("/sellers", async (req: Request, res: Response, next) => {
  try {
    const statusFilter =
      typeof req.query.status === "string" ? req.query.status.trim() : "";

    const sellerQuery: Record<string, unknown> = { role: "seller" };
    if (
      statusFilter &&
      ["pending", "approved", "rejected"].includes(statusFilter)
    ) {
      sellerQuery.sellerStatus = statusFilter;
    }

    const [sellers, applications] = await Promise.all([
      User.find(sellerQuery).sort({ createdAt: -1 }).select("-__v").lean(),
      SellerApplication.find()
        .sort({ createdAt: -1 })
        .populate("userId", "_id name email role sellerStatus profileImage")
        .populate("reviewedBy", "_id name email")
        .lean(),
    ]);

    const sellerIds = sellers.map((s) => s._id);
    const [listingStats, salesStats] = await Promise.all([
      Listing.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        { $match: { sellerId: { $in: sellerIds } } },
        { $group: { _id: "$sellerId", count: { $sum: 1 } } },
      ]),
      Order.aggregate<{
        _id: mongoose.Types.ObjectId;
        count: number;
        revenue: number;
      }>([
        { $match: { sellerId: { $in: sellerIds }, paymentStatus: "paid" } },
        {
          $group: {
            _id: "$sellerId",
            count: { $sum: 1 },
            revenue: { $sum: "$amount" },
          },
        },
      ]),
    ]);

    const listingMap = new Map(
      listingStats.map((s) => [String(s._id), s.count]),
    );
    const salesMap = new Map(salesStats.map((s) => [String(s._id), s]));

    const enrichedSellers = sellers.map((seller) => {
      const sales = salesMap.get(String(seller._id));
      return {
        ...seller,
        listingsCount: listingMap.get(String(seller._id)) ?? 0,
        salesCount: sales?.count ?? 0,
        totalRevenue: sales?.revenue ?? 0,
      };
    });

    res.json({
      success: true,
      data: {
        sellers: enrichedSellers,
        applications,
      },
    });
  } catch (error) {
    next(error);
  }
});

adminRouter.patch(
  "/sellers/:id/status",
  async (req: Request, res: Response, next) => {
    try {
      const id = getSingleParam(req.params.id).trim();
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({ success: false, message: "Invalid seller ID." });
        return;
      }

      const body = req.body as { sellerStatus?: unknown };
      const nextStatus =
        typeof body?.sellerStatus === "string"
          ? body.sellerStatus.trim().toLowerCase()
          : "";

      if (!["approved", "rejected", "pending"].includes(nextStatus)) {
        res.status(400).json({
          success: false,
          message: "sellerStatus must be approved, rejected, or pending.",
        });
        return;
      }

      const seller = await User.findById(id);
      if (!seller || seller.role !== "seller") {
        res.status(404).json({ success: false, message: "Seller not found." });
        return;
      }

      seller.sellerStatus = nextStatus as "pending" | "approved" | "rejected";
      await seller.save();

      res.json({ success: true, data: seller });
    } catch (error) {
      next(error);
    }
  },
);

adminRouter.patch(
  "/seller-applications/:id",
  async (req: Request, res: Response, next) => {
    try {
      const id = getSingleParam(req.params.id).trim();
      if (!mongoose.isValidObjectId(id)) {
        res
          .status(400)
          .json({ success: false, message: "Invalid application ID." });
        return;
      }

      const body = req.body as { status?: unknown };
      const decision =
        typeof body?.status === "string"
          ? body.status.trim().toLowerCase()
          : "";

      if (decision !== "approved" && decision !== "rejected") {
        res.status(400).json({
          success: false,
          message: "Decision status must be approved or rejected.",
        });
        return;
      }

      const application = await SellerApplication.findById(id);
      if (!application) {
        res
          .status(404)
          .json({ success: false, message: "Application not found." });
        return;
      }

      application.status = decision;
      application.reviewedBy = new mongoose.Types.ObjectId(req.user!.id);
      application.reviewedAt = new Date();
      await application.save();

      if (decision === "approved") {
        await User.findByIdAndUpdate(application.userId, {
          $set: {
            role: "seller",
            sellerStatus: "approved",
            businessName: application.businessName,
            businessDescription: application.businessDescription,
          },
        });
      }

      res.json({ success: true, data: application });
    } catch (error) {
      next(error);
    }
  },
);

/* -------------------------------------------------------------------------- */
/*                               Manage Listings                              */
/* -------------------------------------------------------------------------- */

adminRouter.get("/listings", async (req: Request, res: Response, next) => {
  try {
    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";
    const status =
      typeof req.query.status === "string" ? req.query.status.trim() : "";
    const sort =
      typeof req.query.sort === "string" ? req.query.sort.trim() : "newest";

    const filter: Record<string, unknown> = {};
    if (
      status &&
      ["pending", "approved", "active", "rejected", "sold"].includes(status)
    ) {
      filter.status =
        status === "approved" ? { $in: ["approved", "active"] } : status;
    }
    if (search) {
      const pattern = new RegExp(escapeRegex(search), "i");
      filter.$or = [
        { title: pattern },
        { description: pattern },
        { location: pattern },
      ];
    }

    const sortSpec: Record<string, 1 | -1> =
      sort === "price_asc"
        ? { price: 1 }
        : sort === "price_desc"
          ? { price: -1 }
          : sort === "popular"
            ? { views: -1 }
            : { createdAt: -1 };

    const listings = await Listing.find(filter)
      .sort(sortSpec)
      .populate("categoryId", "_id name")
      .populate("sellerId", "_id name email businessName sellerStatus")
      .lean();

    res.json({ success: true, data: listings });
  } catch (error) {
    next(error);
  }
});

adminRouter.patch("/listings/:id", async (req: Request, res: Response, next) => {
  try {
    const id = getSingleParam(req.params.id).trim();
    if (!mongoose.isValidObjectId(id)) {
      res.status(400).json({ success: false, message: "Invalid listing ID." });
      return;
    }

    const body = req.body as { status?: unknown; isFeatured?: unknown };
    const updates: Record<string, unknown> = {};

    if (typeof body?.status === "string") {
      const nextStatus = body.status.trim().toLowerCase();
      if (
        !["pending", "approved", "active", "rejected", "sold"].includes(
          nextStatus,
        )
      ) {
        res.status(400).json({
          success: false,
          message: "Invalid listing status.",
        });
        return;
      }
      updates.status = nextStatus;
    }

    if (typeof body?.isFeatured === "boolean") {
      updates.isFeatured = body.isFeatured;
    }

    const updated = await Listing.findByIdAndUpdate(id, updates, {
      returnDocument: "after",
    })
      .populate("categoryId", "_id name")
      .populate("sellerId", "_id name email businessName sellerStatus")
      .lean();

    if (!updated) {
      res.status(404).json({ success: false, message: "Listing not found." });
      return;
    }

    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
});

adminRouter.delete(
  "/listings/:id",
  async (req: Request, res: Response, next) => {
    try {
      const id = getSingleParam(req.params.id).trim();
      if (!mongoose.isValidObjectId(id)) {
        res
          .status(400)
          .json({ success: false, message: "Invalid listing ID." });
        return;
      }

      const activeOrder = await Order.exists({
        listingId: id,
        status: { $in: ["confirmed", "shipped"] },
      });
      if (activeOrder) {
        res.status(409).json({
          success: false,
          message:
            "Cannot remove a listing with active confirmed or shipped orders.",
        });
        return;
      }

      const deleted = await Listing.findByIdAndDelete(id);
      if (!deleted) {
        res.status(404).json({ success: false, message: "Listing not found." });
        return;
      }

      res.json({ success: true, message: "Listing removed." });
    } catch (error) {
      next(error);
    }
  },
);

/* -------------------------------------------------------------------------- */
/*                                Manage Orders                               */
/* -------------------------------------------------------------------------- */

adminRouter.get("/orders", async (req: Request, res: Response, next) => {
  try {
    const status =
      typeof req.query.status === "string" ? req.query.status.trim() : "";
    const paymentStatus =
      typeof req.query.paymentStatus === "string"
        ? req.query.paymentStatus.trim()
        : "";
    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";

    const filter: Record<string, unknown> = {};
    if (
      status &&
      [
        "pending",
        "confirmed",
        "shipped",
        "delivered",
        "cancelled",
        "refunded",
      ].includes(status)
    ) {
      filter.status = status;
    }
    if (
      paymentStatus &&
      ["unpaid", "paid", "failed", "refunded"].includes(paymentStatus)
    ) {
      filter.paymentStatus = paymentStatus;
    }

    const orders = await Order.find(filter)
      .sort({ createdAt: -1 })
      .populate("buyerId", "_id name email")
      .populate("sellerId", "_id name email businessName")
      .lean();

    const orderIds = orders.map((o) => o._id);
    const payments = await Payment.find({ orderId: { $in: orderIds } })
      .select("orderId transactionId method status")
      .lean();
    const paymentMap = new Map(payments.map((p) => [String(p.orderId), p]));

    let enriched = orders.map((order) => {
      const payment = paymentMap.get(String(order._id)) ?? null;
      return {
        ...order,
        transactionId: payment?.transactionId ?? null,
        paymentMethod: payment?.method ?? null,
      };
    });

    if (search) {
      const lower = search.toLowerCase();
      enriched = enriched.filter((order) => {
        const buyer = order.buyerId as unknown as {
          name?: string;
          email?: string;
        } | null;
        const seller = order.sellerId as unknown as {
          name?: string;
          email?: string;
          businessName?: string;
        } | null;
        return (
          String(order._id).toLowerCase().includes(lower) ||
          (order.listingSnapshot?.title ?? "").toLowerCase().includes(lower) ||
          (buyer?.name ?? "").toLowerCase().includes(lower) ||
          (buyer?.email ?? "").toLowerCase().includes(lower) ||
          (seller?.name ?? "").toLowerCase().includes(lower) ||
          (seller?.businessName ?? "").toLowerCase().includes(lower)
        );
      });
    }

    res.json({ success: true, data: enriched });
  } catch (error) {
    next(error);
  }
});

/* -------------------------------------------------------------------------- */
/*                             Manage Transactions                            */
/* -------------------------------------------------------------------------- */

adminRouter.get("/transactions", async (req: Request, res: Response, next) => {
  try {
    const status =
      typeof req.query.status === "string" ? req.query.status.trim() : "";

    const filter: Record<string, unknown> = {};
    if (status && ["pending", "paid", "failed", "refunded"].includes(status)) {
      filter.status = status;
    }

    const [transactions, totalsAgg] = await Promise.all([
      Payment.find(filter)
        .sort({ createdAt: -1 })
        .populate({
          path: "orderId",
          select: "_id buyerId sellerId listingSnapshot status amount",
          populate: [
            { path: "buyerId", select: "_id name email" },
            { path: "sellerId", select: "_id name email businessName" },
          ],
        })
        .lean(),
      Payment.aggregate<{ _id: string; total: number; count: number }>([
        {
          $group: {
            _id: "$status",
            total: { $sum: "$amount" },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const byStatus = new Map(totalsAgg.map((t) => [t._id, t]));
    const summary = {
      totalCount: totalsAgg.reduce((sum, t) => sum + t.count, 0),
      paidRevenue: byStatus.get("paid")?.total ?? 0,
      paidCount: byStatus.get("paid")?.count ?? 0,
      refundedAmount: byStatus.get("refunded")?.total ?? 0,
      refundedCount: byStatus.get("refunded")?.count ?? 0,
      failedCount: byStatus.get("failed")?.count ?? 0,
    };

    res.json({
      success: true,
      data: {
        summary,
        transactions,
      },
    });
  } catch (error) {
    next(error);
  }
});

/* -------------------------------------------------------------------------- */
/*                               Manage Reviews                               */
/* -------------------------------------------------------------------------- */

adminRouter.get("/reviews", async (_req: Request, res: Response, next) => {
  try {
    const reviews = await Review.find()
      .sort({ createdAt: -1 })
      .populate("reviewerId", "_id name email profileImage")
      .populate("sellerId", "_id name email businessName")
      .populate("listingId", "_id title images price")
      .lean();

    res.json({ success: true, data: reviews });
  } catch (error) {
    next(error);
  }
});

adminRouter.delete(
  "/reviews/:id",
  async (req: Request, res: Response, next) => {
    try {
      const id = getSingleParam(req.params.id).trim();
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({ success: false, message: "Invalid review ID." });
        return;
      }

      const deleted = await Review.findByIdAndDelete(id);
      if (!deleted) {
        res.status(404).json({ success: false, message: "Review not found." });
        return;
      }

      res.json({ success: true, message: "Review removed." });
    } catch (error) {
      next(error);
    }
  },
);

export default adminRouter;

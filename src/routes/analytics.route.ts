import { Router, type Request, type Response } from "express";
import mongoose from "mongoose";
import {
  requireApprovedSeller,
  requireAuth,
  requireRole,
} from "../middlewares/auth.middleware.js";
import { Listing } from "../models/listing.model.js";
import { Order } from "../models/order.model.js";
import { Review } from "../models/review.model.js";
import { SellerApplication } from "../models/seller-application.model.js";
import { User } from "../models/user.model.js";

const analyticsRouter = Router();

interface SummaryFacet {
  totalOrders: number;
  paidOrders: number;
  deliveredOrders: number;
  pendingOrders: number;
  totalSpent: number;
}

interface StatusFacet {
  _id: string;
  count: number;
}

interface MonthlyFacet {
  _id: string;
  spent: number;
  orders: number;
}

// Buyer dashboard analytics (Challenge 4: MongoDB Aggregation Pipeline)
analyticsRouter.get(
  "/user",
  requireAuth,
  async (req: Request, res: Response, next) => {
    try {
      const buyerId = new mongoose.Types.ObjectId(req.user!.id);
      const sixMonthsAgo = new Date();
      sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
      sixMonthsAgo.setDate(1);
      sixMonthsAgo.setHours(0, 0, 0, 0);

      const [aggResult, userDoc, totalReviews, recentOrders, recentReviews] =
        await Promise.all([
          Order.aggregate<{
            summary: SummaryFacet[];
            statusBreakdown: StatusFacet[];
            monthlySpending: MonthlyFacet[];
          }>([
            { $match: { buyerId } },
            {
              $facet: {
                summary: [
                  {
                    $group: {
                      _id: null,
                      totalOrders: { $sum: 1 },
                      paidOrders: {
                        $sum: {
                          $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0],
                        },
                      },
                      deliveredOrders: {
                        $sum: {
                          $cond: [{ $eq: ["$status", "delivered"] }, 1, 0],
                        },
                      },
                      pendingOrders: {
                        $sum: {
                          $cond: [{ $eq: ["$status", "pending"] }, 1, 0],
                        },
                      },
                      totalSpent: {
                        $sum: {
                          $cond: [
                            { $eq: ["$paymentStatus", "paid"] },
                            "$amount",
                            0,
                          ],
                        },
                      },
                    },
                  },
                  { $project: { _id: 0 } },
                ],
                statusBreakdown: [
                  {
                    $group: {
                      _id: "$status",
                      count: { $sum: 1 },
                    },
                  },
                  { $sort: { count: -1, _id: 1 } },
                ],
                monthlySpending: [
                  {
                    $match: {
                      paymentStatus: "paid",
                      createdAt: { $gte: sixMonthsAgo },
                    },
                  },
                  {
                    $group: {
                      _id: {
                        $dateToString: {
                          format: "%Y-%m",
                          date: "$createdAt",
                        },
                      },
                      spent: { $sum: "$amount" },
                      orders: { $sum: 1 },
                    },
                  },
                  { $sort: { _id: 1 } },
                ],
              },
            },
          ]),
          User.findById(buyerId).select("wishlist").lean(),
          Review.countDocuments({ reviewerId: buyerId }),
          Order.find({ buyerId })
            .sort({ createdAt: -1 })
            .limit(5)
            .populate("sellerId", "_id name businessName")
            .lean(),
          Review.find({ reviewerId: buyerId })
            .sort({ createdAt: -1 })
            .limit(3)
            .populate("listingId", "_id title images")
            .populate("sellerId", "_id name businessName")
            .lean(),
        ]);

      const rawSummary = aggResult[0]?.summary?.[0];
      const summary = {
        totalOrders: rawSummary?.totalOrders ?? 0,
        paidOrders: rawSummary?.paidOrders ?? 0,
        deliveredOrders: rawSummary?.deliveredOrders ?? 0,
        pendingOrders: rawSummary?.pendingOrders ?? 0,
        totalSpent: rawSummary?.totalSpent ?? 0,
        wishlistCount: userDoc?.wishlist?.length ?? 0,
        totalReviews,
      };

      const statusBreakdown = (aggResult[0]?.statusBreakdown ?? []).map(
        (item) => ({
          status: item._id,
          count: item.count,
        }),
      );

      const monthlySpending = (aggResult[0]?.monthlySpending ?? []).map(
        (item) => ({
          month: item._id,
          spent: item.spent,
          orders: item.orders,
        }),
      );

      res.json({
        success: true,
        data: {
          summary,
          statusBreakdown,
          monthlySpending,
          recentOrders,
          recentReviews,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

interface SellerSummaryFacet {
  totalOrders: number;
  paidOrders: number;
  totalRevenue: number;
  pendingShipments: number;
  deliveredOrders: number;
}

interface RevenueFacet {
  _id: string;
  revenue: number;
  orders: number;
}

// Seller dashboard analytics (Challenge 4: $match, $group, $lookup, $project, $sort)
analyticsRouter.get(
  "/seller",
  requireAuth,
  requireApprovedSeller,
  async (req: Request, res: Response, next) => {
    try {
      const sellerId = new mongoose.Types.ObjectId(req.user!.id);
      const sixMonthsAgo = new Date();
      sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
      sixMonthsAgo.setDate(1);
      sixMonthsAgo.setHours(0, 0, 0, 0);

      const [listingStats, orderAgg, recentOrders] = await Promise.all([
        Listing.aggregate<{ _id: string; count: number; views: number }>([
          { $match: { sellerId } },
          {
            $group: {
              _id: "$status",
              count: { $sum: 1 },
              views: { $sum: "$views" },
            },
          },
          { $sort: { count: -1 } },
        ]),
        Order.aggregate<{
          summary: SellerSummaryFacet[];
          statusBreakdown: StatusFacet[];
          monthlyRevenue: RevenueFacet[];
          revenueByCategory: RevenueFacet[];
        }>([
          { $match: { sellerId } },
          {
            $facet: {
              summary: [
                {
                  $group: {
                    _id: null,
                    totalOrders: { $sum: 1 },
                    paidOrders: {
                      $sum: {
                        $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0],
                      },
                    },
                    totalRevenue: {
                      $sum: {
                        $cond: [
                          { $eq: ["$paymentStatus", "paid"] },
                          "$amount",
                          0,
                        ],
                      },
                    },
                    pendingShipments: {
                      $sum: {
                        $cond: [{ $eq: ["$status", "confirmed"] }, 1, 0],
                      },
                    },
                    deliveredOrders: {
                      $sum: {
                        $cond: [{ $eq: ["$status", "delivered"] }, 1, 0],
                      },
                    },
                  },
                },
                { $project: { _id: 0 } },
              ],
              statusBreakdown: [
                { $group: { _id: "$status", count: { $sum: 1 } } },
                { $sort: { count: -1, _id: 1 } },
              ],
              monthlyRevenue: [
                {
                  $match: {
                    paymentStatus: "paid",
                    createdAt: { $gte: sixMonthsAgo },
                  },
                },
                {
                  $group: {
                    _id: {
                      $dateToString: { format: "%Y-%m", date: "$createdAt" },
                    },
                    revenue: { $sum: "$amount" },
                    orders: { $sum: 1 },
                  },
                },
                { $sort: { _id: 1 } },
              ],
              revenueByCategory: [
                { $match: { paymentStatus: "paid" } },
                {
                  $lookup: {
                    from: "listings",
                    localField: "listingId",
                    foreignField: "_id",
                    as: "listing",
                  },
                },
                {
                  $unwind: {
                    path: "$listing",
                    preserveNullAndEmptyArrays: true,
                  },
                },
                {
                  $lookup: {
                    from: "categories",
                    localField: "listing.categoryId",
                    foreignField: "_id",
                    as: "category",
                  },
                },
                {
                  $unwind: {
                    path: "$category",
                    preserveNullAndEmptyArrays: true,
                  },
                },
                {
                  $group: {
                    _id: { $ifNull: ["$category.name", "Uncategorized"] },
                    revenue: { $sum: "$amount" },
                    orders: { $sum: 1 },
                  },
                },
                { $sort: { revenue: -1 } },
              ],
            },
          },
        ]),
        Order.find({ sellerId })
          .sort({ createdAt: -1 })
          .limit(5)
          .populate("buyerId", "_id name email")
          .lean(),
      ]);

      const countFor = (statuses: string[]) =>
        listingStats
          .filter((s) => statuses.includes(s._id))
          .reduce((sum, s) => sum + s.count, 0);

      const rawOrders = orderAgg[0]?.summary?.[0];
      const summary = {
        totalListings: listingStats.reduce((sum, s) => sum + s.count, 0),
        activeListings: countFor(["approved", "active"]),
        pendingListings: countFor(["pending"]),
        soldListings: countFor(["sold"]),
        rejectedListings: countFor(["rejected"]),
        totalViews: listingStats.reduce((sum, s) => sum + s.views, 0),
        totalOrders: rawOrders?.totalOrders ?? 0,
        paidOrders: rawOrders?.paidOrders ?? 0,
        totalRevenue: rawOrders?.totalRevenue ?? 0,
        pendingShipments: rawOrders?.pendingShipments ?? 0,
        deliveredOrders: rawOrders?.deliveredOrders ?? 0,
      };

      res.json({
        success: true,
        data: {
          summary,
          listingStatusBreakdown: listingStats.map((s) => ({
            status: s._id,
            count: s.count,
          })),
          orderStatusBreakdown: (orderAgg[0]?.statusBreakdown ?? []).map(
            (s) => ({ status: s._id, count: s.count }),
          ),
          monthlyRevenue: (orderAgg[0]?.monthlyRevenue ?? []).map((m) => ({
            month: m._id,
            revenue: m.revenue,
            orders: m.orders,
          })),
          revenueByCategory: (orderAgg[0]?.revenueByCategory ?? []).map(
            (c) => ({ category: c._id, revenue: c.revenue, orders: c.orders }),
          ),
          recentOrders,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

// Admin platform-wide analytics (Challenge 4: MongoDB Aggregation Pipelines)
analyticsRouter.get(
  "/admin",
  requireAuth,
  requireRole("admin"),
  async (_req: Request, res: Response, next) => {
    try {
      const sixMonthsAgo = new Date();
      sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
      sixMonthsAgo.setDate(1);
      sixMonthsAgo.setHours(0, 0, 0, 0);

      const [
        userAgg,
        listingAgg,
        orderAgg,
        pendingApplications,
        totalReviews,
        recentOrders,
      ] = await Promise.all([
        User.aggregate<{
          totals: {
            totalUsers: number;
            bannedUsers: number;
            totalSellers: number;
            approvedSellers: number;
            pendingSellers: number;
            rejectedSellers: number;
          }[];
        }>([
          {
            $facet: {
              totals: [
                {
                  $group: {
                    _id: null,
                    totalUsers: { $sum: 1 },
                    bannedUsers: {
                      $sum: { $cond: [{ $eq: ["$isBanned", true] }, 1, 0] },
                    },
                    totalSellers: {
                      $sum: { $cond: [{ $eq: ["$role", "seller"] }, 1, 0] },
                    },
                    approvedSellers: {
                      $sum: {
                        $cond: [
                          {
                            $and: [
                              { $eq: ["$role", "seller"] },
                              { $eq: ["$sellerStatus", "approved"] },
                            ],
                          },
                          1,
                          0,
                        ],
                      },
                    },
                    pendingSellers: {
                      $sum: {
                        $cond: [
                          {
                            $and: [
                              { $eq: ["$role", "seller"] },
                              { $eq: ["$sellerStatus", "pending"] },
                            ],
                          },
                          1,
                          0,
                        ],
                      },
                    },
                    rejectedSellers: {
                      $sum: {
                        $cond: [
                          {
                            $and: [
                              { $eq: ["$role", "seller"] },
                              { $eq: ["$sellerStatus", "rejected"] },
                            ],
                          },
                          1,
                          0,
                        ],
                      },
                    },
                  },
                },
                { $project: { _id: 0 } },
              ],
            },
          },
        ]),
        Listing.aggregate<{
          byStatus: { _id: string; count: number }[];
          monthlyListings: { _id: string; listings: number }[];
          popularCategories: { _id: string; listings: number; views: number }[];
        }>([
          {
            $facet: {
              byStatus: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
              monthlyListings: [
                { $match: { createdAt: { $gte: sixMonthsAgo } } },
                {
                  $group: {
                    _id: {
                      $dateToString: { format: "%Y-%m", date: "$createdAt" },
                    },
                    listings: { $sum: 1 },
                  },
                },
                { $sort: { _id: 1 } },
              ],
              popularCategories: [
                {
                  $lookup: {
                    from: "categories",
                    localField: "categoryId",
                    foreignField: "_id",
                    as: "category",
                  },
                },
                {
                  $unwind: {
                    path: "$category",
                    preserveNullAndEmptyArrays: true,
                  },
                },
                {
                  $group: {
                    _id: { $ifNull: ["$category.name", "Uncategorized"] },
                    listings: { $sum: 1 },
                    views: { $sum: "$views" },
                  },
                },
                { $sort: { listings: -1, views: -1 } },
                { $limit: 6 },
              ],
            },
          },
        ]),
        Order.aggregate<{
          summary: {
            totalOrders: number;
            paidOrders: number;
            totalRevenue: number;
          }[];
          statusBreakdown: StatusFacet[];
          monthlyOrders: { _id: string; revenue: number; orders: number }[];
        }>([
          {
            $facet: {
              summary: [
                {
                  $group: {
                    _id: null,
                    totalOrders: { $sum: 1 },
                    paidOrders: {
                      $sum: {
                        $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0],
                      },
                    },
                    totalRevenue: {
                      $sum: {
                        $cond: [
                          { $eq: ["$paymentStatus", "paid"] },
                          "$amount",
                          0,
                        ],
                      },
                    },
                  },
                },
                { $project: { _id: 0 } },
              ],
              statusBreakdown: [
                { $group: { _id: "$status", count: { $sum: 1 } } },
                { $sort: { count: -1, _id: 1 } },
              ],
              monthlyOrders: [
                { $match: { createdAt: { $gte: sixMonthsAgo } } },
                {
                  $group: {
                    _id: {
                      $dateToString: { format: "%Y-%m", date: "$createdAt" },
                    },
                    orders: { $sum: 1 },
                    revenue: {
                      $sum: {
                        $cond: [
                          { $eq: ["$paymentStatus", "paid"] },
                          "$amount",
                          0,
                        ],
                      },
                    },
                  },
                },
                { $sort: { _id: 1 } },
              ],
            },
          },
        ]),
        SellerApplication.countDocuments({ status: "pending" }),
        Review.countDocuments(),
        Order.find()
          .sort({ createdAt: -1 })
          .limit(5)
          .populate("buyerId", "_id name email")
          .populate("sellerId", "_id name businessName")
          .lean(),
      ]);

      const u = userAgg[0]?.totals?.[0];
      const listingByStatus = listingAgg[0]?.byStatus ?? [];
      const countListings = (statuses: string[]) =>
        listingByStatus
          .filter((s) => statuses.includes(s._id))
          .reduce((sum, s) => sum + s.count, 0);

      const o = orderAgg[0]?.summary?.[0];

      // Merge monthly listings + monthly orders/revenue into a unified timeline
      const monthMap = new Map<
        string,
        { month: string; listings: number; orders: number; revenue: number }
      >();
      for (const item of listingAgg[0]?.monthlyListings ?? []) {
        monthMap.set(item._id, {
          month: item._id,
          listings: item.listings,
          orders: 0,
          revenue: 0,
        });
      }
      for (const item of orderAgg[0]?.monthlyOrders ?? []) {
        const existing = monthMap.get(item._id) ?? {
          month: item._id,
          listings: 0,
          orders: 0,
          revenue: 0,
        };
        existing.orders = item.orders;
        existing.revenue = item.revenue;
        monthMap.set(item._id, existing);
      }

      const monthlyTrends = Array.from(monthMap.values()).sort((a, b) =>
        a.month.localeCompare(b.month),
      );

      res.json({
        success: true,
        data: {
          summary: {
            totalUsers: u?.totalUsers ?? 0,
            bannedUsers: u?.bannedUsers ?? 0,
            totalSellers: u?.totalSellers ?? 0,
            approvedSellers: u?.approvedSellers ?? 0,
            pendingSellers: u?.pendingSellers ?? 0,
            pendingApplications,
            totalListings: listingByStatus.reduce((s, x) => s + x.count, 0),
            activeListings: countListings(["approved", "active"]),
            pendingListings: countListings(["pending"]),
            soldListings: countListings(["sold"]),
            totalOrders: o?.totalOrders ?? 0,
            paidOrders: o?.paidOrders ?? 0,
            totalRevenue: o?.totalRevenue ?? 0,
            totalReviews,
          },
          monthlyTrends,
          popularCategories: (listingAgg[0]?.popularCategories ?? []).map(
            (c) => ({
              category: c._id,
              listings: c.listings,
              views: c.views,
            }),
          ),
          sellerApprovalBreakdown: [
            { status: "approved", count: u?.approvedSellers ?? 0 },
            { status: "pending", count: u?.pendingSellers ?? 0 },
            { status: "rejected", count: u?.rejectedSellers ?? 0 },
          ],
          orderStatusBreakdown: (orderAgg[0]?.statusBreakdown ?? []).map(
            (s) => ({ status: s._id, count: s.count }),
          ),
          recentOrders,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

export default analyticsRouter;

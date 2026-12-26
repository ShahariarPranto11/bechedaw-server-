import { Router, type Request, type Response } from "express";
import mongoose, { type PipelineStage } from "mongoose";
import { Category } from "../models/category.model.js";
import { Listing } from "../models/listing.model.js";
import { requireAuth, requireRole } from "../middlewares/auth.middleware.js";

const categoryRouter = Router();

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const slugToNamePattern = (slug: string): RegExp => {
  const spaced = escapeRegex(slug.trim().replace(/[-_]+/g, " "));
  return new RegExp(`^${spaced}$`, "i");
};

const getSingleParam = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? (value[0] ?? "") : (value ?? "");

categoryRouter.get("/", async (req: Request, res: Response, next) => {
  try {
    const activeOnly = req.query.active === "true";
    const limitRaw = Number(req.query.limit);
    const limit =
      Number.isFinite(limitRaw) && limitRaw > 0
        ? Math.min(Math.floor(limitRaw), 100)
        : 0;

    const pipeline: PipelineStage[] = [];
    if (activeOnly) {
      pipeline.push({ $match: { isActive: true } });
    }

    pipeline.push(
      {
        $lookup: {
          from: "listings",
          let: { catId: "$_id" },
          pipeline: [
            {
              $match: {
                $expr: { $eq: ["$categoryId", "$$catId"] },
                status: { $in: ["approved", "active"] },
              },
            },
            { $count: "count" },
          ],
          as: "listingStats",
        },
      },
      {
        $addFields: {
          listingCount: {
            $ifNull: [{ $arrayElemAt: ["$listingStats.count", 0] }, 0],
          },
        },
      },
      {
        $project: {
          listingStats: 0,
          __v: 0,
        },
      },
      { $sort: { listingCount: -1, name: 1 } },
    );

    if (limit > 0) {
      pipeline.push({ $limit: limit });
    }

    const categories = await Category.aggregate(pipeline);

    res.json({
      success: true,
      data: categories,
    });
  } catch (error) {
    next(error);
  }
});

categoryRouter.get("/:id", async (req: Request, res: Response, next) => {
  try {
    const idParam = getSingleParam(req.params.id).trim();
    const match = mongoose.isValidObjectId(idParam)
      ? { _id: new mongoose.Types.ObjectId(idParam) }
      : { name: slugToNamePattern(idParam) };

    const [category] = await Category.aggregate([
      { $match: match },
      {
        $lookup: {
          from: "listings",
          let: { catId: "$_id" },
          pipeline: [
            {
              $match: {
                $expr: { $eq: ["$categoryId", "$$catId"] },
                status: { $in: ["approved", "active"] },
              },
            },
            { $count: "count" },
          ],
          as: "listingStats",
        },
      },
      {
        $addFields: {
          listingCount: {
            $ifNull: [{ $arrayElemAt: ["$listingStats.count", 0] }, 0],
          },
        },
      },
      { $project: { listingStats: 0, __v: 0 } },
    ]);

    if (!category) {
      res.status(404).json({
        success: false,
        message: "Category not found.",
      });
      return;
    }

    res.json({
      success: true,
      data: category,
    });
  } catch (error) {
    next(error);
  }
});

categoryRouter.post(
  "/",
  requireAuth,
  requireRole("admin"),
  async (req: Request, res: Response, next) => {
    try {
      const body = req.body as {
        name?: unknown;
        description?: unknown;
        image?: unknown;
        isActive?: unknown;
      };

      const name = typeof body?.name === "string" ? body.name.trim() : "";
      const description =
        typeof body?.description === "string" ? body.description.trim() : "";
      const image = typeof body?.image === "string" ? body.image.trim() : "";
      const isActive =
        typeof body?.isActive === "boolean" ? body.isActive : true;

      if (!name || !description || !image) {
        res.status(400).json({
          success: false,
          message: "Name, description, and image URL are required.",
        });
        return;
      }

      const existing = await Category.findOne({
        name: new RegExp(`^${escapeRegex(name)}$`, "i"),
      });
      if (existing) {
        res.status(409).json({
          success: false,
          message: "A category with this name already exists.",
        });
        return;
      }

      const created = await Category.create({
        name,
        description,
        image,
        isActive,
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

categoryRouter.patch(
  "/:id",
  requireAuth,
  requireRole("admin"),
  async (req: Request, res: Response, next) => {
    try {
      const id = getSingleParam(req.params.id).trim();
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid category ID.",
        });
        return;
      }

      const body = req.body as {
        name?: unknown;
        description?: unknown;
        image?: unknown;
        isActive?: unknown;
      };

      const updates: Record<string, unknown> = {};
      if (typeof body?.name === "string" && body.name.trim()) {
        updates.name = body.name.trim();
      }
      if (typeof body?.description === "string" && body.description.trim()) {
        updates.description = body.description.trim();
      }
      if (typeof body?.image === "string" && body.image.trim()) {
        updates.image = body.image.trim();
      }
      if (typeof body?.isActive === "boolean") {
        updates.isActive = body.isActive;
      }

      const updated = await Category.findByIdAndUpdate(id, updates, {
        returnDocument: "after",
        runValidators: true,
      });

      if (!updated) {
        res.status(404).json({
          success: false,
          message: "Category not found.",
        });
        return;
      }

      res.json({
        success: true,
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  },
);

categoryRouter.delete(
  "/:id",
  requireAuth,
  requireRole("admin"),
  async (req: Request, res: Response, next) => {
    try {
      const id = getSingleParam(req.params.id).trim();
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid category ID.",
        });
        return;
      }

      const attachedListings = await Listing.countDocuments({ categoryId: id });
      if (attachedListings > 0) {
        res.status(409).json({
          success: false,
          message: `Cannot delete this category because ${attachedListings} listing(s) are still attached to it.`,
        });
        return;
      }

      const deleted = await Category.findByIdAndDelete(id);
      if (!deleted) {
        res.status(404).json({
          success: false,
          message: "Category not found.",
        });
        return;
      }

      res.json({
        success: true,
        message: "Category deleted successfully.",
      });
    } catch (error) {
      next(error);
    }
  },
);

export default categoryRouter;

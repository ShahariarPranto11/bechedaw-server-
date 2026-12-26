import { Router, type Request, type Response } from "express";
import mongoose from "mongoose";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { Listing } from "../models/listing.model.js";
import { User } from "../models/user.model.js";

const userRouter = Router();

const getSingleParam = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? (value[0] ?? "") : (value ?? "");

userRouter.get("/me", requireAuth, async (req: Request, res: Response, next) => {
  try {
    const user = await User.findById(req.user!.id).select("-__v").lean();
    if (!user) {
      res.status(404).json({
        success: false,
        message: "User not found.",
      });
      return;
    }

    res.json({
      success: true,
      data: user,
    });
  } catch (error) {
    next(error);
  }
});

userRouter.patch(
  "/me",
  requireAuth,
  async (req: Request, res: Response, next) => {
    try {
      const body = req.body as {
        name?: unknown;
        profileImage?: unknown;
        phone?: unknown;
        address?: unknown;
        businessName?: unknown;
        businessDescription?: unknown;
      };

      const updates: Record<string, unknown> = {};
      if (typeof body?.name === "string" && body.name.trim().length >= 2) {
        updates.name = body.name.trim();
      }
      if (typeof body?.profileImage === "string") {
        const img = body.profileImage.trim() || null;
        updates.profileImage = img;
        updates.image = img;
      }
      if (typeof body?.phone === "string") {
        updates.phone = body.phone.trim();
      }
      if (typeof body?.address === "string") {
        updates.address = body.address.trim();
      }
      if (req.user!.role === "seller") {
        if (typeof body?.businessName === "string") {
          updates.businessName = body.businessName.trim();
        }
        if (typeof body?.businessDescription === "string") {
          updates.businessDescription = body.businessDescription.trim();
        }
      }

      const updated = await User.findByIdAndUpdate(req.user!.id, updates, {
        returnDocument: "after",
        runValidators: true,
      })
        .select("-__v")
        .lean();

      if (!updated) {
        res.status(404).json({
          success: false,
          message: "User not found.",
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

userRouter.get(
  "/me/wishlist",
  requireAuth,
  async (req: Request, res: Response, next) => {
    try {
      const user = await User.findById(req.user!.id)
        .select("wishlist")
        .populate({
          path: "wishlist",
          populate: [
            { path: "categoryId", select: "_id name" },
            { path: "sellerId", select: "_id name sellerStatus" },
          ],
        })
        .lean();

      res.json({
        success: true,
        data: user?.wishlist ?? [],
      });
    } catch (error) {
      next(error);
    }
  },
);

userRouter.post(
  "/me/wishlist/:listingId",
  requireAuth,
  async (req: Request, res: Response, next) => {
    try {
      const listingId = getSingleParam(req.params.listingId).trim();
      if (!mongoose.isValidObjectId(listingId)) {
        res.status(400).json({
          success: false,
          message: "Invalid listing ID.",
        });
        return;
      }

      const listingExists = await Listing.exists({ _id: listingId });
      if (!listingExists) {
        res.status(404).json({
          success: false,
          message: "Listing not found.",
        });
        return;
      }

      const user = await User.findById(req.user!.id).select("wishlist");
      if (!user) {
        res.status(404).json({
          success: false,
          message: "User not found.",
        });
        return;
      }

      const existingIds = (user.wishlist ?? []).map((id) => String(id));
      const alreadySaved = existingIds.includes(listingId);

      if (alreadySaved) {
        user.wishlist = (user.wishlist ?? []).filter(
          (id) => String(id) !== listingId,
        );
      } else {
        user.wishlist = [
          ...(user.wishlist ?? []),
          new mongoose.Types.ObjectId(listingId),
        ];
      }

      await user.save();

      res.json({
        success: true,
        saved: !alreadySaved,
        wishlist: user.wishlist.map((id) => String(id)),
      });
    } catch (error) {
      next(error);
    }
  },
);

export default userRouter;

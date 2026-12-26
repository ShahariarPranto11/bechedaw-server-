import { Router, type Request, type Response } from "express";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { SellerApplication } from "../models/seller-application.model.js";

const sellerApplicationRouter = Router();

sellerApplicationRouter.get(
  "/me",
  requireAuth,
  async (req: Request, res: Response, next) => {
    try {
      const application = await SellerApplication.findOne({
        userId: req.user!.id,
      })
        .sort({ createdAt: -1 })
        .lean();

      res.json({
        success: true,
        data: application ?? null,
      });
    } catch (error) {
      next(error);
    }
  },
);

sellerApplicationRouter.post(
  "/",
  requireAuth,
  async (req: Request, res: Response, next) => {
    try {
      if (
        req.user!.role === "seller" &&
        req.user!.sellerStatus === "approved"
      ) {
        res.status(400).json({
          success: false,
          message: "Your account is already an approved seller.",
        });
        return;
      }

      if (req.user!.role === "admin") {
        res.status(400).json({
          success: false,
          message: "Admin accounts cannot submit a seller application.",
        });
        return;
      }

      const existingPending = await SellerApplication.findOne({
        userId: req.user!.id,
        status: "pending",
      }).lean();
      if (existingPending) {
        res.status(409).json({
          success: false,
          message: "You already have a pending seller application.",
        });
        return;
      }

      const body = req.body as {
        businessName?: unknown;
        businessDescription?: unknown;
        nidOrDocument?: unknown;
      };

      const businessName =
        typeof body?.businessName === "string" ? body.businessName.trim() : "";
      const businessDescription =
        typeof body?.businessDescription === "string"
          ? body.businessDescription.trim()
          : "";
      const nidOrDocument =
        typeof body?.nidOrDocument === "string"
          ? body.nidOrDocument.trim()
          : "";

      if (businessName.length < 2) {
        res.status(400).json({
          success: false,
          message: "Business name must be at least 2 characters.",
        });
        return;
      }
      if (businessDescription.length < 10) {
        res.status(400).json({
          success: false,
          message: "Business description must be at least 10 characters.",
        });
        return;
      }
      if (!nidOrDocument) {
        res.status(400).json({
          success: false,
          message: "Please provide your NID or verification document.",
        });
        return;
      }

      const application = await SellerApplication.create({
        userId: req.user!.id,
        businessName,
        businessDescription,
        nidOrDocument,
        status: "pending",
      });

      res.status(201).json({
        success: true,
        data: application,
      });
    } catch (error) {
      next(error);
    }
  },
);

export default sellerApplicationRouter;

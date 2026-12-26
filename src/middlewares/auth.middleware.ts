import type { NextFunction, Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { auth, type AuthSession, type UserRole } from "../lib/auth.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthSession["user"];
      session?: AuthSession["session"];
    }
  }
}

export const requireAuth = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session || !session.user) {
      res.status(401).json({
        success: false,
        message: "Unauthorized. Please log in to continue.",
      });
      return;
    }

    if (session.user.isBanned) {
      res.status(403).json({
        success: false,
        message: "Your account has been suspended. Please contact support.",
      });
      return;
    }

    req.user = session.user;
    req.session = session.session;
    next();
  } catch (error) {
    next(error);
  }
};

export const requireRole = (...allowedRoles: UserRole[]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const role = req.user?.role as UserRole | undefined;
    if (!role || !allowedRoles.includes(role)) {
      res.status(403).json({
        success: false,
        message: "Forbidden. You do not have permission to access this resource.",
      });
      return;
    }
    next();
  };
};

export const requireApprovedSeller = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.user) {
    res.status(401).json({
      success: false,
      message: "Unauthorized. Please log in to continue.",
    });
    return;
  }

  if (req.user.role !== "seller") {
    res.status(403).json({
      success: false,
      message: "Forbidden. Seller access required.",
    });
    return;
  }

  if (req.user.sellerStatus !== "approved") {
    res.status(403).json({
      success: false,
      message:
        req.user.sellerStatus === "rejected"
          ? "Your seller application was rejected. Contact support for details."
          : "Your seller account is pending admin approval.",
    });
    return;
  }

  next();
};

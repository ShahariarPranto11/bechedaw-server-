import { Router, type Request, type Response } from "express";
import mongoose from "mongoose";
import type Stripe from "stripe";
import { getStripe } from "../lib/stripe.js";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { Listing } from "../models/listing.model.js";
import { Order, type IShippingAddress } from "../models/order.model.js";
import { Payment } from "../models/payment.model.js";

const paymentRouter = Router();

const getClientUrl = (): string => {
  const first = (process.env.CLIENT_URL || "http://localhost:3000")
    .split(",")
    .map((origin) => origin.trim())
    .find(Boolean);
  return (first || "http://localhost:3000").replace(/\/$/, "");
};

function sanitizeShippingAddress(raw: unknown): IShippingAddress | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const fullName = typeof obj.fullName === "string" ? obj.fullName.trim() : "";
  const phone = typeof obj.phone === "string" ? obj.phone.trim() : "";
  const street = typeof obj.street === "string" ? obj.street.trim() : "";
  const city = typeof obj.city === "string" ? obj.city.trim() : "";
  const area = typeof obj.area === "string" ? obj.area.trim() : "";
  const notes = typeof obj.notes === "string" ? obj.notes.trim() : "";

  if (fullName.length < 2 || phone.length < 6 || street.length < 4 || city.length < 2) {
    return null;
  }

  return { fullName, phone, street, city, area, notes };
}

interface FulfillOrderParams {
  orderId: string;
  sessionId: string;
  paymentIntentId?: string | null;
  amountTotal: number | null;
  currency?: string | null;
  customerEmail?: string | null;
  gatewayResponse?: unknown;
}

export async function fulfillPaidOrder({
  orderId,
  sessionId,
  paymentIntentId,
  amountTotal,
  currency,
  customerEmail,
  gatewayResponse,
}: FulfillOrderParams) {
  const order = await Order.findById(orderId);
  if (!order) {
    const err = new Error("Order not found.") as Error & { statusCode?: number };
    err.statusCode = 404;
    throw err;
  }

  if (order.status === "cancelled" || order.status === "refunded") {
    const err = new Error(
      `Cannot complete payment for a ${order.status} order.`,
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  // Idempotent return if already fulfilled
  if (order.paymentStatus === "paid") {
    const existingPayment = await Payment.findOne({ orderId: order._id }).lean();
    return { order, payment: existingPayment };
  }

  const expectedAmountMinor = Math.round(order.amount * 100);
  if (typeof amountTotal === "number" && amountTotal !== expectedAmountMinor) {
    const err = new Error(
      "Payment amount verification failed against order total.",
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const transactionId = (paymentIntentId || sessionId).trim();

  const payment = await Payment.findOneAndUpdate(
    { transactionId },
    {
      $setOnInsert: {
        orderId: order._id,
        transactionId,
        amount: order.amount,
        method: "stripe",
        status: "paid",
        gatewayResponse: gatewayResponse ?? {
          sessionId,
          paymentIntentId: paymentIntentId ?? null,
          amountTotal,
          currency: currency ?? "bdt",
          customerEmail: customerEmail ?? null,
        },
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );

  order.paymentStatus = "paid";
  order.status = "confirmed";
  await order.save();

  await Listing.updateOne(
    { _id: order.listingId, status: { $in: ["approved", "active"] } },
    { $set: { status: "sold" } },
  );

  return { order, payment };
}

// Create Stripe Checkout session — server ALWAYS reads price from MongoDB
paymentRouter.post(
  "/create-checkout-session",
  requireAuth,
  async (req: Request, res: Response, next) => {
    try {
      const body = req.body as {
        listingId?: unknown;
        shippingAddress?: unknown;
      };

      const listingId =
        typeof body?.listingId === "string" ? body.listingId.trim() : "";
      if (!mongoose.isValidObjectId(listingId)) {
        res.status(400).json({
          success: false,
          message: "Invalid listing ID.",
        });
        return;
      }

      const shippingAddress = sanitizeShippingAddress(body?.shippingAddress);
      if (!shippingAddress) {
        res.status(400).json({
          success: false,
          message:
            "Please provide valid shipping details (name, phone, street address, and city).",
        });
        return;
      }

      const listing = await Listing.findById(listingId).lean();
      if (!listing) {
        res.status(404).json({
          success: false,
          message: "Listing not found.",
        });
        return;
      }

      if (listing.status === "sold") {
        res.status(409).json({
          success: false,
          message: "This item has already been sold.",
        });
        return;
      }

      if (listing.status !== "approved" && listing.status !== "active") {
        res.status(400).json({
          success: false,
          message: "This listing is not currently available for purchase.",
        });
        return;
      }

      if (String(listing.sellerId) === req.user!.id) {
        res.status(400).json({
          success: false,
          message: "You cannot purchase your own listing.",
        });
        return;
      }

      // Check if this buyer already paid for this listing
      const paidExisting = await Order.exists({
        buyerId: req.user!.id,
        listingId: listing._id,
        paymentStatus: "paid",
      });
      if (paidExisting) {
        res.status(409).json({
          success: false,
          message: "You have already paid for this listing.",
        });
        return;
      }

      const snapshot = {
        title: listing.title,
        image: listing.images[0] || "",
        price: listing.price,
        condition: listing.condition,
        location: listing.location,
      };

      // Reuse unpaid pending order if present so retries don't spam duplicates
      let order = await Order.findOne({
        buyerId: req.user!.id,
        listingId: listing._id,
        status: "pending",
        paymentStatus: "unpaid",
      });

      if (order) {
        order.amount = listing.price;
        order.listingSnapshot = snapshot;
        order.shippingAddress = shippingAddress;
        await order.save();
      } else {
        order = await Order.create({
          buyerId: req.user!.id,
          sellerId: listing.sellerId,
          listingId: listing._id,
          listingSnapshot: snapshot,
          amount: listing.price,
          status: "pending",
          paymentStatus: "unpaid",
          shippingAddress,
        });
      }

      const stripe = getStripe();
      const clientUrl = getClientUrl();
      const firstImage = listing.images[0]?.trim();
      const validImage =
        firstImage &&
        (firstImage.startsWith("https://") || firstImage.startsWith("http://"))
          ? [firstImage]
          : [];

      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        customer_email: req.user!.email,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "bdt",
              unit_amount: Math.round(order.amount * 100),
              product_data: {
                name: listing.title,
                description: `${listing.condition} · ${listing.location}`,
                images: validImage,
              },
            },
          },
        ],
        metadata: {
          orderId: String(order._id),
          listingId: String(listing._id),
          buyerId: req.user!.id,
        },
        success_url: `${clientUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}&orderId=${String(order._id)}`,
        cancel_url: `${clientUrl}/checkout/cancel?orderId=${String(order._id)}&listingId=${String(listing._id)}`,
      });

      if (!session.url) {
        res.status(502).json({
          success: false,
          message: "Could not initialize Stripe Checkout URL.",
        });
        return;
      }

      res.status(200).json({
        success: true,
        data: {
          checkoutUrl: session.url,
          sessionId: session.id,
          orderId: String(order._id),
          amount: order.amount,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

// Verify Stripe Checkout session server-side and fulfill order idempotently
paymentRouter.post(
  "/verify-session",
  requireAuth,
  async (req: Request, res: Response, next) => {
    try {
      const body = req.body as {
        sessionId?: unknown;
        orderId?: unknown;
      };

      const sessionId =
        typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
      const orderId =
        typeof body?.orderId === "string" ? body.orderId.trim() : "";

      if (!sessionId || !mongoose.isValidObjectId(orderId)) {
        res.status(400).json({
          success: false,
          message: "Valid sessionId and orderId are required.",
        });
        return;
      }

      const order = await Order.findById(orderId);
      if (!order) {
        res.status(404).json({
          success: false,
          message: "Order not found.",
        });
        return;
      }

      const isOwner = String(order.buyerId) === req.user!.id;
      const isAdmin = req.user!.role === "admin";
      if (!isOwner && !isAdmin) {
        res.status(403).json({
          success: false,
          message: "You do not have permission to verify this order.",
        });
        return;
      }

      if (order.paymentStatus === "paid") {
        const payment = await Payment.findOne({ orderId: order._id }).lean();
        res.json({
          success: true,
          data: { order, payment },
        });
        return;
      }

      if (order.status === "cancelled" || order.status === "refunded") {
        res.status(400).json({
          success: false,
          message: `Cannot verify payment for a ${order.status} order.`,
        });
        return;
      }

      const stripe = getStripe();
      const stripeSession = await stripe.checkout.sessions.retrieve(sessionId);

      if (stripeSession.metadata?.orderId !== String(order._id)) {
        res.status(400).json({
          success: false,
          message: "Payment session does not match this order.",
        });
        return;
      }

      if (stripeSession.payment_status !== "paid") {
        res.status(400).json({
          success: false,
          message: "Payment has not been completed yet.",
        });
        return;
      }

      const paymentIntentId =
        typeof stripeSession.payment_intent === "string"
          ? stripeSession.payment_intent
          : stripeSession.payment_intent?.id ?? null;

      const result = await fulfillPaidOrder({
        orderId: String(order._id),
        sessionId: stripeSession.id,
        paymentIntentId,
        amountTotal: stripeSession.amount_total,
        currency: stripeSession.currency,
        customerEmail: stripeSession.customer_email,
        gatewayResponse: {
          id: stripeSession.id,
          payment_status: stripeSession.payment_status,
          amount_total: stripeSession.amount_total,
          currency: stripeSession.currency,
          payment_intent: paymentIntentId,
        },
      });

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  },
);

paymentRouter.get(
  "/my-transactions",
  requireAuth,
  async (req: Request, res: Response, next) => {
    try {
      const orders = await Order.find(
        req.user!.role === "admin"
          ? {}
          : {
              $or: [{ buyerId: req.user!.id }, { sellerId: req.user!.id }],
            },
      )
        .select("_id")
        .lean();

      const orderIds = orders.map((o) => o._id);
      const payments = await Payment.find({ orderId: { $in: orderIds } })
        .sort({ createdAt: -1 })
        .populate({
          path: "orderId",
          select: "buyerId sellerId listingSnapshot status paymentStatus amount",
          populate: [
            { path: "buyerId", select: "name email" },
            { path: "sellerId", select: "name email businessName" },
          ],
        })
        .lean();

      res.json({
        success: true,
        data: payments,
      });
    } catch (error) {
      next(error);
    }
  },
);

// Optional Stripe webhook handler (active once STRIPE_WEBHOOK_SECRET is whsec_...)
export const stripeWebhookHandler = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  const signature = req.headers["stripe-signature"];

  if (!webhookSecret || !webhookSecret.startsWith("whsec_")) {
    res.status(400).json({
      success: false,
      message: "Stripe webhook signing secret (whsec_...) is not configured.",
    });
    return;
  }

  if (typeof signature !== "string") {
    res.status(400).json({
      success: false,
      message: "Missing stripe-signature header.",
    });
    return;
  }

  try {
    const stripe = getStripe();
    const event = stripe.webhooks.constructEvent(
      req.body as Buffer,
      signature,
      webhookSecret,
    );

    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      const orderId = session.metadata?.orderId;
      if (orderId && session.payment_status === "paid") {
        const paymentIntentId =
          typeof session.payment_intent === "string"
            ? session.payment_intent
            : session.payment_intent?.id ?? null;

        await fulfillPaidOrder({
          orderId,
          sessionId: session.id,
          paymentIntentId,
          amountTotal: session.amount_total,
          currency: session.currency,
          customerEmail: session.customer_email,
        });
      }
    }

    res.json({ received: true });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Webhook verification failed.";
    res.status(400).json({ success: false, message });
  }
};

export default paymentRouter;

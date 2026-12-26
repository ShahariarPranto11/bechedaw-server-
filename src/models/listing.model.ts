import mongoose, { type Document, Schema, type Types } from "mongoose";

export const LISTING_CONDITIONS = [
  "new",
  "like-new",
  "used",
  "refurbished",
] as const;
export type ListingCondition = (typeof LISTING_CONDITIONS)[number];

export const LISTING_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "sold",
  "active",
] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export interface IListing extends Document {
  title: string;
  description: string;
  images: string[];
  price: number;
  categoryId: Types.ObjectId;
  condition: ListingCondition;
  location: string;
  sellerId: Types.ObjectId;
  status: ListingStatus;
  isFeatured: boolean;
  views: number;
  createdAt: Date;
  updatedAt: Date;
}

const listingSchema = new Schema<IListing>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 140,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      minlength: 10,
      maxlength: 3000,
    },
    images: {
      type: [String],
      required: true,
      validate: {
        validator: (arr: string[]) => Array.isArray(arr) && arr.length > 0,
        message: "At least one listing image is required.",
      },
    },
    price: {
      type: Number,
      required: true,
      min: 1,
    },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      required: true,
    },
    condition: {
      type: String,
      enum: LISTING_CONDITIONS,
      required: true,
    },
    location: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    sellerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: {
      type: String,
      enum: LISTING_STATUSES,
      default: "pending",
    },
    isFeatured: {
      type: Boolean,
      default: false,
    },
    views: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
  },
);

listingSchema.index({ status: 1, isFeatured: 1, createdAt: -1 });
listingSchema.index({ categoryId: 1, status: 1 });
listingSchema.index({ sellerId: 1, createdAt: -1 });
listingSchema.index({ price: 1 });
listingSchema.index({ views: -1 });

export const Listing =
  (mongoose.models.Listing as mongoose.Model<IListing>) ||
  mongoose.model<IListing>("Listing", listingSchema);

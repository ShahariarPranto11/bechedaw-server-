import mongoose, { type Document, Schema, type Types } from "mongoose";

export type UserRole = "admin" | "user" | "seller";
export type SellerStatus = "pending" | "approved" | "rejected";

export interface IUser extends Document {
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
  profileImage?: string | null;
  phone?: string;
  address?: string;
  role: UserRole;
  sellerStatus?: SellerStatus | null;
  businessName?: string;
  businessDescription?: string;
  isBanned: boolean;
  wishlist: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    emailVerified: { type: Boolean, default: false },
    image: { type: String, default: null },
    profileImage: { type: String, default: null },
    phone: { type: String, trim: true, default: "" },
    address: { type: String, trim: true, default: "" },
    role: {
      type: String,
      enum: ["admin", "user", "seller"],
      default: "user",
    },
    sellerStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: null,
    },
    businessName: { type: String, trim: true, default: "" },
    businessDescription: { type: String, trim: true, default: "" },
    isBanned: { type: Boolean, default: false },
    wishlist: [{ type: Schema.Types.ObjectId, ref: "Listing" }],
  },
  {
    collection: "users",
    timestamps: true,
  },
);

export const User =
  (mongoose.models.User as mongoose.Model<IUser>) ||
  mongoose.model<IUser>("User", userSchema);

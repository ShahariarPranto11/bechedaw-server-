import "dotenv/config";
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { jwt } from "better-auth/plugins/jwt";
import { ObjectId } from "mongodb";
import { getMongoClient, getMongoDb } from "../config/db.js";

const isProd = process.env.NODE_ENV === "production";

const trustedOrigins = (process.env.CLIENT_URL || "http://localhost:3000")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
const hasGoogleCredentials = Boolean(googleClientId && googleClientSecret);

const PASSWORD_UPPERCASE_RE = /[A-Z]/;
const PASSWORD_LOWERCASE_RE = /[a-z]/;

export const auth = betterAuth({
  database: mongodbAdapter(getMongoDb(), {
    client: getMongoClient(),
  }),
  baseURL: process.env.BETTER_AUTH_URL || "http://localhost:5000",
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: trustedOrigins.length
    ? trustedOrigins
    : ["http://localhost:3000"],
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
  },
  ...(hasGoogleCredentials && googleClientId && googleClientSecret
    ? {
        socialProviders: {
          google: {
            clientId: googleClientId,
            clientSecret: googleClientSecret,
          },
        },
      }
    : {}),
  user: {
    modelName: "users",
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "user",
        input: true,
      },
      sellerStatus: {
        type: "string",
        required: false,
        input: false,
      },
      profileImage: {
        type: "string",
        required: false,
        input: true,
      },
      phone: {
        type: "string",
        required: false,
        input: true,
      },
      address: {
        type: "string",
        required: false,
        input: true,
      },
      businessName: {
        type: "string",
        required: false,
        input: true,
      },
      businessDescription: {
        type: "string",
        required: false,
        input: true,
      },
      isBanned: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-up/email") {
        return;
      }

      const body = ctx.body as { password?: unknown } | undefined;
      const password = body?.password;

      if (
        typeof password !== "string" ||
        password.length < 6 ||
        !PASSWORD_UPPERCASE_RE.test(password) ||
        !PASSWORD_LOWERCASE_RE.test(password)
      ) {
        throw new APIError("BAD_REQUEST", {
          message:
            "Password must be at least 6 characters and include at least 1 uppercase and 1 lowercase letter.",
        });
      }
    }),
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const resolvedImage =
            (typeof user.profileImage === "string" &&
              user.profileImage.trim()) ||
            (typeof user.image === "string" && user.image.trim()) ||
            null;

          if (user.role === "seller") {
            return {
              data: {
                ...user,
                image: resolvedImage,
                profileImage: resolvedImage,
                role: "seller",
                sellerStatus: "pending",
                isBanned: false,
              },
            };
          }

          return {
            data: {
              ...user,
              image: resolvedImage,
              profileImage: resolvedImage,
              role: "user",
              sellerStatus: null,
              isBanned: false,
            },
          };
        },
      },
    },
    session: {
      create: {
        before: async (session) => {
          const filters: Record<string, unknown>[] = [
            { id: session.userId },
            { _id: session.userId },
          ];

          if (ObjectId.isValid(session.userId)) {
            filters.push({ _id: new ObjectId(session.userId) });
          }

          const dbUser = await getMongoDb()
            .collection<{ isBanned?: boolean }>("users")
            .findOne({ $or: filters }, { projection: { isBanned: 1 } });

          if (dbUser?.isBanned) {
            throw new APIError("FORBIDDEN", {
              message:
                "Your account has been suspended. Please contact support.",
            });
          }

          return { data: session };
        },
      },
    },
  },
  plugins: [jwt()],
  advanced: {
    defaultCookieAttributes: {
      sameSite: isProd ? "none" : "lax",
      secure: isProd,
    },
  },
});

export type AuthSession = typeof auth.$Infer.Session;
export type UserRole = "admin" | "seller" | "user";

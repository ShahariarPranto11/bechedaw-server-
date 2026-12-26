# Bechedaw.com — Community Marketplace API (Backend)

Express.js + TypeScript + MongoDB backend API for **Bechedaw.com**, a full-stack, role-based community marketplace for pre-owned goods.

- **Live API URL**: [https://bechedaw-server-tau.vercel.app](https://bechedaw-server-tau.vercel.app)
- **Live Frontend URL**: [https://bechedaw-client-bice.vercel.app](https://bechedaw-client-bice.vercel.app)
- **Frontend Repository**: [bechedaw-client](https://github.com/ShahariarPranto11/bechedaw-client)

---

## Architecture & Core Modules

- **Auth & RBAC**: Better Auth (`mongodbAdapter` + `jwt()` plugin + Google OAuth) mounted at `/api/auth/*splat`, paired with Express middleware (`requireAuth`, `requireRole`, `requireApprovedSeller`).
- **Marketplace REST APIs**:
  - `/api/listings` — Advanced MongoDB search, filter, sort, pagination + seller-owned listing CRUD (`/mine`, `/mine/:id`).
  - `/api/categories` — Public category listing with `$lookup` live listing counts + admin CRUD (blocks deleting categories with attached listings).
  - `/api/orders` — Buyer purchases, seller sales, IDOR-protected order details, role-enforced order lifecycle transitions.
  - `/api/payments` — Stripe Checkout session creation (server-authoritative BDT pricing), server-side verification (`/verify-session`), and raw-body Stripe webhook (`/webhook`).
  - `/api/reviews` — Verified single-review-per-delivered-order enforcement.
  - `/api/seller-applications` — Buyer-to-seller upgrade applications.
  - `/api/users` — Profile management & wishlist toggle.
  - `/api/upload` — Server-side ImgBB image upload proxy.
  - `/api/analytics` — MongoDB Aggregation Pipelines (`$match`, `$group`, `$facet`, `$lookup`, `$project`, `$sort`) for `/user`, `/seller`, and `/admin` dashboards.
  - `/api/admin` — Admin-only moderation & oversight for users, sellers, applications, listings, orders, transactions, and reviews.
  - `/api/ai/assistant` — Google Gemini AI Shopping Assistant strictly grounded in live approved MongoDB listings.

---

## Environment Variables (`.env`)

```env
PORT=5000
CLIENT_URL=http://localhost:3000
DB_NAME=bechedaw
DB_URI=mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/
BETTER_AUTH_SECRET=<32+ char random secret>
BETTER_AUTH_URL=http://localhost:5000
GOOGLE_CLIENT_ID=<google-oauth-client-id>
GOOGLE_CLIENT_SECRET=<google-oauth-client-secret>
IMGBB_API_KEY=<imgbb-api-key>
STRIPE_SECRET_KEY=<stripe-secret-key>
STRIPE_WEBHOOK_SECRET=<stripe-webhook-secret>
GEMINI_API_KEY=<google-gemini-api-key>
```

---

## Scripts

```bash
npm install
npm run dev        # Run TypeScript server with tsx watch
npm run seed       # Seed categories, demo users, listings, orders & reviews
npm run typecheck  # TypeScript check (tsc --noEmit)
npm run build      # Compile TypeScript to dist/
npm start          # Run compiled production server (node dist/index.js)
```

---

## NPM Packages Used

### Runtime Dependencies
- `express`, `cors`, `helmet`, `morgan`, `cookie-parser`, `dotenv`
- `mongodb`, `mongoose`
- `better-auth`
- `stripe`
- `nodemon`

### Dev Dependencies
- `typescript`, `tsx`, `@types/node`, `@types/express`, `@types/cors`, `@types/morgan`, `@types/cookie-parser`

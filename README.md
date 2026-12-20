# Eco Cycle — Backend API

REST API backend for **Eco Cycle**, a Smart Waste Collection & Recycling Platform built with Express, TypeScript (`NodeNext` ESM), Mongoose, Zod, Stripe, Cloudinary, `jose`, and `@google/genai`.

## Tech Stack

- **Runtime & Framework:** Node.js, Express 5, TypeScript (`NodeNext` ESM)
- **Database:** MongoDB with Mongoose (`eco-cycle` database, shared with Better Auth)
- **Auth & RBAC:** JWT verification via `jose` against Better Auth JWKS endpoint + `isActive` check
- **Validation:** Zod
- **Payments:** Stripe Checkout Sessions + raw-body Webhook verification
- **Uploads:** Multer (`memoryStorage`) + Cloudinary
- **AI Assistant:** Google Gemini (`@google/genai`, model `gemini-3.5-flash-lite`)

## Folder Structure

```text
src/
├── config/
│   ├── cloudinary.ts       # Cloudinary SDK setup
│   ├── db.ts               # Mongoose connection (dbName: "eco-cycle")
│   ├── env.ts              # Zod environment validation
│   └── stripe.ts           # Stripe SDK setup
├── middlewares/
│   ├── auth.middleware.ts  # verifyJWT (JWKS + isActive) & requireRole
│   ├── error.middleware.ts # Global JSON error handler
│   └── upload.middleware.ts# Multer JPG/PNG/WEBP (max 5MB)
├── modules/
│   ├── ai/                 # Gemini recycling assistant (+ rate limit)
│   ├── analytics/          # MongoDB aggregation pipelines
│   ├── area/               # Service areas CRUD
│   ├── category/           # Waste categories CRUD
│   ├── notification/       # In-app notifications
│   ├── operator/           # Admin operator management (via Better Auth)
│   ├── payment/            # Stripe checkout, webhook, verify, history
│   ├── profile/            # Logged-in user profile read/update
│   ├── recycling-center/   # Recycling centers CRUD
│   ├── request/            # Full collection & recycling lifecycle
│   └── upload/             # Cloudinary image upload endpoint
├── app.ts                  # Express app & route mounting
└── server.ts               # DB connect & server startup
```

## Getting Started

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in your credentials:
   ```bash
   cp .env.example .env
   ```

3. **Run in development mode:**
   ```bash
   npm run dev
   ```
   The API runs at `http://localhost:5000` (health check: `GET /api/v1/health`).

4. **Typecheck & Build:**
   ```bash
   npm run typecheck
   npm run build
   npm start
   ```

## Authentication & Security Notes

- Every private endpoint expects `Authorization: Bearer <jwt>` issued by Better Auth's JWT plugin.
- `verifyJWT` validates the token signature, `issuer`, and `audience` against `${BETTER_AUTH_URL}/api/auth/jwks`, and blocks deactivated users (`isActive === false`).
- All relative imports inside `src/` must include the `.js` extension (`NodeNext` ESM).
- Prices, `estimatedFee`, and `finalFee` are always calculated server-side from saved database snapshots.
- `requestStatus` and `paymentStatus` are strictly separate fields.
- `POST /api/v1/payments/webhook` is mounted with `express.raw({ type: "application/json" })` **before** `express.json()`.

## Local Stripe Webhook Testing

```bash
stripe listen --forward-to localhost:5000/api/v1/payments/webhook
```

Copy the printed `whsec_...` value into `STRIPE_WEBHOOK_SECRET` in `.env`.

## API Overview (`/api/v1`)

| Module | Method | Endpoint | Access |
|---|---|---|---|
| Health | `GET` | `/health` | Public |
| Auth Test | `GET` | `/auth/me` | Any Auth |
| Uploads | `POST` | `/uploads/image` | Any Auth |
| Profile | `GET` / `PATCH` | `/profile` | Any Auth |
| Categories | `GET` | `/categories` | Public (active) |
| Categories | `GET` / `POST` / `PATCH` / `DELETE` | `/categories/all`, `/categories`, `/categories/:id` | `ADMIN` |
| Service Areas | `GET` | `/areas` | Public (active) |
| Service Areas | `GET` / `POST` / `PATCH` / `DELETE` | `/areas/all`, `/areas`, `/areas/:id` | `ADMIN` |
| Recycling Centers | `GET` | `/recycling-centers` | `OPERATOR`, `ADMIN` |
| Recycling Centers | `GET` / `POST` / `PATCH` / `DELETE` | `/recycling-centers/all`, `/recycling-centers`, `/recycling-centers/:id` | `ADMIN` |
| Operators | `GET` / `POST` / `PATCH` / `DELETE` | `/operators`, `/operators/:id` | `ADMIN` |
| Requests | `POST` | `/requests` | `CUSTOMER` |
| Requests | `GET` | `/requests`, `/requests/:id` | Role/ownership-scoped |
| Requests | `PATCH` | `/requests/:id/cancel` | `CUSTOMER`, `ADMIN` |
| Requests | `PATCH` | `/requests/:id/approve`, `/reject`, `/reassign` | `ADMIN` |
| Requests | `PATCH` | `/requests/:id/schedule`, `/collect`, `/recycling`, `/complete` | `OPERATOR` (assigned) |
| Payments | `POST` | `/payments/checkout` | `CUSTOMER` |
| Payments | `POST` | `/payments/webhook` | Public (Stripe raw) |
| Payments | `GET` | `/payments/verify/:sessionId`, `/payments/my` | `CUSTOMER` |
| Notifications | `GET` / `PATCH` | `/notifications`, `/notifications/read-all`, `/notifications/:id/read` | Any Auth |
| Analytics | `GET` | `/analytics/customer` | `CUSTOMER` |
| Analytics | `GET` | `/analytics/operator` | `OPERATOR` |
| Analytics | `GET` | `/analytics/admin` | `ADMIN` |
| AI Chatbot | `POST` | `/ai/chat` | Public (rate-limited) |

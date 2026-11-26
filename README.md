# Morrow Supply

A responsive commerce storefront with a React/Vite client and an Express API. The server persists products, customer accounts, sessions, newsletter signups, and orders in SQLite. Stripe Checkout is used for real payments and is intentionally unavailable until valid Stripe credentials and a webhook are configured.

## Requirements

- Node.js 22.13 or newer
- npm
- A Stripe account for live checkout

## Local setup

1. Install dependencies:

   ```sh
   npm install
   ```

2. Copy `.env.example` to `.env`. Set a long, unique `SESSION_SECRET` (at least 32 characters). The app creates `data/morrow.sqlite` and seeds the initial product collection on first start.

3. Optional administrator: set both `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`. Use a unique password of at least 12 characters. On startup, the configured account is given the administrator role; keep this environment private.

4. Start the API and frontend:

   ```sh
   npm run dev
   ```

   Open the Vite URL printed in the terminal (normally `http://localhost:5173`). The Vite development server proxies `/api` requests to the Express API on port 3000.

## Payments

Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `PUBLIC_URL` in the server environment. Enable Stripe Tax and configure your registrations/default product tax treatment in Stripe. Configure a Stripe webhook endpoint at `{PUBLIC_URL}/api/stripe/webhook` and subscribe to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, and `checkout.session.expired`. Use Stripe test keys and the Stripe CLI for local payment testing. Checkout is disabled with an explicit setup message when the secret key is missing; the app never represents an unprocessed order as paid. Shipping is US-only, costs $8 below the $75 merchandise threshold, and is complimentary at or above the threshold.

## Commands

- `npm run dev` — run the API and Vite frontend for development.
- `npm run build` — create the production frontend in `dist/`.
- `npm start` — serve the production frontend and API on `PORT` (default 3000).
- `npm test` — run API tests.
- `npm run check` — run API tests and the production frontend build.

For production, provide a persistent writable volume for `DATABASE_PATH`, a strong `SESSION_SECRET`, and Stripe credentials through the deployment platform's secret manager. Set `NODE_ENV=production`, `PUBLIC_URL` to the canonical HTTPS origin, and terminate TLS at a trusted proxy. Back up the SQLite database volume and test restoring backups. Use a managed database and durable session store if deploying multiple API replicas.

## Store capabilities

- Product listing, text search, category filtering, sorting, product details, and quantity-aware cart.
- Customer registration, sign-in, sign-out, and persistent account sessions.
- Authenticated order history and server-validated Stripe Checkout.
- Signed Stripe webhook confirmation for successful payments.
- Optional role-protected administrator CRUD (create, edit, and deactivate products).
- Newsletter signup email addresses are validated and stored by the backend, with an unsubscribe action. No email delivery provider is connected; signup confirmations explain that the first letter is forthcoming.
- Security headers, same-origin checks for mutations, request-size limits, rate-limited authentication and checkout, password hashing, input validation, and prepared SQL statements.

## API credentials and known limitations

- Stripe Secret Key and webhook signing secret are required to accept and confirm payments. Payment collection, order address collection, tax calculation, refunds, and email receipts must also be configured in Stripe for the merchant's policies.
- No email delivery, Google login, external analytics, or marketing email provider is configured.
- Email verification and password recovery are not implemented; add an email provider and account-recovery workflow before a public launch.
- The default catalog is inserted into the local database on first initialization. Replace its product content and image URLs before a commercial launch.
- SQLite is suitable for a single-instance deployment with a persistent disk. Use a managed, concurrent database for horizontally scaled deployments.

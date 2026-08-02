# Tavola — Restaurant AI Assistant (production starter)

A QR-code table ordering system: guests scan a code at their table, chat with
an AI assistant for recommendations, order food, book a table, or check FAQs.
Staff get a login-protected dashboard to manage the menu, watch orders come
in, see reservations, and print QR codes.

## Stack

- **Backend**: Node.js + Express, **PostgreSQL** (via `pg`, pure JS driver —
  no native compilation, works the same on Windows/Mac/Linux), JWT auth,
  bcrypt password hashing, rate limiting, the OpenAI API called
  server-side only.
- **Frontend**: a single static HTML/CSS/JS file — no build step, no
  framework. Served by the same Express server.

## Phases

This is being built in phases:

- ✅ **Phase 1 — Auth + PostgreSQL + Admin Dashboard**: done.
- ✅ **Phase 2 — Menu, Orders, Reservations, QR system**: done.
- ✅ **Phase 3 — AI assistant, Kitchen Dashboard, Waiter Dashboard, WebSockets**: done.
- ✅ **Phase 4 — Payments, Analytics, Inventory, Docker & AWS deployment**: done (this version).

## Project layout

```
tavola-restaurant-app/
  backend/
    server.js               entry point
    db.js                   Postgres query layer, schema init + seed data
    schema.sql               table definitions (auto-run on startup)
    ws.js                    WebSocket broadcast helper for live updates
    middleware/auth.js       JWT verification
    routes/
      auth.routes.js         staff login
      menu.routes.js         public menu list, admin CRUD, inventory fields
      orders.routes.js       public order creation (server-priced), admin queue
      reservations.routes.js public booking, admin list
      info.routes.js         restaurant info + FAQ (public read, admin write)
      qr.routes.js           admin QR code generation
      assistant.routes.js    proxies chat to the OpenAI API
      analytics.routes.js    admin revenue/order stats
      payments.routes.js     Stripe Checkout session + webhook
    .env.example
  frontend/
    index.html               the guest + staff app (Admin/Kitchen/Waiter/Analytics)
  Dockerfile
  docker-compose.yml          Postgres + app, one command to run both
  .dockerignore
```

## Setup (running the backend directly with `npm start`, for development)

You need a running PostgreSQL instance. Two easy options:

**Option A — Docker, just for Postgres (recommended, avoids installing Postgres natively):**

```bash
docker compose up -d postgres
```

Note the `postgres` at the end — `docker-compose.yml` also defines the app
itself (see "Running the whole stack with Docker" below), so this starts
*only* the database, leaving you to run the backend locally with
`npm start` as usual. This matches the default `DATABASE_URL` in
`.env.example` (`postgresql://tavola:tavola@localhost:5433/tavola`).
Requires Docker Desktop installed and running.

**Option B — a free hosted Postgres** (Neon, Supabase, Railway, ElephantSQL
all have free tiers) — copy the connection string they give you into
`DATABASE_URL` instead. No local install needed at all.

Then:

```bash
cd backend
npm install
cp .env.example .env
```

Edit `.env`:

- `DATABASE_URL` — leave as-is if using Option A, or paste your hosted
  connection string if using Option B.
- `JWT_SECRET` — generate one with `openssl rand -hex 32`. Required, the
  server refuses to start without it.
- `OPENAI_API_KEY` — your OpenAI API key. Required for the chat
  assistant to work; the rest of the app (menu, orders, reservations,
  QR codes) works without it.
- `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` — required for the "Pay now"
  button to work; see the Payments section below for local setup with the
  Stripe CLI. Everything else works fine without these set.
- `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` — the first staff login,
  created automatically the first time the server starts. **Log in and
  change this password path before going live** — there's no
  change-password endpoint yet (see Known gaps below).
- `ALLOWED_ORIGIN` — set to your real frontend domain in production
  instead of `*`.

Run it:

```bash
npm start          # node server.js
npm run dev         # auto-restarts on file changes
```

Visit `http://localhost:3000`. On first run the server creates all tables
automatically (see `schema.sql`) and seeds sample menu/FAQ data plus the
staff account — copy the printed password from the console before it
scrolls away.

## How the pieces fit together

- **Guest ordering**: the frontend calls `GET /api/menu` and `GET /api/faq`
  on load, and `POST /api/orders` when the guest sends an order. The server
  looks up each item's real price from the database — it never trusts a
  price sent from the browser.
- **AI assistant**: the frontend never talks to OpenAI directly. It posts
  the conversation to `POST /api/assistant`, which builds a system prompt
  from the live menu/FAQ/restaurant-info in the database, calls the
  OpenAI API with your server-side key, and returns a structured
  `{reply, action}` object the frontend uses to add items to the cart or
  pre-fill a reservation.
- **QR codes**: `GET /api/table` links look like `https://yoursite.com/?table=7`.
  Staff generate these from the dashboard (`GET /api/qr?count=N`, which
  returns real PNG QR codes as data URLs) and print them onto table tents.
  Opening that link sets the table number in the header automatically —
  nothing for the guest to type.
- **Staff dashboard**: gated behind `POST /api/auth/login`, which returns a
  JWT. Every admin route (`menu` writes, `orders` list, `reservations` list,
  `qr` generation) checks that JWT via `middleware/auth.js`. After logging
  in, staff switch between four views:
  - **Admin** — full menu editor (including inventory controls), all orders,
    all reservations, QR generator
  - **Kitchen** — large order cards sorted oldest-first, one tap to mark an
    order "Ready"
  - **Waiter** — orders marked "Ready" waiting for delivery (one tap to mark
    "Served"), plus today's reservations
  - **Analytics** — today/7-day/all-time revenue, average order value, top
    sellers, and order counts by status
- **Live updates**: the backend runs a WebSocket server at `/ws` (see `ws.js`).
  Placing an order, changing an order's status, booking a table, or marking
  a menu item sold out all broadcast an event to every connected browser —
  the Kitchen and Waiter views update instantly without polling or a manual
  refresh. The frontend auto-reconnects if the connection drops.
- **Inventory**: toggle "track stock" on any menu item in the Admin dashboard
  and set a quantity. Every order decrements it automatically (the decrement
  happens inside the same database transaction as the order, row-locked, so
  two guests ordering the last item at the same instant can't both succeed).
  Hitting zero auto-marks the item sold out; editing the stock number back
  up un-marks it.
- **Payments**: after sending an order, the guest sees a "Pay now" button.
  This calls `POST /api/payments/create-checkout-session`, which builds a
  Stripe Checkout session from that order's real items/prices and returns
  Stripe's hosted payment page URL. The guest pays on Stripe's own page (so
  you never handle card numbers directly). Stripe then calls your server back
  at `POST /api/payments/webhook` to confirm payment, which marks the order
  `paid` and broadcasts the update live to your dashboards.

  **To test this locally**, you need the Stripe CLI to forward webhook
  events to your machine (Stripe can't reach `localhost` directly):
  1. Install the [Stripe CLI](https://docs.stripe.com/stripe-cli), then
     `stripe login`
  2. Get test-mode keys from https://dashboard.stripe.com/test/apikeys and
     set `STRIPE_SECRET_KEY` in `.env`
  3. Run `stripe listen --forward-to localhost:3000/api/payments/webhook` in
     its own terminal — it prints a `whsec_...` value; put that in
     `STRIPE_WEBHOOK_SECRET`
  4. Place a test order, click "Pay now", and use Stripe's test card
     `4242 4242 4242 4242` with any future expiry/CVC

  In production, create a webhook endpoint in the Stripe Dashboard pointing
  at `https://yourdomain.com/api/payments/webhook`, and use *that* signing
  secret instead of the CLI's.

## Importing real menu data

The menu now supports rich fields beyond name/price/category: `discountPrice`,
`rating`, `reviews`, `veg`, `bestSeller`, `preparationTime`, `calories`,
`ingredients`, and `image`. The canonical menu lives at
`backend/data/menu.json` — replace that file with your own data (same shape)
whenever you want to change what's served.

**On a brand-new install**, the server seeds automatically from that file the
first time it starts against an empty database. Nothing to run manually.

**On a database that already has menu items** (the far more common case —
e.g. you're updating pricing on a restaurant that's already live), the
auto-seed won't touch it, since it only runs against an empty table. Use the
import script instead:

```bash
cd backend
npm run import-menu
```

This **deletes all existing menu items and replaces them** with whatever is
in `backend/data/menu.json` — safe to run as many times as you want (it
won't create duplicates), but note it does not preserve inventory stock
counts or sold-out flags you'd set manually beforehand, since those aren't
part of the JSON shape. To import a different file without renaming it:

```bash
node scripts/import-menu.js path/to/other-menu.json
```

**Pricing note**: when `discountPrice` is set on an item, that's the price
guests are actually charged (`effectivePrice` in API responses) — the
original `price` is only shown crossed-out for context. This applies
everywhere: cart, checkout, Stripe payment, and the AI assistant's quoted
prices.

**Images**: the `image` field expects a path like `/images/pizza/margherita.jpg`,
served from the `frontend/` folder — so that path needs to exist at
`frontend/images/pizza/margherita.jpg` on disk. If an image is missing or
fails to load, the card falls back to a category emoji automatically; nothing
breaks either way.

## Known gaps before this is fully production-ready

This is a solid, working foundation — but be deliberate about these before
handing it to a paying client:

1. **Password management.** There's no "change password" or "forgot
   password" flow yet. Add one before real staff start using it.
2. **Session persistence on the frontend.** The staff JWT is kept in a JS
   variable, so refreshing the page logs staff out. That's a deliberate
   choice for this starter; add `localStorage` or an httpOnly cookie for
   real use (both work fine once this is deployed outside of any sandboxed
   preview).
3. **Single restaurant only.** The schema and routes assume one restaurant.
   To sell this to multiple clients, add a `restaurant_id` column to every
   table and scope every query by it, plus a signup/onboarding flow.
4. **No automated tests.** Add integration tests for the order pricing and
   inventory-decrement logic especially — those are the parts most worth
   protecting against regressions.
5. **HTTPS and a real domain.** Deploy behind HTTPS before this touches real
   customer data — required anyway for Stripe's live (non-test) mode and for
   camera-based QR scanning to feel trustworthy to guests.
6. **No real role separation yet.** Kitchen/Waiter/Admin/Analytics are four
   views behind the *same* login — anyone with the one staff password can
   see all four. For a real deployment, add a `role` check (the
   `staff_users` table already has a `role` column) so a kitchen tablet
   login can't also edit the menu or view revenue.
7. **Stripe webhook secret is optional in this starter** (see the Payments
   section above) — it will silently trust unsigned webhook payloads if
   `STRIPE_WEBHOOK_SECRET` isn't set. Always set it in production; without
   it, anyone who finds your webhook URL could fake a "payment completed"
   event.

## Running the whole stack with Docker

A `Dockerfile` and `docker-compose.yml` are included, covering both the app
and Postgres:

```bash
cd tavola-restaurant-app
cp backend/.env.example backend/.env
# edit backend/.env: set JWT_SECRET, OPENAI_API_KEY, STRIPE_SECRET_KEY, etc.
docker compose up -d --build
```

This builds the app image, starts Postgres, waits for Postgres to report
healthy, then starts the app — all in containers. Visit
`http://localhost:3000`. No local `npm install` needed at all with this
path; Docker does it during the image build.

(If you're running this locally as well as the `npm start` workflow from
earlier in this README, note the two don't run at the same time on the same
port — stop one before starting the other with `docker compose down` or
`Ctrl+C`.)

## Deploying to a simple VPS (fastest path to a live client demo)

Any $5–10/month VPS (DigitalOcean, Linode, an AWS EC2 `t3.small`, etc.) with
Docker installed can run this exactly as above:

1. `git clone` this repo onto the server (push it to GitHub/GitLab first)
2. Create `backend/.env` on the server with production values — a real
   `JWT_SECRET`, your live Stripe keys, `ALLOWED_ORIGIN` set to your real
   domain, `PUBLIC_URL` set to `https://yourdomain.com`
3. `docker compose up -d --build`
4. Put a reverse proxy in front for HTTPS — [Caddy](https://caddyserver.com)
   is the least effort: point a domain at the server's IP, install Caddy,
   and a `Caddyfile` this simple gets you free auto-renewing HTTPS:
   ```
   yourdomain.com {
     reverse_proxy localhost:3000
   }
   ```
5. Point your Stripe webhook and regenerate your QR codes at the real domain.

## Deploying on AWS (production path)

Two options depending on how much infrastructure you want to manage:

**Option A — EC2, simplest AWS path.** This is exactly the VPS instructions
above, just on an EC2 instance instead of DigitalOcean/Linode: launch an
Ubuntu EC2 instance, install Docker, open ports 80/443 in its security
group, and follow the VPS steps. Good enough for a single restaurant or a
handful of early clients.

**Option B — ECS Fargate + RDS, for scaling to many clients.** No servers to
patch, and this is where you'd land if this becomes an actual multi-tenant
SaaS product:

1. **Push the image to ECR:**
   ```bash
   aws ecr create-repository --repository-name tavola-app
   aws ecr get-login-password | docker login --username AWS --password-stdin <your-account-id>.dkr.ecr.<region>.amazonaws.com
   docker build -t tavola-app .
   docker tag tavola-app:latest <your-account-id>.dkr.ecr.<region>.amazonaws.com/tavola-app:latest
   docker push <your-account-id>.dkr.ecr.<region>.amazonaws.com/tavola-app:latest
   ```
2. **Provision RDS for PostgreSQL** (RDS console or `aws rds create-db-instance`
   with `--engine postgres`). Note the endpoint it gives you.
3. **Store secrets in AWS Secrets Manager or SSM Parameter Store** —
   `JWT_SECRET`, `DATABASE_URL` (pointing at your RDS endpoint), Stripe/OpenAI
   keys. Don't put these in plain environment variables in the task
   definition.
4. **Create an ECS Fargate service** referencing the ECR image, pulling the
   secrets above into its container environment, behind an **Application
   Load Balancer** (this is what gives you HTTPS via an ACM certificate,
   health checks, and room to scale to multiple tasks later).
5. **Point Route 53 (or your existing DNS)** at the load balancer.

This path is meaningfully more setup than Option A — reach for it once
you're onboarding real paying clients and need auto-scaling, zero-downtime
deploys, and managed backups, not before.

Either AWS path: once live, update your Stripe webhook endpoint and
regenerate QR codes to point at the real production domain.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createDatabase } from "../server/db.js";
import { createApp } from "../server/index.js";

describe("Morrow API", () => {
  let db;
  let app;
  let agent;

  beforeEach(() => {
    db = createDatabase();
    app = createApp({ db, sessionSecret: "test-secret-with-more-than-thirty-two-characters" });
    agent = request.agent(app);
  });

  afterEach(() => db.close());

  it("serves seeded products and supports category, search, and sort filters", async () => {
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM products").get().count, 12);
    const response = await request(app).get("/api/products?category=Home&sort=price-asc");
    assert.equal(response.status, 200);
    assert.equal(response.body.products.length, 4);
    assert.equal(response.body.products[0].price <= response.body.products[1].price, true);

    const search = await request(app).get("/api/products?q=journal");
    assert.equal(search.status, 200);
    assert.equal(search.body.products.length, 1);
    assert.match(search.body.products[0].name, /Journal/);
  });

  it("reports API health and returns a request correlation id", async () => {
    const response = await request(app).get("/api/health");
    assert.equal(response.status, 200);
    assert.equal(response.body.status, "ok");
    assert.match(response.headers["x-request-id"], /^[0-9a-f-]{36}$/);
  });

  it("returns JSON 404 and JSON validation errors for unknown or malformed API requests", async () => {
    const missing = await request(app).get("/api/not-a-real-endpoint");
    assert.equal(missing.status, 404);
    assert.deepEqual(missing.body, { error: "API endpoint not found." });

    const malformed = await request(app)
      .post("/api/login")
      .set("Content-Type", "application/json")
      .send("{not-json");
    assert.equal(malformed.status, 400);
    assert.deepEqual(malformed.body, { error: "The request body contains invalid JSON." });
  });

  it("stores password hashes, creates an authenticated session, and rejects duplicate accounts", async () => {
    const registration = await agent.post("/api/register").send({ email: "hello@example.com", password: "correct-horse-123" });
    assert.equal(registration.status, 201);
    assert.equal(registration.body.user.email, "hello@example.com");
    const saved = db.prepare("SELECT password_hash FROM users WHERE email = ?").get("hello@example.com");
    assert.notEqual(saved.password_hash, "correct-horse-123");
    assert.equal(await bcrypt.compare("correct-horse-123", saved.password_hash), true);

    const me = await agent.get("/api/me");
    assert.equal(me.status, 200);
    assert.equal(me.body.user.id, registration.body.user.id);

    const duplicate = await agent.post("/api/register").send({ email: "HELLO@example.com", password: "correct-horse-123" });
    assert.equal(duplicate.status, 409);

    const oversized = await request(app).post("/api/register").send({ email: "long@example.com", password: "é".repeat(37) });
    assert.equal(oversized.status, 400);
  });

  it("requires authentication for order history and refuses checkout without Stripe", async () => {
    const unauthenticated = await request(app).get("/api/orders");
    assert.equal(unauthenticated.status, 401);

    await agent.post("/api/register").send({ email: "shopper@example.com", password: "strong-password-123" });
    const checkout = await agent.post("/api/checkout").send({ items: [{ productId: 1, quantity: 1 }] });
    assert.equal(checkout.status, 503);
    assert.match(checkout.body.error, /Stripe credentials/);
  });

  it("clears a stale session when the referenced account no longer exists", async () => {
    await agent.post("/api/register").send({ email: "stale@example.com", password: "strong-password-123" });
    const user = db.prepare("SELECT id FROM users WHERE email = ?").get("stale@example.com");
    db.prepare("DELETE FROM users WHERE id = ?").run(user.id);

    const response = await agent.get("/api/orders");
    assert.equal(response.status, 401);
    assert.match(response.body.error, /sign in/i);
  });

  it("creates a pending order using database prices and returns the Stripe checkout URL", async () => {
    let checkoutPayload;
    const stripeApp = createApp({
      db,
      sessionSecret: "test-secret-with-more-than-thirty-two-characters",
      stripe: {
        checkout: {
          sessions: {
            create: async (payload) => {
              checkoutPayload = payload;
              return { id: "cs_test_checkout", url: "https://checkout.stripe.test/session" };
            },
          },
        },
      },
    });
    const stripeAgent = request.agent(stripeApp);
    await stripeAgent.post("/api/register").send({ email: "buyer@example.com", password: "strong-password-123" });
    const product = db.prepare("SELECT id, price FROM products ORDER BY id LIMIT 1").get();

    const response = await stripeAgent.post("/api/checkout").send({ items: [{ productId: product.id, quantity: 2 }] });
    assert.equal(response.status, 200);
    assert.equal(response.body.url, "https://checkout.stripe.test/session");
    assert.equal(checkoutPayload.line_items[0].price_data.unit_amount, product.price);
    assert.equal(checkoutPayload.line_items[0].quantity, 2);
    assert.deepEqual(checkoutPayload.automatic_tax, { enabled: true });
    assert.equal(checkoutPayload.shipping_options[0].shipping_rate_data.fixed_amount.amount, 0);

    const order = db.prepare("SELECT id, amount, status, stripe_session_id FROM orders").get();
    assert.equal(order.amount, product.price * 2);
    assert.equal(order.status, "pending");
    assert.equal(order.stripe_session_id, "cs_test_checkout");
    const history = await stripeAgent.get("/api/orders");
    assert.equal(history.body.orders[0].items[0].quantity, 2);
  });

  it("returns the first hosted checkout URL for repeated identical cart submissions", async () => {
    let createCalls = 0;
    const stripeApp = createApp({
      db,
      sessionSecret: "test-secret-with-more-than-thirty-two-characters",
      stripe: {
        checkout: {
          sessions: {
            create: async () => {
              createCalls += 1;
              return { id: "cs_repeat", url: "https://checkout.stripe.test/repeat" };
            },
          },
        },
      },
    });
    const stripeAgent = request.agent(stripeApp);
    await stripeAgent.post("/api/register").send({ email: "repeat@example.com", password: "strong-password-123" });
    const items = [{ productId: 1, quantity: 1 }];

    const first = await stripeAgent.post("/api/checkout").send({ items });
    const repeated = await stripeAgent.post("/api/checkout").send({ items });
    assert.equal(first.status, 200);
    assert.equal(repeated.status, 200);
    assert.equal(repeated.body.url, first.body.url);
    assert.equal(createCalls, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM orders").get().count, 1);
  });

  it("marks an order paid only after a signed Stripe payment event and records the final total", async () => {
    const user = db.prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)").run("paid@example.com", "hash");
    const order = db.prepare("INSERT INTO orders (user_id, amount, stripe_session_id) VALUES (?, ?, ?)")
      .run(user.lastInsertRowid, 1000, "cs_test_paid");
    const originalSecret = process.env.STRIPE_WEBHOOK_SECRET;
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    try {
      const stripeApp = createApp({
        db,
        sessionSecret: "test-secret-with-more-than-thirty-two-characters",
        stripe: {
          webhooks: {
            constructEvent: () => ({
              type: "checkout.session.completed",
              data: { object: { id: "cs_test_paid", payment_status: "paid", amount_total: 10800, currency: "usd", metadata: { orderId: String(order.lastInsertRowid) } } },
            }),
          },
        },
      });
      const response = await request(stripeApp)
        .post("/api/stripe/webhook")
        .set("Stripe-Signature", "test-signature")
        .set("Content-Type", "application/json")
        .send("{}");
      assert.equal(response.status, 200);
      const saved = db.prepare("SELECT amount, currency, status FROM orders WHERE id = ?").get(order.lastInsertRowid);
      assert.deepEqual(saved, { amount: 10800, currency: "usd", status: "paid" });
    } finally {
      if (originalSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
      else process.env.STRIPE_WEBHOOK_SECRET = originalSecret;
    }
  });

  it("cancels a pending order when its hosted checkout session expires", async () => {
    const user = db.prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)").run("expired@example.com", "hash");
    const order = db.prepare("INSERT INTO orders (user_id, amount, stripe_session_id) VALUES (?, ?, ?)")
      .run(user.lastInsertRowid, 1000, "cs_test_expired");
    const originalSecret = process.env.STRIPE_WEBHOOK_SECRET;
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    try {
      const stripeApp = createApp({
        db,
        stripe: {
          webhooks: {
            constructEvent: () => ({
              type: "checkout.session.expired",
              data: { object: { id: "cs_test_expired", metadata: { orderId: String(order.lastInsertRowid) } } },
            }),
          },
        },
      });
      const response = await request(stripeApp)
        .post("/api/stripe/webhook")
        .set("Stripe-Signature", "test-signature")
        .set("Content-Type", "application/json")
        .send("{}");
      assert.equal(response.status, 200);
      assert.equal(db.prepare("SELECT status FROM orders WHERE id = ?").get(order.lastInsertRowid).status, "cancelled");
    } finally {
      if (originalSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
      else process.env.STRIPE_WEBHOOK_SECRET = originalSecret;
    }
  });

  it("allows a new checkout after an expired order, rather than reusing its cancelled session", async () => {
    let createCalls = 0;
    const stripeApp = createApp({
      db,
      sessionSecret: "test-secret-with-more-than-thirty-two-characters",
      stripe: {
        checkout: {
          sessions: {
            create: async () => ({
              id: `cs_retry_${++createCalls}`,
              url: `https://checkout.stripe.test/retry_${createCalls}`,
            }),
          },
        },
      },
    });
    const stripeAgent = request.agent(stripeApp);
    await stripeAgent.post("/api/register").send({ email: "retry@example.com", password: "strong-password-123" });
    const items = [{ productId: 1, quantity: 1 }];

    const first = await stripeAgent.post("/api/checkout").send({ items });
    assert.equal(first.status, 200);
    const order = db.prepare("SELECT id FROM orders").get();
    db.prepare("UPDATE orders SET status = 'cancelled', idempotency_key = NULL WHERE id = ?").run(order.id);

    const retry = await stripeAgent.post("/api/checkout").send({ items });
    assert.equal(retry.status, 200);
    assert.equal(createCalls, 2);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM orders").get().count, 2);
  });

  it("rejects cross-origin mutations and validates checkout quantities", async () => {
    await agent.post("/api/register").send({ email: "customer@example.com", password: "strong-password-123" });
    const crossOrigin = await agent.post("/api/logout").set("Origin", "https://attacker.example").send({});
    assert.equal(crossOrigin.status, 403);

    const stripeApp = createApp({
      db,
      sessionSecret: "test-secret-with-more-than-thirty-two-characters",
      stripe: { checkout: { sessions: { create: async () => ({ id: "cs_test", url: "https://checkout.stripe.test" }) } } },
    });
    const stripeAgent = request.agent(stripeApp);
    await stripeAgent.post("/api/register").send({ email: "stripe-shopper@example.com", password: "strong-password-123" });
    const invalid = await stripeAgent.post("/api/checkout").send({ items: [{ productId: 1, quantity: 11 }] });
    assert.equal(invalid.status, 400);
  });

  it("stores newsletter signups and handles repeat requests without duplicate rows", async () => {
    const first = await request(app).post("/api/newsletter").send({ email: "LETTER@example.com" });
    const repeated = await request(app).post("/api/newsletter").send({ email: "letter@example.com" });
    assert.equal(first.status, 201);
    assert.equal(repeated.status, 200);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM newsletter_subscribers").get().count, 1);
    const unsubscribed = await request(app).delete("/api/newsletter").send({ email: "letter@example.com" });
    assert.equal(unsubscribed.status, 200);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM newsletter_subscribers").get().count, 0);
  });

  it("permits administrators to add, edit, and deactivate products", async () => {
    const adminId = db.prepare("INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'admin')").run("admin@example.com", "hashed").lastInsertRowid;
    await agent.post("/api/login").send({ email: "admin@example.com", password: "not-the-hash" });
    const passwordHash = await bcrypt.hash("admin-password-123", 4);
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, adminId);
    await agent.post("/api/login").send({ email: "admin@example.com", password: "admin-password-123" });

    const payload = {
      name: "Test desk tray", category: "Desk", description: "A useful, considered tray for all the small things.",
      price: 1800, image: "https://images.unsplash.com/photo-1531346878377-a5be20888e57",
      image_alt: "Wood desk tray", badge: null,
    };
    const created = await agent.post("/api/admin/products").send(payload);
    assert.equal(created.status, 201);
    const id = created.body.id;
    assert.equal((await agent.patch(`/api/admin/products/${id}`).send({ name: "Updated desk tray" })).status, 204);
    assert.equal((await agent.delete(`/api/admin/products/${id}`)).status, 204);
    assert.equal(db.prepare("SELECT active FROM products WHERE id = ?").get(id).active, 0);
  });

  it("blocks customer accounts from administrator product endpoints", async () => {
    await agent.post("/api/register").send({ email: "customer-admin@example.com", password: "strong-password-123" });
    const forbidden = await agent.get("/api/admin/products");
    assert.equal(forbidden.status, 403);

    const create = await agent.post("/api/admin/products").send({
      name: "Forbidden product", category: "Desk", description: "This request must not be accepted.",
      price: 100, image: "https://images.unsplash.com/forbidden", image_alt: "Forbidden test image",
    });
    assert.equal(create.status, 403);
  });
});

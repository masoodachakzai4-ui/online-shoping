import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import express from "express";
import session from "express-session";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import Stripe from "stripe";
import { z } from "zod";
import { createDatabase } from "./db.js";

const here = path.dirname(fileURLToPath(import.meta.url));

class SQLiteSessionStore extends session.Store {
  constructor(db) {
    super();
    this.db = db;
    this.getStatement = db.prepare("SELECT sess, expired FROM sessions WHERE sid = ?");
    this.setStatement = db.prepare(`
      INSERT INTO sessions (sid, sess, expired) VALUES (?, ?, ?)
      ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expired = excluded.expired
    `);
    this.destroyStatement = db.prepare("DELETE FROM sessions WHERE sid = ?");
    this.touchStatement = db.prepare("UPDATE sessions SET expired = ? WHERE sid = ?");
    this.pruneStatement = db.prepare("DELETE FROM sessions WHERE expired <= ?");
  }

  get(sid, callback) {
    try {
      const row = this.getStatement.get(sid);
      if (!row) return callback(null, null);
      if (row.expired <= Date.now()) {
        this.destroyStatement.run(sid);
        return callback(null, null);
      }
      callback(null, JSON.parse(row.sess));
    } catch (error) {
      callback(error);
    }
  }

  set(sid, value, callback = () => {}) {
    try {
      const expiresAt = value.cookie?.expires ? new Date(value.cookie.expires).getTime() : Date.now() + 86400000;
      this.setStatement.run(sid, JSON.stringify(value), expiresAt);
      this.pruneStatement.run(Date.now());
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  destroy(sid, callback = () => {}) {
    try {
      this.destroyStatement.run(sid);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  touch(sid, value, callback = () => {}) {
    try {
      const expiresAt = value.cookie?.expires ? new Date(value.cookie.expires).getTime() : Date.now() + 86400000;
      this.touchStatement.run(expiresAt, sid);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }
}

const credentialsSchema = z.object({
  email: z.email().max(254).transform((email) => email.trim().toLowerCase()),
  password: z.string().min(8).max(72).refine((password) => Buffer.byteLength(password, "utf8") <= 72),
});
const dummyPasswordHash = bcrypt.hashSync("invalid-login-dummy-password", 12);

const productSchema = z.object({
  name: z.string().trim().min(2).max(100),
  category: z.string().trim().min(2).max(40),
  description: z.string().trim().min(10).max(1000),
  price: z.number().int().min(0).max(10000000),
  image: z.url().max(2000).refine((image) => new URL(image).protocol === "https:"),
  image_alt: z.string().trim().min(5).max(180),
  badge: z.string().trim().max(40).nullable().optional(),
  active: z.boolean().optional(),
});

function safeUser(user) {
  return { id: user.id, email: user.email, role: user.role };
}

export function createApp({ db = createDatabase(), stripe = null, sessionSecret = "test-session-secret-at-least-32-characters", publicUrl = "http://localhost:3000" } = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", process.env.NODE_ENV === "production" ? 1 : false);
  app.use((req, res, next) => {
    const requestId = crypto.randomUUID();
    const startedAt = Date.now();
    req.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);
    res.on("finish", () => {
      console.info(JSON.stringify({
        event: "http_request",
        requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Date.now() - startedAt,
      }));
    });
    next();
  });
  app.use(helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        "img-src": ["'self'", "data:", "https:"],
        "script-src": ["'self'"],
        "style-src": ["'self'", "https://fonts.googleapis.com"],
        "font-src": ["'self'", "https://fonts.gstatic.com"],
        "connect-src": ["'self'", "https://api.stripe.com"],
      },
    },
  }));
  app.use("/api/stripe/webhook", express.raw({ type: "application/json" }));
  app.use(express.json({ limit: "32kb" }));
  app.use(session({
    name: "morrow.sid",
    secret: sessionSecret,
    store: new SQLiteSessionStore(db),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  }));

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many attempts. Please wait a few minutes and try again." },
  });
  const checkoutLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 8,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many checkout attempts. Please wait and try again." },
  });
  const newsletterLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many signup attempts. Please try again later." },
  });

  app.use((req, res, next) => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
      const origin = req.get("origin");
      const fetchSite = req.get("sec-fetch-site");
      if (fetchSite && fetchSite !== "same-origin") {
        return res.status(403).json({ error: "Request origin is not allowed." });
      }
      if (origin && origin !== `${req.protocol}://${req.get("host")}`) {
        return res.status(403).json({ error: "Request origin is not allowed." });
      }
      if (!origin && req.get("referer")) {
        try {
          const refererOrigin = new URL(req.get("referer")).origin;
          const allowedOrigin = `${req.protocol}://${req.get("host")}`;
          if (refererOrigin !== allowedOrigin) {
            return res.status(403).json({ error: "Request origin is not allowed." });
          }
        } catch {
          return res.status(403).json({ error: "Request origin is not allowed." });
        }
      }
    }
    next();
  });

  app.get("/robots.txt", (_req, res) => {
    const origin = publicUrl.replace(/\/+$/, "");
    res.type("text/plain").send(`User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`);
  });
  app.get("/sitemap.xml", (_req, res) => {
    const origin = publicUrl.replace(/\/+$/, "").replace(/&/g, "&amp;");
    res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${origin}/</loc>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>`);
  });

  const requireUser = (req, res, next) => {
    if (!req.session.userId) return res.status(401).json({ error: "Please sign in to continue." });
    const user = db.prepare("SELECT id, email, role FROM users WHERE id = ?").get(req.session.userId);
    if (!user) {
      return req.session.destroy((error) => {
        if (error) return next(error);
        res.status(401).json({ error: "Please sign in to continue." });
      });
    }
    req.user = user;
    next();
  };
  const requireAdmin = (req, res, next) => {
    const user = db.prepare("SELECT id, email, role FROM users WHERE id = ?").get(req.session.userId);
    if (!user || user.role !== "admin") return res.status(403).json({ error: "Administrator access is required." });
    req.user = user;
    next();
  };

  app.get("/api/health", (_req, res, next) => {
    try {
      db.prepare("SELECT 1").get();
      res.json({ status: "ok" });
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/newsletter", newsletterLimiter, (req, res) => {
    const parsed = z.object({ email: z.email().max(254).transform((email) => email.trim().toLowerCase()) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Enter a valid email address." });
    const result = db.prepare("INSERT OR IGNORE INTO newsletter_subscribers (email) VALUES (?)").run(parsed.data.email);
    res.status(result.changes ? 201 : 200).json({ subscribed: true });
  });
  app.delete("/api/newsletter", newsletterLimiter, (req, res) => {
    const parsed = z.object({ email: z.email().max(254).transform((email) => email.trim().toLowerCase()) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Enter a valid email address." });
    db.prepare("DELETE FROM newsletter_subscribers WHERE email = ?").run(parsed.data.email);
    res.json({ unsubscribed: true });
  });

  app.get("/api/products", (req, res) => {
    const query = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
    const category = typeof req.query.category === "string" ? req.query.category.trim().slice(0, 40) : "";
    const sort = ["featured", "price-asc", "price-desc", "name"].includes(req.query.sort) ? req.query.sort : "featured";
    const orderBy = {
      featured: "sort_order ASC, id ASC",
      "price-asc": "price ASC, id ASC",
      "price-desc": "price DESC, id ASC",
      name: "name COLLATE NOCASE ASC",
    }[sort];
    const products = db.prepare(`
      SELECT id, name, category, description, price, image, image_alt, badge
      FROM products
      WHERE active = 1
        AND (? = '' OR category = ?)
        AND (? = '' OR name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')
      ORDER BY ${orderBy}
      LIMIT 100
    `).all(category, category, query, `%${query.replace(/[\\%_]/g, "\\$&")}%`, `%${query.replace(/[\\%_]/g, "\\$&")}%`);
    res.json({ products });
  });

  app.get("/api/me", (req, res) => {
    if (!req.session.userId) return res.json({ user: null });
    const user = db.prepare("SELECT id, email, role FROM users WHERE id = ?").get(req.session.userId);
    if (!user) {
      return req.session.destroy((error) => {
        if (error) return res.status(500).json({ error: "Unable to clear the expired session." });
        res.json({ user: null });
      });
    }
    res.json({ user: safeUser(user) });
  });

  app.post("/api/register", authLimiter, async (req, res, next) => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Enter a valid email address and a password of at least 8 characters." });
    try {
      const passwordHash = await bcrypt.hash(parsed.data.password, 12);
      const result = db.prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)").run(parsed.data.email, passwordHash);
      req.session.regenerate((error) => {
        if (error) return next(error);
        req.session.userId = Number(result.lastInsertRowid);
        res.status(201).json({ user: { id: Number(result.lastInsertRowid), email: parsed.data.email, role: "customer" } });
      });
    } catch (error) {
      if (error.code === "SQLITE_CONSTRAINT_UNIQUE") return res.status(409).json({ error: "An account with that email already exists." });
      next(error);
    }
  });

  app.post("/api/login", authLimiter, async (req, res, next) => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Enter a valid email address and password." });
    try {
      const user = db.prepare("SELECT id, email, password_hash, role FROM users WHERE email = ?").get(parsed.data.email);
      const passwordMatches = await bcrypt.compare(parsed.data.password, user?.password_hash || dummyPasswordHash);
      if (!user || !passwordMatches) {
        return res.status(401).json({ error: "The email or password is incorrect." });
      }
      req.session.regenerate((error) => {
        if (error) return next(error);
        req.session.userId = user.id;
        res.json({ user: safeUser(user) });
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/logout", (req, res, next) => {
    req.session.destroy((error) => {
      if (error) return next(error);
      res.clearCookie("morrow.sid", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
      res.status(204).end();
    });
  });

  app.get("/api/orders", requireUser, (req, res) => {
    const orders = db.prepare(`
      SELECT id, amount, currency, status, created_at FROM orders
      WHERE user_id = ? ORDER BY created_at DESC LIMIT 50
    `).all(req.session.userId);
    const getItems = db.prepare(`
      SELECT product_name, quantity, unit_price FROM order_items WHERE order_id = ? ORDER BY id
    `);
    res.json({ orders: orders.map((order) => ({ ...order, items: getItems.all(order.id) })) });
  });

  app.post("/api/checkout", requireUser, checkoutLimiter, async (req, res, next) => {
    if (!stripe) return res.status(503).json({ error: "Secure checkout is not configured yet. Add Stripe credentials to the server environment to accept payments." });
    const schema = z.object({
      items: z.array(z.object({ productId: z.number().int().positive(), quantity: z.number().int().min(1).max(10) })).min(1).max(20),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Your cart is invalid. Review the quantities and try again." });

    const quantities = new Map();
    for (const item of parsed.data.items) quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);
    if ([...quantities.values()].some((quantity) => quantity > 10)) return res.status(400).json({ error: "You can order up to 10 of each item." });
    const ids = [...quantities.keys()];
    const products = db.prepare(`SELECT id, name, price FROM products WHERE active = 1 AND id IN (${ids.map(() => "?").join(",")})`).all(...ids);
    if (products.length !== ids.length) return res.status(400).json({ error: "One or more items are no longer available. Refresh your cart." });
    const amount = products.reduce((sum, product) => sum + product.price * quantities.get(product.id), 0);
    if (!Number.isSafeInteger(amount) || amount > 100000000) {
      return res.status(400).json({ error: "The cart total is outside the supported range." });
    }
    const idempotencyKey = crypto.createHash("sha256")
      .update(JSON.stringify({ userId: req.user.id, items: [...quantities.entries()].sort(([a], [b]) => a - b), amount }))
      .digest("hex");

    try {
      const orderId = db.transaction(() => {
        const existing = db.prepare(`
          SELECT id, stripe_checkout_url FROM orders
          WHERE idempotency_key = ? AND status = 'pending'
        `).get(idempotencyKey);
        if (existing) return { id: Number(existing.id), existingUrl: existing.stripe_checkout_url };

        const order = db.prepare("INSERT INTO orders (user_id, amount, idempotency_key) VALUES (?, ?, ?)").run(req.user.id, amount, idempotencyKey);
        const insertItem = db.prepare("INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price) VALUES (?, ?, ?, ?, ?)");
        for (const product of products) insertItem.run(order.lastInsertRowid, product.id, product.name, quantities.get(product.id), product.price);
        return { id: Number(order.lastInsertRowid), existingUrl: null };
      })();
      if (orderId.existingUrl) return res.json({ url: orderId.existingUrl });

      try {
        const checkout = await stripe.checkout.sessions.create({
          mode: "payment",
          line_items: products.map((product) => ({
            quantity: quantities.get(product.id),
            price_data: {
              currency: "usd",
              unit_amount: product.price,
              product_data: { name: product.name },
            },
          })),
          shipping_address_collection: { allowed_countries: ["US"] },
          shipping_options: [{
            shipping_rate_data: {
              type: "fixed_amount",
              fixed_amount: { amount: amount >= 7500 ? 0 : 800, currency: "usd" },
              display_name: amount >= 7500 ? "Complimentary shipping" : "Standard shipping",
              delivery_estimate: {
                minimum: { unit: "business_day", value: 3 },
                maximum: { unit: "business_day", value: 7 },
              },
            },
          }],
          automatic_tax: { enabled: true },
          metadata: { orderId: String(orderId.id), userId: String(req.user.id) },
          success_url: `${publicUrl}/?checkout=success`,
          cancel_url: `${publicUrl}/?checkout=cancelled`,
        });
        if (!checkout.url) throw new Error("Stripe did not return a hosted checkout URL.");
        db.prepare("UPDATE orders SET stripe_session_id = ?, stripe_checkout_url = ? WHERE id = ?")
          .run(checkout.id, checkout.url, orderId.id);
        res.json({ url: checkout.url });
      } catch (error) {
        db.prepare("UPDATE orders SET status = 'cancelled', idempotency_key = NULL WHERE id = ?").run(orderId.id);
        next(error);
      }
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/stripe/webhook", (req, res) => {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    const signature = req.get("stripe-signature");
    if (!stripe || !webhookSecret || !signature) return res.status(503).json({ error: "Payment webhook is not configured." });
    let event;
    try {
      event = stripe.webhooks.constructEvent(req.body, signature, webhookSecret);
    } catch {
      return res.status(400).json({ error: "Invalid payment webhook signature." });
    }
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      const checkout = event.data.object;
      if (checkout.payment_status === "paid" && checkout.metadata?.orderId && Number.isSafeInteger(checkout.amount_total)) {
        db.prepare("UPDATE orders SET status = 'paid', amount = ?, currency = ? WHERE id = ? AND stripe_session_id = ?")
          .run(checkout.amount_total, checkout.currency || "usd", Number(checkout.metadata.orderId), checkout.id);
      }
    } else if (event.type === "checkout.session.expired" || event.type === "checkout.session.async_payment_failed") {
      const checkout = event.data.object;
      if (checkout.metadata?.orderId) {
        db.prepare("UPDATE orders SET status = 'cancelled', idempotency_key = NULL WHERE id = ? AND stripe_session_id = ? AND status = 'pending'")
          .run(Number(checkout.metadata.orderId), checkout.id);
      }
    }
    res.json({ received: true });
  });

  app.get("/api/admin/products", requireUser, requireAdmin, (_req, res) => {
    const products = db.prepare("SELECT id, name, category, description, price, image, image_alt, badge, active FROM products ORDER BY id DESC").all();
    res.json({ products });
  });

  app.post("/api/admin/products", requireUser, requireAdmin, (req, res) => {
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Check the product details and try again." });
    const product = parsed.data;
    const result = db.prepare(`
      INSERT INTO products (name, category, description, price, image, image_alt, badge, active, sort_order)
      VALUES (@name, @category, @description, @price, @image, @image_alt, @badge, @active, COALESCE((SELECT MAX(sort_order) + 1 FROM products), 0))
    `).run({ ...product, badge: product.badge || null, active: product.active === false ? 0 : 1 });
    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  app.patch("/api/admin/products/:id", requireUser, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid product id." });
    const parsed = productSchema.partial().safeParse(req.body);
    if (!parsed.success || Object.keys(parsed.data || {}).length === 0) return res.status(400).json({ error: "Provide valid product details to update." });
    const current = db.prepare("SELECT * FROM products WHERE id = ?").get(id);
    if (!current) return res.status(404).json({ error: "Product not found." });
    const next = { ...current, ...parsed.data, active: parsed.data.active === undefined ? current.active : Number(parsed.data.active) };
    db.prepare(`
      UPDATE products SET name=@name, category=@category, description=@description, price=@price,
        image=@image, image_alt=@image_alt, badge=@badge, active=@active WHERE id=@id
    `).run({ ...next, id, badge: next.badge || null });
    res.status(204).end();
  });

  app.delete("/api/admin/products/:id", requireUser, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid product id." });
    const result = db.prepare("UPDATE products SET active = 0 WHERE id = ?").run(id);
    if (!result.changes) return res.status(404).json({ error: "Product not found." });
    res.status(204).end();
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found." });
  });

  const distPath = path.resolve(here, "../dist");
  if (fs.existsSync(distPath)) {
    app.use(express.static(distPath, {
      maxAge: process.env.NODE_ENV === "production" ? "1d" : 0,
      setHeaders(res, filePath) {
        if (filePath.endsWith(".html")) {
          res.setHeader("Cache-Control", "no-cache");
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        }
      },
    }));
    app.get("*splat", (req, res, next) => {
      if (req.path.startsWith("/api/")) return next();
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.use((error, _req, res, _next) => {
    console.error(JSON.stringify({ event: "request_error", requestId: _req.requestId, error: error.message }));
    if (res.headersSent) return;
    if (error instanceof SyntaxError && "body" in error) {
      return res.status(400).json({ error: "The request body contains invalid JSON." });
    }
    if (error?.type === "entity.too.large") {
      return res.status(413).json({ error: "The request body is too large." });
    }
    res.status(500).json({ error: "Something went wrong. Please try again." });
  });
  return app;
}

function bootstrapAdmin(db) {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email && !password) return;
  if (!email || !password || password.length < 12) {
    throw new Error("Set both ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters) to bootstrap an administrator.");
  }
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  const passwordHash = bcrypt.hashSync(password, 12);
  if (existing) db.prepare("UPDATE users SET role = 'admin', password_hash = ? WHERE id = ?").run(passwordHash, existing.id);
  else db.prepare("INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'admin')").run(email, passwordHash);
}

function start() {
  const secret = process.env.SESSION_SECRET;
  if (process.env.NODE_ENV === "production" && (!secret || secret.length < 32)) {
    throw new Error("Production requires SESSION_SECRET to contain at least 32 characters.");
  }
  const databasePath = path.resolve(process.env.DATABASE_PATH || path.join(here, "../data/morrow.sqlite"));
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const db = createDatabase(databasePath);
  bootstrapAdmin(db);
  const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;
  if (!stripe) console.warn("Stripe is not configured; checkout will remain unavailable.");
  const app = createApp({
    db,
    stripe,
    sessionSecret: secret || crypto.randomBytes(32).toString("hex"),
    publicUrl: process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`,
  });
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`Morrow Supply listening on http://localhost:${port}`));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start();

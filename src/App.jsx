import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown, ArrowRight, ArrowUpRight, Check, ChevronDown, CircleUserRound,
  Heart, Leaf, LockKeyhole, LogOut, Menu, Minus, Package, Plus, Search,
  ShieldCheck, ShoppingBag, SlidersHorizontal, Sparkles, Truck, X,
} from "lucide-react";

const categories = ["All things", "Outdoors", "Carry", "Desk", "Home"];
const formatMoney = (cents) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...options.headers },
    ...options,
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "We couldn't complete that request. Please try again.");
  return data;
}

function ProductCard({ product, onOpen, onAdd }) {
  return (
    <article className="product-card">
      <button className="product-image-button" onClick={() => onOpen(product)} aria-label={`View ${product.name}`}>
        <div className="product-image-wrap">
          <img src={product.image} alt={product.image_alt} loading="lazy" />
          {product.badge && <span className="product-badge">{product.badge}</span>}
          <span className="quick-add"><ArrowUpRight size={15} /> View details</span>
        </div>
      </button>
      <div className="product-copy">
        <div>
          <span className="product-category">{product.category}</span>
          <button className="product-name" onClick={() => onOpen(product)}>{product.name}</button>
        </div>
        <span className="product-price">{formatMoney(product.price)}</span>
      </div>
      <button className="sr-only" onClick={() => onAdd(product)} aria-label={`Add ${product.name} to bag`}>Add to bag</button>
    </article>
  );
}

function SidePanel({ title, eyebrow, onClose, children, wide = false }) {
  return (
    <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={`side-panel ${wide ? "side-panel-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="panel-heading">
          <div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close panel"><X size={21} /></button>
        </div>
        {children}
      </section>
    </div>
  );
}

function ProductDialog({ product, onClose, onAdd }) {
  if (!product) return null;
  return (
    <div className="overlay product-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="product-dialog" role="dialog" aria-modal="true" aria-label={product.name}>
        <button className="icon-button dialog-close" onClick={onClose} aria-label="Close product details"><X size={20} /></button>
        <div className="dialog-image"><img src={product.image} alt={product.image_alt} /></div>
        <div className="dialog-copy">
          <span className="eyebrow">{product.category}{product.badge ? ` · ${product.badge}` : ""}</span>
          <h2>{product.name}</h2>
          <p className="dialog-price">{formatMoney(product.price)}</p>
          <p className="dialog-description">{product.description}</p>
          <div className="product-promise"><Leaf size={17} /> Thoughtfully made, made to last.</div>
          <button className="button button-dark full-button" onClick={() => { onAdd(product); onClose(); }}>
            Add to bag <span>{formatMoney(product.price)}</span>
          </button>
          <div className="detail-note"><Truck size={16} /> Complimentary shipping on orders over $75</div>
        </div>
      </section>
    </div>
  );
}

function AccountDialog({ onClose, onSuccess }) {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { user } = await api(`/api/${mode === "login" ? "login" : "register"}`, {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      onSuccess(user);
      onClose();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay centered-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="account-dialog" role="dialog" aria-modal="true" aria-labelledby="account-title">
        <button className="icon-button dialog-close" onClick={onClose} aria-label="Close account dialog"><X size={20} /></button>
        <div className="account-mark"><CircleUserRound size={23} /></div>
        <span className="eyebrow">YOUR MORROW ACCOUNT</span>
        <h2 id="account-title">{mode === "login" ? "Welcome back." : "A good thing starts here."}</h2>
        <p>{mode === "login" ? "Sign in to see your orders and keep your favorites close." : "Create an account to make the everyday a little easier."}</p>
        <form className="account-form" onSubmit={submit}>
          <label>Email address<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} /></label>
          <label>Password<input type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} maxLength={128} /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button-dark full-button" disabled={busy}>{busy ? "One moment…" : mode === "login" ? "Sign in" : "Create account"} <ArrowRight size={17} /></button>
        </form>
        <button className="text-button account-switch" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>
          {mode === "login" ? "New around here? Create an account" : "Already have an account? Sign in"}
        </button>
        <div className="privacy-note"><LockKeyhole size={13} /> Your details stay safe and secure.</div>
      </section>
    </div>
  );
}

function CartPanel({ cart, products, onClose, onChange, onCheckout, user, onAccount, busy, error }) {
  const entries = Object.entries(cart);
  const productById = new Map(products.map((product) => [product.id, product]));
  const subtotal = entries.reduce((sum, [id, quantity]) => {
    const product = productById.get(Number(id));
    return sum + (product ? product.price * quantity : 0);
  }, 0);
  return (
    <SidePanel title="Your bag" eyebrow={`${entries.reduce((sum, [, count]) => sum + count, 0)} GOOD THINGS`} onClose={onClose}>
      {entries.length === 0 ? (
        <div className="empty-panel">
          <div className="empty-icon"><ShoppingBag size={24} /></div>
          <h3>A little room for good things.</h3>
          <p>Your bag is taking a breather. Find something you’ll keep close.</p>
          <button className="button button-outline" onClick={onClose}>Explore the collection <ArrowRight size={16} /></button>
        </div>
      ) : (
        <>
          <div className="cart-list">
            {entries.map(([id, quantity]) => {
              const product = productById.get(Number(id));
              if (!product) {
                return (
                  <article className="cart-item cart-item-unavailable" key={id}>
                    <div className="cart-unavailable-image"><Package size={21} /></div>
                    <div className="cart-item-info">
                      <span className="product-category">NO LONGER AVAILABLE</span>
                      <h3>One of your saved items</h3>
                      <span>Remove it to continue.</span>
                    </div>
                    <button className="remove-item" onClick={() => onChange(Number(id), 0)} aria-label="Remove unavailable item"><X size={16} /></button>
                  </article>
                );
              }
              return (
                <article className="cart-item" key={id}>
                  <img src={product.image} alt={product.image_alt} />
                  <div className="cart-item-info">
                    <span className="product-category">{product.category}</span>
                    <h3>{product.name}</h3>
                    <span>{formatMoney(product.price)}</span>
                    <div className="quantity-control">
                      <button onClick={() => onChange(product.id, quantity - 1)} aria-label={`Remove one ${product.name}`}><Minus size={13} /></button>
                      <span>{quantity}</span>
                      <button onClick={() => onChange(product.id, quantity + 1)} aria-label={`Add one ${product.name}`} disabled={quantity >= 10}><Plus size={13} /></button>
                    </div>
                  </div>
                  <button className="remove-item" onClick={() => onChange(product.id, 0)} aria-label={`Remove ${product.name}`}><X size={16} /></button>
                </article>
              );
            })}
          </div>
          <div className="cart-summary">
            <p className="shipping-meter"><Truck size={16} /> {subtotal >= 7500 ? "You’ve unlocked complimentary shipping." : `${formatMoney(7500 - subtotal)} away from complimentary shipping.`}</p>
            <div className="subtotal-row"><span>Subtotal</span><strong>{formatMoney(subtotal)}</strong></div>
            <span className="tax-note">Taxes and shipping calculated at checkout.</span>
            {error && <p className="form-error" role="alert">{error}</p>}
            {!user && <p className="signin-hint">Sign in is required for a secure checkout and order history.</p>}
            <button className="button button-dark full-button" onClick={() => user ? onCheckout() : onAccount()} disabled={busy}>
              {busy ? "Preparing secure checkout…" : user ? "Continue to secure checkout" : "Sign in to continue"} <ArrowRight size={17} />
            </button>
            <div className="secure-note"><ShieldCheck size={14} /> Secure checkout powered by Stripe</div>
          </div>
        </>
      )}
    </SidePanel>
  );
}

function OrdersPanel({ onClose, orders, loading, error }) {
  return (
    <SidePanel title="Your orders" eyebrow="MADE FOR THE LONG RUN" onClose={onClose}>
      {loading ? <div className="orders-loading"><span /><span /><span /></div> : error ? <p className="form-error">{error}</p> : orders.length === 0 ? (
        <div className="empty-panel">
          <div className="empty-icon"><Package size={23} /></div>
          <h3>No orders just yet.</h3>
          <p>When you find your next favorite, your order details will be right here.</p>
        </div>
      ) : (
        <div className="orders-list">
          {orders.map((order) => (
            <article className="order-card" key={order.id}>
              <div className="order-heading"><strong>Order #{String(order.id).padStart(5, "0")}</strong><span className={`order-status status-${order.status}`}>{order.status}</span></div>
              <span className="order-date">{new Date(`${order.created_at}Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</span>
              <ul>{order.items.map((item, index) => <li key={`${order.id}-${index}`}><span>{item.quantity} × {item.product_name}</span><span>{formatMoney(item.unit_price * item.quantity)}</span></li>)}</ul>
              <div className="subtotal-row"><span>Total</span><strong>{formatMoney(order.amount)}</strong></div>
            </article>
          ))}
        </div>
      )}
    </SidePanel>
  );
}

function AdminPanel({ onClose, onSaved }) {
  const blank = { name: "", category: "", description: "", price: "", image: "", image_alt: "", badge: "", active: true };
  const [products, setProducts] = useState([]);
  const [form, setForm] = useState(blank);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const { products: items } = await api("/api/admin/products");
    setProducts(items);
  }
  useEffect(() => { load().catch((loadError) => setError(loadError.message)); }, []);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = { ...form, price: Math.round(Number(form.price) * 100), badge: form.badge || null };
      await api(editing ? `/api/admin/products/${editing}` : "/api/admin/products", {
        method: editing ? "PATCH" : "POST", body: JSON.stringify(payload),
      });
      setForm(blank);
      setEditing(null);
      await load();
      onSaved();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  function edit(product) {
    setEditing(product.id);
    setForm({ ...product, price: (product.price / 100).toFixed(2), badge: product.badge || "", active: Boolean(product.active) });
  }

  async function deactivate(id) {
    try {
      await api(`/api/admin/products/${id}`, { method: "DELETE" });
      await load();
      onSaved();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <SidePanel title="The workshop" eyebrow="STORE ADMINISTRATION" onClose={onClose} wide>
      <p className="admin-intro">Keep the collection feeling considered. Product changes are saved directly to your store.</p>
      <form className="admin-form" onSubmit={save}>
        <h3>{editing ? "Edit this piece" : "Add a new piece"}</h3>
        <div className="admin-form-grid">
          <label>Product name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength={2} maxLength={100} /></label>
          <label>Collection<input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} required maxLength={40} /></label>
          <label>Price (USD)<input type="number" step="0.01" min="0" max="100000" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required /></label>
          <label>Badge (optional)<input value={form.badge} onChange={(e) => setForm({ ...form, badge: e.target.value })} maxLength={40} /></label>
          <label className="admin-full admin-active-control"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Available in the collection</label>
          <label className="admin-full">Image URL<input type="url" value={form.image} onChange={(e) => setForm({ ...form, image: e.target.value })} required /></label>
          <label className="admin-full">Accessible image description<input value={form.image_alt} onChange={(e) => setForm({ ...form, image_alt: e.target.value })} required maxLength={180} /></label>
          <label className="admin-full">Description<textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required minLength={10} maxLength={1000} rows="3" /></label>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="admin-actions"><button className="button button-dark" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Add to collection"} <ArrowRight size={16} /></button>{editing && <button type="button" className="button button-outline" onClick={() => { setForm(blank); setEditing(null); }}>Cancel</button>}</div>
      </form>
      <div className="admin-products">
        <h3>Current collection <span>{products.filter((item) => item.active).length} live</span></h3>
        {products.map((product) => (
          <div className={`admin-product ${product.active ? "" : "admin-product-inactive"}`} key={product.id}>
            <img src={product.image} alt="" /><div><strong>{product.name}</strong><span>{product.category} · {formatMoney(product.price)}{product.active ? "" : " · Hidden"}</span></div>
            <button className="text-button" onClick={() => edit(product)}>Edit</button>
            {product.active && <button className="text-button danger-text" onClick={() => deactivate(product.id)}>Hide</button>}
          </div>
        ))}
      </div>
    </SidePanel>
  );
}

export default function App() {
  const [products, setProducts] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [loadRevision, setLoadRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All things");
  const [sort, setSort] = useState("featured");
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [cart, setCart] = useState(() => {
    try { return JSON.parse(localStorage.getItem("morrow-cart") || "{}"); } catch { return {}; }
  });
  const [user, setUser] = useState(null);
  const [panel, setPanel] = useState("");
  const [productDialog, setProductDialog] = useState(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [toast, setToast] = useState("");
  const [orders, setOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [notice, setNotice] = useState("");
  const [newsletterUnsubscribe, setNewsletterUnsubscribe] = useState(false);

  useEffect(() => { localStorage.setItem("morrow-cart", JSON.stringify(cart)); }, [cart]);
  useEffect(() => {
    api("/api/me").then(({ user: current }) => setUser(current)).catch(() => {});
    const checkout = new URLSearchParams(window.location.search).get("checkout");
    if (checkout === "success") setNotice("Thank you — Stripe is confirming your payment. Your order will appear in your account shortly.");
    if (checkout === "cancelled") setNotice("Checkout was cancelled. Your bag is still right where you left it.");
    if (checkout) {
      window.history.replaceState({}, "", window.location.pathname);
      window.setTimeout(() => setNotice(""), 7500);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api("/api/products?sort=featured")
      .then(({ products: items }) => { if (active) setCatalog(items); })
      .catch((error) => { if (active) setCheckoutError(error.message); });
    return () => { active = false; };
  }, [catalogRevision]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    const params = new URLSearchParams({ sort });
    if (query.trim()) params.set("q", query.trim());
    if (selectedCategory !== "All things") params.set("category", selectedCategory);
    api(`/api/products?${params}`)
      .then(({ products: items }) => { if (active) setProducts(items); })
      .catch((error) => { if (active) setLoadError(error.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [selectedCategory, sort, query, catalogRevision, loadRevision]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(""), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") { setPanel(""); setAccountOpen(false); setProductDialog(null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const cartCount = Object.values(cart).reduce((sum, quantity) => sum + quantity, 0);
  const collectionCount = useMemo(() => products.length, [products]);

  function addToCart(product) {
    setCart((current) => ({ ...current, [product.id]: Math.min((current[product.id] || 0) + 1, 10) }));
    setToast(`${product.name} added to your bag.`);
  }
  function changeQuantity(id, quantity) {
    setCart((current) => {
      const updated = { ...current };
      if (quantity <= 0) delete updated[id];
      else updated[id] = Math.min(quantity, 10);
      return updated;
    });
  }
  async function openOrders() {
    setPanel("orders");
    setOrdersLoading(true);
    setOrdersError("");
    try { const result = await api("/api/orders"); setOrders(result.orders); }
    catch (error) { setOrdersError(error.message); }
    finally { setOrdersLoading(false); }
  }
  async function checkout() {
    setCheckoutBusy(true);
    setCheckoutError("");
    try {
      const items = Object.entries(cart).map(([productId, quantity]) => ({ productId: Number(productId), quantity }));
      const { url } = await api("/api/checkout", { method: "POST", body: JSON.stringify({ items }) });
      window.location.assign(url);
    } catch (error) {
      setCheckoutError(error.message);
    } finally {
      setCheckoutBusy(false);
    }
  }
  async function signOut() {
    try {
      await api("/api/logout", { method: "POST", body: "{}" });
      setUser(null);
      setPanel("");
      setToast("You’ve signed out safely.");
    } catch (error) {
      setToast(error.message);
    }
  }

  return (
    <div className="site-shell">
      <div className="announcement"><span>A little more time outside.</span><span className="announcement-divider">✳</span><span>Complimentary shipping over $75</span><ArrowRight size={13} /></div>
      <header className="site-header">
        <button className="mobile-menu icon-button" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Toggle navigation">{mobileMenu ? <X size={21} /> : <Menu size={21} />}</button>
        <a className="wordmark" href="#" aria-label="Morrow Supply home">morrow<span>®</span><small>SUPPLY CO.</small></a>
        <nav className={`main-nav ${mobileMenu ? "nav-open" : ""}`} aria-label="Main navigation">
          <a href="#collection" onClick={() => setMobileMenu(false)}>Shop all</a>
          <a href="#story" onClick={() => setMobileMenu(false)}>Our point of view</a>
          <a href="#journal" onClick={() => setMobileMenu(false)}>Field notes</a>
        </nav>
        <div className="header-actions">
          <button className="header-action account-action" onClick={() => user ? setPanel("account") : setAccountOpen(true)} aria-label={user ? "Open account menu" : "Sign in"}><CircleUserRound size={19} /><span>{user ? "Account" : "Sign in"}</span></button>
          <button className="header-action bag-action" onClick={() => { setCheckoutError(""); setPanel("bag"); }} aria-label={`Open shopping bag, ${cartCount} items`}><ShoppingBag size={19} /><span>Bag</span><span className="bag-count">{cartCount}</span></button>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-content">
            <span className="hero-kicker"><span className="kicker-line" /> THOUGHTFUL THINGS, FOR EVERY DAY</span>
            <h1>Keep good<br />things <em>close.</em></h1>
            <p>Well-made essentials for the everyday and the just-outside-it. Chosen with care, ready to go wherever you do.</p>
            <a className="button button-dark hero-button" href="#collection">Find your everyday <ArrowRight size={17} /></a>
            <div className="hero-footnote"><span>01 — 12</span><span className="footnote-line" /><span>OBJECTS WITH A LITTLE MORE THOUGHT</span></div>
          </div>
          <div className="hero-visual">
            <img src="https://images.unsplash.com/photo-1470770841072-f978cf4d019e?auto=format&fit=crop&w=1500&q=88" alt="Quiet mountain lake surrounded by pines at golden hour" fetchPriority="high" />
            <div className="hero-image-caption"><span>A slower kind of somewhere.</span><span>FIELD NOTES · 01</span></div>
            <div className="hero-stamp"><span>MADE FOR</span><strong>the long<br />way round</strong><span>✳ &nbsp; EST. FOR EVERY DAY</span></div>
          </div>
          <a href="#collection" className="scroll-cue" aria-label="Scroll to the collection"><ArrowDown size={16} /></a>
        </section>

        <section className="values-strip" aria-label="Our values">
          <div><span className="value-icon"><Leaf size={17} /></span><span>Considered by nature</span></div>
          <span className="strip-separator">✳</span>
          <div><span className="value-icon"><Heart size={17} /></span><span>Made to be kept</span></div>
          <span className="strip-separator">✳</span>
          <div><span className="value-icon"><Truck size={18} /></span><span>On its way, thoughtfully</span></div>
          <span className="strip-separator">✳</span>
          <div><span className="value-icon"><Sparkles size={17} /></span><span>Less, but lovely</span></div>
        </section>

        <section className="collection section-wrap" id="collection">
          <div className="section-heading">
            <div><span className="eyebrow">THE MORROW EDIT · 01—12</span><h2>Good things,<br className="mobile-break" /> thoughtfully chosen.</h2></div>
            <p>The things you reach for, return to, and end up taking everywhere.</p>
          </div>
          <div className="collection-tools">
            <div className="category-tabs" role="group" aria-label="Filter by collection">
              {categories.map((category) => <button key={category} className={selectedCategory === category ? "category-tab active" : "category-tab"} onClick={() => setSelectedCategory(category)}>{category}</button>)}
            </div>
            <div className="tool-actions">
              <label className={`search-box ${searchOpen ? "search-open" : ""}`}>
                <Search size={17} />
                <input aria-label="Search products" placeholder="Find a good thing…" value={query} onChange={(event) => setQuery(event.target.value)} />
                {query && <button className="search-clear" onClick={() => setQuery("")} aria-label="Clear search"><X size={14} /></button>}
              </label>
              {!searchOpen && <button className="search-trigger" onClick={() => setSearchOpen(true)} aria-label="Search products"><Search size={17} /></button>}
              <label className="sort-control"><SlidersHorizontal size={15} /><span className="sort-label">Sort</span>
                <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Sort products">
                  <option value="featured">Featured</option><option value="price-asc">Price: low to high</option><option value="price-desc">Price: high to low</option><option value="name">Name</option>
                </select><ChevronDown size={14} />
              </label>
            </div>
          </div>
          <div className="results-meta"><span>{loading ? "Gathering the good things…" : `${collectionCount} ${collectionCount === 1 ? "good thing" : "good things"}`}</span><span>MADE FOR THE EVERYDAY <span className="meta-spark">✳</span></span></div>
          {loadError ? (
            <div className="empty-collection"><h3>We couldn’t reach the collection.</h3><p>{loadError}</p><button className="button button-outline" onClick={() => setLoadRevision((revision) => revision + 1)}>Try again <ArrowRight size={15} /></button></div>
          ) : loading ? (
            <div className="product-grid">{[1, 2, 3, 4].map((item) => <div className="product-skeleton" key={item}><div /><span /><span /></div>)}</div>
          ) : products.length ? (
            <div className="product-grid">{products.map((product, index) => (
              <div className={`product-grid-item reveal-delay-${index % 4}`} key={product.id}>
                <ProductCard product={product} onOpen={setProductDialog} onAdd={addToCart} />
                <button className="card-add-button" onClick={() => addToCart(product)} aria-label={`Add ${product.name} to bag`}><Plus size={16} /></button>
              </div>
            ))}</div>
          ) : (
            <div className="empty-collection"><div className="empty-icon"><Search size={21} /></div><h3>No good things found.</h3><p>Try a different search or browse the whole collection.</p><button className="button button-outline" onClick={() => { setQuery(""); setSelectedCategory("All things"); }}>Clear filters <X size={15} /></button></div>
          )}
          <div className="collection-foot"><span>THOUGHTFULLY MADE. READY FOR THE EVERYDAY.</span><span>SHOWING {loading ? "—" : products.length} OBJECTS</span></div>
        </section>

        <section className="story" id="story">
          <div className="story-image"><img src="https://images.unsplash.com/photo-1441974231531-c6227db76b6e?auto=format&fit=crop&w=1400&q=85" alt="Sunlight finding its way through a quiet forest path" loading="lazy" /><span className="story-image-note">A LITTLE MORE ROOM TO BREATHE</span></div>
          <div className="story-copy">
            <span className="eyebrow">A NOTE FROM MORROW · 001</span>
            <h2>Fewer things.<br /><em>More feeling.</em></h2>
            <p>We think the everyday deserves a little more thought. So we look for useful, beautiful things that earn their place — made with care, made to last, and never just for the sake of more.</p>
            <a className="text-link" href="#journal">Read a field note <ArrowUpRight size={16} /></a>
            <span className="story-doodle">M. <span>✳</span></span>
          </div>
        </section>

        <section className="journal section-wrap" id="journal">
          <div><span className="eyebrow">A SLOWER SORT OF SCROLL</span><h2>Notes for the<br /><em>in-between.</em></h2></div>
          <div className="journal-card">
            <div className="journal-card-image"><img src="https://images.unsplash.com/photo-1472396961693-142e6e269027?auto=format&fit=crop&w=1300&q=85" alt="A deer standing in a sunlit woodland clearing" loading="lazy" /><span>FIELD NOTE NO. 01</span></div>
            <div className="journal-card-content"><span>OUT THERE · 4 MIN READ</span><h3>The art of taking the long way round.</h3><p>On open trails, empty pockets, and remembering you don't need to be anywhere in a hurry.</p><span className="journal-read">FIELD ENTRY — 01</span></div>
          </div>
        </section>

        <section className="newsletter">
          <div className="newsletter-mark">M.</div>
          <span className="eyebrow">A LETTER, NOW AND THEN</span>
          <h2>Good things,<br /><em>in your inbox.</em></h2>
          <p>Notes from the outside, new finds, and small reminders to take the longer way.</p>
          <form onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const email = new FormData(form).get("email");
            try {
              await api("/api/newsletter", { method: newsletterUnsubscribe ? "DELETE" : "POST", body: JSON.stringify({ email }) });
              setToast(newsletterUnsubscribe ? "You’ve been removed from the newsletter list." : "Your address is saved. Newsletter email delivery isn’t connected yet.");
              form.reset();
            } catch (error) {
              setToast(error.message);
            }
          }}>
            <label className="sr-only" htmlFor="newsletter-email">Your email address</label>
            <input id="newsletter-email" name="email" type="email" placeholder={newsletterUnsubscribe ? "Email address to unsubscribe" : "Your email address"} required maxLength={254} />
            <button type="submit" aria-label={newsletterUnsubscribe ? "Unsubscribe from our newsletter" : "Subscribe to our newsletter"}><ArrowRight size={18} /></button>
          </form>
          <span className="newsletter-fineprint">Occasional notes, when we have something worth sharing.</span>
          <button className="newsletter-unsubscribe-link" type="button" onClick={() => setNewsletterUnsubscribe(!newsletterUnsubscribe)}>{newsletterUnsubscribe ? "Back to signup" : "Unsubscribe"}</button>
        </section>
      </main>

      <footer className="site-footer">
        <div className="footer-top"><a className="wordmark footer-wordmark" href="#" aria-label="Morrow Supply home">morrow<span>®</span><small>SUPPLY CO.</small></a><p>Keep good things close.<br /><span>And leave a little room for more.</span></p><a className="back-top" href="#" aria-label="Back to top">BACK TO THE TOP <ArrowUpRight size={14} /></a></div>
        <div className="footer-bottom"><span>© MORROW SUPPLY CO. {new Date().getFullYear()}</span><span>MADE WITH A LITTLE MORE THOUGHT <span className="meta-spark">✳</span></span><div><a href="#story">Our story</a><a href="#journal">Field notes</a><a href="#collection">Shop</a></div></div>
      </footer>

      {panel === "bag" && <CartPanel cart={cart} products={catalog} onClose={() => setPanel("")} onChange={changeQuantity} onCheckout={checkout} user={user} onAccount={() => { setPanel(""); setAccountOpen(true); }} busy={checkoutBusy} error={checkoutError} />}
      {panel === "orders" && <OrdersPanel onClose={() => setPanel("")} orders={orders} loading={ordersLoading} error={ordersError} />}
      {panel === "account" && <SidePanel title="Good to see you." eyebrow="YOUR MORROW ACCOUNT" onClose={() => setPanel("")}>
        <div className="account-summary"><div className="account-mark"><CircleUserRound size={23} /></div><p>Signed in as<br /><strong>{user?.email}</strong></p><button className="button button-outline full-button" onClick={openOrders}><Package size={16} /> Your orders</button>{user?.role === "admin" && <button className="button button-dark full-button" onClick={() => setPanel("admin")}><SlidersHorizontal size={16} /> The workshop</button>}<button className="text-button signout-button" onClick={signOut}><LogOut size={15} /> Sign out</button></div>
      </SidePanel>}
      {panel === "admin" && <AdminPanel onClose={() => setPanel("")} onSaved={() => { setSelectedCategory("All things"); setQuery(""); setCatalogRevision((revision) => revision + 1); }} />}
      {accountOpen && <AccountDialog onClose={() => setAccountOpen(false)} onSuccess={(nextUser) => { setUser(nextUser); setToast(`Welcome${nextUser.email ? `, ${nextUser.email.split("@")[0]}` : ""}.`); }} />}
      <ProductDialog product={productDialog} onClose={() => setProductDialog(null)} onAdd={addToCart} />
      {notice && <div className="notice-banner" role="status"><Check size={17} /> <span>{notice}</span><button onClick={() => setNotice("")} aria-label="Dismiss notice"><X size={16} /></button></div>}
      {toast && <div className="toast" role="status"><Check size={16} /><span>{toast}</span></div>}
    </div>
  );
}

import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";
import { AuthContext } from "../context/AuthContext";
import { CartContext } from "../context/CartContextValue";
import { api } from "../api";
import { usePolling } from "../usePolling";
import { groupByMonth, isActive, reorderMessage, rs, statusLabel } from "../orderStatus";
import OrderCard from "../components/orders/OrderCard";
import "../orders.css";

const FILTERS = [
  { id: "all", label: "All orders" },
  { id: "active", label: "Active" },
  { id: "completed", label: "Completed" },
  { id: "cancelled", label: "Cancelled" },
];
const PAGE = 10;
const FAST_MS = 8000; // while something is being prepared
const SLOW_MS = 30000; // nothing active: just a gentle check

const EMPTY_TEXT = {
  all: "You have not placed an order yet.",
  active: "You have no active orders right now.",
  completed: "None of your orders are completed yet.",
  cancelled: "You have no cancelled orders.",
};

const SEARCH_DELAY_MS = 350;

// The query string for GET /api/orders. Built in a helper (not inline in the component) so the
// component never changes an object after creating it.
function historyQuery({ status, limit, q, from, to }) {
  const query = new URLSearchParams({ status, limit: String(limit) });
  if (q) query.set("q", q);
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  return query.toString();
}

// "Order again": asks the server to rebuild a past order from today's menu, then puts the
// returned lines into the cart. The server never changes the cart itself.
function useReorder(logout) {
  const { addManyToCart } = useContext(CartContext);
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState(null);

  const reorder = useCallback(
    async (order) => {
      setBusyId(order.id);
      setNotice(null);
      try {
        const result = await api(`/api/orders/${order.id}/reorder`, { method: "POST" });
        if (result.items.length > 0) addManyToCart(result.items);
        setNotice({ text: reorderMessage(result), cart: result.items.length > 0 });
      } catch (err) {
        if (err.status === 401) {
          logout();
          return;
        }
        setNotice({ text: err.message, cart: false, error: true });
      } finally {
        setBusyId(null);
      }
    },
    [addManyToCart, logout]
  );

  return { busyId, notice, reorder, dismiss: () => setNotice(null) };
}

function ReorderNotice({ notice, onDismiss }) {
  if (!notice) return null;
  return (
    <div role={notice.error ? "alert" : "status"} className={notice.error ? "orders-notice error" : "orders-notice"}>
      <p>{notice.text}</p>
      <div className="orders-notice-actions">
        {notice.cart && (
          <Link to="/cart" className="btn-small">
            VIEW CART
          </Link>
        )}
        <button type="button" className="btn-small" onClick={onDismiss}>
          DISMISS
        </button>
      </div>
    </div>
  );
}

// Totals for the top of the history page. Money only counts completed orders.
function Summary({ summary }) {
  if (!summary || summary.orders === 0) return null;
  const favourites = summary.favourites || [];
  return (
    <section className="history-summary" aria-label="Your order history in numbers">
      <dl>
        <div>
          <dt>Orders</dt>
          <dd>{summary.orders}</dd>
        </div>
        <div>
          <dt>Completed</dt>
          <dd>{summary.completed}</dd>
        </div>
        <div>
          <dt>Total spent</dt>
          <dd>{rs(summary.spent)}</dd>
        </div>
        <div>
          <dt>Average order</dt>
          <dd>{summary.completed > 0 ? rs(summary.average) : "—"}</dd>
        </div>
      </dl>
      {favourites.length > 0 && (
        <p className="history-favourites">
          Your favourites: {favourites.map((f) => `${f.name} (${f.qty}×)`).join(", ")}
        </p>
      )}
    </section>
  );
}

function Heading() {
  return (
    <div className="page-heading">
      <span className="page-script">Your</span>
      <h1>My Orders</h1>
      <p className="orders-sub">Follow your order from the kitchen to your table, and look back at what you enjoyed.</p>
    </div>
  );
}

// Visible and spoken message when an order changes while the page is open.
function Flash({ message, onDone }) {
  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(onDone, 9000);
    return () => clearTimeout(timer);
  }, [message, onDone]);
  return (
    <div role="status" aria-live="polite" className={message ? "orders-flash show" : "orders-flash"}>
      {message}
    </div>
  );
}

function BrowseLinks({ again }) {
  return (
    <div className="orders-empty-actions">
      <Link to="/menu" className="order-btn">
        {again ? "ORDER AGAIN" : "BROWSE THE MENU"}
      </Link>
    </div>
  );
}

function OrderList({ logout }) {
  const [params, setParams] = useSearchParams();
  const requested = params.get("filter");
  const filter = FILTERS.some((f) => f.id === requested) ? requested : "all";

  const [limit, setLimit] = useState(PAGE);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState({});
  const [flash, setFlash] = useState("");
  const [summary, setSummary] = useState(null);
  const [summaryTick, setSummaryTick] = useState(0); // bumped when an order changes status
  const [searchText, setSearchText] = useState("");
  const [q, setQ] = useState(""); // the search text, applied a moment after typing stops
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const latest = useRef(0); // ignore answers that arrive late
  const known = useRef(null); // the status we last saw for each order
  const { busyId, notice, reorder, dismiss } = useReorder(logout);

  const filtersOn = Boolean(q || from || to);
  const queryText = historyQuery({ status: filter, limit, q, from, to });

  // Wait until the guest stops typing before asking the server.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(searchText.trim());
      setLimit(PAGE);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchText]);

  // The summary numbers: once, and again whenever one of the orders changes status.
  useEffect(() => {
    let cancelled = false;
    api("/api/orders/summary")
      .then((result) => {
        if (!cancelled) setSummary(result.summary);
      })
      .catch(() => {
        // the summary is a nice extra: the list still works without it
      });
    return () => {
      cancelled = true;
    };
  }, [summaryTick]);

  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const result = await api(`/api/orders?${queryText}`);
      if (mine !== latest.current) return;
      const before = known.current;
      if (before) {
        const changed = result.orders.find((o) => before.has(o.id) && before.get(o.id) !== o.status);
        if (changed) {
          setFlash(`Order #${changed.id} is now ${statusLabel(changed.status)}.`);
          setSummaryTick((n) => n + 1);
        }
      }
      known.current = new Map([...(before || []), ...result.orders.map((o) => [o.id, o.status])]);
      setData(result);
      setError("");
    } catch (err) {
      if (mine !== latest.current) return;
      if (err.status === 401) {
        logout(); // the login expired: the page sends the guest to the login screen
        return;
      }
      setError(err.message);
    }
  }, [queryText, logout, setFlash, setSummaryTick, setData, setError]);

  const waiting = data ? data.counts.active > 0 : true;
  usePolling(load, waiting ? FAST_MS : SLOW_MS, true, queryText);
  const clearFlash = useCallback(() => setFlash(""), [setFlash]);

  function pick(id) {
    setLimit(PAGE);
    setParams(id === "all" ? {} : { filter: id }, { replace: true });
  }

  function changeDate(setter) {
    return (event) => {
      setter(event.target.value);
      setLimit(PAGE);
    };
  }

  function clearFilters() {
    setSearchText("");
    setQ("");
    setFrom("");
    setTo("");
    setLimit(PAGE);
  }

  const counts = data ? data.counts : null;
  const shown = data ? data.orders : [];

  return (
    <section className="orders-page">
      <Heading />
      <Flash message={flash} onDone={clearFlash} />

      <div className="orders-wrap">
        <Summary summary={summary} />
        <ReorderNotice notice={notice} onDismiss={dismiss} />

        <div className="history-controls">
          <label className="history-field history-search">
            <span>Search</span>
            <input
              type="search"
              value={searchText}
              placeholder="Order number or item, e.g. latte"
              maxLength={60}
              onChange={(event) => setSearchText(event.target.value)}
            />
          </label>
          <label className="history-field">
            <span>From</span>
            <input type="date" value={from} max={to || undefined} onChange={changeDate(setFrom)} />
          </label>
          <label className="history-field">
            <span>To</span>
            <input type="date" value={to} min={from || undefined} onChange={changeDate(setTo)} />
          </label>
          {(filtersOn || searchText) && (
            <button type="button" className="btn-small" onClick={clearFilters}>
              CLEAR
            </button>
          )}
        </div>

        <div className="orders-filters" role="group" aria-label="Filter orders">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              className={filter === f.id ? "tab-btn active" : "tab-btn"}
              onClick={() => pick(f.id)}
            >
              {f.label.toUpperCase()}
              {counts && <span className="filter-count"> ({counts[f.id]})</span>}
            </button>
          ))}
        </div>

        {error && data && (
          <p className="form-error" role="alert">
            We could not refresh your orders ({error}). Showing the last information we have; trying again soon.
          </p>
        )}

        {!data && !error && (
          <p className="orders-loading" role="status">
            Loading your orders…
          </p>
        )}

        {!data && error && (
          <div className="orders-empty" role="alert">
            <h2>We could not load your orders</h2>
            <p>{error}</p>
            <button type="button" className="order-btn" onClick={load}>
              TRY AGAIN
            </button>
          </div>
        )}

        {data && shown.length === 0 && (
          <div className="orders-empty">
            {filtersOn ? (
              <>
                <h2>No orders match your search.</h2>
                <p>Check the spelling, widen the dates, or clear the search to see everything.</p>
                <div className="orders-empty-actions">
                  <button type="button" className="order-btn" onClick={clearFilters}>
                    CLEAR SEARCH
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2>{EMPTY_TEXT[filter]}</h2>
                {counts.all === 0 ? (
                  <p>Pick something from the menu and your order will appear here, with live updates.</p>
                ) : (
                  <p>Try another filter above, or treat yourself to something new.</p>
                )}
                <BrowseLinks again={counts.all > 0} />
              </>
            )}
          </div>
        )}

        {shown.length > 0 && (
          <div className="orders-list">
            {groupByMonth(shown).map((group) => (
              <section key={group.label} className="history-month" aria-label={group.label}>
                <h2 className="history-month-title">{group.label}</h2>
                <div className="orders-list">
                  {group.orders.map((order) => (
                    <OrderCard
                      key={order.id}
                      as="h3"
                      order={order}
                      expanded={Boolean(open[order.id])}
                      onToggle={() => setOpen((prev) => ({ ...prev, [order.id]: !prev[order.id] }))}
                      onReorder={reorder}
                      reordering={busyId === order.id}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        {data && shown.length < data.total && (
          <div className="orders-more">
            <button type="button" className="btn-small" onClick={() => setLimit((n) => n + PAGE)}>
              SHOW MORE ORDERS ({data.total - shown.length} more)
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function OrderDetail({ orderId, logout }) {
  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");
  const [missing, setMissing] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [flash, setFlash] = useState("");
  const latest = useRef(0);
  const lastStatus = useRef(null);
  const { busyId, notice, reorder, dismiss } = useReorder(logout);

  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const result = await api(`/api/orders/${encodeURIComponent(orderId)}`);
      if (mine !== latest.current) return;
      if (lastStatus.current && lastStatus.current !== result.order.status) {
        setFlash(`Order #${result.order.id} is now ${statusLabel(result.order.status)}.`);
      }
      lastStatus.current = result.order.status;
      setOrder(result.order);
      setError("");
    } catch (err) {
      if (mine !== latest.current) return;
      if (err.status === 401) {
        logout();
      } else if (err.status === 404) {
        setMissing(true);
      } else {
        setError(err.message);
      }
    }
  }, [orderId, logout]);

  // Finished orders cannot change any more, so polling stops for them.
  const polling = !missing && !(order && !isActive(order.status));
  usePolling(load, FAST_MS, polling, orderId);
  const clearFlash = useCallback(() => setFlash(""), []);

  return (
    <section className="orders-page">
      <Heading />
      <Flash message={flash} onDone={clearFlash} />
      <div className="orders-wrap">
        <p className="orders-back">
          <Link to="/orders">&larr; ALL MY ORDERS</Link>
        </p>

        {missing && (
          <div className="orders-empty" role="alert">
            <h2>We could not find that order</h2>
            <p>It may not exist, or it may belong to a different account.</p>
            <BrowseLinks />
          </div>
        )}

        {!missing && !order && !error && (
          <p className="orders-loading" role="status">
            Loading your order…
          </p>
        )}

        {!missing && !order && error && (
          <div className="orders-empty" role="alert">
            <h2>We could not load this order</h2>
            <p>{error}</p>
            <button type="button" className="order-btn" onClick={load}>
              TRY AGAIN
            </button>
          </div>
        )}

        {order && error && (
          <p className="form-error" role="alert">
            We could not refresh this order ({error}). Showing the last information we have.
          </p>
        )}

        <ReorderNotice notice={notice} onDismiss={dismiss} />

        {order && (
          <OrderCard
            order={order}
            expanded={expanded}
            onToggle={() => setExpanded((v) => !v)}
            onReorder={reorder}
            reordering={busyId === order.id}
          />
        )}
      </div>
    </section>
  );
}

// /orders and /orders/:orderId. Only logged-in guests; the server also checks every order's owner.
function Orders() {
  const { user, loading, logout } = useContext(AuthContext);
  const { orderId } = useParams();
  const location = useLocation();

  if (loading) return null;
  if (!user) {
    // after logging in the guest comes straight back to this page
    return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  }
  if (user.role === "admin") return <Navigate to="/admin" replace />;

  return orderId ? <OrderDetail orderId={orderId} logout={logout} /> : <OrderList logout={logout} />;
}

export default Orders;
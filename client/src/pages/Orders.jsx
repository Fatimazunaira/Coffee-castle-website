import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";
import { AuthContext } from "../context/AuthContext";
import { api } from "../api";
import { usePolling } from "../usePolling";
import { isActive, statusLabel } from "../orderStatus";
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
  const latest = useRef(0); // ignore answers that arrive late
  const known = useRef(null); // the status we last saw for each order

  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const result = await api(`/api/orders?status=${filter}&limit=${limit}`);
      if (mine !== latest.current) return;
      const before = known.current;
      if (before) {
        const changed = result.orders.find((o) => before.has(o.id) && before.get(o.id) !== o.status);
        if (changed) setFlash(`Order #${changed.id} is now ${statusLabel(changed.status)}.`);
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
  }, [filter, limit, logout]);

  const waiting = data ? data.counts.active > 0 : true;
  usePolling(load, waiting ? FAST_MS : SLOW_MS, true, `${filter}|${limit}`);
  const clearFlash = useCallback(() => setFlash(""), []);

  function pick(id) {
    setLimit(PAGE);
    setParams(id === "all" ? {} : { filter: id }, { replace: true });
  }

  const counts = data ? data.counts : null;
  const shown = data ? data.orders : [];

  return (
    <section className="orders-page">
      <Heading />
      <Flash message={flash} onDone={clearFlash} />

      <div className="orders-wrap">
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
            <h2>{EMPTY_TEXT[filter]}</h2>
            {counts.all === 0 ? (
              <p>Pick something from the menu and your order will appear here, with live updates.</p>
            ) : (
              <p>Try another filter above, or treat yourself to something new.</p>
            )}
            <BrowseLinks again={counts.all > 0} />
          </div>
        )}

        {shown.length > 0 && (
          <div className="orders-list">
            {shown.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                expanded={Boolean(open[order.id])}
                onToggle={() => setOpen((prev) => ({ ...prev, [order.id]: !prev[order.id] }))}
              />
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

        {order && <OrderCard order={order} expanded={expanded} onToggle={() => setExpanded((v) => !v)} />}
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

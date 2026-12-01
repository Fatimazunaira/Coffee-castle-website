import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../api";
import { usePolling } from "../../usePolling";
import {
  ACTION_LABEL,
  formatWhen,
  itemSummary,
  paymentLabel,
  rs,
  statusLabel,
  typeLabel,
} from "../../orderStatus";
import StatusBadge from "../orders/StatusBadge";
import OrderDetailPanel from "./OrderDetailPanel";

const POLL_MS = 8000;
const PAGE_SIZE = 20;

const STATUS_FILTERS = [
  { id: "all", label: "ALL" },
  { id: "received", label: "NEW" },
  { id: "preparing", label: "PREPARING" },
  { id: "ready", label: "READY" },
  { id: "completed", label: "COMPLETED" },
  { id: "cancelled", label: "CANCELLED" },
];
const TYPE_FILTERS = [
  { id: "all", label: "ALL TYPES" },
  { id: "dine-in", label: "DINE-IN" },
  { id: "takeaway", label: "TAKEAWAY" },
];
const SORTS = [
  { id: "newest", label: "Newest first" },
  { id: "oldest", label: "Oldest first" },
  { id: "highest", label: "Highest total" },
  { id: "lowest", label: "Lowest total" },
];

function Stat({ label, value, attention }) {
  return (
    <div className={attention && value > 0 ? "stat-card attention" : "stat-card"}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function OrdersPanel({ alerts }) {
  const { ingest } = alerts;
  const [status, setStatus] = useState("all");
  const [type, setType] = useState("all");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");

  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null); // { kind: "ok" | "warn" | "error", text }
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailError, setDetailError] = useState("");
  const [busyIds, setBusyIds] = useState([]);

  const inFlight = useRef(new Set()); // blocks a second click before React has re-rendered
  const listSeq = useRef(0);
  const detailSeq = useRef(0);

  // Wait a moment after typing, then search on the server.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(typed.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [typed]);

  const query = useMemo(() => {
    const params = new URLSearchParams({ status, type, sort, page: String(page), limit: String(PAGE_SIZE) });
    if (search) params.set("search", search);
    return params.toString();
  }, [status, type, sort, page, search]);

  const loadList = useCallback(async () => {
    const mine = ++listSeq.current;
    try {
      const result = await api("/api/admin/orders?" + query);
      if (mine !== listSeq.current) return true;
      // the last page disappeared (orders were filtered away): go to the new last page
      if (result.orders.length === 0 && result.total > 0 && page > 1) {
        setPage(Math.ceil(result.total / result.pageSize));
        return true;
      }
      setData(result);
      setError("");
      ingest(result);
      return true;
    } catch (err) {
      if (mine === listSeq.current) setError(err.message);
      return false;
    }
  }, [query, page, ingest]);

  const loadDetail = useCallback(async () => {
    if (!selectedId) return;
    const mine = ++detailSeq.current;
    try {
      const result = await api("/api/admin/orders/" + selectedId);
      if (mine !== detailSeq.current) return;
      setDetail(result.order);
      setDetailError("");
    } catch (err) {
      if (mine === detailSeq.current) setDetailError(err.message);
    }
  }, [selectedId]);

  usePolling(loadList, POLL_MS, true, query);
  usePolling(loadDetail, POLL_MS, Boolean(selectedId), String(selectedId));

  // Puts the server's version of one order into whatever is on screen.
  function show(order) {
    setDetail((current) => (current && current.id === order.id ? order : current));
    setData((current) =>
      current ? { ...current, orders: current.orders.map((o) => (o.id === order.id ? order : o)) } : current
    );
  }

  // Sends one status change. Nothing is shown as changed until the server confirms it.
  async function changeStatus(order, to, note) {
    if (inFlight.current.has(order.id)) return false;
    if (to === "cancelled" && !window.confirm(`Cancel order #${order.id}? This cannot be undone.`)) return false;
    if (to === "completed" && !window.confirm(`Mark order #${order.id} as completed? This cannot be undone.`)) return false;

    inFlight.current.add(order.id);
    setBusyIds((ids) => [...ids, order.id]);
    setNotice(null);
    let ok = false;
    try {
      const result = await api(`/api/admin/orders/${order.id}/status`, {
        method: "PATCH",
        body: { status: to, expectedStatus: order.status, ...(note ? { note } : {}) },
      });
      ok = true;
      show(result.order);
      setNotice(
        result.warning
          ? { kind: "warn", text: result.warning }
          : { kind: "ok", text: `Order #${order.id} is now ${statusLabel(result.order.status).toLowerCase()}.` }
      );
      const refreshed = await loadList(); // refreshes the counts too
      if (!refreshed) {
        setNotice((n) => ({
          kind: "warn",
          text: `${n ? n.text + " " : ""}The list could not be refreshed: press REFRESH.`,
        }));
      }
    } catch (err) {
      if (err.data && err.data.order) show(err.data.order); // someone else changed it: show the truth
      setNotice({ kind: "error", text: err.message });
      if (!ok) loadList();
    } finally {
      inFlight.current.delete(order.id);
      setBusyIds((ids) => ids.filter((id) => id !== order.id));
    }
    return ok;
  }

  function openOrder(order) {
    setDetail(order);
    setDetailError("");
    setSelectedId(order.id);
    setNotice(null);
  }

  function closeOrder() {
    setSelectedId(null);
    setDetail(null);
  }

  function pickStatus(id) {
    setStatus(id);
    setPage(1);
  }
  function changeSort(e) {
    setSort(e.target.value);
    setPage(1);
  }
  function pickType(id) {
    setType(id);
    setPage(1);
  }

  const stats = data ? data.stats : null;
  const orders = data ? data.orders : [];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filtered = status !== "all" || type !== "all" || search !== "";

  return (
    <div className="panel">
      {selectedId && detail && (
        <div>
          {detailError && (
            <p className="form-error" role="alert">
              Could not refresh this order: {detailError}
            </p>
          )}
          {notice && (
            <p className={`notice ${notice.kind}`} role={notice.kind === "ok" ? "status" : "alert"}>
              {notice.text}
            </p>
          )}
          <OrderDetailPanel
            key={detail.id}
            order={detail}
            busy={busyIds.includes(detail.id)}
            onBack={closeOrder}
            onChange={changeStatus}
          />
        </div>
      )}

      <div hidden={Boolean(selectedId && detail)}>
        <h2 className="panel-title">Orders</h2>
        <p className="panel-help">
          New orders appear here by themselves (the page checks every few seconds). Move an order along as the
          kitchen works on it; guests see each change on their tracking page.
        </p>

        {alerts.latest.length > 0 && (
          <div className="new-order-banner" role="status">
            <span>
              {alerts.latest.length === 1
                ? `New order #${alerts.latest[0]} just arrived.`
                : `${alerts.latest.length} new orders just arrived.`}
            </span>
            <button type="button" className="btn-small" onClick={alerts.dismiss}>
              DISMISS
            </button>
          </div>
        )}

        {stats && (
          <div className="orders-stats" aria-label="Order statistics">
            <Stat label="TOTAL ORDERS" value={stats.total} />
            <Stat label="NEW" value={stats.received} attention />
            <Stat label="PREPARING" value={stats.preparing} />
            <Stat label="READY" value={stats.ready} />
            <Stat label="COMPLETED" value={stats.completed} />
            <Stat label="CANCELLED" value={stats.cancelled} />
          </div>
        )}

        <div className="alert-settings">
          <span className="chip-label">ALERTS</span>
          <button type="button" className="btn-small" aria-pressed={alerts.settings.sound} onClick={alerts.toggleSound}>
            SOUND: {alerts.settings.sound ? "ON" : "OFF"}
          </button>
          {alerts.permission !== "unsupported" && (
            <button
              type="button"
              className="btn-small"
              aria-pressed={alerts.settings.browser}
              onClick={alerts.toggleBrowser}
            >
              BROWSER NOTIFICATIONS: {alerts.settings.browser && alerts.permission === "granted" ? "ON" : "OFF"}
            </button>
          )}
          {alerts.permission === "denied" && <span>Notifications are blocked in your browser settings.</span>}
        </div>

        <div className="orders-controls">
          <div className="field">
            <label htmlFor="order-search">Search</label>
            <input
              id="order-search"
              type="search"
              className="search-field"
              placeholder="Order #, name or phone"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="order-sort">Sort by</label>
            <select id="order-sort" value={sort} onChange={changeSort}>
              {SORTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <button type="button" className="btn-small" onClick={loadList}>
            REFRESH
          </button>
        </div>

        <fieldset className="chip-row">
          <legend>STATUS</legend>
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className="status-filter"
              aria-pressed={status === f.id}
              onClick={() => pickStatus(f.id)}
            >
              {f.label}
              {stats && f.id !== "all" ? ` (${stats[f.id]})` : ""}
            </button>
          ))}
        </fieldset>
        <fieldset className="chip-row">
          <legend>TYPE</legend>
          {TYPE_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className="status-filter"
              aria-pressed={type === f.id}
              onClick={() => pickType(f.id)}
            >
              {f.label}
            </button>
          ))}
        </fieldset>

        {!selectedId && notice && (
          <p className={`notice ${notice.kind}`} role={notice.kind === "ok" ? "status" : "alert"}>
            {notice.text}
          </p>
        )}
        {error && (
          <p className="form-error" role="alert">
            {data ? `Could not refresh the orders (${error}). Showing the last data; trying again soon.` : error}
          </p>
        )}

        {!data && !error && <p role="status">Loading orders…</p>}

        {data && orders.length === 0 && (
          <p className="panel-help">
            {filtered ? "No orders match these filters." : "No orders yet. New orders will show up here."}
          </p>
        )}

        {orders.length > 0 && (
          <div className="table-scroll">
            <table className="data-table orders-table">
              <thead>
                <tr>
                  <th scope="col">ORDER</th>
                  <th scope="col">CUSTOMER</th>
                  <th scope="col">PLACED</th>
                  <th scope="col">TYPE</th>
                  <th scope="col">ITEMS</th>
                  <th scope="col">TOTAL</th>
                  <th scope="col">PAYMENT</th>
                  <th scope="col">STATUS</th>
                  <th scope="col">ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => {
                  const busy = busyIds.includes(order.id);
                  const next = (order.allowed_transitions || []).find((to) => to !== "cancelled");
                  return (
                    <tr key={order.id} className={order.status === "received" ? "row-new" : undefined}>
                      <td data-label="ORDER">
                        <strong>#{order.id}</strong>
                        {order.status === "received" && <span className="new-tag">NEW</span>}
                      </td>
                      <td data-label="CUSTOMER">
                        <span>
                          {order.customer.name}
                          <small className="cell-note">
                            {order.customer.phone} · ID {order.customer.id}
                          </small>
                        </span>
                      </td>
                      <td data-label="PLACED">{formatWhen(order.created_at)}</td>
                      <td data-label="TYPE">
                        {typeLabel(order.order_type)}
                        {order.table ? ` · T${order.table.number}` : ""}
                      </td>
                      <td data-label="ITEMS">{itemSummary(order.items)}</td>
                      <td data-label="TOTAL">{rs(order.total)}</td>
                      <td data-label="PAYMENT">{paymentLabel(order.payment)}</td>
                      <td data-label="STATUS">
                        <span>
                          <StatusBadge status={order.status} />
                          <small className="cell-note">{formatWhen(order.status_updated_at)}</small>
                        </span>
                      </td>
                      <td data-label="ACTIONS">
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn-small"
                            aria-label={`View order ${order.id}`}
                            onClick={() => openOrder(order)}
                          >
                            VIEW
                          </button>
                          {next && (
                            <button
                              type="button"
                              className="btn-small primary"
                              disabled={busy}
                              aria-label={`${ACTION_LABEL[next]} for order ${order.id}`}
                              onClick={() => changeStatus(order, next, "")}
                            >
                              {busy ? "WORKING…" : ACTION_LABEL[next]}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {data && pages > 1 && (
          <div className="pager">
            <button type="button" className="btn-small" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              &larr; PREVIOUS
            </button>
            <span>
              Page {page} of {pages} ({data.total} orders)
            </span>
            <button type="button" className="btn-small" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
              NEXT &rarr;
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default OrdersPanel;

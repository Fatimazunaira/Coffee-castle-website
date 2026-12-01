import { useState } from "react";
import StatusBadge from "../orders/StatusBadge";
import { ACTION_LABEL, formatWhen, paymentLabel, rs, statusLabel, typeLabel } from "../../orderStatus";

const WHO = { admin: "Staff", customer: "Customer", system: "System" };

function OrderDetailPanel({ order, busy, onBack, onChange }) {
  const [note, setNote] = useState("");
  const moves = order.allowed_transitions || [];

  async function run(to) {
    const ok = await onChange(order, to, note.trim());
    if (ok) setNote("");
  }

  return (
    <div>
      <button type="button" className="btn-small" onClick={onBack}>
        &larr; ALL ORDERS
      </button>

      <h2 className="panel-title">
        Order #{order.id} <StatusBadge status={order.status} />
      </h2>

      <div className="order-detail-grid">
        <p>
          <strong>Customer</strong>
          <br />
          {order.customer.name}
          <br />
          {order.customer.phone}
          <br />
          {order.customer.email || "—"}
          <br />
          Customer ID {order.customer.id}
        </p>
        <p>
          <strong>Order</strong>
          <br />
          {typeLabel(order.order_type)}
          {order.table ? `, table ${order.table.number}` : ""}
          <br />
          {paymentLabel(order.payment)}
          <br />
          Placed {formatWhen(order.created_at)}
        </p>
        <p>
          <strong>Status</strong>
          <br />
          {statusLabel(order.status)}
          <br />
          since {formatWhen(order.status_updated_at)}
        </p>
      </div>

      <h3 className="panel-subtitle">Items</h3>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">ITEM</th>
              <th scope="col">QTY</th>
              <th scope="col">EACH</th>
              <th scope="col">SUBTOTAL</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item, i) => (
              <tr key={`${item.menu_item_id}-${i}`}>
                <td>
                  {item.name}
                  {item.details && <small className="cell-note">{item.details}</small>}
                </td>
                <td>{item.qty}</td>
                <td>{rs(item.price)}</td>
                <td>{rs(item.price * item.qty)}</td>
              </tr>
            ))}
            <tr className="total-line">
              <td colSpan="3">Total</td>
              <td>{rs(order.total)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {moves.length > 0 ? (
        <div className="status-actions">
          <label htmlFor={`note-${order.id}`}>
            Note (optional, max 200 characters; a cancellation note is shown to the customer)
          </label>
          <textarea
            id={`note-${order.id}`}
            rows="2"
            maxLength={200}
            value={note}
            disabled={busy}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="buttons">
            {moves.map((to) => (
              <button
                key={to}
                type="button"
                disabled={busy}
                className={to === "cancelled" ? "btn-small danger" : "btn-small primary"}
                onClick={() => run(to)}
              >
                {busy ? "WORKING…" : ACTION_LABEL[to] || statusLabel(to).toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="panel-help">
          This order is {statusLabel(order.status).toLowerCase()}. Finished orders cannot be changed.
        </p>
      )}

      <h3 className="panel-subtitle">Status history</h3>
      <ol className="admin-history">
        {order.status_history.map((entry, i) => (
          <li key={`${entry.status}-${i}`}>
            <strong>{statusLabel(entry.status)}</strong>
            {entry.from ? ` (from ${statusLabel(entry.from).toLowerCase()})` : ""}, {formatWhen(entry.at)}, by{" "}
            {WHO[entry.actor_type] || "System"}
            {entry.actor_id ? ` #${entry.actor_id}` : ""}
            {entry.note ? ` — “${entry.note}”` : ""}
          </li>
        ))}
      </ol>
    </div>
  );
}

export default OrderDetailPanel;

import { useId } from "react";
import StatusBadge from "./StatusBadge";
import OrderTracker from "./OrderTracker";
import { formatWhen, paymentLabel, rs, statusLabel, typeLabel } from "../../orderStatus";

// One order for the guest: the essentials and the tracker are always visible, the full details
// (prices per item, status history) open with the button. All values come from what was saved at
// checkout: the current menu is never used to rebuild an old order.
function OrderCard({ order, expanded, onToggle }) {
  const detailsId = useId();
  const items = Array.isArray(order.items) ? order.items : [];
  const history = Array.isArray(order.status_history) ? order.status_history : [];

  return (
    <article className={`order-card status-${order.status}`} aria-label={`Order number ${order.id}`}>
      <header className="order-card-head">
        <div>
          <h2 className="order-number">Order #{order.id}</h2>
          <p className="order-when">{formatWhen(order.created_at)}</p>
        </div>
        <StatusBadge status={order.status} />
      </header>

      <p className="order-meta">
        <span>{typeLabel(order.order_type)}</span>
        {order.table && <span>Table {order.table.number}</span>}
        <span>{paymentLabel(order.payment)}</span>
      </p>

      <OrderTracker order={order} />

      <ul className="order-items">
        {items.length === 0 && <li className="order-item muted">No item details were saved for this order.</li>}
        {items.map((item, i) => (
          <li key={`${item.menu_item_id}-${i}`} className="order-item">
            <span className="order-item-name">
              {item.qty}× {item.name}
              {item.details && <small>{item.details}</small>}
            </span>
            <span className="order-item-price">{rs(item.price * item.qty)}</span>
          </li>
        ))}
      </ul>

      <div className="order-total">
        <span>Total</span>
        <strong>{rs(order.total)}</strong>
      </div>

      <p className="order-updated">
        Last update: <strong>{statusLabel(order.status)}</strong>, {formatWhen(order.status_updated_at)}
      </p>

      <button
        type="button"
        className="btn-small order-toggle"
        aria-expanded={expanded}
        aria-controls={detailsId}
        onClick={onToggle}
      >
        {expanded ? "HIDE DETAILS" : "VIEW DETAILS"}
      </button>

      {expanded && (
        <div id={detailsId} className="order-details">
          <h3>Items</h3>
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
                {items.map((item, i) => (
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

          <h3>Status history</h3>
          <ol className="history-list">
            {history.map((entry, i) => (
              <li key={`${entry.status}-${i}`}>
                <strong>{statusLabel(entry.status)}</strong>
                <span>{formatWhen(entry.at)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </article>
  );
}

export default OrderCard;

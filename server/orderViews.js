const { STATUS_LABELS, allowedTransitions } = require("./orderStatus");

// Turns database orders into API replies. Never exposes `_id`, password hashes or internal flags.
// Orders written before status tracking have no history: it is rebuilt from what we do know.

function historyOf(order) {
  if (Array.isArray(order.status_history) && order.status_history.length > 0) return order.status_history;
  const history = [{ from: null, status: "received", at: order.created_at, actor_type: "system", actor_id: null, note: null }];
  if (order.status && order.status !== "received") {
    history.push({ from: "received", status: order.status, at: order.status_updated_at || null, actor_type: "system", actor_id: null, note: null });
  }
  return history;
}

function showItems(order) {
  return (order.items || []).map((item) => ({
    menu_item_id: item.menu_item_id,
    name: item.name,
    details: item.details || "",
    price: item.price,
    qty: item.qty,
  }));
}

function base(order, table) {
  return {
    id: order.id,
    status: order.status,
    status_label: STATUS_LABELS[order.status] || order.status,
    status_updated_at: order.status_updated_at || order.created_at,
    order_type: order.order_type,
    payment: order.payment,
    total: order.total,
    created_at: order.created_at,
    table: table ? { id: table.id, number: table.number } : null,
    items: showItems(order),
  };
}

// For the guest who owns the order. Staff notes stay private, except the reason for a cancellation.
function customerOrder(order, table) {
  return {
    ...base(order, table),
    status_history: historyOf(order).map((entry) => ({
      status: entry.status,
      at: entry.at,
      note: entry.status === "cancelled" ? entry.note || null : null,
    })),
  };
}

function adminOrder(order, table, customer) {
  return {
    ...base(order, table),
    customer: {
      id: order.user_id,
      name: order.customer_name,
      phone: order.phone,
      email: customer ? customer.email : null,
    },
    allowed_transitions: allowedTransitions(order.status),
    status_history: historyOf(order).map((entry) => ({
      from: entry.from ?? null,
      status: entry.status,
      at: entry.at,
      actor_type: entry.actor_type || "system",
      actor_id: entry.actor_id ?? null,
      note: entry.note || null,
    })),
  };
}

module.exports = { historyOf, customerOrder, adminOrder };

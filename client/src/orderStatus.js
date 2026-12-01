// What the browser needs to DISPLAY orders. The rules about which status change is allowed live
// on the server (server/orderStatus.js); the admin API sends `allowed_transitions` to the page.

export const STATUS_LABELS = {
  received: "Order received",
  preparing: "Preparing",
  ready: "Ready",
  completed: "Completed",
  cancelled: "Cancelled",
};

// The steps of the progress tracker, in order (cancelled orders do not use it).
export const TRACKER_STEPS = [
  { status: "received", label: "Received" },
  { status: "preparing", label: "Preparing" },
  { status: "ready", label: "Ready" },
  { status: "completed", label: "Completed" },
];

export const ACTIVE = ["received", "preparing", "ready"];

export const isActive = (status) => ACTIVE.includes(status);

export const statusLabel = (status) => STATUS_LABELS[status] || String(status || "Unknown");

export const typeLabel = (type) => (type === "dine-in" ? "Dine-in" : type === "takeaway" ? "Takeaway" : "—");

export const paymentLabel = (payment) =>
  payment === "counter" ? "Pay at the counter" : payment === "stripe" ? "Card (Stripe)" : "—";

export const rs = (amount) =>
  typeof amount === "number" && Number.isFinite(amount) ? "Rs. " + amount.toLocaleString("en-PK") : "—";

function toDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// "30 Nov 2026, 3:05 pm" (viewer's time zone). Old orders may lack a time: show a dash.
export function formatWhen(value) {
  const date = toDate(value);
  return date ? date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—";
}

export function formatTime(value) {
  const date = toDate(value);
  return date ? date.toLocaleTimeString([], { timeStyle: "short" }) : "";
}

// When an order reached a status (the latest history entry for it), or null.
export function timeOfStatus(order, status) {
  const history = Array.isArray(order.status_history) ? order.status_history : [];
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].status === status) return history[i].at || null;
  }
  return null;
}

// A friendly sentence for the guest about where their order is.
export function statusHint(order) {
  const takeaway = order.order_type === "takeaway";
  switch (order.status) {
    case "received":
      return "We have your order. The kitchen will start on it shortly.";
    case "preparing":
      return "The kitchen is preparing your order now.";
    case "ready":
      return takeaway
        ? "Your order is ready for pickup at the counter."
        : "Your order is ready and is on its way to your table.";
    case "completed":
      return "This order has been fulfilled. We hope you enjoyed it!";
    case "cancelled":
      return "This order was cancelled.";
    default:
      return "";
  }
}

export function itemSummary(items, max = 3) {
  const list = Array.isArray(items) ? items : [];
  const shown = list.slice(0, max).map((item) => `${item.qty}× ${item.name}`);
  const more = list.length - shown.length;
  return shown.join(", ") + (more > 0 ? ` +${more} more` : "") || "—";
}

// What each admin button is called, by the status it leads to. The server decides which are allowed.
export const ACTION_LABEL = {
  preparing: "START PREPARING",
  ready: "MARK READY",
  completed: "COMPLETE ORDER",
  cancelled: "CANCEL ORDER",
};

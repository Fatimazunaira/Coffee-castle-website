// The ONE place that defines the order lifecycle. Routes, the order service and the tests all use
// this file; the browser never decides what is allowed (the admin API sends `allowed_transitions`).
//
//   received -> preparing -> ready -> completed
//   received -> cancelled
//
// `completed` and `cancelled` are final: an order can never be reopened.

const STATUSES = ["received", "preparing", "ready", "completed", "cancelled"];
const ACTIVE_STATUSES = ["received", "preparing", "ready"];
const FINAL_STATUSES = ["completed", "cancelled"];

const STATUS_LABELS = {
  received: "Order received",
  preparing: "Preparing",
  ready: "Ready",
  completed: "Completed",
  cancelled: "Cancelled",
};

const TRANSITIONS = {
  received: ["preparing", "cancelled"],
  preparing: ["ready"],
  ready: ["completed"],
  completed: [],
  cancelled: [],
};

const isStatus = (value) => STATUSES.includes(value);
const isActive = (status) => ACTIVE_STATUSES.includes(status);
const isFinal = (status) => FINAL_STATUSES.includes(status);

// `force` is used only when an admin frees a table: whatever stage the order was at, the guest has
// left, so an active order may jump straight to `completed`. Final orders can never be forced.
function canTransition(from, to, { force = false } = {}) {
  if (!isStatus(from) || !isStatus(to) || from === to) return false;
  if (force) return to === "completed" && isActive(from);
  return TRANSITIONS[from].includes(to);
}

function allowedTransitions(from) {
  return isStatus(from) ? [...TRANSITIONS[from]] : [];
}

module.exports = {
  STATUSES,
  ACTIVE_STATUSES,
  FINAL_STATUSES,
  STATUS_LABELS,
  TRANSITIONS,
  isStatus,
  isActive,
  isFinal,
  canTransition,
  allowedTransitions,
};

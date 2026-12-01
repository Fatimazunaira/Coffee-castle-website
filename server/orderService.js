const { isActive, isFinal, isStatus, canTransition, STATUS_LABELS } = require("./orderStatus");

// Status changes and table release for orders. It takes a `col(name)` function so the same code
// runs on the real database (default export below) and on the in-memory fake used by unit tests.
//
// Every step is a single conditional write, because a plain local MongoDB has no transactions:
//   1. the order moves only if it is STILL in the status we read ({ id, status: from }), so two
//      admins (or a double click) can never both win;
//   2. the table is released only if it is STILL held by this very order ({ id, order_id }).

function createOrderService(col) {
  const orders = () => col("orders");
  const tables = () => col("cafe_tables");

  // Gives the table of a finished order back. Never touches a table that now belongs to another order.
  async function releaseTableForOrder(order) {
    if (!order || order.table_id == null) return true;
    try {
      await tables().updateOne({ id: order.table_id, order_id: order.id }, { $set: { order_id: null } });
      return true;
    } catch (err) {
      console.error(`Could not release table ${order.table_id} of order #${order.id}:`, err);
      return false;
    }
  }

  // Orders created before status tracking have no history. Give an active one its first entry
  // (idempotent: only runs while the field is missing).
  async function backfillHistory(order) {
    if (Array.isArray(order.status_history)) return;
    await orders().updateOne(
      { id: order.id, status_history: { $exists: false } },
      {
        $set: {
          status_updated_at: order.created_at,
          status_history: [
            { from: null, status: "received", at: order.created_at, actor_type: "system", actor_id: null, note: null },
          ],
        },
      }
    );
  }

  // Result: { ok: true, order, tableReleased } or { ok: false, status, code, message, order? }
  async function changeOrderStatus(orderId, toStatus, { actor, note = null, expectedStatus = null, force = false }) {
    if (!isStatus(toStatus)) {
      return { ok: false, status: 400, code: "BAD_STATUS", message: "That is not a valid order status." };
    }
    const order = await orders().findOne({ id: orderId }, { projection: { _id: 0 } });
    if (!order) return { ok: false, status: 404, code: "NOT_FOUND", message: "Order not found." };

    if (expectedStatus && expectedStatus !== order.status) {
      return {
        ok: false, status: 409, code: "CONFLICT", order,
        message: `Order #${order.id} was already updated (it is now "${STATUS_LABELS[order.status] || order.status}"). The list has been refreshed.`,
      };
    }
    if (order.status === toStatus) {
      return {
        ok: false, status: 409, code: "SAME_STATUS", order,
        message: `Order #${order.id} is already "${STATUS_LABELS[toStatus]}".`,
      };
    }
    if (!canTransition(order.status, toStatus, { force })) {
      const why = isFinal(order.status)
        ? `A ${order.status} order cannot be changed.`
        : `An order cannot go from "${STATUS_LABELS[order.status] || order.status}" to "${STATUS_LABELS[toStatus]}".`;
      return { ok: false, status: 409, code: "INVALID_TRANSITION", message: why, order };
    }

    if (isActive(order.status)) await backfillHistory(order);

    const now = new Date().toISOString();
    const entry = {
      from: order.status,
      status: toStatus,
      at: now,
      actor_type: actor.type,
      actor_id: actor.id == null ? null : actor.id,
      note: note || null,
    };
    const update = { $set: { status: toStatus, status_updated_at: now }, $push: { status_history: entry } };
    // A finished order no longer holds a table (this flag backs the one-active-table-per-guest index).
    if (isFinal(toStatus)) update.$unset = { holds_table: "" };

    const result = await orders().updateOne({ id: order.id, status: order.status }, update);
    if (result.matchedCount === 0) {
      const current = await orders().findOne({ id: order.id }, { projection: { _id: 0 } });
      return {
        ok: false, status: 409, code: "CONFLICT", order: current,
        message: `Order #${order.id} was just updated by someone else. The list has been refreshed.`,
      };
    }

    let tableReleased = true;
    if (isFinal(toStatus)) tableReleased = await releaseTableForOrder(order);

    const updated = await orders().findOne({ id: order.id }, { projection: { _id: 0 } });
    return { ok: true, order: updated, tableReleased };
  }

  // Safety net, run at startup: a table must never stay occupied by a finished order
  // (for example if the server stopped between "order completed" and "table released").
  async function reconcileTables() {
    const occupied = await tables().find({ order_id: { $ne: null } }, { projection: { _id: 0, id: 1, order_id: 1 } }).toArray();
    let released = 0;
    for (const table of occupied) {
      const order = await orders().findOne({ id: table.order_id }, { projection: { _id: 0, id: 1, status: 1 } });
      if (order && isFinal(order.status)) {
        const r = await tables().updateOne({ id: table.id, order_id: order.id }, { $set: { order_id: null } });
        released += r.modifiedCount || 0;
      }
    }
    return released;
  }

  return { changeOrderStatus, releaseTableForOrder, reconcileTables };
}

// Real-database instance (db.js is loaded lazily so unit tests can import this file without MongoDB).
const orderService = createOrderService((name) => require("./db").collection(name));

module.exports = { createOrderService, orderService };

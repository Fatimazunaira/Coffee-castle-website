const assert = require("node:assert/strict");
const test = require("node:test");
const { createOrderService } = require("../orderService");
const { createFakeDb } = require("../test-support/fakeMongo");

const NOW = "2026-11-30T10:00:00.000Z";
const admin = { type: "admin", id: 1 };

function setup() {
  const col = createFakeDb({
    cafe_tables: [
      { id: 1, number: 1, order_id: 11 },
      { id: 2, number: 2, order_id: 13 },
    ],
    orders: [
      // new-style dine-in order holding table 1
      { id: 11, user_id: 5, order_type: "dine-in", status: "received", table_id: 1, created_at: NOW, holds_table: true,
        status_updated_at: NOW, status_history: [{ from: null, status: "received", at: NOW, actor_type: "customer", actor_id: 5, note: null }],
        items: [{ menu_item_id: 1, name: "Latte", details: "", price: 450, qty: 1 }], total: 450 },
      // takeaway
      { id: 12, user_id: 6, order_type: "takeaway", status: "received", table_id: null, created_at: NOW,
        status_updated_at: NOW, status_history: [], items: [], total: 300 },
      // legacy order: no history, no status_updated_at
      { id: 13, user_id: 7, order_type: "dine-in", status: "received", table_id: 2, created_at: NOW, items: [], total: 100 },
    ],
  });
  return { col, svc: createOrderService(col) };
}
const step = (svc, id, to, extra = {}) => svc.changeOrderStatus(id, to, { actor: admin, ...extra });

test("full lifecycle: table stays occupied until completion, then is released", async () => {
  const { col, svc } = setup();
  const table = async () => (await col("cafe_tables").findOne({ id: 1 })).order_id;

  let r = await step(svc, 11, "preparing");
  assert.ok(r.ok); assert.equal(r.order.status, "preparing"); assert.equal(await table(), 11);
  r = await step(svc, 11, "ready");
  assert.ok(r.ok); assert.equal(await table(), 11);
  r = await step(svc, 11, "completed");
  assert.ok(r.ok); assert.equal(r.tableReleased, true);
  assert.equal(await table(), null);
  assert.equal(r.order.table_id, 1, "order keeps its table_id as history");
  assert.equal(r.order.holds_table, undefined, "completed order no longer holds a table");
  assert.deepEqual(r.order.status_history.map((h) => h.status), ["received", "preparing", "ready", "completed"]);
  assert.equal(r.order.status_history.at(-1).from, "ready");
  assert.equal(r.order.status_history.at(-1).actor_type, "admin");
  assert.equal(r.order.status_updated_at, r.order.status_history.at(-1).at);
});

test("cancelling a received dine-in order releases the table and keeps the note", async () => {
  const { col, svc } = setup();
  const r = await step(svc, 11, "cancelled", { note: "Out of beans" });
  assert.ok(r.ok);
  assert.equal((await col("cafe_tables").findOne({ id: 1 })).order_id, null);
  assert.equal(r.order.status_history.at(-1).note, "Out of beans");
});

test("invalid transitions are rejected and change nothing", async () => {
  const { col, svc } = setup();
  let r = await step(svc, 11, "ready");
  assert.deepEqual([r.ok, r.status, r.code], [false, 409, "INVALID_TRANSITION"]);
  r = await step(svc, 11, "completed");
  assert.equal(r.code, "INVALID_TRANSITION");
  r = await step(svc, 11, "bogus");
  assert.deepEqual([r.status, r.code], [400, "BAD_STATUS"]);
  r = await step(svc, 999, "preparing");
  assert.deepEqual([r.status, r.code], [404, "NOT_FOUND"]);
  assert.equal((await col("orders").findOne({ id: 11 })).status, "received");
  assert.equal((await col("cafe_tables").findOne({ id: 1 })).order_id, 11);
});

test("completed and cancelled orders cannot be reopened or changed", async () => {
  const { svc } = setup();
  await step(svc, 11, "cancelled");
  for (const to of ["received", "preparing", "ready", "completed"]) {
    const r = await step(svc, 11, to);
    assert.equal(r.ok, false, `cancelled -> ${to}`);
  }
  await step(svc, 12, "preparing"); await step(svc, 12, "ready"); await step(svc, 12, "completed");
  for (const to of ["received", "preparing", "ready", "cancelled"]) {
    assert.equal((await step(svc, 12, to)).ok, false, `completed -> ${to}`);
  }
});

test("duplicate update (double click) and stale update (two admins) are refused", async () => {
  const { col, svc } = setup();
  assert.ok((await step(svc, 12, "preparing")).ok);
  const dup = await step(svc, 12, "preparing");
  assert.deepEqual([dup.ok, dup.code], [false, "SAME_STATUS"]);
  const stale = await step(svc, 12, "ready", { expectedStatus: "received" });
  assert.deepEqual([stale.ok, stale.code], [false, "CONFLICT"]);
  assert.equal((await col("orders").findOne({ id: 12 })).status, "preparing");
  const history = (await col("orders").findOne({ id: 12 })).status_history;
  assert.equal(history.filter((h) => h.status === "preparing").length, 1);
});

test("takeaway orders never touch tables", async () => {
  const { col, svc } = setup();
  await step(svc, 12, "preparing"); await step(svc, 12, "ready"); await step(svc, 12, "completed");
  assert.equal((await col("cafe_tables").findOne({ id: 1 })).order_id, 11);
  assert.equal((await col("cafe_tables").findOne({ id: 2 })).order_id, 13);
});

test("a table now held by a DIFFERENT order is never released", async () => {
  const { col, svc } = setup();
  // order 11 is finished, but table 1 meanwhile belongs to order 99
  await col("cafe_tables").updateOne({ id: 1 }, { $set: { order_id: 99 } });
  const r = await step(svc, 11, "cancelled");
  assert.ok(r.ok);
  assert.equal((await col("cafe_tables").findOne({ id: 1 })).order_id, 99);
});

test("legacy order (no history) gets a baseline entry and works normally", async () => {
  const { col, svc } = setup();
  const r = await step(svc, 13, "preparing");
  assert.ok(r.ok);
  assert.deepEqual(r.order.status_history.map((h) => h.status), ["received", "preparing"]);
  assert.equal(r.order.status_history[0].at, NOW);
  assert.equal((await col("cafe_tables").findOne({ id: 2 })).order_id, 13);
});

test("force (admin frees a table) completes an active order and records why", async () => {
  const { svc } = setup();
  const noForce = await step(svc, 11, "completed");
  assert.equal(noForce.ok, false);
  const r = await step(svc, 11, "completed", { force: true, note: "Table freed by admin" });
  assert.ok(r.ok);
  assert.equal(r.order.status_history.at(-1).from, "received");
  assert.equal(r.order.status_history.at(-1).note, "Table freed by admin");
  // a cancelled order stays cancelled even when forced
  const { svc: svc2 } = setup();
  await step(svc2, 11, "cancelled");
  assert.equal((await step(svc2, 11, "completed", { force: true })).ok, false);
});

test("reconcileTables releases tables held by finished orders only", async () => {
  const col = createFakeDb({
    cafe_tables: [
      { id: 1, number: 1, order_id: 1 }, { id: 2, number: 2, order_id: 2 },
      { id: 3, number: 3, order_id: 3 }, { id: 4, number: 4, order_id: null },
    ],
    orders: [
      { id: 1, status: "completed" }, { id: 2, status: "preparing" }, { id: 3, status: "cancelled" },
    ],
  });
  const released = await createOrderService(col).reconcileTables();
  assert.equal(released, 2);
  const ids = col("cafe_tables").rows.map((t) => t.order_id);
  assert.deepEqual(ids, [null, 2, null, null]);
});

test("a failing table release is reported, the order is still finished", async () => {
  const { col, svc } = setup();
  const real = col("cafe_tables");
  const broken = (name) => name === "cafe_tables"
    ? { ...real, updateOne: async () => { throw new Error("db down"); } }
    : col(name);
  const r = await createOrderService(broken).changeOrderStatus(11, "completed", { actor: admin, force: true });
  assert.ok(r.ok);
  assert.equal(r.tableReleased, false);
  assert.equal(r.order.status, "completed");
});

// End-to-end test of order tracking against a REAL MongoDB (it starts the real Express app).
//   PowerShell:  $env:MONGODB_TEST_URI = "mongodb://127.0.0.1:27017"; npm test
// Give the server address only, no database name: the test creates a uniquely named database and
// drops it at the end. Never point this at production data.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, describe, it } = require("node:test");

const base = process.env.MONGODB_TEST_URI;
const skip = base ? false : "Set MONGODB_TEST_URI to run the order tracking integration test.";

describe("order tracking (real MongoDB)", { skip }, () => {
  let server, url, db, app;
  let adminToken, aliceToken, bobToken;
  const run = randomUUID().slice(0, 8);

  const call = async (path, { method = "GET", body, token } = {}) => {
    const res = await fetch(url + path, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  const register = async (name) => {
    const r = await call("/api/auth/register", {
      method: "POST",
      body: { name, email: `${name}_${run}@t.test`, phone: "0300-1234567", password: "password123" },
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data.token;
  };
  const place = (token, { type = "takeaway", tableId } = {}) =>
    call("/api/orders", {
      method: "POST",
      token,
      body: { name: "Guest", phone: "0300", orderType: type, payment: "counter", tableId, items: [{ itemId: 2, options: null, qty: 2 }] },
    });
  const setStatus = (id, status, extra = {}) =>
    call(`/api/admin/orders/${id}/status`, { method: "PATCH", token: adminToken, body: { status, ...extra } });
  const tableOrder = async (tableId) => (await db.collection("cafe_tables").findOne({ id: tableId })).order_id;

  before(async () => {
    process.env.MONGODB_URI = `${base.replace(/\/+$/, "")}/cc_test_${run}`;
    process.env.JWT_SECRET = "test-secret-test-secret-test-secret";
    process.env.ADMIN_EMAIL = `admin_${run}@t.test`;
    process.env.ADMIN_PASSWORD = "adminpass123";
    const dbModule = require("../db");
    await dbModule.connect();
    db = dbModule.client.db();
    app = require("../app");
    server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    url = `http://127.0.0.1:${server.address().port}`;

    adminToken = (await call("/api/auth/login", { method: "POST", body: { email: process.env.ADMIN_EMAIL, password: "adminpass123" } })).data.token;
    aliceToken = await register("alice");
    bobToken = await register("bob");
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) await db.dropDatabase();
    await require("../db").client.close();
  });

  it("requires login for tracking and admin APIs", async () => {
    assert.equal((await call("/api/orders")).status, 401);
    assert.equal((await call("/api/orders/1")).status, 401);
    assert.equal((await call("/api/admin/orders")).status, 401);
    assert.equal((await call("/api/admin/orders", { token: aliceToken })).status, 403);
    assert.equal((await call("/api/admin/orders/1", { token: aliceToken })).status, 403);
    assert.equal((await call("/api/admin/orders/1/status", { method: "PATCH", token: aliceToken, body: { status: "preparing" } })).status, 403);
  });

  it("a customer sees only their own orders and gets 404 for anyone else's", async () => {
    const a = await place(aliceToken);
    const b = await place(bobToken);
    assert.equal(a.status, 201);
    assert.equal(a.data.status, "received");

    const list = await call("/api/orders", { token: aliceToken });
    assert.equal(list.status, 200);
    assert.deepEqual(list.data.orders.map((o) => o.id), [a.data.orderId]);
    assert.equal(list.data.counts.active, 1);
    assert.equal(list.data.orders[0]._id, undefined);

    assert.equal((await call(`/api/orders/${a.data.orderId}`, { token: aliceToken })).status, 200);
    assert.equal((await call(`/api/orders/${b.data.orderId}`, { token: aliceToken })).status, 404);
    assert.equal((await call("/api/orders/99999", { token: aliceToken })).status, 404);
    assert.equal((await call("/api/orders/abc", { token: aliceToken })).status, 404);
    assert.equal((await call("/api/orders?status=bogus", { token: aliceToken })).status, 400);
  });

  it("admin can list, search and filter orders", async () => {
    const all = await call("/api/admin/orders", { token: adminToken });
    assert.equal(all.status, 200);
    assert.ok(all.data.stats.total >= 2);
    assert.ok(all.data.orders[0].id > all.data.orders[1].id, "newest first");
    const byId = await call(`/api/admin/orders?search=%23${all.data.orders[0].id}`, { token: adminToken });
    assert.deepEqual(byId.data.orders.map((o) => o.id), [all.data.orders[0].id]);
    const byName = await call("/api/admin/orders?search=guest&type=takeaway&status=received", { token: adminToken });
    assert.ok(byName.data.orders.length >= 2);
    assert.equal((await call("/api/admin/orders?status=bogus", { token: adminToken })).status, 400);
    assert.equal((await call("/api/admin/orders?search=.*", { token: adminToken })).data.orders.length, 0, "regex characters are escaped");
  });

  it("walks the lifecycle, records history and rejects invalid moves", async () => {
    const o = (await place(aliceToken)).data.orderId;
    assert.equal((await setStatus(o, "ready")).status, 409);
    assert.equal((await setStatus(o, "completed")).status, 409);
    assert.equal((await setStatus(o, "bogus")).status, 400);
    assert.equal((await setStatus(o, "preparing", { note: "x".repeat(201) })).status, 400);
    assert.equal((await setStatus(99999, "preparing")).status, 404);

    let r = await setStatus(o, "preparing");
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.order.allowed_transitions, ["ready"]);
    assert.equal((await setStatus(o, "preparing")).data.code, "SAME_STATUS");
    assert.equal((await setStatus(o, "ready", { expectedStatus: "received" })).data.code, "CONFLICT");
    assert.equal((await setStatus(o, "ready")).status, 200);
    r = await setStatus(o, "completed");
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.order.status_history.map((h) => h.status), ["received", "preparing", "ready", "completed"]);
    assert.equal((await setStatus(o, "preparing")).status, 409, "completed cannot reopen");

    const mine = await call(`/api/orders/${o}`, { token: aliceToken });
    assert.equal(mine.data.order.status, "completed");
  });

  it("concurrent identical updates: exactly one wins", async () => {
    const o = (await place(aliceToken)).data.orderId;
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => setStatus(o, "preparing")));
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    const detail = await call(`/api/admin/orders/${o}`, { token: adminToken });
    assert.equal(detail.data.order.status_history.filter((h) => h.status === "preparing").length, 1);
  });

  it("dine-in: table stays occupied while preparing/ready and is released on completion", async () => {
    const o = (await place(bobToken, { type: "dine-in", tableId: 1 })).data.orderId;
    assert.equal(await tableOrder(1), o);
    // one active dine-in order per guest, also while preparing
    assert.equal((await place(bobToken, { type: "dine-in", tableId: 2 })).data.code, "ACTIVE_ORDER");
    await setStatus(o, "preparing");
    assert.equal(await tableOrder(1), o);
    assert.equal((await place(bobToken, { type: "dine-in", tableId: 2 })).data.code, "ACTIVE_ORDER");
    assert.equal((await place(aliceToken, { type: "dine-in", tableId: 1 })).data.code, "TABLE_TAKEN");
    await setStatus(o, "ready");
    assert.equal(await tableOrder(1), o);
    assert.equal((await setStatus(o, "completed")).status, 200);
    assert.equal(await tableOrder(1), null);
    assert.equal((await call(`/api/orders/${o}`, { token: bobToken })).data.order.table.number, 1, "history keeps the table");
    const again = await place(bobToken, { type: "dine-in", tableId: 1 });
    assert.equal(again.status, 201, "guest can order dine-in again and table 1 is free");
    await setStatus(again.data.orderId, "cancelled");
  });

  it("cancelling releases the table; takeaway never touches tables", async () => {
    const o = (await place(aliceToken, { type: "dine-in", tableId: 3 })).data.orderId;
    assert.equal(await tableOrder(3), o);
    assert.equal((await setStatus(o, "cancelled", { note: "Changed mind" })).status, 200);
    assert.equal(await tableOrder(3), null);
    const mine = await call(`/api/orders/${o}`, { token: aliceToken });
    assert.equal(mine.data.order.status, "cancelled");
    assert.equal(mine.data.order.status_history.at(-1).note, "Changed mind");

    const before3 = await tableOrder(3);
    const take = (await place(aliceToken)).data.orderId;
    await setStatus(take, "preparing"); await setStatus(take, "ready"); await setStatus(take, "completed");
    assert.equal(await tableOrder(3), before3);
  });

  it("freeing a table from the Tables tab completes its order consistently", async () => {
    const o = (await place(bobToken, { type: "dine-in", tableId: 4 })).data.orderId;
    await setStatus(o, "preparing");
    const tableRow = await db.collection("cafe_tables").findOne({ id: 4 });
    const freed = await call(`/api/admin/tables/${tableRow.id}/free`, { method: "POST", token: adminToken });
    assert.equal(freed.status, 200);
    assert.equal(await tableOrder(4), null);
    const detail = await call(`/api/admin/orders/${o}`, { token: adminToken });
    assert.equal(detail.data.order.status, "completed");
    assert.equal(detail.data.order.status_history.at(-1).note, "Table freed by admin");
  });

  it("a table that now belongs to another order is not released", async () => {
    const o = (await place(aliceToken, { type: "dine-in", tableId: 5 })).data.orderId;
    await db.collection("cafe_tables").updateOne({ id: 5 }, { $set: { order_id: 987654 } });
    assert.equal((await setStatus(o, "cancelled")).status, 200);
    assert.equal(await tableOrder(5), 987654);
    await db.collection("cafe_tables").updateOne({ id: 5 }, { $set: { order_id: null } });
  });

  it("old orders keep their snapshot prices and still work without history fields", async () => {
    const created = (await place(aliceToken)).data.orderId;
    const before = (await call(`/api/orders/${created}`, { token: aliceToken })).data.order.items;
    await db.collection("menu_items").updateOne({ id: 2 }, { $set: { price: 9999, name: "Renamed" } });
    const after = (await call(`/api/orders/${created}`, { token: aliceToken })).data.order.items;
    assert.deepEqual(after, before);

    // simulate a pre-tracking order
    const legacyId = 900001;
    const { status_history, status_updated_at, holds_table, ...legacy } = await db.collection("orders").findOne({ id: created }, { projection: { _id: 0 } });
    await db.collection("orders").insertOne({ ...legacy, id: legacyId, status: "received" });
    const seen = await call(`/api/orders/${legacyId}`, { token: aliceToken });
    assert.equal(seen.status, 200);
    assert.deepEqual(seen.data.order.status_history.map((h) => h.status), ["received"]);
    assert.equal((await setStatus(legacyId, "preparing")).data.order.status_history.length, 2);
    await db.collection("orders").insertOne({ ...legacy, id: legacyId + 1, status: "completed" });
    const done = await call(`/api/orders/${legacyId + 1}`, { token: aliceToken });
    assert.equal(done.data.order.status, "completed");
    assert.equal((await setStatus(legacyId + 1, "preparing")).status, 409);
  });
});

const express = require("express");
const { collection, nextId } = require("../db");
const { requireAdmin } = require("../middleware/auth");
const { CATEGORIES } = require("../menuOptions");
const { loadCart, showLine } = require("../cartLines");
const { showItem } = require("./public");
const { STATUSES, ACTIVE_STATUSES, STATUS_LABELS, isStatus, isActive } = require("../orderStatus");
const { orderService } = require("../orderService");
const { adminOrder } = require("../orderViews");

const router = express.Router();
router.use(requireAdmin);

function text(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function asId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

router.put("/promo", async (req, res) => {
  const title = text(req.body.title, 80);
  const description = text(req.body.description, 200);
  const active = req.body.active === false ? 0 : 1;

  let price = null;
  if (req.body.price !== "" && req.body.price !== null && req.body.price !== undefined) {
    price = Number(req.body.price);
    if (!Number.isInteger(price) || price < 0 || price > 100000) {
      return res.status(400).json({ error: "Price must be a whole number, like 450." });
    }
  }
  if (!title) return res.status(400).json({ error: "Please enter a title for the banner." });

  const promo = {
    title,
    description,
    price,
    active,
  };
  await collection("promo").updateOne({ _id: 1 }, { $set: promo }, { upsert: true });
  res.json({ promo: { ...promo, active: promo.active === 1 } });
});

router.get("/customers", async (req, res) => {
  const [users, orders, carts, tables] = await Promise.all([
    collection("users").find({ role: "customer" }, { projection: { _id: 0, password_hash: 0 } }).toArray(),
    collection("orders").find({}, { projection: { _id: 0, id: 1, user_id: 1 } }).toArray(),
    collection("carts").find({}, { projection: { _id: 0, user_id: 1, lines: 1 } }).toArray(),
    collection("cafe_tables").find({ order_id: { $ne: null } }, { projection: { _id: 0, number: 1, order_id: 1 } }).toArray(),
  ]);
  const orderCounts = new Map();
  for (const order of orders) orderCounts.set(order.user_id, (orderCounts.get(order.user_id) || 0) + 1);
  const cartCounts = new Map(carts.map((cart) => [
    cart.user_id,
    cart.lines.reduce((sum, line) => sum + line.qty, 0),
  ]));
  const orderOwners = new Map(orders.map((order) => [order.id, order.user_id]));
  const tableByUser = new Map();
  for (const table of tables) {
    const userId = orderOwners.get(table.order_id);
    if (userId && !tableByUser.has(userId)) tableByUser.set(userId, table.number);
  }

  const customers = users
    .map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      created_at: user.created_at,
      order_count: orderCounts.get(user.id) || 0,
      cart_items: cartCounts.get(user.id) || 0,
      table_number: tableByUser.get(user.id) || null,
    }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  res.json({ customers });
});

router.get("/customers/:id", async (req, res) => {
  const id = asId(req.params.id);
  const customer = id
    ? await collection("users").findOne(
        { id, role: "customer" },
        { projection: { _id: 0, id: 1, name: 1, email: 1, phone: 1, created_at: 1 } }
      )
    : null;

  if (!customer) return res.status(404).json({ error: "Customer not found." });

  const cart = (await loadCart(id)).map(showLine);
  const cartTotal = cart.reduce((sum, line) => sum + line.price * line.qty, 0);
  const [orders, tables] = await Promise.all([
    collection("orders").find({ user_id: id }, { projection: { _id: 0 } }).sort({ id: -1 }).limit(50).toArray(),
    collection("cafe_tables").find({}, { projection: { _id: 0, id: 1, number: 1, order_id: 1 } }).toArray(),
  ]);
  const tableById = new Map(tables.map((table) => [table.id, table]));
  const customerOrders = orders.map((order) => {
    const table = tableById.get(order.table_id);
    return {
      id: order.id,
      created_at: order.created_at,
      order_type: order.order_type,
      payment: order.payment,
      total: order.total,
      status: order.status,
      table_number: table ? table.number : null,
      at_table_now: Boolean(table && table.order_id === order.id),
      items: order.items || [],
    };
  });
  res.json({ customer, cart, cartTotal, orders: customerOrders });
});

const listTables = async () => {
  const [tables, orders] = await Promise.all([
    collection("cafe_tables").find({}, { projection: { _id: 0 } }).sort({ number: 1 }).toArray(),
    collection("orders").find({}, { projection: { _id: 0, id: 1, customer_name: 1, user_id: 1, created_at: 1 } }).toArray(),
  ]);
  const ordersById = new Map(orders.map((order) => [order.id, order]));
  return tables.map((table) => {
    const order = ordersById.get(table.order_id);
    return {
      id: table.id,
      number: table.number,
      seats: table.seats,
      status: table.order_id == null ? "free" : "occupied",
      order_id: order ? order.id : null,
      customer_name: order ? order.customer_name : null,
      user_id: order ? order.user_id : null,
      seated_at: order ? order.created_at : null,
    };
  });
};

router.get("/tables", async (req, res) => {
  res.json({ tables: await listTables() });
});

async function freeTable(tableId, adminUser) {
  const tables = collection("cafe_tables");
  const orders = collection("orders");

  const table = await tables.findOne({ id: tableId });
  if (!table) return false;

  if (table.order_id != null) {
    const order = await orders.findOne({ id: table.order_id }, { projection: { _id: 0, id: 1, status: 1 } });
    // The guest has left: an order that is still active is completed (with history), whatever stage it
    // was at. An order that is already completed or cancelled keeps its status.
    if (order && isActive(order.status)) {
      await orderService.changeOrderStatus(order.id, "completed", {
        actor: { type: "admin", id: adminUser.id },
        note: "Table freed by admin",
        force: true,
      });
    }
  }

  // Only frees the table if nobody changed it in the meantime (it must still hold the same order).
  await tables.updateOne({ id: tableId, order_id: table.order_id }, { $set: { order_id: null } });

  // A table from the old 10-table setup (it has no floor-plan position): once it is free, remove it.
  if (!table.shape) await tables.deleteOne({ id: tableId, order_id: null, shape: { $exists: false } });

  return true;
}

router.post("/tables/:id/free", async (req, res) => {
  const id = asId(req.params.id);
  if (!id || !(await freeTable(id, req.user))) {
    return res.status(404).json({ error: "Table not found." });
  }
  res.json({ tables: await listTables() });
});

// ---- Order management -------------------------------------------------------------------------

const ORDER_SORTS = {
  newest: { id: -1 },
  oldest: { id: 1 },
  highest: { total: -1, id: -1 },
  lowest: { total: 1, id: -1 },
};

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function orderStats() {
  const grouped = await collection("orders").aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]).toArray();
  const byStatus = Object.fromEntries(grouped.map((g) => [g._id, g.n]));
  const stats = { total: 0 };
  for (const status of STATUSES) {
    stats[status] = byStatus[status] || 0;
    stats.total += stats[status];
  }
  return stats;
}

// Ids of orders that are still waiting to be accepted (used for "new order" alerts).
async function newOrderIds() {
  const rows = await collection("orders")
    .find({ status: "received" }, { projection: { _id: 0, id: 1 } })
    .sort({ id: -1 })
    .limit(100)
    .toArray();
  return rows.map((row) => row.id);
}

async function tableNumbers() {
  const rows = await collection("cafe_tables").find({}, { projection: { _id: 0, id: 1, number: 1 } }).toArray();
  return new Map(rows.map((row) => [row.id, row]));
}

// GET /api/admin/orders/summary: counts and new-order ids only (cheap, polled by the admin page).
router.get("/orders/summary", async (req, res) => {
  const [stats, newIds] = await Promise.all([orderStats(), newOrderIds()]);
  res.set("Cache-Control", "no-store");
  res.json({ stats, new_order_ids: newIds });
});

// GET /api/admin/orders?search=&status=&type=&sort=&page=&limit=
//   status: one status, or "active" (received + preparing + ready); type: dine-in | takeaway
//   search: order number, customer name or phone
router.get("/orders", async (req, res) => {
  const q = req.query;
  const one = (value) => (typeof value === "string" ? value.trim() : "");
  const status = one(q.status);
  const type = one(q.type);
  const sort = one(q.sort) || "newest";
  const search = one(q.search).slice(0, 60);

  if (status && status !== "all" && status !== "active" && !isStatus(status)) {
    return res.status(400).json({ error: "Unknown status filter." });
  }
  if (type && type !== "all" && !["dine-in", "takeaway"].includes(type)) {
    return res.status(400).json({ error: "Unknown order type filter." });
  }
  if (!Object.hasOwn(ORDER_SORTS, sort)) {
    return res.status(400).json({ error: "Unknown sort order." });
  }
  const limit = Math.min(Math.max(parseInt(q.limit, 10) || 20, 1), 100);
  const page = Math.max(parseInt(q.page, 10) || 1, 1);

  const and = [];
  if (status === "active") and.push({ status: { $in: ACTIVE_STATUSES } });
  else if (status && status !== "all") and.push({ status });
  if (type && type !== "all") and.push({ order_type: type });
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    const any = [{ customer_name: pattern }, { phone: pattern }];
    const number = /^#?(\d{1,12})$/.exec(search);
    if (number) any.push({ id: Number(number[1]) });
    and.push({ $or: any });
  }
  const filter = and.length ? { $and: and } : {};

  const [rows, matching, stats, newIds, tables] = await Promise.all([
    collection("orders")
      .find(filter, { projection: { _id: 0 } })
      .sort(ORDER_SORTS[sort])
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    collection("orders").countDocuments(filter),
    orderStats(),
    newOrderIds(),
    tableNumbers(),
  ]);

  res.set("Cache-Control", "no-store");
  res.json({
    orders: rows.map((order) => adminOrder(order, tables.get(order.table_id), null)),
    total: matching,
    page,
    pageSize: limit,
    stats,
    new_order_ids: newIds,
  });
});

async function loadAdminOrder(id) {
  const order = await collection("orders").findOne({ id }, { projection: { _id: 0 } });
  if (!order) return null;
  const [table, customer] = await Promise.all([
    order.table_id != null
      ? collection("cafe_tables").findOne({ id: order.table_id }, { projection: { _id: 0, id: 1, number: 1 } })
      : null,
    collection("users").findOne({ id: order.user_id }, { projection: { _id: 0, email: 1 } }),
  ]);
  return adminOrder(order, table, customer);
}

// GET /api/admin/orders/:id
router.get("/orders/:id", async (req, res) => {
  const id = asId(req.params.id);
  if (!id) return res.status(400).json({ error: "That is not a valid order number." });
  const order = await loadAdminOrder(id);
  if (!order) return res.status(404).json({ error: "Order not found." });
  res.set("Cache-Control", "no-store");
  res.json({ order });
});

// PATCH /api/admin/orders/:id/status   body: { status, note?, expectedStatus? }
// The allowed moves live in orderStatus.js. `expectedStatus` is the status the admin was looking
// at: if another admin changed the order meanwhile, nothing is changed and the reply is 409.
router.patch("/orders/:id/status", async (req, res) => {
  const id = asId(req.params.id);
  if (!id) return res.status(400).json({ error: "That is not a valid order number." });

  const body = req.body || {};
  if (typeof body.status !== "string" || !isStatus(body.status)) {
    return res.status(400).json({ error: `Status must be one of: ${STATUSES.join(", ")}.` });
  }
  let note = null;
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== "string") return res.status(400).json({ error: "The note must be text." });
    note = body.note.trim();
    if (note.length > 200) return res.status(400).json({ error: "The note is too long (200 characters max)." });
    if (!note) note = null;
  }
  let expectedStatus = null;
  if (body.expectedStatus !== undefined && body.expectedStatus !== null) {
    if (typeof body.expectedStatus !== "string" || !isStatus(body.expectedStatus)) {
      return res.status(400).json({ error: "expectedStatus is not a valid status." });
    }
    expectedStatus = body.expectedStatus;
  }

  const result = await orderService.changeOrderStatus(id, body.status, {
    actor: { type: "admin", id: req.user.id },
    note,
    expectedStatus,
  });

  if (!result.ok) {
    const current = result.order ? await loadAdminOrder(id) : null;
    return res.status(result.status).json({ error: result.message, code: result.code, order: current });
  }

  const order = await loadAdminOrder(id);
  const reply = { order };
  if (!result.tableReleased) {
    reply.warning =
      `Order #${id} is ${STATUS_LABELS[order.status].toLowerCase()}, but its table could not be released automatically. ` +
      "Open the Tables tab and press FREE.";
  }
  res.json(reply);
});

const IMAGE_PATH = /^\/[\w\-./]{1,200}$/;
const IMAGE_URL = /^https:\/\/[^\s"'<>]{1,300}$/;
const IMAGE_DATA = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_DATA_IMAGE = 700 * 1024;

function readMenuBody(body) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const description = text(body.description, 200);
  const image = typeof body.image === "string" ? body.image.trim() : "";
  const price = Number(body.price);

  if (!name) return { error: "Please enter the name of the food." };
  if (name.length > 60) return { error: "The name is too long (60 characters max)." };
  if (!Number.isInteger(price) || price <= 0 || price > 100000) {
    return { error: "Price must be a whole number greater than 0, like 450." };
  }
  if (!image) return { error: "A picture of the food is required." };

  const okImage =
    IMAGE_PATH.test(image) ||
    IMAGE_URL.test(image) ||
    (IMAGE_DATA.test(image) && image.length <= MAX_DATA_IMAGE);
  if (!okImage) {
    return { error: "That picture cannot be used. Choose a JPG, PNG or WebP photo (not too large)." };
  }

  return {
    value: {
      name,
      description,
      image,
      price,
      category: CATEGORIES.includes(body.category) ? body.category : CATEGORIES[0],
      is_drink: body.isDrink === true ? 1 : 0,
      sold_out: body.soldOut === true ? 1 : 0,
    },
  };
}

const getItem = (id) =>
  collection("menu_items").findOne({ id }, { projection: { _id: 0 } });

router.post("/menu", async (req, res) => {
  const { error, value } = readMenuBody(req.body);
  if (error) return res.status(400).json({ error });

  const item = { id: await nextId("menu_items"), ...value };
  await collection("menu_items").insertOne(item);
  res.status(201).json({ item: showItem(item) });
});

router.put("/menu/:id", async (req, res) => {
  const id = asId(req.params.id);
  if (!id || !(await getItem(id))) {
    return res.status(404).json({ error: "That item no longer exists." });
  }

  const { error, value } = readMenuBody(req.body);
  if (error) return res.status(400).json({ error });

  await collection("menu_items").updateOne({ id }, { $set: value });
  res.json({ item: showItem(await getItem(id)) });
});

router.delete("/menu/:id", async (req, res) => {
  const id = asId(req.params.id);
  if (!id || !(await getItem(id))) {
    return res.status(404).json({ error: "That item no longer exists." });
  }

  await collection("carts").deleteMany({ "lines.menu_item_id": id });
  await collection("menu_items").deleteOne({ id });
  res.json({ ok: true });
});

module.exports = router;
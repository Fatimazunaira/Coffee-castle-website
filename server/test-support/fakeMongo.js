// A tiny in-memory stand-in for the handful of MongoDB calls the order service uses.
// It is ONLY for fast unit tests of our own logic. It does not prove real MongoDB behaviour:
// run order-tracking.test.js with MONGODB_TEST_URI for that.

function matches(doc, filter) {
  return Object.entries(filter).every(([key, cond]) => {
    const value = doc[key];
    if (cond !== null && typeof cond === "object" && !Array.isArray(cond)) {
      return Object.entries(cond).every(([op, arg]) => {
        if (op === "$in") return arg.includes(value);
        if (op === "$ne") return value !== arg;
        if (op === "$exists") return (value !== undefined) === arg;
        if (op === "$type") return arg === "number" && typeof value === "number";
        throw new Error("fake: unsupported operator " + op);
      });
    }
    return value === cond;
  });
}

function createFakeDb(seed = {}) {
  const data = {};
  const col = (name) => {
    const rows = (data[name] ||= (seed[name] || []).map((d) => structuredClone(d)));
    return {
      rows,
      async findOne(filter) {
        const d = rows.find((r) => matches(r, filter));
        return d ? structuredClone(d) : null;
      },
      find(filter = {}) {
        return { async toArray() { return rows.filter((r) => matches(r, filter)).map((r) => structuredClone(r)); } };
      },
      async updateOne(filter, update) {
        const d = rows.find((r) => matches(r, filter));
        if (!d) return { matchedCount: 0, modifiedCount: 0 };
        for (const [k, v] of Object.entries(update.$set || {})) d[k] = v;
        for (const k of Object.keys(update.$unset || {})) delete d[k];
        for (const [k, v] of Object.entries(update.$push || {})) (d[k] ||= []).push(structuredClone(v));
        return { matchedCount: 1, modifiedCount: 1 };
      },
    };
  };
  return col;
}

module.exports = { createFakeDb };

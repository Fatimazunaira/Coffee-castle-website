const assert = require("node:assert/strict");
const test = require("node:test");
const { STATUSES, canTransition, allowedTransitions, isFinal, isActive } = require("../orderStatus");

test("normal workflow is allowed step by step", () => {
  assert.ok(canTransition("received", "preparing"));
  assert.ok(canTransition("preparing", "ready"));
  assert.ok(canTransition("ready", "completed"));
});

test("only a received order can be cancelled", () => {
  assert.ok(canTransition("received", "cancelled"));
  for (const from of ["preparing", "ready", "completed", "cancelled"]) {
    assert.equal(canTransition(from, "cancelled"), false, from);
  }
});

test("no skipping, no going back, no no-ops", () => {
  assert.equal(canTransition("received", "ready"), false);
  assert.equal(canTransition("received", "completed"), false);
  assert.equal(canTransition("preparing", "received"), false);
  assert.equal(canTransition("ready", "preparing"), false);
  assert.equal(canTransition("received", "received"), false);
});

test("completed and cancelled orders can never be reopened", () => {
  for (const from of ["completed", "cancelled"]) {
    assert.ok(isFinal(from));
    assert.deepEqual(allowedTransitions(from), []);
    for (const to of STATUSES) {
      assert.equal(canTransition(from, to), false, `${from} -> ${to}`);
      assert.equal(canTransition(from, to, { force: true }), false, `${from} -> ${to} forced`);
    }
  }
});

test("unknown statuses are rejected", () => {
  assert.equal(canTransition("received", "shipped"), false);
  assert.equal(canTransition("bogus", "completed"), false);
  assert.deepEqual(allowedTransitions("bogus"), []);
});

test("force (table freed) completes any ACTIVE order, nothing else", () => {
  for (const from of ["received", "preparing", "ready"]) {
    assert.ok(isActive(from));
    assert.ok(canTransition(from, "completed", { force: true }), from);
    assert.equal(canTransition(from, "cancelled", { force: true }), false);
  }
});

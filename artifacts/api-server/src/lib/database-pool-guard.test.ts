import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import { guardIdleDatabaseConnections } from "./database-pool-guard";

test("an idle connection failure is handled without crashing the browser API", () => {
  const pool = new EventEmitter(), reports: unknown[] = [];
  guardIdleDatabaseConnections(pool, details => reports.push(details));
  const error = Object.assign(new Error("private connection details must not be logged"), { code: "57P01" });
  assert.doesNotThrow(() => pool.emit("error", error));
  assert.deepEqual(reports, [{ failureType: "Error", code: "57P01" }]);
  assert.equal(JSON.stringify(reports).includes("private connection"), false);
});
test("the guard does not swallow unrelated errors or retry transactions", () => {
  const pool = new EventEmitter();
  guardIdleDatabaseConnections(pool, () => {});
  assert.equal(pool.listenerCount("error"), 1);
  assert.equal(pool.eventNames().length, 1);
  const unrelated = new EventEmitter();
  assert.throws(() => unrelated.emit("error", new Error("unrelated failure")), /unrelated failure/);
});

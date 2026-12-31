import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createMock } from "./mock-server.mjs";

const stateDir = mkdtempSync(path.join(tmpdir(), "yimu-books-"));
const mock = await createMock();
test.after(async () => {
  await mock.close();
  rmSync(stateDir, { recursive: true, force: true });
});
Object.assign(process.env, {
  YIMU_MOCK_BASE: mock.base,
  YIMU_TOKEN: "test-token",
  YIMU_USER_ID: "1469378",
  YIMU_STATE_DIR: stateDir,
});
const { snapshot } = await import("../src/cache.js");
const { books, refresh, resolveBook } = await import("../src/taxonomy.js");
const { createBills } = await import("../src/write.js");
const seed = structuredClone(mock.state.bills);
const directory = mock.state.books;

async function load(bills, books = []) {
  mock.state.books = books;
  mock.state.bills = structuredClone(bills);
  await snapshot({ full: true });
  await refresh({ force: true });
}

test("empty directory with personal default bills supports single and batch writes", async () => {
  await load(seed);
  assert.equal((await resolveBook("1")).id, 1);
  assert.equal((await resolveBook()).id, 1);
  assert.deepEqual(await books(), [{ id: 1, name: "默认账本", inferred: true }]);
  await assert.rejects(resolveBook("2"), /找不到账本/);
  const item = { account: "微信钱包", category: "食品餐饮-午餐", amount: 5 };
  const before = mock.state.assets[1].assetNumber;
  assert.equal((await createBills([{ ...item, book: "1" }])).complete, true);
  assert.equal((await createBills([item, { ...item, book: "1" }])).complete, true);
  assert.deepEqual(mock.state.bills.slice(seed.length).map(b => b.bookId), [1, 1, 1]);
  assert.equal(mock.state.assets[1].assetNumber, before - 15);
  assert.deepEqual(mock.state.books, []);
});

test("missing, foreign, non-default and conflicting evidence cannot select a book", async () => {
  for (const bills of [[], [{ ...seed[0], userId: 42 }], [{ ...seed[0], bookId: 2 }],
    [seed[0], { ...seed[1], bookId: 2 }], [{ ...seed[0], bookId: null }]]) {
    await load(bills);
    assert.deepEqual(await books(), []);
    await assert.rejects(resolveBook(), /没有账本/);
    await assert.rejects(resolveBook("1"), /找不到账本/);
  }
});

test("real directory takes precedence after refresh", async () => {
  await load([{ ...seed[0], bookId: "1" }]);
  assert.equal((await resolveBook()).id, 1);
  await load(seed, [{ ...directory[0], accountBookId: 3 }]);
  assert.deepEqual(await books(), [{ id: 3, name: "日常账本" }]);
  await assert.rejects(resolveBook("1"), /找不到账本/);
});

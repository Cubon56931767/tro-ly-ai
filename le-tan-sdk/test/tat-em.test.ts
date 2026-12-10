import { test } from "node:test";
import assert from "node:assert/strict";
import { choXong } from "../src/tat-em.ts";

test("choXong: chờ tới khi hết tin dở", async () => {
  let n = 2;
  let lanNgu = 0;
  const con = await choXong(() => n, 10_000, 1000, async () => {
    lanNgu++;
    if (lanNgu === 3) n = 0;
  });
  assert.equal(con, 0);
  assert.equal(lanNgu, 3);
});

test("choXong: hết giờ thì thôi chờ, báo số còn dở", async () => {
  let lanNgu = 0;
  const con = await choXong(() => 1, 5000, 1000, async () => {
    lanNgu++;
  });
  assert.equal(con, 1);
  assert.equal(lanNgu, 5);
});

test("choXong: không có tin dở thì không chờ", async () => {
  let lanNgu = 0;
  assert.equal(await choXong(() => 0, 5000, 1000, async () => void lanNgu++), 0);
  assert.equal(lanNgu, 0);
});

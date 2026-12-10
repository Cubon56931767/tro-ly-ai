import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { traNguoiGui } from "../src/danh-ba.ts";
import { ghiYeuCau } from "../src/yeu-cau.ts";
import type { TinVao } from "../src/kieu.ts";
import { thuMucThu } from "./chung.ts";

test("tra danh bạ: đúng kênh, chuẩn hoá số điện thoại, người lạ và nhãn lạ là khach", () => {
  const { danhBa } = thuMucThu();
  assert.deepEqual(traNguoiGui(danhBa, "imessage", "+84900000001"), { ten: "Mẹ", nhan: "tin-cay", coTrongDanhBa: true });
  assert.equal(traNguoiGui(danhBa, "telegram", "111").nhan, "than");
  assert.equal(traNguoiGui(danhBa, "imessage", "111").nhan, "khach"); // sai kênh
  assert.equal(traNguoiGui(danhBa, "telegram", "999").coTrongDanhBa, false);
  assert.equal(traNguoiGui(danhBa, "telegram", "333").nhan, "khach");
});

test("danh bạ hỏng hoặc trùng người: mọi người là khach", () => {
  const { danhBa } = thuMucThu();
  writeFileSync(danhBa, "{hỏng");
  const loi: string[] = [];
  assert.equal(traNguoiGui(danhBa, "telegram", "111", (s) => loi.push(s)).nhan, "khach");
  assert.equal(loi.length, 1);
  writeFileSync(danhBa, JSON.stringify({ nguoi: [{ kenh: "telegram", id: "1", nhan: "tin-cay" }, { kenh: "telegram", id: " 1", nhan: "than" }] }));
  assert.equal(traNguoiGui(danhBa, "telegram", "1").nhan, "khach");
});

const tin: TinVao = { kenh: "telegram", nguoiGuiId: "222", chatId: "222", noiDung: "x", luc: "2026-12-06T09:00:00.000Z", coDinhKem: false };

test("yêu cầu: trường người gửi do chương trình điền, đúng định dạng bưu tá, không để lại file tạm", () => {
  const { yeuCau } = thuMucThu();
  const ma = ghiYeuCau(yeuCau, tin, { ten: "Chị Bình", nhan: "khach", coTrongDanhBa: true }, "loi-nhan", "  Nhắn Phúc gọi lại  ");
  assert.match(ma, /^[a-z0-9]{5}$/);
  assert.deepEqual(readdirSync(yeuCau), [`${ma}.json`]);
  const yc = JSON.parse(readFileSync(join(yeuCau, `${ma}.json`), "utf8"));
  assert.deepEqual(yc, {
    ma, loai: "loi-nhan", tu: "Chị Bình", nhan: "khach", kenh: "telegram", chat_id: "222", nguoi_gui_id: "222",
    noi_dung: "Nhắn Phúc gọi lại", luc: "2026-12-06T09:00:00.000Z",
  });
});

test("yêu cầu: khach và than không được hoi-claude, xem-file; nội dung trống hay quá dài bị từ chối", () => {
  const { yeuCau } = thuMucThu();
  const khach = { ten: "A", nhan: "khach" as const, coTrongDanhBa: false };
  const than = { ten: "B", nhan: "than" as const, coTrongDanhBa: true };
  assert.throws(() => ghiYeuCau(yeuCau, tin, khach, "hoi-claude", "x"), /không được/);
  assert.throws(() => ghiYeuCau(yeuCau, tin, than, "xem-file", "x"), /không được/);
  assert.throws(() => ghiYeuCau(yeuCau, tin, khach, "loi-nhan", "   "), /trống/);
  assert.throws(() => ghiYeuCau(yeuCau, tin, khach, "loi-nhan", "a".repeat(2001)), /dài/);
  assert.throws(() => ghiYeuCau(yeuCau, tin, khach, "xoa-het" as any, "x"), /không hợp lệ/);
  assert.equal(readdirSync(yeuCau).length, 0);
  ghiYeuCau(yeuCau, tin, { ...than, nhan: "tin-cay" }, "xem-file", "xin file lịch");
  assert.equal(readdirSync(yeuCau).length, 1);
});

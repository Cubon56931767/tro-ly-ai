// Phép thử cho scripts/bao-dong.ts. Chạy: bun --config=/dev/null --no-env-file test scripts/kiem-tra-bao-dong.test.ts
// Dùng thư mục giả và mạng giả, không gửi gì thật. Token giả 7 chữ số (không giống token thật).
import { test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { bao, TIN, type GuiTin } from "./bao-dong.ts";

const TOKEN = "1111111:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
let kenh: string;
let gui: { token: string; chat: string; text: string }[];
let loiMang: Error | null;
const mang: GuiTin = {
  async guiChu(token, chat, text) {
    if (loiMang) throw loiMang;
    gui.push({ token, chat, text });
  },
};
const datRieng = (env: string | null, allow: unknown) => {
  const t = join(kenh, "telegram-rieng");
  mkdirSync(t, { recursive: true });
  if (env !== null) writeFileSync(join(t, ".env"), env, { mode: 0o600 });
  writeFileSync(join(t, "access.json"), JSON.stringify({ allowFrom: allow }));
};

beforeEach(() => {
  kenh = mkdtempSync(join(tmpdir(), "bd-"));
  gui = [];
  loiMang = null;
});
afterEach(() => rmSync(kenh, { recursive: true, force: true }));

test("mã hợp lệ: gửi đúng câu cố định tới đúng một ID, bằng token bot riêng", async () => {
  datRieng(`TELEGRAM_BOT_TOKEN=${TOKEN}\n`, ["123456"]);
  expect(await bao("le-tan-ket-thuc", kenh, mang)).toBe(0);
  expect(gui).toEqual([{ token: TOKEN, chat: "123456", text: TIN["le-tan-ket-thuc"] }]);
});

test("mã lạ (kể cả tên thuộc tính của object, đường dẫn): không gửi, mã thoát 2", async () => {
  datRieng(`TELEGRAM_BOT_TOKEN=${TOKEN}\n`, ["123456"]);
  for (const ma of ["", "toString", "__proto__", "constructor", "../x", "le-tan-ket-thuc ", "LE-TAN-KET-THUC"]) {
    expect(await bao(ma, kenh, mang)).toBe(2);
  }
  expect(gui).toEqual([]);
});

test("allowFrom không đúng một ID: không gửi cho ai, mã thoát 3", async () => {
  for (const allow of [[], ["1", "2"], ["abc"], "123", [123456]]) {
    datRieng(`TELEGRAM_BOT_TOKEN=${TOKEN}\n`, allow);
    expect(await bao("buu-ta-bao-dong", kenh, mang)).toBe(3);
  }
  expect(gui).toEqual([]);
});

test("không có hoặc sai token: mã thoát 3", async () => {
  datRieng(null, ["123456"]);
  expect(await bao("buu-ta-bao-dong", kenh, mang)).toBe(3);
  datRieng("TELEGRAM_BOT_TOKEN=khong-phai-token\n", ["123456"]);
  expect(await bao("buu-ta-bao-dong", kenh, mang)).toBe(3);
  expect(gui).toEqual([]);
});

test("gửi lỗi: mã thoát 4, lỗi in ra không có token", async () => {
  datRieng(`TELEGRAM_BOT_TOKEN=${TOKEN}\n`, ["123456"]);
  loiMang = new Error(`fetch https://api.telegram.org/bot${TOKEN}/sendMessage thất bại`);
  const cu = process.stderr.write.bind(process.stderr);
  let ra = "";
  (process.stderr as any).write = (s: string) => ((ra += s), true);
  try {
    expect(await bao("claude-ban-moi", kenh, mang)).toBe(4);
  } finally {
    (process.stderr as any).write = cu;
  }
  expect(ra).toContain("<token>");
  expect(ra).not.toContain(TOKEN);
  expect(ra).not.toContain("AAAAAAAAAAAAAAAAAAAA");
});

test("mọi câu cố định đều ngắn, không có ký tự điều khiển", () => {
  for (const [ma, t] of Object.entries(TIN)) {
    expect(ma).toMatch(/^[a-z-]+$/);
    expect(t.length).toBeLessThan(400);
    expect(/[\u0000-\u001f\u007f]/.test(t)).toBe(false);
  }
});

test("bao-dong.ts và telegram-chung.ts không nạp buu-ta.ts (buu-ta.ts hỏng thì báo động vẫn chạy)", () => {
  for (const f of ["bao-dong.ts", "telegram-chung.ts"]) {
    const src = readFileSync(join(import.meta.dir, f), "utf8");
    expect(src).not.toMatch(/from\s+["']\.\/buu-ta(\.ts)?["']/);
    expect(src).not.toMatch(/import\(\s*["']\.\/buu-ta/);
  }
});

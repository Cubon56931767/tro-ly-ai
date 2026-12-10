import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { docDanhSachTrang, docTinWeb, taoWeb } from "../src/kenh-web.ts";
import { traNguoiGui } from "../src/danh-ba.ts";
import { taoLeTan, taoLoiNhan, type TrangThaiLuu, type TruyVan } from "../src/le-tan.ts";
import type { TinVao } from "../src/kieu.ts";
import { thuMucThu } from "./chung.ts";

const PHIEN = "0123456789abcdef0123456789abcdef";

test("web: đọc tin từ trang, bỏ tin sai dạng", () => {
  const t = docTinWeb({ id: 5, phien: PHIEN, noi_dung: "Chào trợ lý", luc: "2026-12-09T06:00:00+00:00" })!;
  assert.equal(t.kenh, "web");
  assert.equal(t.nguoiGuiId, `web-${PHIEN}`);
  assert.equal(t.chatId, PHIEN);
  assert.equal(t.luc, "2026-12-09T06:00:00.000Z");
  assert.equal(t.coDinhKem, false);
  assert.equal(docTinWeb({ id: 6, phien: "../../etc", noi_dung: "x", luc: "" }), null);
  assert.equal(docTinWeb({ id: 7, phien: PHIEN, noi_dung: "   ", luc: "" }), null);
  assert.equal(docTinWeb({ id: 8, phien: PHIEN, noi_dung: 42, luc: "" }), null);
  assert.equal(docTinWeb({ id: 9, phien: PHIEN, noi_dung: "a".repeat(5000), luc: "" })!.noiDung.length, 1000);
});

function trangGia(tin: any[], moiNhat = 0) {
  const goi: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    goi.push({ url, init });
    if (url.includes("/cho")) return new Response(JSON.stringify({ tin, moi_nhat: moiNhat }), { status: 200 });
    if (url.includes("/gioi-thieu")) return new Response(JSON.stringify({ gioi_thieu: "Phúc học kinh doanh." }), { status: 200 });
    if (url.includes("/tra")) return new Response(JSON.stringify({ ok: true }), { status: 200 });
    return new Response("", { status: 404 });
  }) as unknown as typeof fetch;
  return { goi, f };
}

test("web: lần đầu chỉ lấy mốc mới nhất, không trả lời tin cũ", async () => {
  const g = trangGia([{ id: 3, phien: PHIEN, noi_dung: "tin cũ", luc: "" }], 3);
  const w = taoWeb("http://127.0.0.1:8090", "t".repeat(40), g.f);
  assert.deepEqual(await w.layTin(-1), { tin: [], sau: 3 });
  assert.ok(g.goi[0].url.endsWith("/noi-bo/tro-ly/cho?sau=0"));
  assert.equal((g.goi[0].init.headers as any).Authorization, `Bearer ${"t".repeat(40)}`);
});

test("web: lấy tin mới, mốc tiến tới id lớn nhất kể cả tin bị bỏ", async () => {
  const g = trangGia([
    { id: 4, phien: PHIEN, noi_dung: "chào", luc: "" },
    { id: 5, phien: "xau", noi_dung: "bỏ", luc: "" },
  ]);
  const w = taoWeb("http://127.0.0.1:8090", "t".repeat(40), g.f);
  const r = await w.layTin(3);
  assert.equal(r.sau, 5);
  assert.deepEqual(r.tin.map((t) => t.noiDung), ["chào"]);
});

test("web: gửi trả lời đúng phiên, từ chối mã phiên lạ", async () => {
  const g = trangGia([]);
  const w = taoWeb("http://127.0.0.1:8090", "t".repeat(40), g.f);
  await w.gui(PHIEN, "Mình là trợ lý AI của Phúc.");
  const cuoi = g.goi.at(-1)!;
  assert.ok(cuoi.url.endsWith("/noi-bo/tro-ly/tra"));
  assert.equal(cuoi.init.method, "POST");
  assert.deepEqual(JSON.parse(cuoi.init.body as string), { phien: PHIEN, noi_dung: "Mình là trợ lý AI của Phúc." });
  await assert.rejects(w.gui("123", "x"));
  assert.equal(await w.layGioiThieu(), "Phúc học kinh doanh.");
});

test("web: trang lỗi thì báo lỗi để vòng hỏi thử lại", async () => {
  const f = (async () => new Response("", { status: 404 })) as unknown as typeof fetch;
  const w = taoWeb("http://127.0.0.1:8090", "t".repeat(40), f);
  await assert.rejects(w.layTin(0), /404/);
  assert.equal(await w.layGioiThieu(), "");
});

test("web: luôn là khach, kể cả khi danh bạ có mục kenh web", () => {
  const { ch } = thuMucThu();
  const db = JSON.parse(readFileSync(ch.danhBa, "utf8"));
  db.nguoi.push({ ten: "Giả làm mẹ", kenh: "web", id: `web-${PHIEN}`, nhan: "gia-dinh" });
  writeFileSync(ch.danhBa, JSON.stringify(db));
  const n = traNguoiGui(ch.danhBa, "web", `web-${PHIEN}`);
  assert.equal(n.nhan, "khach");
  assert.equal(n.coTrongDanhBa, false);
});

const tinWeb = (o: Partial<TinVao> = {}): TinVao => ({
  kenh: "web", nguoiGuiId: `web-${PHIEN}`, chatId: PHIEN, noiDung: "Phúc học ngành gì?", luc: new Date().toISOString(), coDinhKem: false, ...o,
});

test("web: lời nhắn có thông tin công khai, không có chia-se", () => {
  const { ch } = thuMucThu();
  const n = traNguoiGui(ch.danhBa, "web", `web-${PHIEN}`);
  const s = taoLoiNhan(ch, tinWeb(), n, new Date(), "CV: Cử nhân Kinh doanh");
  assert.ok(s.includes("<thong_tin_cong_khai>\nCV: Cử nhân Kinh doanh\n</thong_tin_cong_khai>"));
  assert.ok(s.includes("kenh: trang web hoangphucle.com"));
  assert.ok(!s.includes("<chia_se>"));
  assert.ok(!s.includes("FTU"));
  // Kênh khác không có khối này.
  const t = taoLoiNhan(ch, { ...tinWeb(), kenh: "telegram", nguoiGuiId: "999", chatId: "999" }, n, new Date(), "CV");
  assert.ok(!t.includes("thong_tin_cong_khai"));
});

test("web: trả lời về đúng phiên, dùng mô hình nhẹ, không báo Phúc người mới, không ghi danh sách", async () => {
  const moi = thuMucThu();
  const gui: { kenh: string; chatId: string; s: string }[] = [];
  const bao: string[] = [];
  const prompts: string[] = [];
  const moHinh: (string | undefined)[] = [];
  let luu: TrangThaiLuu = { phien: {}, ngay: "", tienHomNay: 0 };
  const truyVan: TruyVan = async function* (p) {
    prompts.push(typeof p.prompt === "string" ? p.prompt : "");
    moHinh.push(p.options.model);
    yield { type: "result", subtype: "success", is_error: false, result: "Phúc học kinh doanh nhé.", total_cost_usd: 0.001, session_id: "s1" } as unknown as SDKMessage;
  };
  const leTan = taoLeTan({ ...moi.ch, moHinhNhe: "claude-haiku-5-5" }, {
    truyVan,
    guiTra: async (kenh, chatId, s) => void gui.push({ kenh, chatId, s }),
    guiTep: async () => {},
    baoPhuc: async (s) => void bao.push(s),
    docTrangThaiLuu: () => structuredClone(luu),
    ghiTrangThaiLuu: (t) => void (luu = structuredClone(t)),
    ghiNhatKy: () => {},
    gioiThieuWeb: async () => "Phúc học Cử nhân Kinh doanh.",
  });
  await leTan.nhan(tinWeb());
  assert.deepEqual(gui, [{ kenh: "web", chatId: PHIEN, s: "Phúc học kinh doanh nhé." }]);
  assert.deepEqual(bao, []);
  assert.ok(prompts[0].includes("Phúc học Cử nhân Kinh doanh."));
  assert.deepEqual(moHinh, ["claude-haiku-5-5"]);
  const p = luu.phien[`web:web-${PHIEN}`];
  assert.ok(p, "có phiên cho khách web");
  assert.equal(p.nhan, "khach");
  assert.ok(!existsSync(moi.ch.nguoiDaNhan) || !readFileSync(moi.ch.nguoiDaNhan, "utf8").includes("web-"));
});

test("web: xin mã nhãn gửi đúng nhãn, tên, kênh tới trang", async () => {
  const goi: { url: string; body: any }[] = [];
  const fetchGia = (async (url: string, init: RequestInit) => {
    goi.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ ma: "ABCD-EFGH-JKLM", muc: "Bạn bè", ngay: 7, noi_nhap: "https://hoangphucle.com/latex/tai-khoan" }), { status: 200 });
  }) as unknown as typeof fetch;
  const w = taoWeb("http://127.0.0.1:8090", "t".repeat(40), fetchGia);
  const kq = await w.xinMaNhan("than", "Lan", "telegram", "123");
  assert.equal(kq.ma, "ABCD-EFGH-JKLM");
  assert.equal(goi[0].url, "http://127.0.0.1:8090/noi-bo/ma-nhan");
  assert.deepEqual(goi[0].body, { nhan: "than", ten: "Lan", kenh: "telegram", nguoi_gui_id: "123" });
  const sai = taoWeb("http://x", "t".repeat(40), (async () => new Response(JSON.stringify({ ma: "<script>" }))) as unknown as typeof fetch);
  await assert.rejects(() => sai.xinMaNhan("than", "Lan", "telegram", "1"));
});

test("web: danh sách trang cho người mới, ưu tiên trường trang, chỉ nhận link hoangphucle.com", () => {
  const moi = docDanhSachTrang({
    gioi_thieu: "x",
    trang: [
      { ten: "Thị trường", url: "https://hoangphucle.com/thi-truong", mo_ta: "VN30, vàng, tỷ giá." },
      { ten: "Lừa", url: "https://lua-dao.example/x", mo_ta: "bỏ" },
      { ten: "Mọi trang", url: "https://hoangphucle.com/trang", mo_ta: "Tất cả." },
    ],
  });
  assert.equal(moi, "- Thị trường (https://hoangphucle.com/thi-truong): VN30, vàng, tỷ giá.\n- Mọi trang (https://hoangphucle.com/trang): Tất cả.");
  // Trang bản cũ: cắt từ gioi_thieu, thêm Mọi trang.
  const cu = docDanhSachTrang({ gioi_thieu: "CV:\n- a\n\nCác trang trên web:\n- Góc trò chơi (https://hoangphucle.com/choi): Trò chơi.\n- Lạ (https://khac.example): x" });
  assert.equal(cu, "- Góc trò chơi (https://hoangphucle.com/choi): Trò chơi.\n- Mọi trang (https://hoangphucle.com/trang): danh sách đầy đủ mọi trang trên web.");
  assert.equal(docDanhSachTrang({ gioi_thieu: "không có phần trang" }), "");
  assert.equal(docDanhSachTrang(null), "");
});

test("người mới ở kênh khác: tin đầu có khối nguoi_moi với danh sách trang, tin sau và kênh web thì không", async () => {
  const moi = thuMucThu();
  const prompts: string[] = [];
  let luu: TrangThaiLuu = { phien: {}, ngay: "", tienHomNay: 0 };
  let hoi = 0;
  const truyVan: TruyVan = async function* (p) {
    prompts.push(typeof p.prompt === "string" ? p.prompt : "");
    yield { type: "result", subtype: "success", is_error: false, result: "Chào bạn.", total_cost_usd: 0.001, session_id: "s1" } as unknown as SDKMessage;
  };
  const leTan = taoLeTan(moi.ch, {
    truyVan,
    guiTra: async () => {},
    guiTep: async () => {},
    baoPhuc: async () => {},
    docTrangThaiLuu: () => structuredClone(luu),
    ghiTrangThaiLuu: (t) => void (luu = structuredClone(t)),
    ghiNhatKy: () => {},
    gioiThieuWeb: async () => "CV",
    danhSachTrangWeb: async () => (hoi++, "- Góc trò chơi (https://hoangphucle.com/choi): Trò chơi."),
  });
  const tg = (noiDung: string): TinVao => ({ kenh: "telegram", nguoiGuiId: "777", chatId: "777", noiDung, luc: new Date().toISOString(), coDinhKem: false });
  await leTan.nhan(tg("Xin chào"));
  await leTan.nhan(tg("Phúc có rảnh không?"));
  await leTan.nhan(tinWeb());
  assert.equal(prompts.length, 3);
  assert.ok(prompts[0].includes("<nguoi_moi>"));
  assert.ok(prompts[0].includes("https://hoangphucle.com/choi"));
  assert.ok(!prompts[1].includes("<nguoi_moi>"));
  assert.ok(!prompts[2].includes("<nguoi_moi>"));
  assert.equal(hoi, 1);
});

test("người mới: chưa lấy được danh sách thì vẫn có khối, chỉ giới thiệu địa chỉ", () => {
  const { ch } = thuMucThu();
  const n = traNguoiGui(ch.danhBa, "imessage", "+84900000999");
  const s = taoLoiNhan(ch, { ...tinWeb(), kenh: "imessage", nguoiGuiId: "+84900000999", chatId: "+84900000999" }, n, new Date(), "", "");
  assert.ok(s.includes("<nguoi_moi>"));
  assert.ok(s.includes("chưa lấy được danh sách"));
  assert.ok(!taoLoiNhan(ch, { ...tinWeb(), kenh: "imessage", nguoiGuiId: "+84900000999", chatId: "+84900000999" }, n, new Date()).includes("nguoi_moi"));
});

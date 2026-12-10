import { test } from "node:test";
import assert from "node:assert/strict";
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { taoLeTan, type TrangThaiLuu, type TruyVan } from "../src/le-tan.ts";
import { dangHoiLai, phanLoaiTin } from "../src/dinh-tuyen.ts";
import type { TinVao } from "../src/kieu.ts";
import { thuMucThu } from "./chung.ts";

test("phân loại: câu hỏi, trò chuyện ngắn là nhẹ", () => {
  for (const s of [
    "Ngoài ra bạn còn làm được những việc gì nhỉ",
    "Phúc có rảnh không?",
    "chào bạn",
    "nhắn Phúc là tối nay mình qua nhé",
    "thời tiết Hà Nội mai thế nào",
    "cảm ơn nha",
    "công khai",
    "profile của Phúc ở đâu", // "file" nằm trong chữ khác thì không tính
  ]) assert.equal(phanLoaiTin(s).muc, "nhe", s);
});

test("phân loại: làm trang, file, bài dài, suy luận là nặng", () => {
  for (const s of [
    "làm trang ôn thi chương 3 giúp mình",
    "Tạo cho mình một trang tóm tắt",
    "ôn thi môn kinh tế vĩ mô",
    "Tóm tắt 3 file PDF này",
    "đọc slide lúc nãy rồi tóm tắt lại",
    "so sánh hai phương án này",
    "giải thích chi tiết từng bước",
    "viết giúp mình một bài luận 500 chữ",
    "giải giúp mình bài này: x^2 + 3x = 4",
    "sửa code python này",
    "a".repeat(700),
  ]) assert.equal(phanLoaiTin(s).muc, "nang", s);
});

test("phân loại theo file: PDF hay nhiều file là nặng, một ảnh là nhẹ", () => {
  const anh = { duongDan: "/x/a.jpg", ten: "a.jpg", mime: "image/jpeg", kichThuoc: 900_000 };
  const pdf = { duongDan: "/x/b.pdf", ten: "b.pdf", mime: "application/pdf", kichThuoc: 90_000 };
  assert.equal(phanLoaiTin("đây nè", [anh]).muc, "nhe");
  assert.equal(phanLoaiTin("đây nè", [pdf]).muc, "nang");
  assert.equal(phanLoaiTin("đây nè", [anh, anh]).muc, "nang");
});

test("dangHoiLai: câu trả lời kết thúc bằng câu hỏi", () => {
  assert.equal(dangHoiLai("Bạn muốn trang riêng tư hay công khai?"), true);
  assert.equal(dangHoiLai("Bạn muốn trang riêng tư hay công khai? "), true);
  assert.equal(dangHoiLai("Xong rồi nhé. Link: https://x.y/?a=1 rồi đó."), false);
});

// ---- Lễ tân tự định tuyến ----

type LanGoi = { prompt: string; options: Options };
const ketQua = (o: Partial<{ result: string; cost: number; session: string; usage: any; turns: number }> = {}): SDKMessage =>
  ({
    type: "result", subtype: "success", is_error: false, result: o.result ?? "Dạ.", total_cost_usd: o.cost ?? 0.01,
    session_id: o.session ?? "phien", usage: o.usage, num_turns: o.turns ?? 1,
  }) as any;

async function goiCongCu(opt: Options, ten: string, args: unknown) {
  const t = (opt.mcpServers as any).le_tan.instance._registeredTools[ten];
  if (!t) throw new Error(`không có công cụ ${ten}`);
  return t.handler(args, {});
}
const congCu = (opt: Options) => Object.keys((opt.mcpServers as any).le_tan.instance._registeredTools);

function dung(kichBan: (g: LanGoi, i: number) => Promise<SDKMessage[]> | SDKMessage[]) {
  const goi: LanGoi[] = [];
  const gui: string[] = [];
  const nhatKy: string[] = [];
  let luu: TrangThaiLuu = { phien: {}, ngay: "", tienHomNay: 0 };
  const truyVan: TruyVan = async function* (p) {
    const g = { prompt: p.prompt as string, options: p.options };
    goi.push(g);
    for (const m of await kichBan(g, goi.length - 1)) yield m;
  };
  const moi = thuMucThu();
  Object.assign(moi.ch, { moHinh: "claude-sonnet-5-5", moHinhNhe: "claude-haiku-5-5", moHinhManh: "claude-opus-5-5", moHinhManhPhut: 30 });
  const leTan = taoLeTan(moi.ch, {
    truyVan,
    guiTra: async (_k, _c, s) => void gui.push(s),
    guiTep: async () => {},
    baoPhuc: async () => {},
    docTrangThaiLuu: () => structuredClone(luu),
    ghiTrangThaiLuu: (t) => void (luu = structuredClone(t)),
    ghiNhatKy: (s) => void nhatKy.push(s),
  });
  return { ...moi, leTan, goi, gui, nhatKy, luu: () => luu, datLuu: (t: TrangThaiLuu) => void (luu = t) };
}
const tin = (noiDung: string, o: Partial<TinVao> = {}): TinVao => ({
  kenh: "telegram", nguoiGuiId: "111", chatId: "111", noiDung, luc: new Date().toISOString(), coDinhKem: false, ...o,
});

test("câu hỏi đơn giản của người thân chạy Haiku, phiên riêng '#nhe', không có tao_trang nhưng có nho_mo_hinh_manh", async () => {
  const d = dung(() => [ketQua({ session: "nhe-1", result: "Mình làm được nhiều việc lắm." })]);
  await d.leTan.nhan(tin("Ngoài ra bạn còn làm được những việc gì nhỉ"));
  const o = d.goi[0].options;
  assert.equal(o.model, "claude-haiku-5-5");
  assert.equal(o.effort, undefined);
  assert.deepEqual(congCu(o).sort(), ["nho_mo_hinh_manh", "tao_yeu_cau"]);
  assert.ok(o.allowedTools!.includes("mcp__le_tan__nho_mo_hinh_manh"));
  assert.ok(!o.allowedTools!.includes("mcp__le_tan__tao_trang"));
  assert.equal(d.luu().phien["telegram:111#nhe"].sessionId, "nhe-1");
  assert.equal(d.luu().phien["telegram:111"], undefined);
  assert.deepEqual(d.gui, ["Mình làm được nhiều việc lắm."]);
});

test("việc nặng chạy Sonnet trên phiên chính; lượt nhẹ sau đó không đọc lại phiên nặng (PDF, trang dài)", async () => {
  const d = dung((_g, i) => [ketQua({ session: ["nang-1", "nhe-1", "nang-2"][i], cost: 0.3 })]);
  await d.leTan.nhan(tin("tóm tắt 3 file pdf này giúp mình"));
  await d.leTan.nhan(tin("cảm ơn nha"));
  await d.leTan.nhan(tin("làm trang ôn thi từ mấy file đó nhé"));
  assert.deepEqual(d.goi.map((g) => g.options.model), ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-sonnet-5-5"]);
  assert.equal(d.goi[1].options.resume, undefined); // phiên nhẹ mới, không resume phiên nặng
  assert.equal(d.goi[2].options.resume, "nang-1"); // việc nặng tiếp tục phiên nặng
  assert.equal(d.goi[2].options.forkSession, undefined);
  assert.ok(congCu(d.goi[2].options).includes("tao_trang"));
});

test("lượt nhẹ resume phiên nhẹ bằng bản sao (forkSession)", async () => {
  const d = dung((_g, i) => [ketQua({ session: `nhe-${i}`, cost: 0.01 * (i + 1) })]);
  await d.leTan.nhan(tin("chào bạn"));
  await d.leTan.nhan(tin("Phúc đang ở đâu thế"));
  assert.equal(d.goi[1].options.resume, "nhe-0");
  assert.equal(d.goi[1].options.forkSession, true);
  assert.equal(d.luu().phien["telegram:111#nhe"].sessionId, "nhe-1");
  assert.ok(Math.abs(d.luu().tienHomNay - 0.02) < 1e-9); // chỉ cộng phần tăng thêm
});

test("Haiku tự xin chuyển: chạy lại bằng Sonnet, chỉ gửi câu trả lời của Sonnet, cộng tiền cả hai lượt, bỏ bản sao nhẹ", async () => {
  const d = dung(async (g, i) => {
    if (i === 0) {
      await goiCongCu(g.options, "nho_mo_hinh_manh", { ly_do: "cần đọc lại slide hôm qua" });
      return [ketQua({ session: "nhe-ban-sao", cost: 0.004, result: "" })];
    }
    return [ketQua({ session: "nang-1", cost: 0.2, result: "Đây là phần tóm tắt slide." })];
  });
  await d.leTan.nhan(tin("cái hôm qua bạn gửi mình ấy, nói lại ý 2 xem"));
  assert.deepEqual(d.goi.map((g) => g.options.model), ["claude-haiku-5-5", "claude-sonnet-5-5"]);
  assert.ok(congCu(d.goi[1].options).includes("tao_trang"));
  assert.equal(d.gui.length, 1);
  assert.match(d.gui[0], /^Đây là phần tóm tắt slide\./);
  assert.ok(Math.abs(d.luu().tienHomNay - 0.204) < 1e-9);
  assert.equal(d.luu().phien["telegram:111#nhe"], undefined);
  assert.equal(d.luu().phien["telegram:111"].sessionId, "nang-1");
  assert.ok(d.nhatKy.some((s) => s.includes("xin chuyển: cần đọc lại slide hôm qua")));
});

test("Sonnet vừa hỏi lại thì câu trả lời ngắn ('công khai') vẫn về Sonnet; hỏi xong thì về lại Haiku", async () => {
  const traLoi = ["Bạn muốn trang riêng tư hay công khai?", "Đã đăng, link đây.", "Dạ."];
  const d = dung((_g, i) => [ketQua({ session: i < 2 ? "nang" : "nhe", result: traLoi[i] })]);
  await d.leTan.nhan(tin("làm trang ôn thi giúp mình"));
  await d.leTan.nhan(tin("công khai"));
  await d.leTan.nhan(tin("ok cảm ơn"));
  assert.deepEqual(d.goi.map((g) => g.options.model), ["claude-sonnet-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]);
  assert.equal(d.goi[1].options.resume, "nang");
});

test("phiên nhẹ phình to (nhiều token mỗi lần gọi) thì mở phiên mới", async () => {
  const d = dung(() => [ketQua({ session: "nhe-moi" })]);
  d.datLuu({
    phien: { "telegram:111#nhe": { sessionId: "nhe-to", lanCuoi: new Date().toISOString(), tongDaTinh: 0.5, nhan: "than", ngucCanh: 45_000 } },
    ngay: "", tienHomNay: 0,
  });
  await d.leTan.nhan(tin("chào"));
  assert.equal(d.goi[0].options.resume, undefined);
});

test("ghi lại kích thước ngữ cảnh mỗi lần gọi và token vào nhật ký", async () => {
  const d = dung(() => [ketQua({ usage: { input_tokens: 1000, cache_read_input_tokens: 8000, cache_creation_input_tokens: 1000, output_tokens: 200 }, turns: 2 })]);
  await d.leTan.nhan(tin("chào"));
  assert.equal(d.luu().phien["telegram:111#nhe"].ngucCanh, 5000);
  assert.ok(d.nhatKy.some((s) => /xong: .*claude-haiku-5-5 \[nhẹ: .*vào 10000 \(cache đọc 8000, ghi 1000\) ra 200 tok, 2 vòng/.test(s)));
});

test("nhắn 'opus' vẫn được Opus; tắt tự định tuyến thì luôn Sonnet; người lạ luôn Haiku, không có nho_mo_hinh_manh", async () => {
  const d = dung(() => [ketQua()]);
  await d.leTan.nhan(tin("chào, dùng opus nhé"));
  assert.equal(d.goi[0].options.model, "claude-opus-5-5");
  const t = dung(() => [ketQua()]);
  t.ch.tuDinhTuyen = false;
  await t.leTan.nhan(tin("chào"));
  assert.equal(t.goi[0].options.model, "claude-sonnet-5-5");
  const k = dung(() => [ketQua()]);
  await k.leTan.nhan(tin("làm trang ôn thi giúp mình", { nguoiGuiId: "222", chatId: "222" }));
  assert.equal(k.goi[0].options.model, "claude-haiku-5-5");
  assert.deepEqual(congCu(k.goi[0].options), ["tao_yeu_cau"]);
  assert.equal(k.goi[0].options.forkSession, undefined);
});

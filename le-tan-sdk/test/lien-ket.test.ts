import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { taoLeTan, TRA_LOI_LK_CHUA_NHAN, TRA_LOI_LK_DA_GO, TRA_LOI_LK_SAI, TRA_LOI_LK_THU_NHIEU, TRA_LOI_LK_TRONG_DANH_BA, type TrangThaiLuu, type TruyVan } from "../src/le-tan.ts";
import { docLenhLienKet, docLienKet, MA_HET_HAN_PHUT, SAI_MOI_GIO, taoKhoMa } from "../src/lien-ket.ts";
import { traDanhTinh } from "../src/danh-ba.ts";
import type { TinVao } from "../src/kieu.ts";
import { thuMucThu } from "./chung.ts";

function ketQua(cost = 0.01, session = "phien-1"): SDKMessage {
  return { type: "result", subtype: "success", is_error: false, result: "Chào bạn.", total_cost_usd: cost, session_id: session } as any;
}

function dung() {
  const goi: { prompt: string; options: Options }[] = [];
  const gui: { kenh: string; chatId: string; s: string }[] = [];
  const bao: string[] = [];
  let luu: TrangThaiLuu = { phien: {}, ngay: "", tienHomNay: 0 };
  let gio = Date.now();
  const truyVan: TruyVan = async function* (p) {
    goi.push({ prompt: p.prompt as string, options: p.options });
    yield ketQua(0.01 * goi.length, `phien-${goi.length}`);
  };
  const moi = thuMucThu();
  moi.ch.tienMoiNguoiMoiNgayUsd = { than: 3 };
  const leTan = taoLeTan(moi.ch, {
    truyVan,
    guiTra: async (kenh, chatId, s) => void gui.push({ kenh, chatId, s }),
    guiTep: async () => {},
    baoPhuc: async (s) => void bao.push(s),
    docTrangThaiLuu: () => structuredClone(luu),
    ghiTrangThaiLuu: (t) => void (luu = structuredClone(t)),
    ghiNhatKy: () => {},
    bayGio: () => new Date(gio),
  });
  const tin = (o: Partial<TinVao>): TinVao => ({
    kenh: "telegram", nguoiGuiId: "111", chatId: "111", noiDung: "chào", luc: new Date(gio).toISOString(), coDinhKem: false, ...o,
  });
  const layMa = async (o: Partial<TinVao> = {}) => {
    await leTan.nhan(tin({ noiDung: "Mã liên kết", ...o }));
    const m = /liên kết ([a-z0-9]{6})/.exec(gui.at(-1)!.s);
    assert.ok(m, gui.at(-1)!.s);
    return m[1];
  };
  const discord = (noiDung: string, id = "900000000000000001"): TinVao =>
    tin({ kenh: "discord", nguoiGuiId: id, chatId: id, noiDung, nhanDang: "@an" });
  return { ...moi, leTan, goi, gui, bao, tin, layMa, discord, luu: () => luu, toi: (ms: number) => void (gio += ms) };
}

test("nhận đúng lệnh liên kết, bỏ qua câu thường", () => {
  for (const s of ["mã liên kết", "Mã liên kết!", "lấy mã liên kết", "ma lien ket", "/lienket", "cho mình mã liên kết"])
    assert.deepEqual(docLenhLienKet(s), { loai: "lay-ma" }, s);
  assert.deepEqual(docLenhLienKet("Liên kết K7F3PQ"), { loai: "nhap-ma", ma: "k7f3pq" });
  assert.deepEqual(docLenhLienKet("/link abc234"), { loai: "nhap-ma", ma: "abc234" });
  assert.deepEqual(docLenhLienKet("gỡ liên kết"), { loai: "go" });
  for (const s of ["mã liên kết là gì vậy", "liên kết hoá học là gì", "k7f3pq", "liên kết k7f3pq nhé bạn ơi"])
    assert.equal(docLenhLienKet(s), undefined, s);
});

test("mã dùng một lần, hết hạn, mã mới huỷ mã cũ, chặn dò mã", () => {
  let now = 0;
  const kho = taoKhoMa(() => now);
  const m1 = kho.tao("telegram:111");
  const m2 = kho.tao("telegram:111");
  assert.equal(kho.dung(m1, "discord:1").ok, false); // mã cũ bị huỷ khi lấy mã mới
  assert.deepEqual(kho.dung(m2, "discord:1"), { ok: true, goc: "telegram:111" });
  assert.equal(kho.dung(m2, "discord:2").ok, false); // dùng một lần
  const m3 = kho.tao("telegram:111");
  now += MA_HET_HAN_PHUT * 60_000 + 1;
  assert.equal(kho.dung(m3, "discord:3").ok, false); // hết hạn
  const m4 = kho.tao("telegram:111");
  for (let i = 0; i < SAI_MOI_GIO; i++) kho.dung("aaaaaa", "discord:4");
  assert.deepEqual(kho.dung(m4, "discord:4"), { ok: false, lyDo: "thu-nhieu" }); // khoá dù mã đúng
  assert.equal(kho.dung(m4, "discord:5").ok, true); // tài khoản khác vẫn dùng được
});

test("liên kết qua nền tảng mới: dùng chung tên, nhãn, phiên trò chuyện và phần tiền", async () => {
  const d = dung();
  await d.leTan.nhan(d.tin({ noiDung: "nhớ giúp mình là mai thi Toán nhé" }));
  assert.equal(d.goi.length, 1);
  const ma = await d.layMa();
  assert.equal(d.goi.length, 1, "lấy mã không gọi mô hình");
  assert.equal(d.gui.at(-1)!.kenh, "telegram");

  await d.leTan.nhan(d.discord(`liên kết ${ma}`));
  assert.equal(d.goi.length, 1, "nhập mã không gọi mô hình");
  assert.match(d.gui.at(-1)!.s, /Đã liên kết xong.*Bạn An.*Discord.*Telegram/s);
  assert.equal(d.gui.at(-1)!.kenh, "discord");
  assert.equal(d.bao.length, 1);
  assert.match(d.bao[0], /Bạn An \(than\) vừa tự liên kết Discord 900000000000000001 \(@an\)/);
  assert.match(d.bao[0], /gỡ liên kết Discord 900000000000000001/);
  assert.deepEqual(Object.keys(docLienKet(d.ch.lienKet!).lien_ket), ["discord:900000000000000001"]);
  assert.equal(existsSync(d.ch.nguoiDaNhan) && readFileSync(d.ch.nguoiDaNhan, "utf8").includes("9000000"), false);

  await d.leTan.nhan(d.discord("mai mình thi gì nhỉ?"));
  assert.equal(d.goi.length, 2);
  assert.match(d.goi[1].prompt, /ten: Bạn An\nnhan: than\nkenh: Discord/);
  assert.match(d.goi[1].prompt, /tai_khoan: phu/);
  assert.equal(d.goi[1].options.resume, "phien-1", "Discord tiếp tục phiên của Telegram");
  assert.equal(d.gui.at(-1)!.kenh, "discord", "trả lời về đúng kênh vừa nhắn");
  assert.equal(d.bao.length, 1, "không báo người mới");
  assert.deepEqual(Object.keys(d.luu().tienNguoiHomNay ?? {}), ["telegram:111"]);
  assert.deepEqual(Object.keys(d.luu().phien), ["telegram:111"]);

  // Mã đã dùng: tài khoản khác không dùng lại được.
  await d.leTan.nhan(d.discord(`liên kết ${ma}`, "900000000000000002"));
  assert.equal(d.gui.at(-1)!.s, TRA_LOI_LK_SAI);
});

test("người lạ không lấy được mã; tài khoản đã có trong danh bạ không nhập mã", async () => {
  const d = dung();
  await d.leTan.nhan(d.discord("mã liên kết"));
  assert.equal(d.gui.at(-1)!.s, TRA_LOI_LK_CHUA_NHAN);
  await d.leTan.nhan(d.tin({ nguoiGuiId: "222", chatId: "222", noiDung: "mã liên kết" })); // có tên nhưng nhãn khach
  assert.equal(d.gui.at(-1)!.s, TRA_LOI_LK_CHUA_NHAN);
  const ma = await d.layMa();
  await d.leTan.nhan(d.tin({ nguoiGuiId: "444", chatId: "444", noiDung: `liên kết ${ma}` }));
  assert.equal(d.gui.at(-1)!.s, TRA_LOI_LK_TRONG_DANH_BA);
  // Mã chưa bị phí: tài khoản mới vẫn dùng được.
  await d.leTan.nhan(d.discord(`liên kết ${ma}`));
  assert.match(d.gui.at(-1)!.s, /Đã liên kết xong/);
  assert.equal(d.goi.length, 0);
});

test("kênh web không liên kết được; sai nhiều lần thì bị khoá", async () => {
  const d = dung();
  const ma = await d.layMa();
  await d.leTan.nhan(d.tin({ kenh: "web", nguoiGuiId: "web-" + "a".repeat(32), chatId: "x", noiDung: `liên kết ${ma}` }));
  assert.equal(docLienKet(d.ch.lienKet!).lien_ket["web:web-" + "a".repeat(32)], undefined);
  for (let i = 0; i < SAI_MOI_GIO; i++) await d.leTan.nhan(d.discord("liên kết aaaaaa"));
  await d.leTan.nhan(d.discord(`liên kết ${ma}`));
  assert.equal(d.gui.at(-1)!.s, TRA_LOI_LK_THU_NHIEU);
  assert.deepEqual(docLienKet(d.ch.lienKet!).lien_ket, {});
});

test("gỡ liên kết thì về khách; tài khoản chính bị xoá khỏi danh bạ thì liên kết hết tác dụng", async () => {
  const d = dung();
  const ma = await d.layMa();
  await d.leTan.nhan(d.discord(`liên kết ${ma}`));
  assert.equal(traDanhTinh(d.danhBa, d.ch.lienKet, "discord", "900000000000000001").nhan, "than");
  await d.leTan.nhan(d.discord("gỡ liên kết"));
  assert.equal(d.gui.at(-1)!.s, TRA_LOI_LK_DA_GO);
  assert.equal(traDanhTinh(d.danhBa, d.ch.lienKet, "discord", "900000000000000001").nhan, "khach");

  const ma2 = await d.layMa();
  await d.leTan.nhan(d.discord(`liên kết ${ma2}`));
  const db = JSON.parse(readFileSync(d.danhBa, "utf8"));
  db.nguoi = db.nguoi.filter((n: any) => n.id !== "111");
  writeFileSync(d.danhBa, JSON.stringify(db));
  const r = traDanhTinh(d.danhBa, d.ch.lienKet, "discord", "900000000000000001");
  assert.equal(r.nhan, "khach");
  assert.equal(r.khoa, "discord:900000000000000001");
});

test("lấy mã từ tài khoản phụ thì mã trỏ về tài khoản chính; đổi nhãn một lần áp dụng mọi tài khoản", async () => {
  const d = dung();
  await d.leTan.nhan(d.discord(`liên kết ${await d.layMa()}`));
  const ma = await d.layMa({ kenh: "discord", nguoiGuiId: "900000000000000001", chatId: "900000000000000001" });
  await d.leTan.nhan(d.tin({ kenh: "imessage", nguoiGuiId: "+84911111111", chatId: "iMessage;-;+84911111111", noiDung: `liên kết ${ma}` }));
  assert.equal(docLienKet(d.ch.lienKet!).lien_ket["imessage:+84911111111"].goc, "telegram:111");
  const db = JSON.parse(readFileSync(d.danhBa, "utf8"));
  db.nguoi.find((n: any) => n.id === "111").nhan = "gia-dinh";
  writeFileSync(d.danhBa, JSON.stringify(db));
  for (const [k, id] of [["discord", "900000000000000001"], ["imessage", "+84911111111"], ["telegram", "111"]] as const)
    assert.equal(traDanhTinh(d.danhBa, d.ch.lienKet, k, id).nhan, "gia-dinh");
});

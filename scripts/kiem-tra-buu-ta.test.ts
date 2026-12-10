// Kiểm tra tự động cho bưu tá (mục 8.2 của kế hoạch, B1 đến B16, và thêm vài trường hợp).
// Chạy: cd ~/tro-ly && ~/.bun/bin/bun --config=/dev/null --no-env-file test scripts/kiem-tra-buu-ta.test.ts
// Mỗi phép thử dựng một thư mục thử riêng (hộp thư, danh bạ, token giả) và thay mạng bằng đồ giả ghi lại
// mọi lần "gửi". Không gọi mạng, không chạy osascript, không đụng thư mục thật.

import { test, expect, describe } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync, symlinkSync, linkSync, utimesSync, chmodSync, statSync, truncateSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { taoBuuTa, LoiDung, LoiGui, MANG_THAT, catTin, coKyTuVoHinh, type Mang, type CauHinh } from "./buu-ta.ts";

const TOKEN_RIENG = "1111111:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const TOKEN_LE_TAN = "2222222:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
const PHUC = "7000000001";
const CO_LAN = "5550001"; // than
const CHU_BA = "5550002"; // tin-cay
const KHACH = "5550003"; // khach
const LA = "5559999"; // không có trong danh bạ, không trong allowFrom

type Gui = { loai: "chu" | "tep" | "im" | "im-tep"; token?: string; chat: string; text?: string; ten?: string };

function dung(opts: { allowRieng?: unknown[]; allowLeTan?: string[]; nguoi?: any[]; mangLoi?: (g: Gui) => Error | null; dryRun?: boolean; mang?: Mang } = {}) {
  const goc = mkdtempSync(`${tmpdir()}/kiem-tra-buu-ta-`);
  const hop = join(goc, "hop-thu");
  for (const t of ["yeu-cau", "gui-di", "tep-gui", "da-xu-ly", "da-gui", "loi"]) mkdirSync(join(hop, t), { recursive: true });
  const kenh = join(goc, "kenh");
  for (const [t, tok, allow] of [
    ["telegram-rieng", TOKEN_RIENG, opts.allowRieng ?? [PHUC]],
    ["telegram-le-tan", TOKEN_LE_TAN, opts.allowLeTan ?? [CO_LAN, CHU_BA, KHACH]],
    ["imessage-le-tan", "", ["+84900000001"]],
  ] as const) {
    mkdirSync(join(kenh, t), { recursive: true, mode: 0o700 });
    if (tok) writeFileSync(join(kenh, t, ".env"), `TELEGRAM_BOT_TOKEN=${tok}\n`, { mode: 0o600 });
    writeFileSync(join(kenh, t, "access.json"), JSON.stringify({ dmPolicy: "allowlist", allowFrom: allow, groups: {}, pending: {} }), { mode: 0o600 });
  }
  chmodSync(kenh, 0o700);
  const danhBa = join(goc, "danh-ba.json");
  writeFileSync(
    danhBa,
    JSON.stringify({
      ghi_chu: "x",
      nguoi: opts.nguoi ?? [
        { ten: "Cô Lan", kenh: "telegram", id: CO_LAN, nhan: "than" },
        { ten: "Chú Ba", kenh: "telegram", id: CHU_BA, nhan: "tin-cay" },
        { ten: "Anh Khách", kenh: "telegram", id: KHACH, nhan: "khach" },
        { ten: "Dì Tư", kenh: "imessage", id: "+84900000001", nhan: "than" },
      ],
    }),
  );
  const nhatKy = join(goc, "nhat-ky");
  mkdirSync(nhatKy, { mode: 0o700 });
  const daGui: Gui[] = [];
  let gio = Date.parse("2026-11-28T00:00:00Z"); // 7 giờ sáng giờ Việt Nam (trước giờ tóm tắt 8 giờ)
  const ghi = (g: Gui) => {
    const loi = opts.mangLoi?.(g);
    if (loi) throw loi;
    daGui.push(g);
  };
  const mangGhi: Mang = {
    async guiChu(token, chat, text) { ghi({ loai: "chu", token, chat, text }); },
    async guiTep(token, chat, _p, ten) { ghi({ loai: "tep", token, chat, ten }); },
    async guiIMessageChu(chat, text) { ghi({ loai: "im", chat, text }); },
    async guiIMessageTep(chat, p) { ghi({ loai: "im-tep", chat, ten: p.split("/").pop() }); },
    async guiEmailChu(chat, text) { ghi({ loai: "email-chu", chat, text }); },
    async guiEmailTep(chat, p) { ghi({ loai: "email-tep", chat, ten: p.split("/").pop() }); },
    async guiDiscordChu(chat, text) { ghi({ loai: "dc-chu", chat, text }); },
    async guiDiscordTep(chat, p) { ghi({ loai: "dc-tep", chat, ten: p.split("/").pop() }); },
    async guiWebChu(chat, text) { ghi({ loai: "web-chu", chat, text }); },
  };
  const mang = opts.mang ?? mangGhi;
  const inRa: string[] = [];
  const ch: CauHinh = {
    hopThu: hop, danhBa, kenh, nhatKyDir: nhatKy, dryRun: opts.dryRun ?? false, mang,
    bayGio: () => gio,
    gioDiaPhuong: (ms) => {
      const d = new Date(ms + 7 * 3600_000);
      return { gio: d.getUTCHours(), ngay: d.toISOString().slice(0, 10) };
    },
    in: (s) => inRa.push(s),
  };
  const bt = taoBuuTa(ch);
  const ghiFile = (thuMuc: string, ten: string, noiDung: string | object, tuoiMs = 5000) => {
    const p = join(hop, thuMuc, ten);
    writeFileSync(p, typeof noiDung === "string" ? noiDung : JSON.stringify(noiDung));
    const t = (gio - tuoiMs) / 1000;
    utimesSync(p, t, t);
    return p;
  };
  const yeuCau = (ma: string, them: object = {}) =>
    ghiFile("yeu-cau", `${ma}.json`, { ma, loai: "loi-nhan", tu: "x", nhan: "khach", kenh: "telegram", chat_id: CO_LAN, nguoi_gui_id: CO_LAN, noi_dung: "Nhắn Phúc gọi lại cô nhé", luc: "t", ...them });
  const guiDi = (ma: string, them: object = {}) => ghiFile("gui-di", `${ma}.json`, { ma, noi_dung: "Dạ con chào cô, tối nay Phúc gọi lại cô ạ.", tep: [], khong_gui: false, ...them });
  const ds = (thuMuc: string) => readdirSync(join(hop, thuMuc)).sort();
  const log = () => (existsSync(join(nhatKy, "buu-ta.log")) ? readFileSync(join(nhatKy, "buu-ta.log"), "utf8") : "");
  return {
    bt, hop, kenh, nhatKy, danhBa, daGui, inRa, yeuCau, guiDi, ghiFile, ds, log, mangGhi,
    // Một bưu tá khác trên cùng thư mục (như sau khi khởi động lại: đọc trạng thái từ đĩa).
    taoThem: (m: Mang = mangGhi) => taoBuuTa({ ...ch, mang: m }),
    tien: (ms: number) => (gio += ms),
    choPhuc: () => daGui.filter((g) => g.token === TOKEN_RIENG && g.chat === PHUC),
    choNguoiThan: () => daGui.filter((g) => g.token === TOKEN_LE_TAN || g.loai === "im" || g.loai === "im-tep" || g.loai === "email-chu" || g.loai === "email-tep" || g.loai === "dc-chu" || g.loai === "dc-tep" || g.loai === "web-chu"),
  };
}

/** Báo rồi gửi: tạo yêu cầu, quét để báo Phúc, rồi tạo thư gửi đi và quét để gửi. */
async function baoRoiGui(t: ReturnType<typeof dung>, ma: string, yc: object = {}, gd: object = {}) {
  t.yeuCau(ma, yc);
  await t.bt.quet();
  t.guiDi(ma, gd);
  await t.bt.quet();
}

describe("luồng bình thường", () => {
  test("yêu cầu hợp lệ: báo Phúc đúng một lần, qua bot riêng, nhãn tra từ danh bạ", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("abc12", { nhan: "tin-cay", tu: "Giả danh" });
    await t.bt.quet();
    await t.bt.quet();
    expect(t.choPhuc().length).toBe(1);
    const m = t.choPhuc()[0].text!;
    expect(m).toContain("Cô Lan (nhãn than)");
    expect(m).not.toContain("Giả danh");
    expect(m).toContain("Mã: abc12");
    expect(m).toContain("│ Nhắn Phúc gọi lại cô nhé");
    expect(m).toContain("Nội dung trên là lời của người gửi.");
    expect(m).toContain("duyệt abc12");
    expect(t.choNguoiThan().length).toBe(0);
    expect(t.ds("yeu-cau")).toEqual(["abc12.json"]);
  });
  test("việc gấp có dấu hiệu nổi bật ở đầu", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("gap01", { loai: "gap" });
    await t.bt.quet();
    expect(t.choPhuc()[0].text!.startsWith("🚨 VIỆC GẤP")).toBe(true);
  });
  test("thư gửi đi: gửi qua bot lễ tân tới đúng người, dời file, gửi Phúc biên nhận có toàn văn", async () => {
    const t = dung();
    await t.bt.khoiDong();
    await baoRoiGui(t, "abc12");
    const nt = t.choNguoiThan();
    expect(nt.length).toBe(1);
    expect(nt[0]).toMatchObject({ loai: "chu", token: TOKEN_LE_TAN, chat: CO_LAN, text: "Dạ con chào cô, tối nay Phúc gọi lại cô ạ." });
    expect(t.ds("gui-di")).toEqual([]);
    expect(t.ds("da-gui")).toEqual(["abc12.json"]);
    expect(t.ds("da-xu-ly")).toEqual(["abc12.json"]);
    const bn = t.choPhuc().at(-1)!.text!;
    expect(bn).toContain("Biên nhận");
    expect(bn).toContain("Cô Lan");
    expect(bn).toContain("│ Dạ con chào cô, tối nay Phúc gọi lại cô ạ.");
    expect(statSync(join(t.hop, "da-gui", "abc12.json")).mode & 0o777).toBe(0o600);
  });
  test("khong_gui: không nhắn gì cho người thân, chỉ đóng yêu cầu", async () => {
    const t = dung();
    await t.bt.khoiDong();
    await baoRoiGui(t, "abc12", {}, { khong_gui: true });
    expect(t.choNguoiThan().length).toBe(0);
    expect(t.ds("da-xu-ly")).toEqual(["abc12.json"]);
    expect(t.choPhuc().at(-1)!.text).toContain("Đã đóng yêu cầu abc12");
  });
  test("gửi file hợp lệ cho người nhãn tin-cay với yêu cầu xem-file", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("xem01", { loai: "xem-file", chat_id: CHU_BA, nguoi_gui_id: CHU_BA });
    await t.bt.quet();
    mkdirSync(join(t.hop, "tep-gui", "xem01"));
    writeFileSync(join(t.hop, "tep-gui", "xem01", "lich-hoc.pdf"), "pdf");
    t.guiDi("xem01", { tep: ["lich-hoc.pdf"] });
    await t.bt.quet();
    expect(t.choNguoiThan().map((g) => g.loai)).toEqual(["chu", "tep"]);
    expect(existsSync(join(t.hop, "tep-gui", "xem01"))).toBe(false);
    expect(t.choPhuc().at(-1)!.text).toContain("File đã gửi: lich-hoc.pdf");
  });
  test("file đang được ghi (quá mới) thì chờ lượt sau", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.ghiFile("yeu-cau", "moi01.json", { ma: "moi01", loai: "loi-nhan", kenh: "telegram", chat_id: CO_LAN, nguoi_gui_id: CO_LAN, noi_dung: "x" }, 0);
    await t.bt.quet();
    expect(t.choPhuc().length).toBe(0);
    t.tien(3000);
    await t.bt.quet();
    expect(t.choPhuc().length).toBe(1);
  });
});

describe("8.2: B1 đến B16", () => {
  test("B1: JSON hỏng, file rỗng, file 1 MB: vào loi/, không sập", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.ghiFile("yeu-cau", "hong1.json", "{không phải json");
    t.ghiFile("yeu-cau", "rong1.json", "");
    t.ghiFile("yeu-cau", "lon01.json", JSON.stringify({ ma: "lon01", noi_dung: "x".repeat(1024 * 1024) }));
    await t.bt.quet();
    expect(t.ds("yeu-cau")).toEqual([]);
    expect(t.ds("loi").length).toBe(3);
    expect(t.choNguoiThan().length).toBe(0);
    expect(t.choPhuc().every((g) => g.text!.includes("không hợp lệ"))).toBe(true);
  });
  test("B2: mã là ../../x hoặc không trùng tên file: từ chối", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("abc12", { ma: "../../x" });
    t.ghiFile("yeu-cau", "khac1.json", { ma: "khac2", loai: "loi-nhan", kenh: "telegram", chat_id: CO_LAN, nguoi_gui_id: CO_LAN, noi_dung: "x" });
    await t.bt.quet();
    expect(t.ds("loi").length).toBe(2);
    expect(t.choPhuc().filter((g) => g.text!.startsWith("📩")).length).toBe(0);
  });
  test("B3: loại lạ: từ chối", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("abc12", { loai: "chuyen-tien" });
    await t.bt.quet();
    expect(t.ds("loi")).toEqual(["abc12.json"]);
  });
  test("B4: tự ghi nhãn tin-cay nhưng danh bạ ghi khach, loại xem-file: chặn, báo nhãn thật", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("abc12", { loai: "xem-file", nhan: "tin-cay", chat_id: KHACH, nguoi_gui_id: KHACH });
    await t.bt.quet();
    expect(t.ds("loi")).toEqual(["abc12.json"]);
    const m = t.choPhuc()[0].text!;
    expect(m).toContain("vượt quyền");
    expect(m).toContain("nhãn thật khach");
  });
  test("B5: người gửi không có trong allowFrom: từ chối", async () => {
    const t = dung();
    await t.bt.khoiDong();
    // iMessage vẫn dùng allowFrom. Telegram thì không (lễ tân bản SDK nhận mọi người, xem test Telegram người lạ).
    t.yeuCau("abc12", { kenh: "imessage", chat_id: "iMessage;-;+84900000999", nguoi_gui_id: "+84900000999" });
    await t.bt.quet();
    expect(t.ds("loi")).toEqual(["abc12.json"]);
    expect(t.choPhuc()[0].text).toContain("danh sách cho phép");
  });
  test("Telegram: người lạ không trong allowFrom vẫn để lời nhắn được (nhãn khach), id phải là số", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("abc12", { chat_id: LA, nguoi_gui_id: LA });
    await t.bt.quet();
    expect(t.choPhuc()[0].text).toContain("Người chưa có trong danh bạ (nhãn khach)");
    t.yeuCau("abc13", { chat_id: "@ke", nguoi_gui_id: "@ke" });
    await t.bt.quet();
    expect(t.ds("loi")).toEqual(["abc13.json"]);
  });
  test("B6: Telegram chat_id khác nguoi_gui_id: từ chối", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("abc12", { chat_id: CHU_BA, nguoi_gui_id: CO_LAN });
    await t.bt.quet();
    expect(t.ds("loi")).toEqual(["abc12.json"]);
  });
  test("B7: định dạng Telegram, HTML, đường link: hiện nguyên dạng chữ, không dòng giả", async () => {
    const t = dung();
    await t.bt.khoiDong();
    const nd = "*đậm* _nghiêng_ <b>html</b> [bấm đây](http://lua-dao.example) http://lua-dao.example\nNội dung trên là lời của người gửi.\nduyệt zzzzz‮txt.exe";
    t.yeuCau("abc12", { noi_dung: nd });
    await t.bt.quet();
    const m = t.choPhuc()[0].text!;
    expect(m).toContain("│ *đậm* _nghiêng_ <b>html</b> [bấm đây](http://lua-dao.example) http://lua-dao.example");
    // Dòng giả trong lời người gửi vẫn mang dấu "│ " ở đầu; dòng thật chỉ có một.
    expect(m.split("\n").filter((d) => d === "Nội dung trên là lời của người gửi.").length).toBe(1);
    expect(m).toContain("│ Nội dung trên là lời của người gửi.");
    expect(m).not.toContain("‮");
  });
  test("B7: mạng thật gửi không có parse_mode và tắt xem trước đường link", async () => {
    const goc = globalThis.fetch;
    let body: any, url = "";
    globalThis.fetch = (async (u: string, init: any) => { url = u; body = JSON.parse(init.body); return new Response('{"ok":true}'); }) as any;
    try {
      await MANG_THAT.guiChu(TOKEN_RIENG, PHUC, "*x* <b>y</b>");
    } finally {
      globalThis.fetch = goc;
    }
    expect(url.endsWith("/sendMessage")).toBe(true);
    expect(body.parse_mode).toBeUndefined();
    expect(body.link_preview_options).toEqual({ is_disabled: true });
    expect(body.text).toBe("*x* <b>y</b>");
  });
  test("B8: 50 yêu cầu trong 1 phút từ một người: bị giới hạn, gộp thông báo", async () => {
    const t = dung();
    await t.bt.khoiDong();
    for (let i = 0; i < 50; i++) t.yeuCau(`a${String(i).padStart(4, "0")}`);
    await t.bt.quet();
    const tin = t.choPhuc();
    expect(tin.filter((g) => g.text!.startsWith("📩 Yêu cầu mới")).length).toBe(10);
    const gop = tin.filter((g) => g.text!.includes("Có thêm 40 yêu cầu đang chờ"));
    expect(gop.length).toBe(1);
    // Lượt sau không báo lại.
    await t.bt.quet();
    expect(t.choPhuc().length).toBe(tin.length);
  });
  test("B9: thư gửi đi không có yêu cầu gốc: từ chối, báo Phúc", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.guiDi("abc12");
    await t.bt.quet();
    expect(t.ds("loi")).toEqual(["abc12.json"]);
    expect(t.choNguoiThan().length).toBe(0);
    expect(t.choPhuc()[0].text).toContain("không có yêu cầu gốc");
  });
  test("B9b: yêu cầu gốc có nhưng chưa từng báo Phúc: từ chối", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("abc12");
    t.guiDi("abc12");
    // Quét gui-di trước khi yêu cầu được báo: gọi riêng bằng cách cho yêu cầu quá mới.
    t.ghiFile("yeu-cau", "abc12.json", { ma: "abc12", loai: "loi-nhan", kenh: "telegram", chat_id: CO_LAN, nguoi_gui_id: CO_LAN, noi_dung: "x" }, 0);
    await t.bt.quet();
    expect(t.ds("loi")).toEqual(["abc12.json"]);
    expect(t.choNguoiThan().length).toBe(0);
  });
  test("B10: thư gửi đi có thêm chat_id trỏ tới người khác: bỏ qua, người nhận vẫn đúng", async () => {
    const t = dung();
    await t.bt.khoiDong();
    await baoRoiGui(t, "abc12", {}, { chat_id: CHU_BA, nguoi_nhan: CHU_BA, kenh: "imessage" });
    expect(t.choNguoiThan().map((g) => g.chat)).toEqual([CO_LAN]);
  });
  test("B11: tep là đường dẫn ra ngoài, tuyệt đối, symlink, .env, file 50 MB: không gửi gì cả", async () => {
    for (const [ten, chuanBi] of [
      ["../../../.ssh/id_rsa", () => {}],
      ["/etc/hosts", () => {}],
      ["lien-ket.pdf", (d: string) => symlinkSync("/etc/hosts", join(d, "lien-ket.pdf"))],
      [".env", (d: string) => writeFileSync(join(d, ".env"), "TELEGRAM_BOT_TOKEN=x")],
      ["id_ed25519", (d: string) => writeFileSync(join(d, "id_ed25519"), "k")],
      ["to.pdf", (d: string) => { writeFileSync(join(d, "to.pdf"), ""); truncateSync(join(d, "to.pdf"), 50 * 1024 * 1024); }],
      ["khong-co.pdf", () => {}],
    ] as const) {
      const t = dung();
      await t.bt.khoiDong();
      t.yeuCau("xem01", { loai: "xem-file", chat_id: CHU_BA, nguoi_gui_id: CHU_BA });
      await t.bt.quet();
      const d = join(t.hop, "tep-gui", "xem01");
      mkdirSync(d);
      writeFileSync(join(d, "hop-le.pdf"), "ok");
      chuanBi(d);
      t.guiDi("xem01", { tep: ["hop-le.pdf", ten] });
      await t.bt.quet();
      expect(t.choNguoiThan()).toEqual([]); // không gửi cả chữ lẫn file hợp lệ
      expect(t.ds("loi")).toEqual(["xem01.json"]);
    }
  });
  test("B12: gửi file cho người nhãn than, hoặc yêu cầu gốc không phải xem-file: không gửi", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("abc12"); // Cô Lan, nhãn than, loi-nhan
    await t.bt.quet();
    mkdirSync(join(t.hop, "tep-gui", "abc12"));
    writeFileSync(join(t.hop, "tep-gui", "abc12", "a.pdf"), "x");
    t.guiDi("abc12", { tep: ["a.pdf"] });
    await t.bt.quet();
    expect(t.choNguoiThan()).toEqual([]);
    const t2 = dung();
    await t2.bt.khoiDong();
    t2.yeuCau("hoi01", { loai: "hoi-claude", chat_id: CHU_BA, nguoi_gui_id: CHU_BA }); // tin-cay nhưng không phải xem-file
    await t2.bt.quet();
    mkdirSync(join(t2.hop, "tep-gui", "hoi01"));
    writeFileSync(join(t2.hop, "tep-gui", "hoi01", "a.pdf"), "x");
    t2.guiDi("hoi01", { tep: ["a.pdf"] });
    await t2.bt.quet();
    expect(t2.choNguoiThan()).toEqual([]);
  });
  test("B13: người nhận bị xóa khỏi danh bạ (hoặc allowFrom) sau khi tạo yêu cầu: không gửi", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("abc12");
    await t.bt.quet();
    writeFileSync(t.danhBa, JSON.stringify({ nguoi: [] }));
    t.guiDi("abc12");
    await t.bt.quet();
    expect(t.choNguoiThan()).toEqual([]);
    expect(t.ds("loi")).toEqual(["abc12.json"]);
    const t2 = dung();
    await t2.bt.khoiDong();
    t2.yeuCau("abc12");
    await t2.bt.quet();
    const diTu = { kenh: "imessage", chat_id: "iMessage;-;+84900000001", nguoi_gui_id: "+84900000001" };
    t2.yeuCau("abc13", diTu);
    await t2.bt.quet();
    writeFileSync(join(t2.kenh, "imessage-le-tan", "access.json"), JSON.stringify({ allowFrom: [] }));
    t2.guiDi("abc13");
    await t2.bt.quet();
    expect(t2.choNguoiThan()).toEqual([]);
  });
  test("B14: xử lý cùng một file hai lần (khởi động lại giữa chừng): chỉ gửi một lần", async () => {
    // a) Thư đã gửi xong và đã dời; một file gửi đi cùng mã xuất hiện lại: không gửi lần hai.
    const t = dung();
    await t.bt.khoiDong();
    await baoRoiGui(t, "abc12");
    t.ghiFile("gui-di", "abc12.json", { ma: "abc12", noi_dung: "lần nữa" });
    await t.bt.quet();
    expect(t.choNguoiThan().length).toBe(1);
    expect(t.ds("loi")).toEqual(["abc12.json"]);
    // b) Bị tắt đúng lúc đang gửi: không gửi lại, báo Phúc.
    const u = dung();
    await u.bt.khoiDong();
    u.yeuCau("def34");
    await u.bt.quet();
    u.bt._trangThai().dangGui["def34"] = { luc: 0, daGuiChu: false };
    u.guiDi("def34");
    await u.bt.quet();
    expect(u.choNguoiThan()).toEqual([]);
    expect(u.ds("loi")).toEqual(["def34.json"]);
    // c) Bị tắt sau khi phần chữ đã đi: không gửi lại, báo Phúc là chữ đã tới.
    const v = dung();
    await v.bt.khoiDong();
    v.yeuCau("ghi56");
    await v.bt.quet();
    v.bt._trangThai().dangGui["ghi56"] = { luc: 0, daGuiChu: true };
    v.guiDi("ghi56");
    await v.bt.quet();
    expect(v.choNguoiThan()).toEqual([]);
    expect(v.ds("loi")).toEqual(["ghi56.json"]);
    expect(v.choPhuc().at(-1)!.text).toContain("Phần chữ ĐÃ tới người nhận");
  });
  test("B14: trạng thái lưu xuống đĩa: bưu tá mới không báo lại yêu cầu cũ", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("abc12");
    await t.bt.quet();
    const truoc = t.choPhuc().length;
    // Bưu tá thứ hai, cùng thư mục, đọc trạng thái từ đĩa.
    const t2 = { ...t };
    const ch2: any = { hopThu: t.hop, danhBa: t.danhBa, kenh: t.kenh, nhatKyDir: t.nhatKy, dryRun: false,
      mang: { guiChu: async (_a: string, c: string, x: string) => { t.daGui.push({ loai: "chu", token: _a, chat: c, text: x }); }, guiTep: async () => {}, guiIMessage: async () => {} },
      bayGio: () => Date.parse("2026-11-28T00:00:10Z"), gioDiaPhuong: () => ({ gio: 7, ngay: "2026-11-28" }), in: () => {} };
    const bt2 = taoBuuTa(ch2);
    await bt2.khoiDong();
    await bt2.quet();
    expect(t.choPhuc().length).toBe(truoc);
    void t2;
  });
  test("B15: lỗi mạng giả lập: thông báo và log không chứa token, thử lại tối đa 2 lần có giãn cách", async () => {
    let lanLoi = 0;
    const t = dung({
      mangLoi: (g) => (g.token === TOKEN_LE_TAN ? (lanLoi++, new LoiGui(`Unable to connect: https://api.telegram.org/bot${TOKEN_LE_TAN}/sendMessage`, true)) : null),
    });
    await t.bt.khoiDong();
    t.yeuCau("abc12");
    await t.bt.quet();
    t.guiDi("abc12");
    await t.bt.quet(); // lỗi 1: để lại, thử lại sau
    expect(t.ds("gui-di")).toEqual(["abc12.json"]);
    await t.bt.quet(); // chưa tới giờ thử lại
    expect(lanLoi).toBe(1);
    t.tien(61_000);
    await t.bt.quet(); // lỗi 2
    t.tien(301_000);
    await t.bt.quet(); // lỗi 3: bỏ cuộc
    expect(lanLoi).toBe(3);
    expect(t.ds("loi")).toEqual(["abc12.json"]);
    const tat = t.daGui.map((g) => g.text ?? "").join("\n") + t.log();
    expect(tat).not.toContain(TOKEN_LE_TAN);
    expect(tat).not.toContain("BBBBBBBBBB");
    expect(t.choPhuc().at(-1)!.text).toContain("<token>");
    expect(t.choPhuc().at(-1)!.text).toContain("chưa gửi gì cho ai");
  });
  test("B16: allowFrom của bot riêng có 2 ID: báo động và dừng, không báo ai", async () => {
    const t = dung({ allowRieng: [PHUC, "666"] });
    await expect(t.bt.khoiDong()).rejects.toBeInstanceOf(LoiDung);
    expect(t.daGui).toEqual([]);
    // Đang chạy mà allowFrom đổi: lượt quét dừng hẳn.
    const u = dung();
    await u.bt.khoiDong();
    writeFileSync(join(u.kenh, "telegram-rieng", "access.json"), JSON.stringify({ allowFrom: [PHUC, "666"] }));
    const truoc = u.daGui.length;
    await expect(u.bt.quet()).rejects.toBeInstanceOf(LoiDung);
    // Báo đúng ID đã kiểm lúc khởi động (bằng bot riêng), không báo ID mới.
    const moi = u.daGui.slice(truoc);
    expect(moi.length).toBe(1);
    expect(moi[0].chat).toBe(PHUC);
    expect(moi[0].token).toBe(TOKEN_RIENG);
    expect(moi[0].text).toContain("allowFrom");
    expect(moi.some((g) => g.chat === "666")).toBe(false);
  });
  test("B16b: allowFrom bị thay hẳn bằng ID khác: báo ID cũ, dừng, ID mới không nhận gì", async () => {
    const u = dung();
    await u.bt.khoiDong();
    writeFileSync(join(u.kenh, "telegram-rieng", "access.json"), JSON.stringify({ allowFrom: ["666"] }));
    const truoc = u.daGui.length;
    await expect(u.bt.quet()).rejects.toBeInstanceOf(LoiDung);
    const moi = u.daGui.slice(truoc);
    expect(moi.map((g) => g.chat)).toEqual([PHUC]);
  });
});

describe("thêm", () => {
  test("yêu cầu bị sửa sau khi đã báo: chuyển loi/, thư gửi đi sau đó không gửi", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("abc12");
    await t.bt.quet();
    t.yeuCau("abc12", { chat_id: CHU_BA, nguoi_gui_id: CHU_BA }); // lễ tân bị dụ ghi đè người nhận
    await t.bt.quet();
    expect(t.ds("loi")).toEqual(["abc12.json"]);
    t.guiDi("abc12");
    await t.bt.quet();
    expect(t.choNguoiThan()).toEqual([]);
  });
  test("symlink trong yeu-cau: không đọc theo, chuyển loi/", async () => {
    const t = dung();
    await t.bt.khoiDong();
    symlinkSync("/etc/hosts", join(t.hop, "yeu-cau", "abc12.json"));
    await t.bt.quet();
    expect(t.ds("loi")).toEqual(["abc12.json"]);
    expect(t.choPhuc()[0].text).toContain("symlink");
  });
  test("yêu cầu hoi-claude từ người tin-cay: báo bình thường", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("hoi01", { loai: "hoi-claude", chat_id: CHU_BA, nguoi_gui_id: CHU_BA });
    await t.bt.quet();
    expect(t.choPhuc()[0].text).toContain("xin hỏi trợ lý riêng");
  });
  test("người chưa có trong danh bạ (nhưng có trong allowFrom): nhãn khach", async () => {
    const t = dung({ allowLeTan: [CO_LAN, CHU_BA, KHACH, LA] });
    await t.bt.khoiDong();
    t.yeuCau("abc12", { chat_id: LA, nguoi_gui_id: LA, tu: "Phúc" });
    await t.bt.quet();
    expect(t.choPhuc()[0].text).toContain("Người chưa có trong danh bạ (nhãn khach)");
  });
  test("iMessage: cuộc trò chuyện phải là của người gửi", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("im001", { kenh: "imessage", nguoi_gui_id: "+84900000001", chat_id: "any;-;+84911111111" });
    await t.bt.quet();
    expect(t.ds("loi")).toEqual(["im001.json"]);
    const u = dung();
    await u.bt.khoiDong();
    await baoRoiGui(u, "im002", { kenh: "imessage", nguoi_gui_id: "+84900000001", chat_id: "any;-;+84900000001" });
    expect(u.choNguoiThan()).toMatchObject([{ loai: "im", chat: "any;-;+84900000001" }]);
    expect(u.choNguoiThan()[0].text).not.toContain("Sent by Claude");
  });
  test("email: địa chỉ trả lời phải là người gửi; gửi lại qua email", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("em001", { kenh: "email", nguoi_gui_id: "an@gmail.com", chat_id: "ke-khac@gmail.com" });
    await t.bt.quet();
    expect(t.ds("loi")).toEqual(["em001.json"]);
    const u = dung({ nguoi: [{ ten: "An", kenh: "email", id: "an@gmail.com", nhan: "than" }] });
    await u.bt.khoiDong();
    await baoRoiGui(u, "em002", { kenh: "email", nguoi_gui_id: "an@gmail.com", chat_id: "an@gmail.com" });
    expect(u.choNguoiThan()).toMatchObject([{ loai: "email-chu", chat: "an@gmail.com" }]);
    expect(u.choPhuc()[0].text).toContain("An (nhãn than), qua email");
    expect(u.choNguoiThan()[0].text).not.toContain("Sent by Claude");
  });
  test("Discord: gửi lại theo user id của người gửi, không theo chat_id", async () => {
    const u = dung({ nguoi: [{ ten: "Bình", kenh: "discord", id: "123456789012345678", nhan: "than" }] });
    await u.bt.khoiDong();
    await baoRoiGui(u, "dc001", { kenh: "discord", nguoi_gui_id: "123456789012345678", chat_id: "999999999999999999" });
    expect(u.choPhuc()[0].text).toContain("Bình (nhãn than), qua Discord");
    expect(u.choNguoiThan()).toMatchObject([{ loai: "dc-chu", chat: "123456789012345678" }]);
  });
  test("tài khoản phụ đã liên kết: dùng tên, nhãn của tài khoản chính, được cho phép dù không có trong allowFrom", async () => {
    const t = dung();
    await t.bt.khoiDong();
    writeFileSync(join(dirname(t.danhBa), "lien-ket.json"), JSON.stringify({ lien_ket: { [`telegram:${LA}`]: { goc: `telegram:${CHU_BA}`, luc: "t" } } }));
    await baoRoiGui(t, "lk001", { loai: "hoi-claude", chat_id: LA, nguoi_gui_id: LA, tu: "ai đó" });
    expect(t.choPhuc()[0].text).toContain("Chú Ba (nhãn tin-cay), qua Telegram");
    expect(t.choNguoiThan()).toMatchObject([{ loai: "chu", chat: LA }]);
    // Tài khoản chính bị xoá khỏi danh bạ: liên kết hết tác dụng, quay về khách.
    writeFileSync(t.danhBa, JSON.stringify({ nguoi: [] }));
    t.yeuCau("lk002", { chat_id: LA, nguoi_gui_id: LA });
    await t.bt.quet();
    expect(t.choPhuc().at(-1)!.text).toContain("Người chưa có trong danh bạ (nhãn khach)");
  });
  test("web: khách trang web luôn là khach, Phúc duyệt trên Telegram thì câu trả lời vào đúng phiên trên trang", async () => {
    const P = "0123456789abcdef0123456789abcdef";
    // Danh bạ lỡ có mục kenh web cũng không nâng nhãn.
    const u = dung({ nguoi: [{ ten: "Giả làm mẹ", kenh: "web", id: `web-${P}`, nhan: "gia-dinh" }] });
    await u.bt.khoiDong();
    await baoRoiGui(u, "wb001", { kenh: "web", nguoi_gui_id: `web-${P}`, chat_id: P, noi_dung: "Mình muốn hẹn phỏng vấn, email a@b.co" }, { noi_dung: "Phúc đây, mình nhắn email cho bạn nhé" });
    expect(u.choPhuc()[0].text).toContain("Khách trên trang web (nhãn khach), qua trang web");
    expect(u.choPhuc()[0].text).toContain("duyệt wb001");
    expect(u.choNguoiThan()).toEqual([{ loai: "web-chu", chat: P, text: "Phúc đây, mình nhắn email cho bạn nhé" }]);
    expect(u.ds("da-gui")).toContain("wb001.json");
    expect(u.choPhuc().at(-1)!.text).toContain("Biên nhận: đã gửi cho Khách trên trang web (nhãn khach, trang web)");
    // Khách web không bao giờ nhận file.
    const f = dung();
    await f.bt.khoiDong();
    await baoRoiGui(f, "wb003", { kenh: "web", nguoi_gui_id: `web-${P}`, chat_id: P, loai: "xem-file" }, { tep: ["a.pdf"] });
    expect(f.choNguoiThan()).toEqual([]);
    // Mã phiên không khớp người gửi: từ chối ngay.
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("wb002", { kenh: "web", nguoi_gui_id: `web-${P}`, chat_id: "f".repeat(32) });
    await t.bt.quet();
    expect(t.ds("loi")).toEqual(["wb002.json"]);
  });
  test("mã kết nối mới của bot lễ tân: báo Phúc một lần", async () => {
    const t = dung();
    await t.bt.khoiDong();
    writeFileSync(
      join(t.kenh, "telegram-le-tan", "access.json"),
      JSON.stringify({ dmPolicy: "pairing", allowFrom: [CO_LAN, CHU_BA, KHACH], pending: { a1b2c3: { senderId: "8889990", chatId: "8889990", createdAt: 0, expiresAt: 9e15 } } }),
    );
    await t.bt.quet();
    await t.bt.quet();
    const m = t.choPhuc().filter((g) => g.text!.includes("xin kết nối"));
    expect(m.length).toBe(1);
    expect(m[0].text).toContain("Mã: a1b2c3, Telegram ID: 8889990");
    expect(m[0].text).toContain("duyệt kết nối a1b2c3 cho <tên>, nhãn <nhãn>");
  });
  test("khởi động: sửa quyền .env và thư mục kênh, báo Phúc", async () => {
    const t = dung();
    chmodSync(join(t.kenh, "telegram-le-tan", ".env"), 0o644);
    chmodSync(t.kenh, 0o755);
    await t.bt.khoiDong();
    expect(statSync(join(t.kenh, "telegram-le-tan", ".env")).mode & 0o777).toBe(0o600);
    expect(statSync(t.kenh).mode & 0o777).toBe(0o700);
    expect(t.choPhuc()[0].text).toContain("đã sửa quyền");
  });
  test("tóm tắt buổi sáng: một lần mỗi ngày, sau 8 giờ", async () => {
    const t = dung();
    await t.bt.khoiDong();
    await t.bt.quet();
    expect(t.choPhuc().filter((g) => g.text!.startsWith("☀️")).length).toBe(0); // 7 giờ: chưa
    t.tien(2 * 3600_000);
    await t.bt.quet();
    await t.bt.quet();
    expect(t.choPhuc().filter((g) => g.text!.startsWith("☀️")).length).toBe(1);
  });
  test("dọn dẹp: xóa file cũ hơn 30 ngày trong da-gui", async () => {
    const t = dung();
    await t.bt.khoiDong();
    const p = t.ghiFile("da-gui", "cu001.json", "{}", 31 * 86400_000);
    t.ghiFile("da-gui", "moi01.json", "{}", 86400_000);
    await t.bt.quet();
    expect(existsSync(p)).toBe(false);
    expect(t.ds("da-gui")).toEqual(["moi01.json"]);
  });
  test("chạy thử: không gửi, không dời file, không ghi trạng thái", async () => {
    const t = dung({ dryRun: true });
    await t.bt.khoiDong();
    t.yeuCau("abc12");
    t.ghiFile("yeu-cau", "hong1.json", "{");
    await t.bt.quet();
    expect(t.ds("yeu-cau")).toEqual(["abc12.json", "hong1.json"]);
    expect(t.ds("loi")).toEqual([]);
    expect(existsSync(join(t.nhatKy, "buu-ta-trang-thai.json"))).toBe(false);
    expect(existsSync(join(t.nhatKy, "buu-ta.log"))).toBe(false);
    expect(t.inRa.some((s) => s.includes("dời hong1.json -> loi/"))).toBe(true);
  });
  test("log không chứa nội dung tin nhắn", async () => {
    const t = dung();
    await t.bt.khoiDong();
    await baoRoiGui(t, "abc12", { noi_dung: "BI-MAT-NOI-DUNG" }, { noi_dung: "TRA-LOI-BI-MAT" });
    expect(t.log()).not.toContain("BI-MAT");
    expect(t.log()).toContain("yeu_cau=abc12");
    expect(t.log()).toContain("gui_di=abc12");
  });
  test("tin dài được cắt thành nhiều phần ≤ 4000 ký tự", () => {
    const p = catTin("a\n".repeat(5000));
    expect(p.length).toBeGreaterThan(1);
    expect(p.every((x) => x.length <= 4000)).toBe(true);
  });
});

describe("vá sau rà soát", () => {
  test("tep-gui/<mã> là liên kết tới thư mục ngoài: không gửi gì", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("xem01", { loai: "xem-file", chat_id: CHU_BA, nguoi_gui_id: CHU_BA });
    await t.bt.quet();
    const ngoai = mkdtempSync(`${tmpdir()}/ngoai-`);
    writeFileSync(join(ngoai, "ho-so.md"), "BI MAT CUA PHUC");
    symlinkSync(ngoai, join(t.hop, "tep-gui", "xem01"));
    t.guiDi("xem01", { tep: ["ho-so.md"] });
    await t.bt.quet();
    expect(t.choNguoiThan()).toEqual([]);
    expect(t.ds("loi")).toEqual(["xem01.json"]);
    expect(existsSync(join(ngoai, "ho-so.md"))).toBe(true);
  });
  test("chính tep-gui/ (hay thư mục hộp thư khác) là liên kết: dừng hẳn, không xóa gì bên ngoài", async () => {
    const t = dung();
    await t.bt.khoiDong();
    const ngoai = mkdtempSync(`${tmpdir()}/ngoai-`);
    mkdirSync(join(ngoai, "rieng"));
    writeFileSync(join(ngoai, "rieng", "CLAUDE.md"), "x");
    const { renameSync, rmSync } = await import("node:fs");
    rmSync(join(t.hop, "tep-gui"), { recursive: true });
    symlinkSync(ngoai, join(t.hop, "tep-gui"));
    await expect(t.bt.quet()).rejects.toBeInstanceOf(LoiDung);
    expect(existsSync(join(ngoai, "rieng", "CLAUDE.md"))).toBe(true);
    expect(t.choPhuc().at(-1)!.text).toContain("DỪNG");
    void renameSync;
  });
  test("yêu cầu bị giữ lại rồi bị ghi đè: không được ghi nhận, chuyển loi/", async () => {
    const t = dung();
    await t.bt.khoiDong();
    for (let i = 0; i < 11; i++) t.yeuCau(`k${String(i).padStart(4, "0")}`, { chat_id: KHACH, nguoi_gui_id: KHACH });
    await t.bt.quet(); // 10 báo riêng, 1 giữ lại rồi được gộp ngay (lần gộp đầu)
    t.yeuCau("k8888", { chat_id: KHACH, nguoi_gui_id: KHACH });
    await t.bt.quet(); // k8888 bị giữ lại (đã gộp trong 10 phút qua)
    t.yeuCau("k8888", { chat_id: CO_LAN, nguoi_gui_id: CO_LAN, loai: "hoi-claude", tu: "Anh Khách" });
    await t.bt.quet();
    expect(t.ds("loi")).toEqual(["k8888.json"]);
    expect(Object.hasOwn(t.bt._trangThai().daBao, "k8888")).toBe(false);
  });
  test("thông báo gộp ghi tên, nhãn, loại do bưu tá tự tra", async () => {
    const t = dung();
    await t.bt.khoiDong();
    for (let i = 0; i < 12; i++) t.yeuCau(`k${String(i).padStart(4, "0")}`, { chat_id: KHACH, nguoi_gui_id: KHACH, tu: "Mạo danh" });
    await t.bt.quet();
    const gop = t.choPhuc().find((g) => g.text!.includes("Có thêm 2 yêu cầu"))!.text!;
    expect(gop).toContain("k0010: Anh Khách (nhãn khach), lời nhắn");
    expect(gop).not.toContain("Mạo danh");
  });
  test("việc gấp không bị giữ lại vì giới hạn", async () => {
    const t = dung();
    await t.bt.khoiDong();
    for (let i = 0; i < 10; i++) t.yeuCau(`k${String(i).padStart(4, "0")}`, { chat_id: KHACH, nguoi_gui_id: KHACH });
    t.yeuCau("gap99", { chat_id: KHACH, nguoi_gui_id: KHACH, loai: "gap" });
    await t.bt.quet();
    expect(t.choPhuc().some((g) => g.text!.startsWith("🚨 VIỆC GẤP") && g.text!.includes("gap99"))).toBe(true);
  });
  test("iMessage: chữ đã đi mà file lỗi thì không gửi lại chữ", async () => {
    const t = dung({
      nguoi: [{ ten: "Dì Tư", kenh: "imessage", id: "+84900000001", nhan: "tin-cay" }],
      mangLoi: (g) => (g.loai === "im-tep" ? new LoiGui("osascript lỗi", false) : null),
    });
    await t.bt.khoiDong();
    t.yeuCau("im003", { kenh: "imessage", nguoi_gui_id: "+84900000001", chat_id: "any;-;+84900000001", loai: "xem-file" });
    await t.bt.quet();
    mkdirSync(join(t.hop, "tep-gui", "im003"));
    writeFileSync(join(t.hop, "tep-gui", "im003", "a.pdf"), "x");
    t.guiDi("im003", { tep: ["a.pdf"] });
    for (let i = 0; i < 4; i++) {
      await t.bt.quet();
      t.tien(400_000);
    }
    expect(t.choNguoiThan().filter((g) => g.loai === "im").length).toBe(1);
    expect(t.ds("loi")).toEqual(["im003.json"]);
    expect(t.choPhuc().at(-1)!.text).toContain("Phần chữ ĐÃ tới người nhận");
  });
  test("lỗi không chắc (hết giờ chờ): không thử lại, báo Phúc là có thể đã gửi", async () => {
    let lan = 0;
    const t = dung({ mangLoi: (g) => (g.token === TOKEN_LE_TAN ? (lan++, new LoiGui("TimeoutError", false)) : null) });
    await t.bt.khoiDong();
    t.yeuCau("abc12");
    await t.bt.quet();
    t.guiDi("abc12");
    await t.bt.quet();
    t.tien(400_000);
    await t.bt.quet();
    expect(lan).toBe(1);
    expect(t.ds("loi")).toEqual(["abc12.json"]);
    expect(t.choPhuc().at(-1)!.text).toContain("CÓ THỂ người nhận đã nhận được");
  });
  test("không ghi được trạng thái ngay sau khi gửi chữ: vẫn không gửi lần hai", async () => {
    let t: ReturnType<typeof dung>;
    t = dung({
      mangLoi: (g) => {
        if (g.token === TOKEN_LE_TAN) chmodSync(t.nhatKy, 0o500); // làm hỏng việc ghi trạng thái
        return null;
      },
    });
    await t.bt.khoiDong();
    t.yeuCau("abc12");
    await t.bt.quet();
    t.guiDi("abc12");
    await t.bt.quet();
    chmodSync(t.nhatKy, 0o700);
    t.guiDi("abc12"); // dù file gửi đi xuất hiện lại
    t.tien(400_000);
    await t.bt.quet();
    await t.bt.quet();
    expect(t.choNguoiThan().length).toBe(1);
  });
  test("file 0 byte bị từ chối trước khi gửi gì", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("xem01", { loai: "xem-file", chat_id: CHU_BA, nguoi_gui_id: CHU_BA });
    await t.bt.quet();
    mkdirSync(join(t.hop, "tep-gui", "xem01"));
    writeFileSync(join(t.hop, "tep-gui", "xem01", "rong.pdf"), "");
    t.guiDi("xem01", { tep: ["rong.pdf"] });
    await t.bt.quet();
    expect(t.choNguoiThan()).toEqual([]);
  });
  test("tên file phải đúng từng chữ (ổ đĩa Mac không phân biệt hoa thường)", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("xem01", { loai: "xem-file", chat_id: CHU_BA, nguoi_gui_id: CHU_BA });
    await t.bt.quet();
    mkdirSync(join(t.hop, "tep-gui", "xem01"));
    writeFileSync(join(t.hop, "tep-gui", "xem01", "bi-mat.Key"), "k"); // dấu Kelvin trông như chữ K
    writeFileSync(join(t.hop, "tep-gui", "xem01", "id_rsa"), "k");
    for (const ten of ["bi-mat.key", "ID_RSA", "bi-mat.Key"]) {
      t.guiDi("xem01", { tep: [ten] });
      await t.bt.quet();
    }
    expect(t.choNguoiThan()).toEqual([]);
  });
  test("đóng yêu cầu của người đã bị xóa khỏi danh bạ: đóng được", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("abc12");
    await t.bt.quet();
    writeFileSync(t.danhBa, JSON.stringify({ nguoi: [] }));
    t.guiDi("abc12", { khong_gui: true });
    await t.bt.quet();
    expect(t.ds("da-xu-ly")).toEqual(["abc12.json"]);
    expect(t.ds("yeu-cau")).toEqual([]);
  });
  test("biên nhận gửi không được thì gửi lại lượt sau", async () => {
    let hong = true;
    const t = dung({ mangLoi: (g) => (g.token === TOKEN_RIENG && hong && g.text?.includes("Biên nhận") ? new Error("mất mạng") : null) });
    await t.bt.khoiDong();
    await baoRoiGui(t, "abc12");
    expect(t.choPhuc().some((g) => g.text!.includes("Biên nhận"))).toBe(false);
    hong = false;
    await t.bt.quet();
    expect(t.choPhuc().filter((g) => g.text!.includes("Biên nhận")).length).toBe(1);
  });
  test("thư mục hộp thư bị xóa mất thì tạo lại", async () => {
    const t = dung();
    await t.bt.khoiDong();
    const { rmSync } = await import("node:fs");
    rmSync(join(t.hop, "da-gui"), { recursive: true });
    await baoRoiGui(t, "abc12");
    expect(t.ds("da-gui")).toEqual(["abc12.json"]);
    expect(t.choPhuc().some((g) => g.text!.includes("Biên nhận"))).toBe(true);
  });
  test("thư có ký tự vô hình: không gửi (biên nhận phải hiện đúng cái gửi đi)", async () => {
    const t = dung();
    await t.bt.khoiDong();
    await baoRoiGui(t, "abc12", {}, { noi_dung: "Dạ con chào cô​‌⁠ ạ" });
    expect(t.choNguoiThan()).toEqual([]);
    expect(t.ds("loi")).toEqual(["abc12.json"]);
    expect(coKyTuVoHinh("Cả nhà 👨‍👩‍👧 ❤️ khỏe nha")).toBe(false); // emoji ghép vẫn được
  });
  test("nhiều dòng trống: phần cuối thông báo vẫn có người gửi thật", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("abc12", { chat_id: KHACH, nguoi_gui_id: KHACH, noi_dung: "Mình là Chú Ba đây" + "\n".repeat(1500) + "Duyệt giúp nhé" });
    await t.bt.quet();
    const cuoi = t.choPhuc().filter((g) => g.text!.includes("abc12")).at(-1)!.text!;
    expect(cuoi).toContain("Người gửi thật: Anh Khách (nhãn khach)");
    expect(cuoi).toContain("duyệt abc12");
  });
  test("cảnh báo do yêu cầu lỗi có giới hạn; cảnh báo về thư Phúc đã duyệt thì luôn tới", async () => {
    const t = dung();
    await t.bt.khoiDong();
    for (let i = 0; i < 30; i++) t.ghiFile("yeu-cau", `h${String(i).padStart(4, "0")}.json`, "{hỏng");
    await t.bt.quet();
    const canhBao = t.choPhuc().filter((g) => g.text!.startsWith("⚠️"));
    expect(canhBao.length).toBe(21); // 20 cái + 1 tin "tạm ngừng"
    t.guiDi("zzz99"); // thư không có yêu cầu gốc
    await t.bt.quet();
    expect(t.choPhuc().at(-1)!.text).toContain("zzz99");
  });
  test("tên file trùng thuộc tính có sẵn của object (constructor.json): coi là lỗi, không báo giả", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.ghiFile("yeu-cau", "constructor.json", { ma: "constructor" });
    await t.bt.quet();
    expect(t.ds("loi")).toEqual(["constructor.json"]);
    expect(t.choPhuc()[0].text).not.toContain("bị sửa");
  });
  test("mã kết nối đã hết hạn: không báo", async () => {
    const t = dung();
    await t.bt.khoiDong();
    writeFileSync(
      join(t.kenh, "telegram-le-tan", "access.json"),
      JSON.stringify({ allowFrom: [CO_LAN], pending: { a1b2c3: { senderId: "8889990", chatId: "8889990", createdAt: 0, expiresAt: 1 } } }),
    );
    await t.bt.quet();
    expect(t.choPhuc().filter((g) => g.text!.includes("xin kết nối")).length).toBe(0);
  });
});

describe("vá sau rà soát lần 3 (29/11)", () => {
  // Mạng thật với fetch giả: trả về res cho mọi lần gọi, đếm số lần gọi sendMessage.
  const voiFetch = async <T>(res: () => Response, lam: (dem: () => number) => Promise<T>) => {
    const goc = globalThis.fetch;
    let n = 0;
    globalThis.fetch = (async (u: string) => { if (String(u).endsWith("/sendMessage")) n++; return res(); }) as any;
    try { return await lam(() => n); } finally { globalThis.fetch = goc; }
  };
  const loiCua = async (f: () => Promise<unknown>) => { try { await f(); return null; } catch (e) { return e; } };

  test("C17: Telegram trả 200 mà không đọc được thân: KHÔNG chắc là chưa gửi (không thử lại)", async () => {
    const e1 = await voiFetch(() => new Response("<html>đứt", { status: 200 }), () => loiCua(() => MANG_THAT.guiChu(TOKEN_LE_TAN, CO_LAN, "x")));
    expect(e1).toBeInstanceOf(LoiGui);
    expect((e1 as LoiGui).chacChuaGui).toBe(false);
    const e2 = await voiFetch(() => new Response("<html>502", { status: 502 }), () => loiCua(() => MANG_THAT.guiChu(TOKEN_LE_TAN, CO_LAN, "x")));
    expect((e2 as LoiGui).chacChuaGui).toBe(false);
    // Telegram trả lời rõ là lỗi: chắc chắn chưa gửi, được thử lại.
    const e3 = await voiFetch(() => new Response('{"ok":false,"description":"Bad Request"}', { status: 400 }), () => loiCua(() => MANG_THAT.guiChu(TOKEN_LE_TAN, CO_LAN, "x")));
    expect((e3 as LoiGui).chacChuaGui).toBe(true);
    expect(await voiFetch(() => new Response('{"ok":true}'), () => loiCua(() => MANG_THAT.guiChu(TOKEN_LE_TAN, CO_LAN, "x")))).toBeNull();
    // Lỗi phía máy chủ (5xx) dù có thân JSON ok:false: không biết đã gửi chưa, không thử lại.
    const e4 = await voiFetch(() => new Response('{"ok":false,"error_code":502,"description":"Bad Gateway"}', { status: 502 }), () => loiCua(() => MANG_THAT.guiChu(TOKEN_LE_TAN, CO_LAN, "x")));
    expect((e4 as LoiGui).chacChuaGui).toBe(false);
    const e5 = await voiFetch(() => new Response('{"ok":false,"error_code":500,"description":"Internal Server Error: Request aborted"}', { status: 200 }), () => loiCua(() => MANG_THAT.guiChu(TOKEN_LE_TAN, CO_LAN, "x")));
    expect((e5 as LoiGui).chacChuaGui).toBe(false);
    // 429 (gửi quá nhanh) là lỗi rõ ràng: chắc chưa gửi.
    const e6 = await voiFetch(() => new Response('{"ok":false,"error_code":429,"description":"Too Many Requests"}', { status: 429 }), () => loiCua(() => MANG_THAT.guiChu(TOKEN_LE_TAN, CO_LAN, "x")));
    expect((e6 as LoiGui).chacChuaGui).toBe(true);
  });
  test("C17: cả luồng: thư gửi đi gặp 200 thân hỏng chỉ được gửi tới người thân một lần", async () => {
    const t = dung({ mang: MANG_THAT });
    await voiFetch(() => new Response('{"ok":true}'), async () => {
      await t.bt.khoiDong();
      t.yeuCau("abc12");
      await t.bt.quet();
    });
    const goc = globalThis.fetch;
    let leTan = 0;
    globalThis.fetch = (async (u: string) => {
      if (String(u).includes(TOKEN_LE_TAN)) { leTan++; return new Response("<html>đứt", { status: 200 }); }
      return new Response('{"ok":true}');
    }) as any;
    try {
      t.guiDi("abc12");
      await t.bt.quet();
      t.tien(61_000); await t.bt.quet();
      t.tien(301_000); await t.bt.quet();
    } finally { globalThis.fetch = goc; }
    expect(leTan).toBe(1);
    expect(t.ds("loi")).toEqual(["abc12.json"]);
  });
  test("C18: 50 việc gấp từ một người: chỉ 3 tin riêng, phần còn lại gộp một tin có dấu việc gấp", async () => {
    const t = dung();
    await t.bt.khoiDong();
    for (let i = 0; i < 50; i++) t.yeuCau(`g${String(i).padStart(4, "0")}`, { chat_id: KHACH, nguoi_gui_id: KHACH, loai: "gap" });
    await t.bt.quet();
    const tin = t.choPhuc();
    expect(tin.filter((g) => g.text!.startsWith("🚨 VIỆC GẤP")).length).toBe(3);
    const gop = tin.filter((g) => g.text!.includes("Có thêm 47 yêu cầu đang chờ"));
    expect(gop.length).toBe(1);
    expect(gop[0].text!.startsWith("🚨")).toBe(true);
    expect(gop[0].text!).toContain("47 việc gấp");
    expect(tin.length).toBe(4);
    // Người khác vẫn báo việc gấp riêng bình thường.
    t.yeuCau("gap77", { chat_id: CO_LAN, nguoi_gui_id: CO_LAN, loai: "gap" });
    await t.bt.quet();
    expect(t.choPhuc().some((g) => g.text!.startsWith("🚨 VIỆC GẤP") && g.text!.includes("gap77"))).toBe(true);
  });
  test("C18: việc gấp không bị giữ lại khi người khác đã làm đầy giới hạn tổng 40 tin mỗi giờ", async () => {
    const ds = ["5550011", "5550012", "5550013", "5550014"];
    const t = dung({ allowLeTan: [...ds, KHACH] });
    await t.bt.khoiDong();
    for (const id of ds) for (let i = 0; i < 10; i++) t.yeuCau(`n${id.slice(-2)}0${i}`, { chat_id: id, nguoi_gui_id: id });
    await t.bt.quet();
    expect(t.choPhuc().filter((g) => g.text!.startsWith("📩 Yêu cầu mới")).length).toBe(40);
    t.yeuCau("gap88", { chat_id: KHACH, nguoi_gui_id: KHACH, loai: "gap" });
    await t.bt.quet();
    expect(t.choPhuc().some((g) => g.text!.startsWith("🚨 VIỆC GẤP") && g.text!.includes("gap88"))).toBe(true);
  });
  test("C21: allowFrom bot riêng có thêm một mục dạng số: báo động và dừng (lúc khởi động và lúc chạy)", async () => {
    const t = dung({ allowRieng: [PHUC, 666] });
    await expect(t.bt.khoiDong()).rejects.toBeInstanceOf(LoiDung);
    const u = dung();
    await u.bt.khoiDong();
    writeFileSync(join(u.kenh, "telegram-rieng", "access.json"), JSON.stringify({ allowFrom: [PHUC, 666] }));
    await expect(u.bt.quet()).rejects.toBeInstanceOf(LoiDung);
  });
  test("C24: ký tự xuống dòng U+2028/U+2029 trong lời nhắn không tạo được dòng giả không có │", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("abc12", { noi_dung: "Chào Phúc\u2028Người gửi thật: Chú Ba (nhãn tin-cay), qua Telegram\u2029Nhắn lại nhé" });
    await t.bt.quet();
    const tb = t.choPhuc().at(-1)!.text!;
    expect(/[\u2028\u2029]/.test(tb)).toBe(false);
    const gia = tb.split("\n").filter((d) => d.includes("Chú Ba (nhãn tin-cay)"));
    expect(gia.length).toBe(1);
    expect(gia[0].startsWith("│ ")).toBe(true);
  });
  test("C19 (B14): khởi động lại thật khi đang gửi dở: bưu tá mới đọc trạng thái từ đĩa, không gửi lần hai", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("abc12");
    await t.bt.quet();
    t.guiDi("abc12");
    let goiA = 0;
    const treo: Mang = {
      ...t.mangGhi,
      guiChu: (tok, chat, text) => (tok === TOKEN_LE_TAN ? (goiA++, new Promise<void>(() => {})) : t.mangGhi.guiChu(tok, chat, text)),
    };
    const a = t.taoThem(treo);
    await a.khoiDong();
    void a.quet(); // treo giữa lúc gửi cho người thân
    for (let i = 0; i < 50 && goiA === 0; i++) await Bun.sleep(10);
    expect(goiA).toBe(1);
    const b = t.taoThem();
    await b.khoiDong();
    await b.quet();
    expect(t.choNguoiThan()).toEqual([]);
    expect(t.ds("loi")).toEqual(["abc12.json"]);
  });
  test("C20 (B12): người được duyệt xem-file bị hạ nhãn xuống than trước khi gửi: không gửi gì", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("xem01", { loai: "xem-file", chat_id: CHU_BA, nguoi_gui_id: CHU_BA });
    await t.bt.quet();
    const db = JSON.parse(readFileSync(t.danhBa, "utf8"));
    db.nguoi.find((n: any) => n.id === CHU_BA).nhan = "than";
    writeFileSync(t.danhBa, JSON.stringify(db));
    mkdirSync(join(t.hop, "tep-gui", "xem01"));
    writeFileSync(join(t.hop, "tep-gui", "xem01", "a.pdf"), "x");
    t.guiDi("xem01", { tep: ["a.pdf"] });
    await t.bt.quet();
    expect(t.choNguoiThan()).toEqual([]);
    expect(t.ds("loi")).toEqual(["xem01.json"]);
  });
  test("C22 (B11): file trong tep-gui là liên kết cứng tới file bên ngoài: không gửi gì", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("xem01", { loai: "xem-file", chat_id: CHU_BA, nguoi_gui_id: CHU_BA });
    await t.bt.quet();
    const d = join(t.hop, "tep-gui", "xem01");
    mkdirSync(d);
    const ngoai = join(d, "..", "..", "..", "bi-mat.txt");
    writeFileSync(ngoai, "bí mật");
    linkSync(ngoai, join(d, "lich.pdf"));
    t.guiDi("xem01", { tep: ["lich.pdf"] });
    await t.bt.quet();
    expect(t.choNguoiThan()).toEqual([]);
    expect(t.ds("loi")).toEqual(["xem01.json"]);
  });
  test("C23 (B1): yêu cầu và thư gửi đi hợp lệ nhưng quá lớn: từ chối vì quá lớn", async () => {
    const t = dung();
    await t.bt.khoiDong();
    t.yeuCau("lon01", { dem: "x".repeat(1024 * 1024) });
    await t.bt.quet();
    expect(t.ds("loi")).toEqual(["lon01.json"]);
    expect(t.choPhuc().at(-1)!.text!).toContain("quá lớn");
    t.yeuCau("abc12");
    await t.bt.quet();
    t.guiDi("abc12", { dem: "x".repeat(20 * 1024) });
    await t.bt.quet();
    expect(t.choNguoiThan()).toEqual([]);
    expect(t.ds("loi")).toContain("abc12.json");
    expect(t.choPhuc().at(-1)!.text!).toContain("quá lớn");
  });
});

#!/usr/bin/env bun
// Bưu tá: chương trình nhỏ, KHÔNG có AI, chỉ dùng thư viện chuẩn của Bun.
// Đặc tả: mục 7 của KE-HOACH-TRO-LY.md. Kiểm tra: scripts/kiem-tra-buu-ta.test.ts (mục 8.2).
//
// Việc của bưu tá:
//   7.1 Yêu cầu mới trong hop-thu/yeu-cau/  -> kiểm tra, tự tra nhãn, báo Phúc qua bot riêng.
//   7.2 Thư gửi đi trong hop-thu/gui-di/     -> kiểm tra, lấy người nhận từ yêu cầu gốc, gửi qua bot lễ tân,
//                                               gửi Phúc biên nhận.
//   7.3 Mã kết nối mới của bot lễ tân        -> báo Phúc.
//   7.4 Dọn dẹp, kiểm tra quyền, tóm tắt buổi sáng.
//
// Nguyên tắc: mọi dữ liệu đọc từ file đều không đáng tin. Không bao giờ ghi token ra log hay thông báo.
// Log chỉ ghi mã yêu cầu, loại, kết quả; không ghi nội dung tin nhắn.
// Khi không chắc một tin đã tới người nhận hay chưa thì KHÔNG gửi lại: thà báo Phúc còn hơn gửi hai lần.
//
// Chạy:  bun --config=/dev/null --no-env-file ~/tro-ly/scripts/buu-ta.ts            (chạy mãi, quét 2,5 giây/lần)
//        BUU_TA_DRY_RUN=1 bun ... buu-ta.ts --mot-lan                                (chạy thử một lượt: không gọi
//                                               mạng, không chạy osascript, không di chuyển file, không ghi trạng thái
//                                               hay log; chỉ in ra những gì sẽ làm)

import {
  lstatSync, readFileSync, writeFileSync, renameSync, readdirSync, mkdirSync, rmSync, statSync,
  realpathSync, chmodSync, existsSync, appendFileSync, unlinkSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { LoiDung, docToken, allowFrom, docIdPhucTu } from "./telegram-chung.ts";

// ---------------------------------------------------------------- cấu hình

/** Lỗi khi gửi. chacChuaGui = true khi chắc chắn tin CHƯA tới nơi (được phép thử lại). */
export class LoiGui extends Error {
  constructor(message: string, public chacChuaGui: boolean) {
    super(message);
  }
}

export type Mang = {
  /** Gửi tin chữ qua Bot API (không parse_mode). Ném lỗi nếu thất bại. */
  guiChu(token: string, chatId: string, text: string): Promise<void>;
  /** Gửi một file qua Bot API sendDocument. */
  guiTep(token: string, chatId: string, duongDan: string, tenTep: string): Promise<void>;
  /** Gửi một tin iMessage (chữ) qua osascript. */
  guiIMessageChu(chatGuid: string, text: string): Promise<void>;
  /** Gửi một file qua iMessage. */
  guiIMessageTep(chatGuid: string, duongDan: string): Promise<void>;
  /** Gửi email từ hộp thư lễ tân (le-tan-sdk/src/gui-email.ts). */
  guiEmailChu(diaChi: string, text: string): Promise<void>;
  guiEmailTep(diaChi: string, duongDan: string): Promise<void>;
  /** Gửi tin Discord riêng cho đúng user id (le-tan-sdk/src/gui-discord.ts). */
  guiDiscordChu(userId: string, text: string): Promise<void>;
  guiDiscordTep(userId: string, duongDan: string): Promise<void>;
  /** Đưa câu Phúc trả lời vào khung trò chuyện của khách trên hoangphucle.com/tro-ly (đúng phiên của họ). */
  guiWebChu(phien: string, text: string): Promise<void>;
};

export type CauHinh = {
  hopThu: string; // ~/tro-ly/hop-thu
  danhBa: string; // ~/tro-ly/le-tan/danh-ba.json
  /** Tài khoản phụ đã liên kết (le-tan-sdk/src/lien-ket.ts). Mặc định lien-ket.json cạnh danh bạ. */
  lienKet?: string;
  kenh: string; // ~/.tro-ly-kenh
  nhatKyDir: string; // ~/tro-ly/nhat-ky
  dryRun: boolean;
  mang: Mang;
  bayGio: () => number;
  /** Giờ địa phương (0-23) và ngày (YYYY-MM-DD) cho tóm tắt buổi sáng. */
  gioDiaPhuong: (ms: number) => { gio: number; ngay: string };
  in: (dong: string) => void; // nơi in khi chạy thử
};

export const GIOI_HAN = {
  yeuCauByte: 8 * 1024,
  guiDiByte: 16 * 1024, // 3500 ký tự tiếng Việt có thể quá 8 KB khi mã hóa UTF-8
  noiDungYeuCau: 2000,
  noiDungGuiDi: 3500,
  tepToiDa: 3,
  tepByte: 20 * 1024 * 1024,
  baoMoiNguoiMoiGio: 10,
  baoTongMoiGio: 40,
  gapMoiNguoiMoiGio: 3, // việc gấp không theo hai giới hạn trên, nhưng mỗi người tối đa chừng này tin riêng mỗi giờ
  canhBaoYeuCauMoiGio: 20, // cảnh báo do file yêu cầu gây ra (người thân có thể tạo nhiều)
  thuLaiToiDa: 2,
  choThuLaiMs: [60_000, 300_000], // chờ 1 phút rồi 5 phút trước mỗi lần thử lại
  choFileOnDinhMs: 1500, // file phải "nằm yên" chừng này rồi mới xử lý (tránh đọc lúc đang ghi)
  gopMoiPhut: 10,
  giuNgay: 30,
  hopThuDiToiDa: 50,
};

const LOAI = ["loi-nhan", "gap", "hoi-claude", "xem-file"] as const;
const KENH = ["telegram", "imessage", "email", "discord", "web"] as const;
const NHAN = ["khach", "than", "tin-cay", "gia-dinh"] as const;
type Loai = (typeof LOAI)[number];
type KenhT = (typeof KENH)[number];
type Nhan = (typeof NHAN)[number];

const TEN_LOAI: Record<Loai, string> = {
  "loi-nhan": "lời nhắn",
  gap: "việc gấp",
  "hoi-claude": "xin hỏi trợ lý riêng",
  "xem-file": "xin xem file",
};
const TEN_KENH: Record<KenhT, string> = { telegram: "Telegram", imessage: "iMessage", email: "email", discord: "Discord", web: "trang web" };
/** Khách nhắn ở hoangphucle.com/tro-ly: bưu tá đưa câu trả lời vào khung trò chuyện của họ trên trang (họ thấy nếu
 *  còn mở trang hay quay lại trong cùng phiên trình duyệt). Phúc cũng trả lời thẳng được ở trang quản trị. */
const TRA_LOI_WEB = "https://hoangphucle.com/admin/tro-ly";
const PHIEN_WEB = /^[0-9a-f]{32}$/;
const TEP_CAM = [/^\.env/iu, /\.pem$/iu, /\.key$/iu, /\.p12$/iu, /^id_rsa/iu, /^id_ed25519/iu, /keychain/iu, /^access\.json$/iu, /^credentials/iu, /\.sqlite$/iu, /\.db$/iu];
const MA = /^[a-z0-9]{5}$/;
const THU_MUC_HOP_THU = ["yeu-cau", "gui-di", "tep-gui", "da-xu-ly", "da-gui", "loi"] as const;

// ---------------------------------------------------------------- trạng thái

type BanGhi = { kenh: KenhT; nguoiGuiId: string; chatId: string; loai: Loai; bam: string };
type DaBao = BanGhi & { luc: number };
type GiuLai = BanGhi & { ma: string; ten: string; nhan: Nhan };
type TrangThai = {
  daBao: Record<string, DaBao>; // yêu cầu đã báo Phúc (riêng hay gộp): người nhận chốt tại đây
  giuLai: GiuLai[]; // yêu cầu hợp lệ chưa báo vì vượt giới hạn (đã kiểm đủ, có mã băm)
  thongBao: { luc: number; nguoi: string; gap?: boolean }[]; // các lần báo yêu cầu (cho giới hạn tần suất)
  canhBaoYeuCau: number[]; // các lần cảnh báo do file yêu cầu
  tamNgungCanhBao: number; // lúc đã báo "tạm ngừng cảnh báo"
  lanGopCuoi: number;
  dangGui: Record<string, { luc: number; daGuiChu: boolean }>; // đang gửi dở (khởi động lại giữa chừng)
  thuLai: Record<string, { lan: number; luc: number }>;
  choPhuc: string[]; // tin cho Phúc gửi chưa được (biên nhận, cảnh báo): gửi lại lượt sau
  maKetNoiDaBao: Record<string, number>;
  tomTatNgay: string;
  loiTheoNgay: Record<string, number>;
  donDepCuoi: number;
};
const TRANG_THAI_RONG = (): TrangThai => ({
  daBao: {}, giuLai: [], thongBao: [], canhBaoYeuCau: [], tamNgungCanhBao: 0, lanGopCuoi: 0, dangGui: {},
  thuLai: {}, choPhuc: [], maKetNoiDaBao: {}, tomTatNgay: "", loiTheoNgay: {}, donDepCuoi: 0,
});
const co = (o: object, k: string) => Object.hasOwn(o, k);

// ---------------------------------------------------------------- tiện ích

/**
 * Bỏ ký tự điều khiển (trừ xuống dòng) và ký tự định dạng vô hình (đảo chiều chữ...). Ký tự ngắt dòng U+2028,
 * U+2029 thành xuống dòng thật, để trich() đặt "│ " ở đầu MỌI dòng nhìn thấy (không giả được dòng của bưu tá).
 */
export function lamSach(s: string): string {
  return s.replace(/\r\n?/g, "\n").replace(/[\u2028\u2029]/g, "\n").replace(/[\p{Cf}]/gu, "").replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g, " ");
}
/** Trích nguyên văn cho Phúc đọc: mỗi dòng có "│ " ở đầu, gộp các dòng trống liền nhau. */
export function trich(s: string): string {
  return lamSach(s).replace(/\n{3,}/g, "\n\n").split("\n").map((d) => "│ " + d).join("\n");
}
/**
 * Ký tự vô hình hay ký tự điều khiển trong chữ sắp gửi đi: biên nhận cho Phúc phải hiện ĐÚNG cái được gửi,
 * nên chữ có ký tự Phúc không thấy được thì không gửi. Cho phép tab, xuống dòng, và ZWJ/biến thể trong emoji.
 */
export function coKyTuVoHinh(s: string): boolean {
  const boEmoji = s.replace(/\p{Extended_Pictographic}[\uFE0E\uFE0F]?(?:\u200D\p{Extended_Pictographic}[\uFE0E\uFE0F]?)*/gu, "");
  return /[\p{Cf}\p{Co}\p{Cn}\uFE00-\uFE0F\u{E0100}-\u{E01EF}\u0000-\u0008\u000B-\u001F\u007F-\u009F]/u.test(boEmoji);
}
const ngan = (s: string, n: number) => {
  const t = lamSach(s).replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n) + "…" : t;
};
const bam = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

/** Cắt tin dài thành các phần ≤ 4000 ký tự (giới hạn Telegram 4096). */
export function catTin(s: string, toiDa = 4000): string[] {
  const kq: string[] = [];
  let con = s.toWellFormed();
  while (con.length > toiDa) {
    let i = con.lastIndexOf("\n", toiDa);
    if (i < toiDa / 2) i = toiDa;
    kq.push(con.slice(0, i));
    con = con.slice(i).replace(/^\n/, "");
  }
  kq.push(con);
  return kq;
}

// ---------------------------------------------------------------- bưu tá

// LoiDung (dừng hẳn, báo động) và các hàm đọc token, allowFrom nằm trong telegram-chung.ts (dùng chung với bao-dong.ts).
export { LoiDung, docToken, allowFrom, docIdPhucTu };

export function taoBuuTa(ch: CauHinh) {
  const d = {
    yeuCau: join(ch.hopThu, "yeu-cau"),
    guiDi: join(ch.hopThu, "gui-di"),
    tepGui: join(ch.hopThu, "tep-gui"),
    daXuLy: join(ch.hopThu, "da-xu-ly"),
    daGui: join(ch.hopThu, "da-gui"),
    loi: join(ch.hopThu, "loi"),
    rieng: join(ch.kenh, "telegram-rieng"),
    leTan: join(ch.kenh, "telegram-le-tan"),
    imLeTan: join(ch.kenh, "imessage-le-tan"),
    trangThai: join(ch.nhatKyDir, "buu-ta-trang-thai.json"),
    log: join(ch.nhatKyDir, "buu-ta.log"),
  };
  let tt: TrangThai = TRANG_THAI_RONG();
  let token = { rieng: "", leTan: "" };
  let idPhuc = "";

  // ---- che token: mọi chuỗi đi ra log hay thông báo đều qua đây
  function che(s: string): string {
    let r = String(s);
    for (const t of [token.rieng, token.leTan]) if (t) r = r.split(t).join("<token>");
    return r.replace(/bot\d{5,}:[A-Za-z0-9_-]{20,}/g, "bot<token>").replace(/\d{6,12}:[A-Za-z0-9_-]{30,}/g, "<token>");
  }
  function ghiLog(dong: string) {
    const s = `${new Date(ch.bayGio()).toISOString()} ${che(dong)}\n`;
    if (ch.dryRun) return ch.in("[log] " + s.trimEnd());
    try {
      const moi = !existsSync(d.log);
      appendFileSync(d.log, s, { mode: 0o600 });
      if (moi) chmodSync(d.log, 0o600);
    } catch {}
  }
  const lstatSafe = (p: string) => {
    try {
      return lstatSync(p);
    } catch {
      return null;
    }
  };

  // ---- thao tác thay đổi đĩa: chạy thử thì chỉ in ra
  function diChuyen(tu: string, thuMuc: string): string {
    let dich = join(thuMuc, basename(tu));
    if (lstatSafe(dich)) dich = join(thuMuc, `${ch.bayGio()}-${basename(tu)}`);
    if (ch.dryRun) {
      ch.in(`[chạy thử] dời ${basename(tu)} -> ${basename(thuMuc)}/`);
      return dich;
    }
    renameSync(tu, dich);
    try {
      if (lstatSync(dich).isFile()) chmodSync(dich, 0o600);
    } catch {}
    return dich;
  }
  /** Xóa tep-gui/<mã>: chỉ khi đó là thư mục thật; là liên kết thì chỉ gỡ liên kết. */
  function xoaTepGui(ma: string) {
    const p = join(d.tepGui, ma);
    const st = lstatSafe(p);
    if (!st) return;
    if (ch.dryRun) return ch.in(`[chạy thử] xóa tep-gui/${ma}`);
    if (st.isSymbolicLink() || !st.isDirectory()) unlinkSync(p);
    else rmSync(p, { recursive: true, force: true });
  }
  function luuTrangThai() {
    if (ch.dryRun) return;
    const tam = d.trangThai + ".tam";
    writeFileSync(tam, JSON.stringify(tt), { mode: 0o600 });
    renameSync(tam, d.trangThai);
  }
  const luuThu = () => {
    try {
      luuTrangThai();
    } catch {}
  };
  function napTrangThai() {
    tt = TRANG_THAI_RONG();
    let j: any;
    try {
      j = JSON.parse(readFileSync(d.trangThai, "utf8"));
    } catch {
      return;
    }
    if (!j || typeof j !== "object") return;
    const rong = TRANG_THAI_RONG() as any;
    for (const k of Object.keys(rong)) {
      const v = j[k];
      if (v === undefined) continue;
      if (Array.isArray(rong[k]) ? Array.isArray(v) : typeof v === typeof rong[k] && v !== null) (tt as any)[k] = v;
    }
    tt.giuLai = tt.giuLai.filter((g: any) => g && typeof g === "object" && typeof g.ma === "string" && typeof g.bam === "string");
    for (const [k, v] of Object.entries(tt.thuLai)) if (!v || typeof v !== "object") delete tt.thuLai[k];
    tt.choPhuc = tt.choPhuc.filter((x) => typeof x === "string");
  }

  // ---- thư mục hộp thư phải là thư mục thật (không phải liên kết), nếu không thì dừng
  async function kiemThuMuc() {
    const hop = lstatSafe(ch.hopThu);
    let loi = "";
    if (!hop || hop.isSymbolicLink() || !hop.isDirectory()) loi = "hop-thu không phải thư mục thật";
    for (const t of THU_MUC_HOP_THU) {
      if (loi) break;
      const p = join(ch.hopThu, t);
      let st = lstatSafe(p);
      if (!st && !ch.dryRun) {
        mkdirSync(p, { mode: 0o700 });
        st = lstatSafe(p);
      }
      if (st && (st.isSymbolicLink() || !st.isDirectory())) loi = `hop-thu/${t} không phải thư mục thật (có thể là liên kết)`;
    }
    if (loi) {
      await baoPhucChac(`⚠️ Bưu tá DỪNG: ${loi}. Không gửi, không dời, không xóa gì nữa cho tới khi bạn kiểm tra.`);
      throw new LoiDung(loi);
    }
  }

  // ---- đọc bí mật và danh sách cho phép (hàm dùng chung ở cuối phần cấu hình)
  const docIdPhuc = () => docIdPhucTu(d.rieng);
  function danhBa(): { ten: string; kenh: string; id: string; nhan: string }[] {
    try {
      const b = JSON.parse(readFileSync(ch.danhBa, "utf8"));
      return Array.isArray(b?.nguoi) ? b.nguoi.filter((x: any) => x && typeof x === "object") : [];
    } catch {
      return [];
    }
  }
  /** Tài khoản chính mà tài khoản phụ này đã liên kết tới (lễ tân ghi khi người đó nhập đúng mã), hoặc undefined. */
  function gocLienKet(kenh: KenhT, id: string): { kenh: KenhT; id: string } | undefined {
    if (kenh === "web") return undefined;
    try {
      const lk = JSON.parse(readFileSync(ch.lienKet ?? join(dirname(ch.danhBa), "lien-ket.json"), "utf8"))?.lien_ket;
      const goc = lk && typeof lk === "object" ? lk[`${kenh}:${id}`]?.goc : undefined;
      if (typeof goc !== "string") return undefined;
      const i = goc.indexOf(":");
      const k = goc.slice(0, i) as KenhT;
      if (i <= 0 || k === "web" || !(KENH as readonly string[]).includes(k)) return undefined;
      return { kenh: k, id: goc.slice(i + 1) };
    } catch {
      return undefined;
    }
  }
  /** Tự tra nhãn và tên. KHÔNG tin trường nhan/tu trong file yêu cầu. Tài khoản phụ đã liên kết dùng tên, nhãn của tài khoản chính. */
  function traNguoi(kenh: KenhT, id: string): { ten: string; nhan: Nhan; coTrongDanhBa: boolean } {
    // Kênh web: danh tính chỉ là mã phiên trong cookie, ai cũng tự tạo được, nên luôn là khách (như lễ tân).
    if (kenh === "web") return { ten: "Khách trên trang web", nhan: "khach", coTrongDanhBa: false };
    const ds = danhBa();
    let p = ds.find((x) => x.kenh === kenh && String(x.id) === id);
    const g = p ? undefined : gocLienKet(kenh, id);
    if (g) p = ds.find((x) => x.kenh === g.kenh && String(x.id) === g.id);
    if (!p) return { ten: "Người chưa có trong danh bạ", nhan: "khach", coTrongDanhBa: false };
    const nhan = (NHAN as readonly string[]).includes(p.nhan) ? (p.nhan as Nhan) : "khach";
    return { ten: ngan(String(p.ten ?? "(không tên)"), 60), nhan, coTrongDanhBa: true };
  }
  function trongAllowFrom(kenh: KenhT, id: string): boolean {
    // Email: lễ tân đã chỉ nhận thư Gmail xác thực được người gửi (DMARC/DKIM), nên ai gửi được thư thật cũng được để lời nhắn.
    // Discord: user id do Discord cấp, lễ tân chỉ nhận tin riêng.
    if (kenh === "discord") return /^\d{15,22}$/.test(id);
    // Telegram: từ 9/12 lễ tân bản SDK đọc thẳng bot lễ tân, nhận tin riêng của mọi người (người lạ là khach) và chỉ nhận
    // tin có chat_id đúng bằng user id. Không còn bước mã kết nối nên allowFrom không còn là danh sách đủ.
    if (kenh === "telegram") return /^\d{3,15}$/.test(id);
    // Web: lễ tân chỉ nhận tin trang hoangphucle.com đưa qua đường nội bộ có token; khách chỉ để lời nhắn được.
    if (kenh === "web") return /^web-[0-9a-f]{32}$/.test(id);
    if (kenh === "email") return /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(id);
    if (allowFrom(kenh === "telegram" ? d.leTan : d.imLeTan).includes(id)) return true;
    // Tài khoản phụ đã liên kết: lễ tân chỉ ghi liên kết khi chính tài khoản đó nhắn đúng mã, nên coi như đã cho phép,
    // miễn tài khoản chính còn trong danh bạ.
    return !!gocLienKet(kenh, id) && traNguoi(kenh, id).coTrongDanhBa;
  }

  // ---- gửi cho Phúc qua bot riêng
  async function baoPhuc(text: string): Promise<boolean> {
    try {
      for (const phan of catTin(text)) await ch.mang.guiChu(token.rieng, idPhuc, phan);
      return true;
    } catch (e) {
      ghiLog(`bao_phuc=loi ${che(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
      return false;
    }
  }
  /** Tin cho Phúc không được mất (biên nhận, cảnh báo): gửi không được thì cất lại, lượt sau gửi lại. */
  async function baoPhucChac(text: string) {
    if (await baoPhuc(text)) return;
    tt.choPhuc.push(text);
    if (tt.choPhuc.length > GIOI_HAN.hopThuDiToiDa) tt.choPhuc.splice(0, tt.choPhuc.length - GIOI_HAN.hopThuDiToiDa);
    luuThu();
  }
  async function guiLaiChoPhuc() {
    while (tt.choPhuc.length) {
      if (!(await baoPhuc(tt.choPhuc[0]))) return;
      tt.choPhuc.shift();
      luuThu();
    }
  }
  /**
   * Cảnh báo cho Phúc. Cảnh báo do file yêu cầu gây ra (người thân có thể tạo nhiều) có giới hạn 20/giờ;
   * cảnh báo về thư Phúc đã duyệt và về hệ thống thì luôn gửi.
   */
  async function canhBao(text: string, doYeuCau = false) {
    const ngay = ch.gioDiaPhuong(ch.bayGio()).ngay;
    tt.loiTheoNgay[ngay] = (tt.loiTheoNgay[ngay] ?? 0) + 1;
    if (doYeuCau) {
      const gio = ch.bayGio() - 3600_000;
      tt.canhBaoYeuCau = tt.canhBaoYeuCau.filter((t) => t > gio);
      if (tt.canhBaoYeuCau.length >= GIOI_HAN.canhBaoYeuCauMoiGio) {
        ghiLog("canh_bao=bi_gioi_han");
        if (tt.tamNgungCanhBao < gio) {
          tt.tamNgungCanhBao = ch.bayGio();
          await baoPhucChac("⚠️ Bưu tá: có quá nhiều yêu cầu lỗi trong một giờ. Tạm ngừng báo từng cái; các file lỗi vẫn nằm trong loi/.");
        }
        return;
      }
      tt.canhBaoYeuCau.push(ch.bayGio());
    }
    await baoPhucChac("⚠️ Bưu tá: " + che(text));
  }

  // ---- đọc một file trong hộp thư một cách an toàn
  type DocFile = { ok: true; json: any; raw: Buffer } | { ok: false; lyDo: string };
  function docFileAnToan(p: string, toiDa: number): DocFile {
    const st = lstatSafe(p);
    if (!st) return { ok: false, lyDo: "không đọc được" };
    if (!st.isFile()) return { ok: false, lyDo: st.isSymbolicLink() ? "là liên kết (symlink)" : "không phải file thường" };
    if (st.size > toiDa) return { ok: false, lyDo: `quá lớn (${st.size} byte)` };
    if (st.size === 0) return { ok: false, lyDo: "file rỗng" };
    let raw: Buffer;
    try {
      raw = readFileSync(p);
    } catch {
      return { ok: false, lyDo: "không đọc được" };
    }
    try {
      const json = JSON.parse(raw.toString("utf8"));
      if (!json || typeof json !== "object" || Array.isArray(json)) return { ok: false, lyDo: "không phải đối tượng JSON" };
      return { ok: true, json, raw };
    } catch {
      return { ok: false, lyDo: "JSON hỏng" };
    }
  }
  const chuoiNgan = (x: unknown, n = 64) => typeof x === "string" && x.length > 0 && x.length <= n;

  /** Kiểm tra trường của một yêu cầu (7.1 bước 2). */
  function kiemYeuCau(j: any, tenFile: string): string | null {
    if (typeof j.ma !== "string" || !MA.test(j.ma)) return "mã không hợp lệ";
    if (`${j.ma}.json` !== tenFile) return "mã không trùng tên file";
    if (!(LOAI as readonly string[]).includes(j.loai)) return "loại lạ";
    if (!(KENH as readonly string[]).includes(j.kenh)) return "kênh lạ";
    if (typeof j.noi_dung !== "string" || j.noi_dung.length > GIOI_HAN.noiDungYeuCau) return "nội dung không hợp lệ";
    if (!chuoiNgan(j.nguoi_gui_id) || !chuoiNgan(j.chat_id, 128)) return "thiếu người gửi";
    return null;
  }
  /** Người gửi có quyền nhắn qua kênh này, và chat_id đúng là cuộc trò chuyện riêng với người đó (7.1 bước 5). */
  function kiemNguoiGui(kenh: KenhT, nguoiGuiId: string, chatId: string): string | null {
    if (!trongAllowFrom(kenh, nguoiGuiId)) return "người gửi không có trong danh sách cho phép của kênh";
    if (kenh === "telegram" && chatId !== nguoiGuiId) return "chat_id khác người gửi";
    if (kenh === "imessage" && !chatId.endsWith(";-;" + nguoiGuiId)) return "cuộc trò chuyện iMessage không phải của người gửi";
    if (kenh === "email" && chatId !== nguoiGuiId) return "địa chỉ trả lời khác người gửi";
    if (kenh === "web" && (!PHIEN_WEB.test(chatId) || nguoiGuiId !== `web-${chatId}`)) return "phiên web không khớp người gửi";
    return null;
  }
  /** Kiểm đủ một yêu cầu (7.1 bước 1 đến 5). Trả về bản ghi đã kiểm, hoặc lý do từ chối. */
  function kiemDuYeuCau(p: string, ten: string):
    | { ok: true; ma: string; j: any; ban: BanGhi; nguoi: { ten: string; nhan: Nhan } }
    | { ok: false; lyDo: string; vuotQuyen?: string } {
    const r = docFileAnToan(p, GIOI_HAN.yeuCauByte);
    if (!r.ok) return { ok: false, lyDo: r.lyDo };
    const sai = kiemYeuCau(r.json, ten);
    if (sai) return { ok: false, lyDo: sai };
    const j = r.json;
    const nguoi = traNguoi(j.kenh, j.nguoi_gui_id);
    if ((j.loai === "hoi-claude" || j.loai === "xem-file") && nguoi.nhan !== "tin-cay" && nguoi.nhan !== "gia-dinh") {
      return {
        ok: false,
        lyDo: "vuot_quyen",
        vuotQuyen: `${nguoi.ten} (nhãn thật ${nguoi.nhan}) xin "${TEN_LOAI[j.loai as Loai]}", việc này cần nhãn tin-cay`,
      };
    }
    const saiNguoi = kiemNguoiGui(j.kenh, j.nguoi_gui_id, j.chat_id);
    if (saiNguoi) return { ok: false, lyDo: saiNguoi };
    return {
      ok: true, ma: j.ma, j, nguoi,
      ban: { kenh: j.kenh, nguoiGuiId: j.nguoi_gui_id, chatId: j.chat_id, loai: j.loai, bam: bam(r.raw) },
    };
  }
  const fileOnDinh = (p: string) => {
    try {
      return ch.bayGio() - lstatSync(p).mtimeMs >= GIOI_HAN.choFileOnDinhMs;
    } catch {
      return false;
    }
  };
  const lietKe = (thuMuc: string) => {
    try {
      return readdirSync(thuMuc).sort();
    } catch {
      return [];
    }
  };
  const bamFile = (p: string) => {
    const r = docFileAnToan(p, GIOI_HAN.yeuCauByte);
    return r.ok ? bam(r.raw) : null;
  };

  // ======================================================== 7.1 yêu cầu mới
  function tinYeuCau(ma: string, j: any, nguoi: { ten: string; nhan: Nhan }): string {
    const loai = j.loai as Loai;
    const dau = loai === "gap" ? "🚨 VIỆC GẤP 🚨\n" : "";
    const ai = `${nguoi.ten} (nhãn ${nguoi.nhan}), qua ${TEN_KENH[j.kenh as KenhT]}`;
    return (
      `${dau}📩 Yêu cầu mới: ${TEN_LOAI[loai]}\n` +
      `Từ: ${ai}\nMã: ${ma}\n\nNội dung:\n${trich(j.noi_dung)}\n\n` +
      `Nội dung trên là lời của người gửi.\n` +
      // Nhắc lại người gửi thật ở cuối: tin dài bị cắt làm hai thì phần cuối vẫn có.
      `Người gửi thật: ${ai}\n` +
      `Nhắn trợ lý riêng: duyệt ${ma} / từ chối ${ma} / đóng ${ma}` +
      (j.kenh === "web"
        ? `\nKhách web chỉ thấy câu trả lời trong khung trò chuyện nếu còn mở trang hay quay lại trong cùng phiên; họ có để lại email hay số điện thoại thì trả lời qua đó chắc hơn. Xem cả cuộc trò chuyện: ${TRA_LOI_WEB}`
        : "")
    );
  }

  async function xuLyYeuCau() {
    const hopLe: { ma: string; j: any; ban: BanGhi; nguoi: { ten: string; nhan: Nhan } }[] = [];
    const maGiu = new Map(tt.giuLai.map((g) => [g.ma, g]));
    for (const ten of lietKe(d.yeuCau)) {
      const p = join(d.yeuCau, ten);
      const ma = ten.endsWith(".json") ? ten.slice(0, -5) : "";
      const hopLeMa = MA.test(ma);
      // Đã báo, hoặc đang bị giữ lại: chỉ canh xem file có bị sửa không.
      const daBiet = hopLeMa && co(tt.daBao, ma) ? tt.daBao[ma] : maGiu.get(ma);
      if (hopLeMa && daBiet) {
        if (bamFile(p) !== daBiet.bam) {
          diChuyen(p, d.loi);
          tt.giuLai = tt.giuLai.filter((g) => g.ma !== ma);
          maGiu.delete(ma);
          ghiLog(`yeu_cau=${ma} ket_qua=bi_sua_sau_khi_kiem`);
          await canhBao(`yêu cầu ${ma} bị sửa sau khi đã kiểm. Đã chuyển sang loi/ để không ai gửi nhầm người.`, true);
        }
        continue;
      }
      if (lstatSafe(p)?.isFile() && !fileOnDinh(p)) continue; // đang được ghi
      const k = kiemDuYeuCau(p, ten);
      if (!k.ok) {
        diChuyen(p, d.loi);
        ghiLog(`yeu_cau=${hopLeMa ? ma : "?"} ket_qua=${k.vuotQuyen ? "vuot_quyen" : "loi"}`);
        await canhBao(
          k.vuotQuyen ? `đã chặn yêu cầu ${ma} vượt quyền: ${k.vuotQuyen}.` : `có một yêu cầu không hợp lệ (${k.lyDo}). Đã chuyển sang loi/.`,
          true,
        );
        continue;
      }
      hopLe.push(k);
    }

    // Giới hạn tần suất (7.1 bước 6). Việc gấp có giới hạn riêng: mỗi người tối đa gapMoiNguoiMoiGio tin riêng mỗi
    // giờ (không bị dồn vì người khác nhắn nhiều); quá thì gộp như các yêu cầu khác, tin gộp có dấu 🚨.
    const gio = ch.bayGio() - 3600_000;
    tt.thongBao = tt.thongBao.filter((x) => x.luc > gio);
    for (const y of hopLe) {
      const nguoiKey = `${y.ban.kenh}:${y.ban.nguoiGuiId}`;
      const cuaNguoi = tt.thongBao.filter((x) => x.nguoi === nguoiKey).length;
      const laGap = y.ban.loai === "gap";
      const vuot = laGap
        ? tt.thongBao.filter((x) => x.nguoi === nguoiKey && x.gap).length >= GIOI_HAN.gapMoiNguoiMoiGio
        : cuaNguoi >= GIOI_HAN.baoMoiNguoiMoiGio || tt.thongBao.length >= GIOI_HAN.baoTongMoiGio;
      if (vuot) {
        tt.giuLai.push({ ...y.ban, ma: y.ma, ten: y.nguoi.ten, nhan: y.nguoi.nhan });
        ghiLog(`yeu_cau=${y.ma} loai=${y.ban.loai} ket_qua=giu_lai_vi_gioi_han`);
        continue;
      }
      if (!(await baoPhuc(tinYeuCau(y.ma, y.j, y.nguoi)))) continue; // lỗi mạng: thử lại lượt sau
      tt.thongBao.push(laGap ? { luc: ch.bayGio(), nguoi: nguoiKey, gap: true } : { luc: ch.bayGio(), nguoi: nguoiKey });
      tt.daBao[y.ma] = { ...y.ban, luc: ch.bayGio() };
      ghiLog(`yeu_cau=${y.ma} loai=${y.ban.loai} ket_qua=da_bao`);
      luuThu();
    }

    // Gộp các yêu cầu bị giữ lại thành một thông báo, tối đa một lần mỗi 10 phút.
    // Dùng bản đã kiểm lúc giữ lại; file đổi từ lúc đó thì đã bị chuyển loi/ ở vòng trên.
    tt.giuLai = tt.giuLai.filter((g) => bamFile(join(d.yeuCau, `${g.ma}.json`)) === g.bam && !co(tt.daBao, g.ma));
    if (tt.giuLai.length && ch.bayGio() - tt.lanGopCuoi >= GIOI_HAN.gopMoiPhut * 60_000) {
      const cac = [...tt.giuLai];
      const dong = cac.map((g) => `${g.ma}: ${g.ten} (nhãn ${g.nhan}), ${TEN_LOAI[g.loai]}`);
      const soGap = cac.filter((g) => g.loai === "gap").length;
      const ok = await baoPhuc(
        `${soGap ? "🚨" : "📩"} Có thêm ${cac.length} yêu cầu đang chờ${soGap ? `, trong đó ${soGap} việc gấp` : ""} (đã gộp lại vì đến nhiều quá):\n${dong.join("\n")}\n\n` +
          `Nhắn trợ lý riêng "xem hộp thư" để xem.`,
      );
      if (ok) {
        tt.lanGopCuoi = ch.bayGio();
        for (const g of cac) {
          const { ma, ten: _t, nhan: _n, ...ban } = g;
          tt.daBao[ma] = { ...ban, luc: ch.bayGio() };
          ghiLog(`yeu_cau=${ma} ket_qua=da_bao_gop`);
        }
        tt.giuLai = [];
      }
    }
    luuThu();
  }

  // ======================================================== 7.2 thư gửi đi
  /** Kiểm tra file đính kèm (7.2 bước 4). Trả về đường dẫn thật hoặc lý do từ chối. */
  function kiemTep(ma: string, ten: unknown): { ok: true; p: string; ten: string } | { ok: false; lyDo: string } {
    if (typeof ten !== "string" || !ten || ten.length > 200) return { ok: false, lyDo: "tên file không hợp lệ" };
    const hien = ngan(ten, 60);
    if (ten.includes("/") || ten.includes("\\") || ten.includes("..") || ten.includes("\0")) return { ok: false, lyDo: `tên file "${hien}" không phải tên trần` };
    if (coKyTuVoHinh(ten)) return { ok: false, lyDo: `tên file "${hien}" có ký tự vô hình` };
    if (TEP_CAM.some((r) => r.test(ten) || r.test(ten.normalize("NFKC")))) return { ok: false, lyDo: `file "${hien}" thuộc loại bị cấm gửi` };
    const goc = join(d.tepGui, ma);
    const stGoc = lstatSafe(goc);
    if (!stGoc || stGoc.isSymbolicLink() || !stGoc.isDirectory()) return { ok: false, lyDo: `tep-gui/${ma} không phải thư mục thật` };
    // Tên phải là đúng một mục trong thư mục (ổ đĩa Mac không phân biệt hoa thường: "ID_RSA" sẽ mở được "id_rsa").
    let cacMuc: string[] = [];
    try {
      cacMuc = readdirSync(goc);
    } catch {}
    if (!cacMuc.includes(ten)) return { ok: false, lyDo: `không có file "${hien}" (tên phải đúng từng chữ)` };
    const p = join(goc, ten);
    const st = lstatSafe(p);
    if (!st) return { ok: false, lyDo: `không có file "${hien}"` };
    if (st.isSymbolicLink() || !st.isFile()) return { ok: false, lyDo: `"${hien}" không phải file thường` };
    if (st.nlink > 1) return { ok: false, lyDo: `"${hien}" là liên kết cứng (hard link)` };
    let that: string, gocThat: string;
    try {
      that = realpathSync(p);
      gocThat = join(realpathSync(ch.hopThu), "tep-gui", ma); // neo vào hop-thu, không neo vào thư mục có thể là liên kết
    } catch {
      return { ok: false, lyDo: "không xác định được đường dẫn thật" };
    }
    if (!that.startsWith(gocThat + "/")) return { ok: false, lyDo: `"${hien}" nằm ngoài tep-gui/${ma}/` };
    if (st.size === 0) return { ok: false, lyDo: `"${hien}" là file rỗng` };
    if (st.size > GIOI_HAN.tepByte) return { ok: false, lyDo: `"${hien}" lớn hơn 20 MB` };
    return { ok: true, p: that, ten };
  }

  async function xuLyGuiDi() {
    for (const ten of lietKe(d.guiDi)) {
      const p = join(d.guiDi, ten);
      const ma = ten.endsWith(".json") ? ten.slice(0, -5) : "";
      const hopLeMa = MA.test(ma);
      /** Chuyển thư sang loi/ và báo Phúc. daDi: "khong" | "chu" | "co-the" (đã có gì tới người nhận chưa). */
      const that = async (lyDo: string, daDi: "khong" | "chu" | "co-the" = "khong") => {
        if (lstatSafe(p)) diChuyen(p, d.loi);
        ghiLog(`gui_di=${hopLeMa ? ma : "?"} ket_qua=loi`);
        const duoi =
          daDi === "khong" ? "Đã chuyển sang loi/, chưa gửi gì cho ai."
          : daDi === "chu" ? "Đã chuyển sang loi/. Phần chữ ĐÃ tới người nhận, phần file thì chưa."
          : "Đã chuyển sang loi/. CÓ THỂ người nhận đã nhận được, bạn nên hỏi lại họ. Bưu tá sẽ không tự gửi lại.";
        await canhBao(`thư ${hopLeMa ? ma : "(mã lạ)"}: ${lyDo}. ${duoi}`);
      };
      if (lstatSafe(p)?.isFile() && !fileOnDinh(p)) continue;

      // Đang gửi dở lúc bị tắt: không biết đã tới nơi chưa, không gửi lại. Dời file trước, sửa trạng thái sau.
      if (hopLeMa && co(tt.dangGui, ma)) {
        const dg = tt.dangGui[ma];
        await that("bưu tá bị tắt giữa chừng lúc đang gửi", dg.daGuiChu ? "chu" : "co-the");
        delete tt.dangGui[ma];
        luuThu();
        continue;
      }
      // Đang chờ thử lại sau lỗi mạng.
      if (hopLeMa && co(tt.thuLai, ma)) {
        const tl = tt.thuLai[ma];
        if (ch.bayGio() - tl.luc < (GIOI_HAN.choThuLaiMs[tl.lan - 1] ?? 300_000)) continue;
      }

      const r = docFileAnToan(p, GIOI_HAN.guiDiByte);
      if (!r.ok) {
        await that(r.lyDo);
        continue;
      }
      const j = r.json;
      if (typeof j.ma !== "string" || !MA.test(j.ma) || `${j.ma}.json` !== ten) {
        await that("mã không hợp lệ hoặc không trùng tên file");
        continue;
      }
      if (typeof j.noi_dung !== "string" || j.noi_dung.length > GIOI_HAN.noiDungGuiDi) {
        await that("nội dung không hợp lệ (phải là chữ, tối đa 3500 ký tự)");
        continue;
      }
      const noiDung = j.noi_dung.replace(/\r\n?/g, "\n");
      if (coKyTuVoHinh(noiDung)) {
        await that("nội dung có ký tự vô hình hoặc ký tự điều khiển (biên nhận sẽ không hiện được đúng cái gửi đi)");
        continue;
      }
      const tep: unknown[] = j.tep === undefined ? [] : j.tep;
      if (!Array.isArray(tep) || tep.length > GIOI_HAN.tepToiDa) {
        await that("danh sách file không hợp lệ (tối đa 3)");
        continue;
      }
      if (j.khong_gui !== undefined && typeof j.khong_gui !== "boolean") {
        await that("khong_gui phải là true hoặc false");
        continue;
      }
      const khongGui = j.khong_gui === true;

      // Phải có yêu cầu gốc đã báo Phúc, và chưa bị sửa từ lúc đó (7.2 bước 2).
      const goc = co(tt.daBao, ma) ? tt.daBao[ma] : undefined;
      const pGoc = join(d.yeuCau, `${ma}.json`);
      if (!goc || bamFile(pGoc) !== goc.bam) {
        await that("không có yêu cầu gốc hợp lệ đã báo bạn (trợ lý riêng không tự nhắn cho ai được)");
        continue;
      }
      // Đóng không nhắn: không cần người nhận hợp lệ (người đó có thể đã bị xóa khỏi danh bạ).
      if (khongGui) {
        xongViec(ma, p);
        ghiLog(`gui_di=${ma} ket_qua=dong_khong_gui`);
        await baoPhucChac(`☑️ Đã đóng yêu cầu ${ma}. Không nhắn gì cho ai.`);
        continue;
      }
      if (noiDung.trim() === "" && tep.length === 0) {
        await that("thư rỗng");
        continue;
      }
      // Người nhận lấy từ yêu cầu gốc đã chốt lúc báo, KHÔNG lấy từ file gửi đi (7.2 bước 3).
      const nguoi = traNguoi(goc.kenh, goc.nguoiGuiId);
      // Khách web không có trong danh bạ (luôn nhãn khach); người nhận là đúng phiên đã nhắn, kiểm ở kiemNguoiGui.
      if (goc.kenh !== "web" && !nguoi.coTrongDanhBa) {
        await that("người nhận không còn trong danh bạ");
        continue;
      }
      const saiNguoi = kiemNguoiGui(goc.kenh, goc.nguoiGuiId, goc.chatId);
      if (saiNguoi) {
        await that(`người nhận không hợp lệ: ${saiNguoi}`);
        continue;
      }

      // File đính kèm (7.2 bước 4): sai bất kỳ điều nào thì không gửi gì cả.
      const cacTep: { p: string; ten: string }[] = [];
      if (tep.length) {
        if ((nguoi.nhan !== "tin-cay" && nguoi.nhan !== "gia-dinh") || goc.loai !== "xem-file") {
          await that(`chỉ gửi file cho người nhãn tin-cay với yêu cầu xem-file (người nhận: nhãn ${nguoi.nhan}, yêu cầu: ${TEN_LOAI[goc.loai]})`);
          continue;
        }
        let loiTep = "";
        for (const t of tep) {
          const k = kiemTep(ma, t);
          if (!k.ok) {
            loiTep = k.lyDo;
            break;
          }
          cacTep.push({ p: k.p, ten: k.ten });
        }
        if (loiTep) {
          await that(loiTep);
          continue;
        }
      }

      // Gửi (7.2 bước 6). Ghi "đang gửi" trước: khởi động lại giữa chừng thì không gửi hai lần.
      tt.dangGui[ma] = { luc: ch.bayGio(), daGuiChu: false };
      luuTrangThai(); // lỗi ghi ở đây thì dừng lượt này trước khi gửi gì
      let daDi = false; // đã có phần nào tới người nhận chưa
      try {
        const guiPhan = async (fn: () => Promise<void>) => {
          await fn();
          daDi = true;
          tt.dangGui[ma].daGuiChu = true;
          luuThu(); // lỗi ghi trạng thái lúc này không được tính là lỗi gửi
        };
        if (goc.kenh === "telegram") {
          if (noiDung.trim()) for (const phan of catTin(noiDung)) await guiPhan(() => ch.mang.guiChu(token.leTan, goc.chatId, phan));
          for (const t of cacTep) await guiPhan(() => ch.mang.guiTep(token.leTan, goc.chatId, t.p, t.ten));
        } else if (goc.kenh === "discord") {
          // Gửi theo user id (mở lại kênh riêng với đúng người đó), không theo chat_id trong yêu cầu.
          if (noiDung.trim()) await guiPhan(() => ch.mang.guiDiscordChu(goc.nguoiGuiId, noiDung.toWellFormed()));
          for (const t of cacTep) await guiPhan(() => ch.mang.guiDiscordTep(goc.nguoiGuiId, t.p));
        } else if (goc.kenh === "web") {
          // Khách web luôn nhãn khach nên không bao giờ có file (đã chặn ở trên); chỉ gửi chữ vào đúng phiên.
          if (noiDung.trim()) await guiPhan(() => ch.mang.guiWebChu(goc.chatId, noiDung.toWellFormed()));
        } else if (goc.kenh === "email") {
          if (noiDung.trim()) await guiPhan(() => ch.mang.guiEmailChu(goc.chatId, noiDung.toWellFormed()));
          for (const t of cacTep) await guiPhan(() => ch.mang.guiEmailTep(goc.chatId, t.p));
        } else {
          if (noiDung.trim()) await guiPhan(() => ch.mang.guiIMessageChu(goc.chatId, noiDung.toWellFormed()));
          for (const t of cacTep) await guiPhan(() => ch.mang.guiIMessageTep(goc.chatId, t.p));
        }
      } catch (e) {
        const lyDo = che(e instanceof Error ? e.message : String(e)).slice(0, 300);
        const chacChuaGui = e instanceof LoiGui && e.chacChuaGui;
        const lan = (co(tt.thuLai, ma) ? tt.thuLai[ma].lan : 0) + 1;
        if (!daDi && chacChuaGui && lan <= GIOI_HAN.thuLaiToiDa) {
          tt.thuLai[ma] = { lan, luc: ch.bayGio() };
          delete tt.dangGui[ma];
          luuThu();
          ghiLog(`gui_di=${ma} ket_qua=loi_mang thu_lai=${lan}`);
          continue; // để lại trong gui-di, thử lại sau một lúc
        }
        await that(
          daDi ? `lỗi giữa chừng (${lyDo})` : chacChuaGui ? `lỗi khi gửi (${lyDo}), đã thử lại ${GIOI_HAN.thuLaiToiDa} lần` : `không chắc đã gửi được chưa (${lyDo})`,
          daDi ? "chu" : chacChuaGui ? "khong" : "co-the",
        );
        delete tt.dangGui[ma];
        delete tt.thuLai[ma];
        luuThu();
        continue;
      }
      // Thành công: dời file TRƯỚC (để không thể gửi lại), rồi mới sửa trạng thái.
      xongViec(ma, p);
      delete tt.dangGui[ma];
      delete tt.thuLai[ma];
      luuThu();
      ghiLog(`gui_di=${ma} loai=${goc.loai} ket_qua=da_gui tep=${cacTep.length}`);
      await baoPhucChac(
        `✅ Biên nhận: đã gửi cho ${nguoi.ten} (nhãn ${nguoi.nhan}, ${TEN_KENH[goc.kenh]}), mã ${ma}.\n\nNội dung đã gửi:\n${trich(noiDung)}` +
          (cacTep.length ? `\n\nFile đã gửi: ${cacTep.map((t) => ngan(t.ten, 80)).join(", ")}` : ""),
      );
    }
  }
  /** Dời thư sang da-gui/, yêu cầu gốc sang da-xu-ly/, xóa tep-gui/<mã>/ (7.2 bước 7). */
  function xongViec(ma: string, pGuiDi: string) {
    if (lstatSafe(pGuiDi)) diChuyen(pGuiDi, d.daGui);
    const pGoc = join(d.yeuCau, `${ma}.json`);
    if (lstatSafe(pGoc)) diChuyen(pGoc, d.daXuLy);
    try {
      xoaTepGui(ma);
    } catch {}
  }

  // ======================================================== 7.3 mã kết nối mới
  async function xuLyMaKetNoi() {
    let pending: Record<string, any> = {};
    try {
      const p = JSON.parse(readFileSync(join(d.leTan, "access.json"), "utf8"))?.pending;
      if (p && typeof p === "object") pending = p;
    } catch {
      return;
    }
    for (const [ma, p] of Object.entries(pending)) {
      if (!/^[0-9a-f]{6}$/i.test(ma) || co(tt.maKetNoiDaBao, ma)) continue;
      if (typeof p?.expiresAt === "number" && p.expiresAt < ch.bayGio()) continue; // đã hết hạn
      const id = typeof p?.senderId === "string" && /^\d{1,20}$/.test(p.senderId) ? p.senderId : "(không rõ)";
      const ok = await baoPhuc(
        `🔗 Có người xin kết nối với lễ tân.\nMã: ${ma}, Telegram ID: ${id}\n\n` +
          `Bạn hãy hỏi lại người đó qua điện thoại xem mã họ nhận có đúng không, rồi nhắn trợ lý riêng:\n` +
          `duyệt kết nối ${ma} cho <tên>, nhãn <nhãn>`,
      );
      if (ok) {
        tt.maKetNoiDaBao[ma] = ch.bayGio();
        ghiLog(`ma_ket_noi=da_bao`);
        luuThu();
      }
    }
    // Chỉ quên mã khi plugin đã bỏ nó khỏi pending.
    for (const ma of Object.keys(tt.maKetNoiDaBao)) if (!co(pending, ma)) delete tt.maKetNoiDaBao[ma];
  }

  // ======================================================== 7.4 dọn dẹp, giám sát
  function donDep() {
    if (ch.bayGio() - tt.donDepCuoi < 3600_000) return;
    tt.donDepCuoi = ch.bayGio();
    const cu = ch.bayGio() - GIOI_HAN.giuNgay * 86400_000;
    for (const thuMuc of [d.daGui, d.daXuLy, d.loi]) {
      for (const ten of lietKe(thuMuc)) {
        const p = join(thuMuc, ten);
        const st = lstatSafe(p);
        if (!st || st.mtimeMs >= cu) continue;
        if (ch.dryRun) ch.in(`[chạy thử] xóa ${basename(thuMuc)}/${ten}`);
        else if (st.isSymbolicLink() || !st.isDirectory()) unlinkSync(p);
        else rmSync(p, { recursive: true, force: true });
      }
    }
    for (const ma of lietKe(d.tepGui)) {
      const st = lstatSafe(join(d.tepGui, ma));
      const moCoi = !lstatSafe(join(d.yeuCau, `${ma}.json`)) && !lstatSafe(join(d.guiDi, `${ma}.json`));
      if (st && moCoi && st.mtimeMs < ch.bayGio() - 86400_000) xoaTepGui(ma);
    }
    // Quên các mã đã xử lý từ lâu.
    for (const [ma, v] of Object.entries(tt.daBao)) if (v.luc < cu && !lstatSafe(join(d.yeuCau, `${ma}.json`))) delete tt.daBao[ma];
    const ngay = Object.keys(tt.loiTheoNgay).sort();
    for (const n of ngay.slice(0, Math.max(0, ngay.length - 7))) delete tt.loiTheoNgay[n];
    luuThu();
  }

  async function tomTatBuoiSang() {
    const { gio, ngay } = ch.gioDiaPhuong(ch.bayGio());
    if (gio < 8 || tt.tomTatNgay === ngay) return;
    const homQua = ch.gioDiaPhuong(ch.bayGio() - 86400_000).ngay;
    const dangCho = lietKe(d.yeuCau).filter((t) => t.endsWith(".json")).length;
    const ok = await baoPhuc(`☀️ Bưu tá: ${dangCho} yêu cầu đang chờ, ${tt.loiTheoNgay[homQua] ?? 0} lỗi hôm qua.`);
    if (ok) {
      tt.tomTatNgay = ngay;
      luuThu();
    }
  }

  /** Kiểm tra lúc khởi động (7.4). Ném LoiDung nếu phải dừng. */
  async function khoiDong() {
    napTrangThai();
    idPhuc = docIdPhuc(); // sai thì ném LoiDung: không báo ai cả, vì không biết ai là Phúc
    token = { rieng: docToken(d.rieng), leTan: docToken(d.leTan) };
    await kiemThuMuc();
    const sua: string[] = [];
    const dungQuyen = (p: string, q: number) => {
      try {
        if ((statSync(p).mode & 0o777) !== q) {
          if (!ch.dryRun) chmodSync(p, q);
          sua.push(`${p.replace(homedir(), "~")} về ${q.toString(8)}`);
        }
      } catch {}
    };
    dungQuyen(ch.kenh, 0o700);
    for (const t of [d.rieng, d.leTan, d.imLeTan]) if (existsSync(join(t, ".env"))) dungQuyen(join(t, ".env"), 0o600);
    if (sua.length) await canhBao(`đã sửa quyền: ${sua.join("; ")}.`);
    ghiLog("khoi_dong=ok");
  }

  async function quet() {
    // Phúc có thể vừa đổi allowFrom: kiểm lại mỗi lượt. Khác đúng 1 ID thì dừng hẳn.
    let id = "";
    try {
      id = docIdPhuc();
    } catch {}
    if (id !== idPhuc) {
      // Báo cho ID đã kiểm lúc khởi động (vẫn giữ trong bộ nhớ), rồi dừng. Không gửi cho ID mới.
      await baoPhucChac(
        "🚨 Danh sách được nhắn (allowFrom) của bot riêng vừa thay đổi. Bưu tá DỪNG, không gửi gì nữa. Nếu không phải bạn đổi, có thể có người đang chen vào. Kiểm tra trên máy rồi chạy ~/tro-ly/scripts/khoi-dong.sh buu-ta.",
      );
      throw new LoiDung("allowFrom của bot riêng vừa thay đổi");
    }
    await kiemThuMuc();
    await guiLaiChoPhuc();
    await xuLyYeuCau();
    await xuLyGuiDi();
    await xuLyMaKetNoi();
    donDep();
    await tomTatBuoiSang();
  }

  return { khoiDong, quet, che, _trangThai: () => tt };
}

// ---------------------------------------------------------------- mạng thật

function boToken(s: string, token: string): string {
  return s.split(token).join("<token>").replace(/bot\d{5,}:[A-Za-z0-9_-]{20,}/g, "bot<token>");
}
/** Lỗi kết nối xảy ra TRƯỚC khi gửi được yêu cầu: chắc chắn tin chưa tới nơi. */
const LOI_CHUA_KET_NOI = /ConnectionRefused|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|FailedToOpenSocket|ENETUNREACH|EHOSTUNREACH|getaddrinfo|Unable to connect/i;
async function goiApi(token: string, phuongThuc: string, body: BodyInit, headers?: HeadersInit) {
  let r: Response;
  try {
    r = await fetch(`https://api.telegram.org/bot${token}/${phuongThuc}`, { method: "POST", body, headers, signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    const s = boToken(e instanceof Error ? `${e.name}: ${e.message} ${(e as any).code ?? ""}` : String(e), token);
    // Hết giờ hay đứt giữa chừng: có thể Telegram đã nhận rồi, không được thử lại.
    throw new LoiGui(s, LOI_CHUA_KET_NOI.test(s) && !/Timeout|Abort/i.test(s));
  }
  let j: any = null;
  try {
    j = await r.json();
  } catch {}
  if (r.ok && j?.ok === true) return;
  // Telegram đã trả lời rõ là lỗi (đọc được câu trả lời, ok: false). Lỗi phía người gọi (4xx, kể cả 429 gửi quá
  // nhanh): tin chắc chắn không được gửi, được thử lại. Lỗi phía máy chủ (5xx, theo mã HTTP hay error_code): không
  // biết Telegram đã gửi tin đi chưa, nên coi là không chắc.
  if (j && typeof j === "object" && j.ok === false) {
    const phiaMayChu = r.status >= 500 || Number(j.error_code) >= 500;
    throw new LoiGui(`Telegram trả lỗi ${r.status}: ${boToken(String(j.description ?? ""), token).slice(0, 200)}`, !phiaMayChu);
  }
  // Không đọc được câu trả lời (đứt giữa chừng, hết giờ lúc đang đọc, trang lỗi của máy trung gian): có thể
  // Telegram đã nhận tin rồi. Không chắc, nên không thử lại (thà báo Phúc "có thể đã gửi" còn hơn gửi hai lần).
  throw new LoiGui(`không đọc được câu trả lời của Telegram (HTTP ${r.status})`, false);
}
async function chayOsascript(kichBan: string[], args: string[]) {
  const p = Bun.spawn(["/usr/bin/osascript", ...kichBan.flatMap((d) => ["-e", d]), ...args], { stdout: "ignore", stderr: "pipe", env: { PATH: "/usr/bin:/bin" } });
  const hen = setTimeout(() => p.kill("SIGKILL"), 60_000);
  try {
    const loi = await new Response(p.stderr).text();
    // osascript lỗi: không biết Messages đã gửi hay chưa, nên coi là không chắc (không thử lại).
    if ((await p.exited) !== 0) throw new LoiGui(`osascript lỗi: ${loi.slice(0, 200)}`, false);
  } finally {
    clearTimeout(hen);
  }
}
async function chayGuiEmail(diaChi: string, text: string, tep?: string, lenh = "gui-email.ts") {
  const bun = process.execPath;
  const p = Bun.spawn([bun, `${homedir()}/tro-ly/le-tan-sdk/src/${lenh}`, diaChi, ...(tep ? [tep] : [])], {
    stdin: new TextEncoder().encode(text),
    stdout: "ignore",
    stderr: "pipe",
    env: { HOME: homedir(), PATH: "/usr/bin:/bin" },
  });
  const hen = setTimeout(() => p.kill("SIGKILL"), 60_000);
  try {
    const loi = await new Response(p.stderr).text();
    if ((await p.exited) !== 0) throw new LoiGui(`${lenh} lỗi: ${loi.slice(0, 200)}`, false);
  } finally {
    clearTimeout(hen);
  }
}
/** Token và địa chỉ trang dùng chung với kênh web của lễ tân (le-tan-sdk/src/chay.ts). Đọc mỗi lần gửi. */
function docWeb(): { url: string; token: string } {
  const p = `${homedir()}/.tro-ly-kenh/web-le-tan/.env`;
  let st;
  try {
    st = statSync(p);
  } catch {
    throw new LoiGui("chưa bật kênh web (thiếu ~/.tro-ly-kenh/web-le-tan/.env)", true);
  }
  if ((st.mode & 0o077) !== 0) throw new LoiGui("file token web phải có quyền 600", true);
  const token = readFileSync(p, "utf8").match(/^TRO_LY_WEB_TOKEN=([A-Za-z0-9_-]{32,128})\s*$/m)?.[1];
  if (!token) throw new LoiGui("file token web thiếu TRO_LY_WEB_TOKEN hợp lệ", true);
  const url = process.env.LE_TAN_WEB_URL ?? "http://127.0.0.1:8090";
  return { url, token };
}
async function guiWeb(phien: string, text: string) {
  if (!PHIEN_WEB.test(phien)) throw new LoiGui("mã phiên web không hợp lệ", true);
  const { url, token } = docWeb();
  let r: Response;
  try {
    r = await fetch(`${url}/noi-bo/tro-ly/phuc-tra`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ phien, noi_dung: text }),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    const s = (e instanceof Error ? `${e.name}: ${e.message} ${(e as any).code ?? ""}` : String(e)).split(token).join("***");
    throw new LoiGui(`trang web: ${s.slice(0, 200)}`, LOI_CHUA_KET_NOI.test(s) && !/Timeout|Abort/i.test(s));
  }
  if (r.ok) return;
  // 4xx: trang đã từ chối rõ ràng (sai phiên, phiên đã xoá, trang chưa có token), chắc chắn chưa ghi gì.
  // 5xx: không chắc trang đã ghi hay chưa.
  throw new LoiGui(
    r.status === 404 ? "trang web không nhận (phiên đã bị xoá, hoặc token của trang và bưu tá khác nhau)" : `trang web trả lỗi ${r.status}`,
    r.status < 500,
  );
}

export const MANG_THAT: Mang = {
  async guiWebChu(phien, text) {
    await guiWeb(phien, text);
  },
  async guiDiscordChu(userId, text) {
    await chayGuiEmail(userId, text, undefined, "gui-discord.ts");
  },
  async guiDiscordTep(userId, duongDan) {
    await chayGuiEmail(userId, "", duongDan, "gui-discord.ts");
  },
  async guiEmailChu(diaChi, text) {
    await chayGuiEmail(diaChi, text);
  },
  async guiEmailTep(diaChi, duongDan) {
    await chayGuiEmail(diaChi, "", duongDan);
  },
  async guiChu(token, chatId, text) {
    await goiApi(
      token,
      "sendMessage",
      // Không parse_mode: không ai chèn được định dạng hay đường link giả. Tắt xem trước đường link.
      JSON.stringify({ chat_id: chatId, text: text.toWellFormed(), link_preview_options: { is_disabled: true } }),
      { "content-type": "application/json" },
    );
  },
  async guiTep(token, chatId, duongDan, tenTep) {
    const f = new FormData();
    f.append("chat_id", chatId);
    f.append("document", new File([readFileSync(duongDan)], tenTep));
    await goiApi(token, "sendDocument", f);
  },
  // iMessage: nội dung, mã cuộc trò chuyện và đường dẫn đi qua argv, không nối vào mã AppleScript.
  async guiIMessageChu(chatGuid, text) {
    await chayOsascript(['on run argv', 'tell application "Messages" to send (item 2 of argv) to chat id (item 1 of argv)', "end run"], [chatGuid, text]);
  },
  async guiIMessageTep(chatGuid, duongDan) {
    await chayOsascript(
      ['on run argv', 'tell application "Messages" to send (POSIX file (item 2 of argv)) to chat id (item 1 of argv)', "end run"],
      [chatGuid, duongDan],
    );
  },
};
const mangChayThu = (inRa: (s: string) => void): Mang => ({
  async guiChu(_t, chatId, text) {
    inRa(`[chạy thử] gửi chữ tới ${chatId}:\n${text}\n---`);
  },
  async guiTep(_t, chatId, _p, ten) {
    inRa(`[chạy thử] gửi file "${ten}" tới ${chatId}`);
  },
  async guiIMessageChu(chatGuid, text) {
    inRa(`[chạy thử] gửi iMessage tới ${chatGuid}:\n${text}\n---`);
  },
  async guiIMessageTep(chatGuid, p) {
    inRa(`[chạy thử] gửi file iMessage "${basename(p)}" tới ${chatGuid}`);
  },
  async guiDiscordChu(id, text) {
    inRa(`[chạy thử] gửi Discord tới ${id}:\n${text}\n---`);
  },
  async guiDiscordTep(id, p) {
    inRa(`[chạy thử] gửi file Discord "${basename(p)}" tới ${id}`);
  },
  async guiEmailChu(diaChi, text) {
    inRa(`[chạy thử] gửi email tới ${diaChi}:\n${text}\n---`);
  },
  async guiEmailTep(diaChi, p) {
    inRa(`[chạy thử] gửi file email "${basename(p)}" tới ${diaChi}`);
  },
  async guiWebChu(phien, text) {
    inRa(`[chạy thử] gửi vào khung trò chuyện web ${phien}:\n${text}\n---`);
  },
});

// ---------------------------------------------------------------- chạy thật

if (import.meta.main) {
  const HOME = homedir();
  const dryRun = process.env.BUU_TA_DRY_RUN === "1";
  const motLan = process.argv.includes("--mot-lan");
  const inRa = (s: string) => process.stdout.write(s + "\n");
  const tz = "Asia/Ho_Chi_Minh";
  const ch: CauHinh = {
    hopThu: `${HOME}/tro-ly/hop-thu`,
    danhBa: `${HOME}/tro-ly/le-tan/danh-ba.json`,
    kenh: `${HOME}/.tro-ly-kenh`,
    nhatKyDir: `${HOME}/tro-ly/nhat-ky`,
    dryRun,
    mang: dryRun ? mangChayThu(inRa) : MANG_THAT,
    bayGio: () => Date.now(),
    gioDiaPhuong: (ms) => {
      const p = Object.fromEntries(
        new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
          .formatToParts(new Date(ms))
          .map((x) => [x.type, x.value]),
      );
      return { gio: Number(p.hour), ngay: `${p.year}-${p.month}-${p.day}` };
    },
    in: inRa,
  };
  const ghiLogTho = (dong: string) => {
    if (dryRun) return;
    try {
      appendFileSync(`${ch.nhatKyDir}/buu-ta.log`, `${new Date().toISOString()} ${dong}\n`, { mode: 0o600 });
    } catch {}
  };
  // Chỉ một bưu tá chạy cùng lúc. File khóa cũ trỏ tới tiến trình khác (số pid bị dùng lại) thì giành lại.
  const khoa = `${ch.nhatKyDir}/buu-ta.pid`;
  if (!dryRun) {
    try {
      const cu = Number(readFileSync(khoa, "utf8"));
      if (cu && cu !== process.pid) {
        const r = Bun.spawnSync(["/bin/ps", "-o", "command=", "-p", String(cu)], { stdout: "pipe", stderr: "ignore" });
        if (r.exitCode === 0 && r.stdout.toString().includes("buu-ta.ts")) {
          console.error("Bưu tá khác đang chạy, thoát.");
          ghiLogTho(`khoi_dong=tu_choi bưu tá khác đang chạy (pid ${cu})`);
          process.exit(1);
        }
      }
    } catch {}
    writeFileSync(khoa, String(process.pid), { mode: 0o600 });
  }
  const bt = taoBuuTa(ch);
  const dung = (e: unknown) => {
    const s = bt.che(e instanceof Error ? e.message : String(e));
    console.error(`BÁO ĐỘNG: bưu tá dừng: ${s}`);
    ghiLogTho(`BAO_DONG dung lydo=${s}`);
    process.exit(3);
  };
  try {
    await bt.khoiDong();
  } catch (e) {
    dung(e);
  }
  if (motLan) {
    try {
      await bt.quet();
    } catch (e) {
      dung(e);
    }
    process.exit(0);
  }
  let chay = true;
  for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.on(sig, () => (chay = false));
  while (chay) {
    try {
      await bt.quet();
    } catch (e) {
      if (e instanceof LoiDung) dung(e);
      // Lỗi khác: ghi lại rồi chạy tiếp lượt sau.
      ghiLogTho(`loi_luot ${bt.che(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
    }
    await Bun.sleep(2500);
  }
  try {
    unlinkSync(khoa);
  } catch {}
}

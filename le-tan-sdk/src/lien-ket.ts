// Một người, nhiều tài khoản: liên kết tài khoản Telegram, Discord, iMessage, email của cùng một người
// thành một danh tính.
//
// Danh tính là một dòng trong danh-ba.json (tài khoản chính, Phúc gắn nhãn một lần). Tài khoản khác của người đó
// tự liên kết: ở tài khoản đã có nhãn, nhắn "mã liên kết" để lấy mã dùng một lần (hết hạn sau 10 phút), rồi ở
// tài khoản mới nhắn "liên kết <mã>". Từ đó tài khoản mới dùng chung tên, nhãn, phiên trò chuyện, trí nhớ và phần
// tiền mỗi ngày với tài khoản chính. Phúc được báo mỗi lần có liên kết mới, và gỡ được bất cứ lúc nào.
//
// lien-ket.json do lễ tân ghi (chỉ khi người nhắn nhập đúng mã) và do trợ lý riêng sửa khi Phúc gỡ hay gộp tay.
// Mã chỉ nằm trong bộ nhớ của lễ tân, không ghi ra đĩa: khởi động lại thì mã cũ hết hiệu lực.

import { randomInt } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { Kenh } from "./kieu.ts";

export type MucLienKet = {
  /** Khoá "kênh:id" của tài khoản chính (dòng trong danh-ba.json). */
  goc: string;
  /** Lúc liên kết, ISO 8601. */
  luc: string;
};
export type FileLienKet = { ghi_chu: string; lien_ket: Record<string, MucLienKet> };

const GHI_CHU =
  'Do lễ tân tự ghi khi một người nhập đúng mã liên kết. Khoá: tài khoản phụ "kênh:id"; goc: tài khoản chính trong danh-ba.json. Gỡ một liên kết là xoá mục đó.';

/** Kênh được liên kết. Kênh web không có: ai cũng tự tạo được mã phiên trên trình duyệt. */
export const KENH_LIEN_KET: readonly Kenh[] = ["telegram", "imessage", "email", "discord"];

export function docLienKet(duongDan: string): FileLienKet {
  try {
    if (!existsSync(duongDan)) return { ghi_chu: GHI_CHU, lien_ket: {} };
    const d = JSON.parse(readFileSync(duongDan, "utf8"));
    const lk = d && typeof d.lien_ket === "object" && d.lien_ket && !Array.isArray(d.lien_ket) ? d.lien_ket : {};
    return { ghi_chu: GHI_CHU, lien_ket: lk };
  } catch {
    return { ghi_chu: GHI_CHU, lien_ket: {} };
  }
}

export function ghiLienKet(duongDan: string, f: FileLienKet): void {
  const tam = `${duongDan}.tam`;
  writeFileSync(tam, JSON.stringify({ ...f, ghi_chu: GHI_CHU }, null, 2) + "\n", { mode: 0o600 });
  renameSync(tam, duongDan);
}

/** Tách "kênh:id" (id có thể chứa dấu hai chấm, như guid iMessage). Kênh không hợp lệ thì undefined. */
export function tachKhoa(khoa: string): { kenh: Kenh; id: string } | undefined {
  const i = khoa.indexOf(":");
  if (i <= 0) return undefined;
  const kenh = khoa.slice(0, i) as Kenh;
  const id = khoa.slice(i + 1);
  if (!KENH_LIEN_KET.includes(kenh) || !id) return undefined;
  return { kenh, id };
}

/** Tài khoản chính mà tài khoản này đã liên kết tới, hoặc undefined. */
export function gocCua(duongDan: string, kenh: Kenh, id: string): string | undefined {
  if (!KENH_LIEN_KET.includes(kenh)) return undefined;
  const muc = docLienKet(duongDan).lien_ket[`${kenh}:${id}`];
  return muc && typeof muc.goc === "string" && tachKhoa(muc.goc) ? muc.goc : undefined;
}

// ---------------------------------------------------------------- mã liên kết (trong bộ nhớ)

/** Bảng chữ của mã: chữ thường và số, bỏ ký tự dễ nhầm (i, l, o, 0, 1). 31^6 ≈ 887 triệu mã. */
const CHU_MA = "abcdefghjkmnpqrstuvwxyz23456789";
export const DO_DAI_MA = 6;
export const MAU_MA_LIEN_KET = new RegExp(`^[${CHU_MA}]{${DO_DAI_MA}}$`);
export const MA_HET_HAN_PHUT = 10;
/** Mỗi tài khoản được nhập sai tối đa chừng này lần mỗi giờ; cả lễ tân tối đa SAI_TONG_MOI_GIO lần (chống dò mã). */
export const SAI_MOI_GIO = 5;
export const SAI_TONG_MOI_GIO = 30;

export type KetQuaDungMa = { ok: true; goc: string } | { ok: false; lyDo: "sai" | "thu-nhieu" };

export function taoKhoMa(bayGio: () => number = () => Date.now()) {
  const ma = new Map<string, { goc: string; han: number }>();
  const saiTk = new Map<string, number[]>();
  let saiTong: number[] = [];

  function don() {
    const now = bayGio();
    for (const [k, v] of ma) if (v.han <= now) ma.delete(k);
  }

  /** Mã mới cho tài khoản chính goc. Mã cũ chưa dùng của cùng người đó bị huỷ (mỗi người chỉ một mã còn hiệu lực). */
  function tao(goc: string): string {
    don();
    for (const [k, v] of ma) if (v.goc === goc) ma.delete(k);
    for (;;) {
      const m = Array.from({ length: DO_DAI_MA }, () => CHU_MA[randomInt(CHU_MA.length)]).join("");
      if (!ma.has(m)) {
        ma.set(m, { goc, han: bayGio() + MA_HET_HAN_PHUT * 60_000 });
        return m;
      }
    }
  }

  /** Tài khoản tk nhập mã m. Đúng thì mã bị xoá ngay (dùng một lần). */
  function dung(m: string, tk: string): KetQuaDungMa {
    don();
    const now = bayGio();
    const ds = (saiTk.get(tk) ?? []).filter((x) => now - x < 3600_000);
    saiTong = saiTong.filter((x) => now - x < 3600_000);
    if (ds.length >= SAI_MOI_GIO || saiTong.length >= SAI_TONG_MOI_GIO) return { ok: false, lyDo: "thu-nhieu" };
    const v = MAU_MA_LIEN_KET.test(m) ? ma.get(m) : undefined;
    if (!v) {
      ds.push(now);
      saiTk.set(tk, ds);
      saiTong.push(now);
      return { ok: false, lyDo: "sai" };
    }
    ma.delete(m);
    return { ok: true, goc: v.goc };
  }

  return { tao, dung, soMaConHan: () => (don(), ma.size) };
}

// ---------------------------------------------------------------- nhận lệnh trong tin nhắn

/** Bỏ dấu tiếng Việt, viết thường, gộp khoảng trắng, bỏ dấu câu: "Mã liên kết!" -> "ma lien ket". */
export function boDau(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type LenhLienKet = { loai: "lay-ma" } | { loai: "nhap-ma"; ma: string } | { loai: "go" };

/** Lệnh liên kết do chương trình tự xử lý (không gọi mô hình). Chỉ nhận khi cả tin đúng là lệnh. */
export function docLenhLienKet(noiDung: string): LenhLienKet | undefined {
  if (noiDung.length > 60) return undefined;
  const s = boDau(noiDung);
  if (/^(lay |xin |cho (minh|toi|em|con|anh|chi) |tao )?ma lien ket$/.test(s) || s === "lienket" || s === "link code") return { loai: "lay-ma" };
  if (/^(go|huy|bo) lien ket$/.test(s) || s === "unlink") return { loai: "go" };
  const m = /^(lien ket|lienket|link)( ma)? ([a-z0-9]{6})$/.exec(s);
  if (m) return { loai: "nhap-ma", ma: m[3] };
  return undefined;
}

export const TEN_KENH: Record<string, string> = { imessage: "iMessage", telegram: "Telegram", email: "email", discord: "Discord", web: "trang web" };

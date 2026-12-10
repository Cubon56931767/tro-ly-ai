// Đọc danh-ba.json (chỉ Phúc sửa, qua trợ lý riêng). Đọc lại mỗi tin, vì Phúc có thể vừa đổi nhãn.
// Đọc lỗi thì mọi người đều là khach (đóng chặt, không mở rộng quyền).

import { readFileSync } from "node:fs";
import { CAC_NHAN, type Kenh, type Nhan, type NguoiGui } from "./kieu.ts";
import { gocCua, tachKhoa } from "./lien-ket.ts";

/** Chuẩn hoá id để so khớp: email viết thường; số điện thoại bỏ khoảng trắng, dấu chấm, gạch, ngoặc. */
export function chuanHoaId(kenh: Kenh, id: string): string {
  const s = id.trim();
  if (kenh === "telegram" || kenh === "discord") return s;
  if (s.includes("@")) return s.toLowerCase();
  return s.replace(/[\s.()-]/g, "");
}

export function traNguoiGui(duongDan: string, kenh: Kenh, id: string, baoLoi: (s: string) => void = () => {}): NguoiGui {
  const khach: NguoiGui = { ten: "Người chưa có tên", nhan: "khach", coTrongDanhBa: false };
  // Khách trên trang web không đăng nhập: danh tính chỉ là mã phiên trong cookie, ai cũng tự tạo được.
  // Nên kênh web luôn là khach, kể cả khi danh bạ lỡ có mục kenh "web".
  if (kenh === "web") return { ...khach, ten: "Khách trên trang web" };
  let ds: unknown;
  try {
    ds = JSON.parse(readFileSync(duongDan, "utf8"))?.nguoi;
  } catch (e) {
    baoLoi(`không đọc được danh bạ: ${(e as Error).message}`);
    return khach;
  }
  if (!Array.isArray(ds)) {
    baoLoi("danh bạ thiếu mảng nguoi");
    return khach;
  }
  const can = chuanHoaId(kenh, id);
  const trung = ds.filter(
    (n) => n && typeof n === "object" && n.kenh === kenh && typeof n.id === "string" && chuanHoaId(kenh, n.id) === can,
  );
  if (trung.length !== 1) {
    if (trung.length > 1) baoLoi(`danh bạ có ${trung.length} mục trùng một người, xem như khach`);
    return khach;
  }
  const n = trung[0];
  const nhan: Nhan = (CAC_NHAN as readonly string[]).includes(n.nhan) ? n.nhan : "khach";
  const ten = typeof n.ten === "string" && n.ten.trim() ? n.ten.trim().slice(0, 60) : "Người chưa có tên";
  return { ten, nhan, coTrongDanhBa: true };
}

/**
 * Như traNguoiGui, thêm liên kết nhiều tài khoản (lien-ket.ts): tài khoản có dòng riêng trong danh bạ thì dùng dòng đó;
 * không có nhưng đã liên kết tới một tài khoản chính còn trong danh bạ thì dùng tên, nhãn của tài khoản chính,
 * và khoa là khoá của tài khoản chính (chung phiên, trí nhớ, phần tiền). Không có lienKet thì chỉ như traNguoiGui.
 */
export function traDanhTinh(
  danhBa: string,
  lienKet: string | undefined,
  kenh: Kenh,
  id: string,
  baoLoi: (s: string) => void = () => {},
): NguoiGui & { khoa: string } {
  const khoaTk = `${kenh}:${id}`;
  const rieng = traNguoiGui(danhBa, kenh, id, baoLoi);
  if (rieng.coTrongDanhBa || !lienKet || kenh === "web") return { ...rieng, khoa: khoaTk };
  const goc = gocCua(lienKet, kenh, id);
  const g = goc ? tachKhoa(goc) : undefined;
  if (!goc || !g || goc === khoaTk) return { ...rieng, khoa: khoaTk };
  const chinh = traNguoiGui(danhBa, g.kenh, g.id, baoLoi);
  // Tài khoản chính đã bị xoá khỏi danh bạ: liên kết không còn tác dụng, người này là khách như mọi người lạ.
  if (!chinh.coTrongDanhBa) return { ...rieng, khoa: khoaTk };
  return { ...chinh, khoa: goc, lienKet: true };
}

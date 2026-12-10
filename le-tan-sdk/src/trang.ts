// Lưu trang HTML lễ tân làm cho khách: bản riêng (gửi lại file) hoặc bản công khai (hoangphucle.com/trang-khach/<mã>).

import { randomInt } from "node:crypto";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const TRANG_TOI_DA = 500 * 1024;
const CHU = "abcdefghijklmnopqrstuvwxyz0123456789";

export function maTrang(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += CHU[randomInt(CHU.length)];
  return s;
}

export function kiemHtml(html: string): string | null {
  const s = html.trim();
  if (!s) return "trang trống";
  if (Buffer.byteLength(s) > TRANG_TOI_DA) return "trang quá 500 KB";
  if (!/^<!doctype html|^<html/i.test(s)) return "trang phải bắt đầu bằng <!DOCTYPE html>";
  // Trang không được dẫn ra ngoài (chống trang lừa đảo trỏ tới web giả) hay có ô mật khẩu.
  const ngoai = s.match(/(?:https?:)?\/\/(?!(?:hoangphucle\.com|www\.w3\.org)\b)[a-z0-9-]+(?:\.[a-z0-9-]+)+/i);
  if (ngoai) return `trang không được chứa đường link ra ngoài (${ngoai[0].slice(0, 60)}); viết chữ thường thay cho link`;
  if (/<input[^>]*type\s*=\s*["']?password/i.test(s)) return "trang không được có ô mật khẩu";
  return null;
}

/** Ghi file (tạm rồi đổi tên), trả về mã và đường dẫn. Tên file do chương trình đặt, không lấy từ mô hình. */
export function luuTrang(thuMuc: string, html: string): { ma: string; duongDan: string } {
  mkdirSync(thuMuc, { recursive: true, mode: 0o755 });
  let ma = maTrang();
  for (let i = 0; i < 5 && existsSync(join(thuMuc, `${ma}.html`)); i++) ma = maTrang();
  const duongDan = join(thuMuc, `${ma}.html`);
  const tam = join(thuMuc, `.${ma}.tam`);
  writeFileSync(tam, html.trim() + "\n", { mode: 0o644, flag: "wx" });
  renameSync(tam, duongDan);
  return { ma, duongDan };
}

export type ThongTinTrang = { ma: string; tieu_de: string; nguoi: string; nhan: string; kenh: string; luc: string };

/** Ghi <mã>.json cạnh trang công khai để trang /admin/trang-khach của hoangphucle.com biết ai nhờ, qua kênh nào, lúc nào.
 *  Trang công khai chỉ phát file .html, nên file này không lộ ra ngoài. Ghi hỏng thì bỏ qua: trang vẫn đăng bình thường. */
export function ghiThongTinTrang(thuMuc: string, thongTin: ThongTinTrang): void {
  const tam = join(thuMuc, `.${thongTin.ma}.json.tam`);
  writeFileSync(tam, JSON.stringify(thongTin) + "\n", { mode: 0o644, flag: "wx" });
  renameSync(tam, join(thuMuc, `${thongTin.ma}.json`));
}

// Ghi lại ai đã nhắn lễ tân, để Phúc biết mà gắn nhãn. Không lưu nội dung tin.

import { randomInt } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { TinVao } from "./kieu.ts";

export type MotNguoi = {
  kenh: string;
  id: string;
  nhanDang?: string;
  /** Mã ngắn (4 ký tự) in trên nút gắn nhãn; bot riêng tra mã này ra kênh, id, tên tạm. */
  ma?: string;
  /** Tên tạm an toàn để ghi vào danh bạ khi gắn nhãn bằng nút (Phúc đổi tên sau được). */
  tenTam?: string;
  lanDau: string;
  lanCuoi: string;
  soTin: number;
};
export type DanhSach = { ghi_chu: string; nguoi: Record<string, MotNguoi> };

const GHI_CHU = "Do lễ tân tự ghi: ai đã nhắn, qua kênh nào, lúc nào. Không có nội dung tin. Nhãn nằm ở danh-ba.json.";

export function docDanhSach(duongDan: string): DanhSach {
  try {
    if (!existsSync(duongDan)) return { ghi_chu: GHI_CHU, nguoi: {} };
    const d = JSON.parse(readFileSync(duongDan, "utf8"));
    return { ghi_chu: GHI_CHU, nguoi: d && typeof d.nguoi === "object" ? d.nguoi : {} };
  } catch {
    return { ghi_chu: GHI_CHU, nguoi: {} };
  }
}

/**
 * Cập nhật danh sách. Trả về mục của người này nếu đây là lần đầu họ nhắn (kèm mã nút gắn nhãn
 * nếu kênh hỗ trợ), hoặc false nếu không phải lần đầu hay ghi lỗi. Không bao giờ ném lỗi.
 */
export function ghiNguoiDaNhan(duongDan: string, tin: TinVao, luc: Date, baoLoi: (s: string) => void = () => {}): MotNguoi | false {
  try {
    // File này do trợ lý riêng (có quyền chạy lệnh) đọc, nên chỉ ghi id và @tên gồm ký tự an toàn.
    if (!ID_AN_TOAN.test(tin.nguoiGuiId)) {
      baoLoi(`nguoi-da-nhan: bỏ qua id có ký tự lạ (${tin.kenh})`);
      return false;
    }
    const ds = docDanhSach(duongDan);
    const khoa = `${tin.kenh}:${tin.nguoiGuiId}`;
    const cu = ds.nguoi[khoa];
    const gio = luc.toISOString();
    const nhanDang = tin.nhanDang && NHAN_DANG_AN_TOAN.test(tin.nhanDang) ? { nhanDang: tin.nhanDang } : {};
    let moi: MotNguoi | false = false;
    if (cu) {
      ds.nguoi[khoa] = { ...cu, lanCuoi: gio, soTin: (cu.soTin ?? 0) + 1, ...nhanDang };
    } else {
      const tenTam = tenTamAnToan(tin.kenh, tin.nguoiGuiId, tin.nhanDang);
      const ma = tenTam ? maMoi(ds) : undefined;
      moi = { kenh: tin.kenh, id: tin.nguoiGuiId, ...nhanDang, ...(ma && tenTam ? { ma, tenTam } : {}), lanDau: gio, lanCuoi: gio, soTin: 1 };
      ds.nguoi[khoa] = moi;
    }
    const tam = `${duongDan}.tam`;
    writeFileSync(tam, JSON.stringify(ds, null, 2) + "\n", { mode: 0o600 });
    renameSync(tam, duongDan);
    return moi;
  } catch (e) {
    baoLoi(`nguoi-da-nhan: ${(e as Error).message.slice(0, 200)}`);
    return false;
  }
}

const ID_AN_TOAN = /^[A-Za-z0-9@._%+-]{1,120}$/;
const NHAN_DANG_AN_TOAN = /^@?[A-Za-z0-9._-]{1,32}$/;

/** Bảng chữ của mã: chữ thường và số, bỏ các ký tự dễ nhầm (i, l, o, 0, 1). */
const CHU_MA = "abcdefghjkmnpqrstuvwxyz23456789";
export const MAU_MA = /^[a-hjkmnp-z2-9]{4}$/;

function maMoi(ds: DanhSach): string {
  const daCo = new Set(Object.values(ds.nguoi).map((n) => n?.ma));
  for (;;) {
    const ma = Array.from({ length: 4 }, () => CHU_MA[randomInt(CHU_MA.length)]).join("");
    if (!daCo.has(ma)) return ma;
  }
}

const TEN_KENH: Record<string, string> = { imessage: "iMessage", telegram: "Telegram", email: "email", discord: "Discord" };

/**
 * Tên tạm để ghi vào danh bạ khi gắn nhãn bằng nút, hoặc undefined nếu kênh không dùng nút
 * (kênh web) hay id có ký tự lạ. Telegram có nút từ khi lễ tân bản SDK nhận Telegram (9/12), không còn mã kết nối. Lấy từ @tên (hoặc phần trước @ của email)
 * nếu chỉ gồm chữ, số, . _ -; không thì "<kênh> <4 số cuối>". Không bao giờ chứa lời lệnh.
 */
export function tenTamAnToan(kenh: string, id: string, nhanDang?: string): string | undefined {
  const kenhTen = TEN_KENH[kenh];
  if (!kenhTen) return undefined;
  if (!/^[A-Za-z0-9@._+-]{1,80}$/.test(id)) return undefined;
  const sach = kenh === "email" ? id.split("@")[0] : (nhanDang ?? "").replace(/^@/, "");
  return /^[A-Za-z0-9._-]{2,32}$/.test(sach) ? sach : `${kenhTen} ${id.replace(/\D/g, "").slice(-4) || id.slice(0, 6)}`;
}

/** Chữ trên nút cho từng nhãn. Bot riêng đọc ngược lại bằng bảng này (xem rieng/CLAUDE.md). */
export const CHU_NUT: Record<string, string> = { khach: "Khách", than: "Thân", "tin-cay": "Tin cậy", "gia-dinh": "Gia đình" };

/**
 * Nút gắn nhãn cho tin báo người mới: bàn phím 2 x 2, mỗi nút chỉ có tên nhãn và mã ngắn,
 * ví dụ "Thân · k7f3". Bấm là gửi đúng chữ đó cho bot riêng; bot riêng tra mã trong
 * nguoi-da-nhan.json ra kênh, id, tên tạm, rồi vẫn xin Phúc bấm đồng ý trước khi sửa danh bạ.
 * Nút không chứa id hay lời lệnh nào, nên không thể dùng để chèn lệnh. Không có mã thì không có nút.
 */
export function nutGanNhan(ma?: string): string[][] {
  if (!ma || !MAU_MA.test(ma)) return [];
  const nut = (nhan: string) => `${CHU_NUT[nhan]} · ${ma}`;
  // Phúc chọn giữ đủ 4 nút (6/12). Với tin-cay, gia-dinh, bot riêng nhắc gọi điện kiểm tra người đó
  // trước khi bấm Đồng ý (chống kiểu lừa "mẹ đổi số mới, con gắn nhãn cho mẹ nhé").
  return [
    [nut("khach"), nut("than")],
    [nut("tin-cay"), nut("gia-dinh")],
  ];
}

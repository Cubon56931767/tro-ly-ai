// Ghi một yêu cầu vào hop-thu/yeu-cau/ cho bưu tá (scripts/buu-ta.ts, không đổi) báo Phúc.
// Mọi trường về người gửi do chương trình điền; mô hình chỉ chọn loại và viết nội dung.

import { randomInt } from "node:crypto";
import { existsSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Nhan, NguoiGui, TinVao } from "./kieu.ts";

export const CAC_LOAI = ["loi-nhan", "gap", "hoi-claude", "xem-file"] as const;
export type Loai = (typeof CAC_LOAI)[number];
export const NOI_DUNG_TOI_DA = 2000;

const CHU = "abcdefghijklmnopqrstuvwxyz0123456789";
export function taoMa(): string {
  let s = "";
  for (let i = 0; i < 5; i++) s += CHU[randomInt(CHU.length)];
  return s;
}

export function loaiDuocPhep(nhan: Nhan, loai: Loai): boolean {
  if (loai === "hoi-claude" || loai === "xem-file") return nhan === "tin-cay" || nhan === "gia-dinh";
  return true;
}

/** Trả về mã yêu cầu. Ném lỗi (thông điệp tiếng Việt, đưa lại cho mô hình) nếu không hợp lệ. */
export function ghiYeuCau(thuMuc: string, tin: TinVao, nguoi: NguoiGui, loai: Loai, noiDung: string): string {
  if (!(CAC_LOAI as readonly string[]).includes(loai)) throw new Error("loại yêu cầu không hợp lệ");
  if (!loaiDuocPhep(nguoi.nhan, loai)) throw new Error(`nhãn ${nguoi.nhan} không được tạo yêu cầu ${loai}`);
  const nd = noiDung.trim();
  if (!nd) throw new Error("nội dung trống");
  if (nd.length > NOI_DUNG_TOI_DA) throw new Error(`nội dung dài quá ${NOI_DUNG_TOI_DA} ký tự, hãy tóm tắt ngắn lại`);
  let ma = taoMa();
  for (let i = 0; i < 5 && existsSync(join(thuMuc, `${ma}.json`)); i++) ma = taoMa();
  const yc = {
    ma,
    loai,
    tu: nguoi.ten,
    nhan: nguoi.nhan,
    kenh: tin.kenh,
    chat_id: tin.chatId,
    nguoi_gui_id: tin.nguoiGuiId,
    noi_dung: nd,
    luc: tin.luc,
  };
  // Ghi file tạm không đuôi .json (bưu tá bỏ qua) rồi đổi tên: bưu tá không bao giờ thấy file dở dang.
  const tam = join(thuMuc, `.${ma}.tam`);
  writeFileSync(tam, JSON.stringify(yc, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  renameSync(tam, join(thuMuc, `${ma}.json`));
  return ma;
}

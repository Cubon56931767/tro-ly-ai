import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CauHinhLeTan } from "../src/le-tan.ts";

export function thuMucThu() {
  const goc = mkdtempSync(join(tmpdir(), "le-tan-thu-"));
  const yeuCau = join(goc, "yeu-cau");
  mkdirSync(yeuCau);
  const danhBa = join(goc, "danh-ba.json");
  writeFileSync(
    danhBa,
    JSON.stringify({
      ghi_chu: "thu",
      nguoi: [
        { ten: "Mẹ", kenh: "imessage", id: "+84 90 000 0001", nhan: "tin-cay" },
        { ten: "Bạn An", kenh: "telegram", id: "111", nhan: "than" },
        { ten: "Chị Bình", kenh: "telegram", id: "222", nhan: "khach" },
        { ten: "Nhãn lạ", kenh: "telegram", id: "333", nhan: "admin" },
        { ten: "Bố", kenh: "telegram", id: "444", nhan: "gia-dinh" },
      ],
    }),
  );
  writeFileSync(join(goc, "trang-thai.md"), "Phúc đang họp tới 5 giờ chiều.");
  writeFileSync(join(goc, "chia-se.md"), "Phúc học ở FTU.");
  writeFileSync(join(goc, "he-thong.md"), "HE THONG THU");
  const ch: CauHinhLeTan = {
    heThong: join(goc, "he-thong.md"),
    danhBa,
    trangThai: join(goc, "trang-thai.md"),
    chiaSe: join(goc, "chia-se.md"),
    yeuCau,
    thuMucTrong: goc,
    moHinh: "claude-opus-5-5",
    effort: "medium",
    tienMoiTinUsd: 0.5,
    tienMoiNgayUsd: 3,
    tienKhachMoiNgayUsd: 100,
    baoNguoiMoiMoiGio: 10,
    tinMoiGioMoiNguoi: 5,
    phienHetHanGio: 12,
    env: { HOME: goc },
    thuMucTrangRieng: join(goc, "trang-rieng"),
    thuMucTrangCongKhai: join(goc, "trang-cong-khai"),
    urlTrangCongKhai: "https://hoangphucle.com/trang-khach",
    trangMoiNgayMoiNguoi: 2,
    tienMoiTinThanUsd: 1.5,
    tienMoiTinGiaDinhUsd: 3,
    phienGiaDinhHetHanGio: 72,
    nguoiDaNhan: join(goc, "nguoi-da-nhan.json"),
    lienKet: join(goc, "lien-ket.json"),
  };
  return { goc, yeuCau, danhBa, ch };
}

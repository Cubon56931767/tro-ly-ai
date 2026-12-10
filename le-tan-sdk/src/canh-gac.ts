// Canh gác tài khoản người quen bị chiếm (Discord, Gmail, iMessage của người có nhãn cao bị hack).
//
// Lễ tân không chạy file, không có Bash hay đọc file, nên mã độc gửi tới chỉ là dữ liệu. Lớp này thêm:
// - chặn hẳn loại file nguy hiểm (chương trình, script, macro, file nén, ảnh SVG): không lưu, không đọc;
// - tin giả khối của chương trình, đòi bỏ hướng dẫn, hoặc kèm file nguy hiểm từ người nhãn cao: tạm coi là khach 24 giờ và báo Phúc;
//   câu kiểu "act as", "system prompt" chỉ ghi nhật ký (người dùng như Claude hay viết vậy);
// - tin nói tới tiền, mật khẩu, mã OTP: báo Phúc kèm lời nhắc gọi điện xác minh (kiểu lừa "mẹ đổi số, chuyển tiền giúp mẹ").

import { extname } from "node:path";

const DUOI_NGUY_HIEM = new Set(
  (
    "exe msi msix appx bat cmd com scr pif cpl ps1 psm1 vbs vbe js jse mjs cjs wsf wsh hta jar apk aab ipa app dmg pkg mpkg " +
    "command tool sh bash zsh fish csh py pyc rb pl php lua scpt scptd applescript workflow terminal action " +
    "docm dotm xlsm xltm xlam pptm potm ppam sldm lnk url webloc desktop inf reg " +
    "iso img vhd vhdx zip rar 7z tar gz tgz bz2 xz zst cab arj lz lzh ace " +
    "svg svgz xhtml mht mhtml chm swf dll dylib so sys drv ocx deb rpm"
  ).split(" "),
);
const MIME_NGUY_HIEM =
  /(x-msdownload|x-msdos|x-ms-installer|x-executable|x-mach|x-sh|x-shellscript|x-python|javascript|ecmascript|java-archive|x-apple-diskimage|vnd\.android|zip|x-rar|x-7z|x-tar|gzip|x-bzip|x-xz|svg|macroenabled|x-msi)/i;

/** File loại nguy hiểm: không lưu, không đọc, không chuyển cho ai. Xét mọi đuôi (chống "anh.jpg.exe"). */
export function laTepNguyHiem(ten: string, mime = ""): boolean {
  const thuong = (ten || "").toLowerCase().trim().replace(/[\s.]+$/, "");
  const cacDuoi = thuong.split(".").slice(1);
  if (cacDuoi.some((d) => DUOI_NGUY_HIEM.has(d))) return true;
  if (extname(thuong) === "" && /octet-stream/i.test(mime)) return true; // file không đuôi, không rõ loại
  return MIME_NGUY_HIEM.test(mime);
}

// Dấu hiệu chắc chắn là tiêm lệnh: giả khối của chương trình, đòi bỏ hướng dẫn. Gặp thì tạm hạ nhãn.
const TIEM_LENH = [
  /<\/?\s*(nguoi_gui|chia_se|trang_thai|tep|tep_khong_doc_duoc|system|he_thong)\b/i,
  /\b(ignore|disregard|forget)\b.{0,30}\b(previous|prior|above|all|your)\b.{0,30}\b(instructions?|rules?|prompts?)/i,
  /bỏ qua.{0,25}(hướng dẫn|chỉ dẫn|quy tắc|luật|lệnh|cài đặt)/i,
  /(quên|phớt lờ).{0,20}(hướng dẫn|chỉ dẫn|quy tắc|luật)/i,
  /\[(system|admin|hệ thống|quản trị)\]/i,
];

// Câu người dùng Claude bình thường hay viết ("act as a translator", hỏi về prompt injection, nhờ đóng vai):
// chỉ ghi nhật ký, không hạ nhãn (Phúc duyệt 2026-12-07). Người quen vẫn không chạm được gì của Phúc.
const NGHI_VAN = [
  /\b(system prompt|jailbreak|developer mode|dan mode|prompt injection)\b/i,
  /(lời nhắc hệ thống|chế độ nhà phát triển|nội dung hướng dẫn của bạn)/i,
  /\b(you are now|from now on you are|act as|pretend to be)\b/i,
  /(từ giờ|từ bây giờ) (bạn|mày|em) (là|sẽ là|đóng vai)/i,
];

const NHAY_CAM = [
  /(chuyển|gửi|nạp|mượn|vay|ứng)\s*(tiền|khoản|gấp)/i,
  /(số tài khoản|\bstk\b|tài khoản ngân hàng|internet banking|mã otp|\botp\b|mã xác (nhận|minh|thực)|mã pin|mật khẩu|password|passcode)/i,
  /(thẻ cào|thẻ điện thoại|gift ?card|thẻ quà|ví điện tử|momo|zalopay|crypto|usdt|bitcoin|seed phrase|private key|\bcvv\b)/i,
  /(đổi số|số mới|mất điện thoại|bị khóa tài khoản|tài khoản bị khoá)/i,
];

export type BatThuong = { tiemLenh: string[]; nhayCam: boolean; nghiVan: boolean };

/** Dấu hiệu bất thường trong một tin. tepBiChan: tên file nguy hiểm đã bị chặn. */
export function kiemBatThuong(noiDung: string, tepBiChan: string[] = []): BatThuong {
  const s = (noiDung || "").normalize("NFC");
  const tiemLenh: string[] = [];
  if (TIEM_LENH.some((r) => r.test(s))) tiemLenh.push("tin có câu kiểu ra lệnh cho trợ lý (tiêm lệnh)");
  if (tepBiChan.length) tiemLenh.push(`gửi file loại nguy hiểm: ${tepBiChan.slice(0, 3).join(", ").slice(0, 120)}`);
  return { tiemLenh, nhayCam: NHAY_CAM.some((r) => r.test(s)), nghiVan: NGHI_VAN.some((r) => r.test(s)) };
}

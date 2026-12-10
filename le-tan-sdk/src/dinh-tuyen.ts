// Định tuyến mô hình: tin đơn giản (hỏi han, trò chuyện, nhắn lại) chạy bằng mô hình rẻ (Haiku),
// chỉ việc thật sự nặng (làm trang, đọc PDF, nhiều file, bài dài cần suy luận) mới dùng mô hình mặc định (Sonnet).
//
// Phân loại bằng luật trong code (không tốn thêm lượt gọi AI). Luật để lọt thì mô hình rẻ tự xin chuyển
// bằng công cụ nho_mo_hinh_manh (xem le-tan.ts), nên sai một chiều (đánh giá thấp) chỉ tốn thêm một lượt Haiku ngắn.

import type { TepDinhKem } from "./kieu.ts";

export type MucViec = "nhe" | "nang";

/** Tin dài hơn ngần này ký tự coi là việc nặng (dán bài, đề, đoạn văn dài cần xử lý). */
export const DAI_NANG = 600;

/** Từ khoá báo việc nặng. So trên chữ thường, giữ dấu tiếng Việt. Ranh giới từ tính theo chữ Unicode
 * (\b của JavaScript chỉ hiểu chữ ASCII nên hỏng với "ôn", "đề"...). */
const MAU_NANG = [
  // Làm trang, tài liệu ôn tập
  "(làm|tạo|dựng|thiết kế|soạn|sửa|làm lại|cập nhật)\\s+(cho\\s+\\S+\\s+)?(một\\s+|cái\\s+|1\\s+)?(trang|web|website|html|thiệp|lịch|bảng|slide|bài thuyết trình|đề cương|tài liệu)",
  "trang\\s+(ôn|tóm tắt|web|html|học|tài liệu|công khai|riêng)",
  "(html|website|landing page|quiz|flashcard|thẻ ghi nhớ|trắc nghiệm|đề cương|ôn thi|ôn tập)",
  // Đọc file
  "(pdf|slide|file|tệp|giáo trình)",
  // Chạy mã, tệp văn phòng, biểu đồ (công cụ chay_ma chỉ có ở lượt nặng)
  "(excel|xlsx|csv|docx|pptx|powerpoint|biểu đồ|đồ thị|chạy code|chạy mã|thống kê)",
  // Suy luận dài, viết dài
  "(phân tích|so sánh|đánh giá|chứng minh|lập luận|suy luận|lập kế hoạch|kế hoạch chi tiết|giải chi tiết|giải thích chi tiết|từng bước|step by step)",
  "(viết|soạn)\\s+(giúp\\s+\\S+\\s+|cho\\s+\\S+\\s+)?(một\\s+|1\\s+)?(bài|tiểu luận|essay|báo cáo|thư|email|đơn|code|chương trình|đoạn văn|kịch bản)",
  "(code|lập trình|thuật toán|debug|sql|python|javascript)",
  "(giải|làm)\\s+(giúp\\s+\\S+\\s+)?(bài|đề|phương trình|hệ phương trình)",
  "(essay|analy[sz]e|compare|prove|write an?|summari[sz]e (this|the) (file|pdf|document))",
];
const TU_NANG = MAU_NANG.map((m) => new RegExp(`(?<![\\p{L}\\p{N}])${m}(?![\\p{L}\\p{N}])`, "u"));

/** Ảnh lẻ, file chữ nhỏ thì Haiku đọc được; PDF, nhiều file, file lớn thì nặng. */
function tepNang(tep: TepDinhKem[] | undefined): boolean {
  if (!tep?.length) return false;
  if (tep.length >= 2) return true;
  const f = tep[0];
  if (f.mime === "application/pdf" || /\.pdf$/i.test(f.ten)) return true;
  if (/\.(xlsx|xls|csv|docx|doc|pptx|ppt|odt|rtf)$/i.test(f.ten)) return true;
  if (!f.mime.startsWith("image/") && f.kichThuoc > 20 * 1024) return true;
  return false;
}

/** Phân loại một tin. Chỉ nhìn tin hiện tại; việc "đang dở" (mô hình mạnh vừa hỏi lại) do le-tan.ts xét thêm. */
export function phanLoaiTin(noiDung: string, tep?: TepDinhKem[]): { muc: MucViec; lyDo: string } {
  if (tepNang(tep)) return { muc: "nang", lyDo: "có file cần đọc" };
  const s = noiDung.normalize("NFC").toLowerCase();
  if (s.length > DAI_NANG) return { muc: "nang", lyDo: "tin dài" };
  for (const r of TU_NANG) {
    const m = s.match(r);
    if (m) return { muc: "nang", lyDo: `từ khoá "${m[0].trim()}"` };
  }
  return { muc: "nhe", lyDo: "tin ngắn, đơn giản" };
}

/** Câu trả lời của mô hình mạnh kết thúc bằng một câu hỏi (vd. "riêng tư hay công khai?"): tin kế tiếp là câu trả lời cho nó. */
export function dangHoiLai(traLoi: string): boolean {
  return /[?？]\s*["”')\]]?\s*$/.test(traLoi.trim());
}

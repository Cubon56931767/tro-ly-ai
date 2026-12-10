// Kiểu dùng chung cho lễ tân bản Agent SDK.

export const CAC_NHAN = ["khach", "than", "tin-cay", "gia-dinh"] as const;
export type Nhan = (typeof CAC_NHAN)[number];
export type Kenh = "telegram" | "imessage" | "email" | "discord" | "web";

/** Một tin nhắn đã được kênh kiểm tra: đúng một người gửi, cuộc trò chuyện riêng (không phải nhóm). */
export type TinVao = {
  kenh: Kenh;
  /** Telegram: user_id dạng chuỗi số. iMessage: số điện thoại +84... hoặc email Apple ID. Web: "web-<mã phiên>". */
  nguoiGuiId: string;
  /** Telegram: chat_id (với chat riêng bằng user_id). iMessage: guid cuộc trò chuyện "iMessage;-;<id>". */
  chatId: string;
  noiDung: string;
  /** Thời điểm tin đến, ISO 8601. */
  luc: string;
  /** Tin có ảnh, file, ghi âm... Nhãn khach: lễ tân không mở, chỉ nhờ viết lại bằng chữ. */
  coDinhKem: boolean;
  /** Tên hiển thị để Phúc nhận ra người lạ (Discord: @username). Không dùng để xác định quyền. */
  nhanDang?: string;
  /** File đính kèm đã nằm trên máy (iMessage). Chỉ nhãn than trở lên mới được đưa cho mô hình đọc. */
  tep?: TepDinhKem[];
  /** Tên các file loại nguy hiểm (chương trình, script, macro, file nén...) đã bị chặn, không lưu. */
  tepBiChan?: string[];
};

export type TepDinhKem = { duongDan: string; ten: string; mime: string; kichThuoc: number };

export type NguoiGui = {
  ten: string;
  nhan: Nhan;
  coTrongDanhBa: boolean;
  /** Khoá danh tính "kênh:id" của tài khoản chính: phiên, trí nhớ, phần tiền mỗi ngày dùng khoá này.
   * Tài khoản chưa liên kết thì là chính nó. Chỉ traDanhTinh điền. */
  khoa?: string;
  /** Tài khoản này là tài khoản phụ đã liên kết tới tài khoản chính khoa (lien-ket.ts). */
  lienKet?: boolean;
};

export type GuiTra = (kenh: Kenh, chatId: string, noiDung: string) => Promise<void>;
export type GuiTep = (kenh: Kenh, chatId: string, duongDan: string) => Promise<void>;

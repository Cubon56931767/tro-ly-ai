#!/usr/bin/env bun
// Báo động lên điện thoại Phúc (giai đoạn 5). KHÔNG có AI. Trạm canh và người giữ bưu tá gọi khi có chuyện.
// Chỉ nhận MỘT mã trong danh sách cố định bên dưới, và chỉ gửi đúng câu chữ cố định của mã đó, qua bot riêng,
// tới đúng một người: ID duy nhất trong allowFrom của bot riêng. Không đọc nội dung nào từ file khác.
// Chạy độc lập với bưu tá (không nạp buu-ta.ts), nên báo được cả khi bưu tá đã dừng hay hỏng.
//
// Chạy:  bun --config=/dev/null --no-env-file ~/tro-ly/scripts/bao-dong.ts <mã>
// Mã thoát: 0 đã gửi; 2 mã lạ; 3 không biết gửi cho ai hoặc không đọc được token; 4 gửi lỗi.
// Không bao giờ in token. Lỗi in ra đã được che token.

import { homedir } from "node:os";
import { join } from "node:path";
// Chỉ dùng telegram-chung.ts (nhỏ, ít sửa), KHÔNG dùng buu-ta.ts: buu-ta.ts có hỏng thì báo động vẫn chạy.
import { docToken, docIdPhucTu, cheToken, guiTinTelegram } from "./telegram-chung.ts";

export type GuiTin = { guiChu(token: string, chatId: string, text: string): Promise<void> };
const GUI_THAT: GuiTin = { guiChu: guiTinTelegram };

export const TIN: Record<string, string> = {
  "le-tan-khong-mo-duoc": "⚠️ Lễ tân không mở được. Trạm canh sẽ thử lại mỗi phút. Xem ~/tro-ly/nhat-ky/giu.log trên máy.",
  "rieng-khong-mo-duoc": "⚠️ Trợ lý riêng không mở được. Trạm canh sẽ thử lại mỗi phút. Xem ~/tro-ly/nhat-ky/giu.log trên máy.",
  "le-tan-tat-bat-ngo": "ℹ️ Lễ tân vừa tắt bất ngờ, trạm canh đã tự mở lại.",
  "rieng-tat-bat-ngo": "ℹ️ Trợ lý riêng vừa tắt bất ngờ, trạm canh đã tự mở lại.",
  "le-tan-ket-thuc":
    "ℹ️ Lễ tân đã tự kết thúc hội thoại (có thể do ai đó nhắn khó nghe hay dụ nó), nên không trả lời được ai. Trạm canh đã khởi động lại lễ tân.",
  "le-tan-khoi-dong-khi-ban":
    "ℹ️ Danh bạ hay luật của lễ tân vừa đổi nên lễ tân được khởi động lại, đúng lúc đang trả lời một người. Ai vừa nhắn mà chưa thấy trả lời thì cần nhắn lại.",
  "le-tan-chua-nhan-thay-doi":
    "⚠️ Danh bạ hay luật của lễ tân vừa đổi nhưng chưa áp dụng được: không có bản Claude Code đã kiểm để mở lại lễ tân, nên lễ tân vẫn dùng bản cũ. Nếu vừa hạ nhãn hay xóa ai, tắt lễ tân bằng ~/tro-ly/scripts/tat.sh le-tan cho tới khi sửa xong.",
  "buu-ta-bao-dong":
    "🚨 Bưu tá DỪNG vì báo động và sẽ không tự chạy lại. Xem ~/tro-ly/nhat-ky/buu-ta.log trên máy; sửa xong chạy ~/tro-ly/scripts/khoi-dong.sh buu-ta.",
  "buu-ta-chay-lai-lien-tuc":
    "⚠️ Bưu tá thoát lỗi và tự chạy lại liên tục (5 lần trong 10 phút). Tin nhắn có thể bị chậm. Xem ~/tro-ly/nhat-ky/buu-ta-loi.log trên máy.",
  "claude-ban-moi":
    "ℹ️ Máy vừa có Claude Code bản mới. Hai trợ lý và Claude đánh giá vẫn chạy bản đã kiểm tra. Muốn nâng cấp thì nhờ Claude Code chạy lại các phép kiểm tra rồi mới đổi.",
  "ban-da-kiem-mat":
    "⚠️ Không tìm thấy bản Claude Code đã kiểm tra trên máy. Lễ tân vẫn chạy phiên cũ (bỏ qua lần khởi động lại hằng ngày), nhưng nếu nó tắt thì sẽ không mở lại được. Cần kiểm tra với bản đang có rồi sửa ~/tro-ly/scripts/phien-ban-claude.",
  "telegram-ban-moi":
    "ℹ️ Plugin Telegram trên máy vừa đổi bản (tự cập nhật). Trợ lý sẽ dùng bản mới ở lần khởi động lại tới. Nên nhờ Claude Code chạy lại vài phép kiểm tra.",
  "tat-xong-het":
    "✅ Công tắc khẩn cấp: lễ tân và bưu tá đã tắt hẳn (đã kiểm lại). Trợ lý riêng tắt ngay sau tin này nên sẽ không trả lời nữa. Bật lại: chạy ~/tro-ly/scripts/khoi-dong.sh trên máy.",
  "tat-xong-rieng":
    "✅ Trợ lý riêng tắt ngay sau tin này (theo lệnh tat.sh rieng). Bật lại: chạy ~/tro-ly/scripts/khoi-dong.sh rieng trên máy.",
  "tat-canh-bao":
    "🚨 Công tắc khẩn cấp: sau khi tắt vẫn còn thứ đang chạy. Chạy lại tat.sh trên máy, hoặc khởi động lại máy. Xem ~/tro-ly/nhat-ky/giu.log.",
};

export async function bao(ma: string, kenh: string, mang: GuiTin): Promise<number> {
  if (!Object.hasOwn(TIN, ma)) return 2;
  const thuMuc = join(kenh, "telegram-rieng");
  let token: string, idPhuc: string;
  try {
    token = docToken(thuMuc);
    idPhuc = docIdPhucTu(thuMuc);
  } catch {
    return 3;
  }
  try {
    await mang.guiChu(token, idPhuc, TIN[ma]);
    return 0;
  } catch (e) {
    const s = cheToken(e instanceof Error ? e.message : String(e), token);
    process.stderr.write(`bao-dong ${ma}: gửi lỗi: ${s.slice(0, 200)}\n`);
    return 4;
  }
}

if (import.meta.main) {
  const ma = process.argv[2] ?? "";
  process.exit(await bao(ma, join(homedir(), ".tro-ly-kenh"), GUI_THAT));
}

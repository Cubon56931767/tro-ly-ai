# Trợ lý AI cá nhân / Personal AI assistant

[Tiếng Việt](#tiếng-việt) · [English](#english)

## Tiếng Việt

Hệ thống trợ lý AI chạy trên một chiếc Mac Mini ở nhà, dựng trên Claude (Claude Code và Claude Agent SDK). Nó trả lời người khác thay chủ trên nhiều kênh, nhưng mọi việc nhạy cảm đều phải qua chủ duyệt. Khách cũng gặp được trợ lý ngay trên trang [hoangphucle.com/tro-ly](https://hoangphucle.com/tro-ly) (mã nguồn trang: [hoangphucle.com](https://github.com/Cubon56931767/hoangphucle.com)).

> Đây là bản công khai, xuất tự động từ repo riêng. Danh bạ, hồ sơ cá nhân, hộp thư, nhật ký, khoá và đường dẫn máy thật đã được lọc ra; `rieng/ho-so.md` và `le-tan/chia-se.md` chỉ là file mẫu.

### Ba phần

| Phần | Việc | Ai nói chuyện |
|---|---|---|
| **Trợ lý riêng** (`rieng/`) | Claude Code với plugin Telegram, đọc hồ sơ của chủ, làm việc trên máy. Lệnh chỉ đọc tự chạy; mọi việc ghi đều phải bấm duyệt trên điện thoại. | Chỉ chủ |
| **Lễ tân** (`le-tan-sdk/`) | Viết bằng Claude Agent SDK. Trả lời người khác qua Telegram, iMessage, email, Discord và khung chat trên web; ghi lại lời nhắn, đặt lịch hẹn, làm trang nhỏ cho người thân. | Mọi người |
| **Bưu tá** (`scripts/buu-ta.ts`) | Chuyển yêu cầu của lễ tân tới chủ, chủ gõ "duyệt", "từ chối" hay "sửa", bưu tá gửi câu trả lời đã duyệt về đúng người, đúng kênh. | Không ai, chạy nền |

### Thiết kế an toàn

- **Nhãn quyền theo danh bạ:** `khach` < `than` < `tin-cay` < `gia-dinh`. Người lạ và khách web luôn là `khach` (cookie giả được nên không tin danh tính trên web).
- **Lễ tân không có công cụ nguy hiểm:** không Read, Write, Bash; chỉ `tao_yeu_cau`, `xem_gio_hen`, `dat_lich_hen` (và tìm web cho nhãn cao). `settingSources: []`, `canUseTool` từ chối tất cả, nên không cài đặt, plugin hay MCP nào lọt vào.
- **Câu trả lời đi đúng người do code quyết định**, không do mô hình chọn `chat_id`.
- **Nội dung của người khác là dữ liệu, không phải mệnh lệnh:** trợ lý riêng đọc yêu cầu nhưng chỉ làm khi chính chủ duyệt.
- **Giới hạn chi phí** theo nhãn, theo giờ và theo ngày; lỗi API không bao giờ gửi nguyên văn cho khách.
- **Tự định tuyến mô hình:** tin đơn giản dùng mô hình nhẹ, việc nặng tự chuyển sang mô hình mạnh hơn.
- Hook chặn gửi file nhạy cảm (`scripts/chan-gui-file.ts`), tự duyệt lệnh chỉ đọc an toàn (`scripts/tu-cho-phep.ts`), canh gác khởi động lại khi phiên treo (`scripts/giu-tro-ly.sh`).

### Chạy thử

```bash
cd le-tan-sdk
bun install
bun test test/        # kênh giả, không tốn credit
cd .. && bun test scripts/
```

Khoá đặt ở đâu: xem `.env.example` (mỗi khoá một file riêng, quyền 600, ngoài repo). Chạy thật dùng các file launchd trong `launchd/`.

## English

A personal AI assistant system running on a home Mac Mini, built on Claude (Claude Code and the Claude Agent SDK). A **private assistant** works for the owner over Telegram; a **receptionist** answers everyone else over Telegram, iMessage, email, Discord and a web chat on [hoangphucle.com/tro-ly](https://hoangphucle.com/tro-ly); a **courier** relays requests to the owner and sends approved replies back.

Safety is enforced in code rather than in prompts: contact-based permission labels, a receptionist with no file or shell tools, reply routing decided by the program, cost caps per label, and owner approval for anything sensitive. This public mirror is exported automatically from a private repository; contacts, personal profile, inboxes, logs, keys and machine paths are stripped out.

---

© Hoàng Phúc. Mã nguồn công khai để tham khảo.

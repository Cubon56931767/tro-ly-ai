# Lễ tân bản Agent SDK

Viết lại lễ tân (bản cũ: Claude Code trong tmux, gói Max, plugin Telegram) bằng Claude Agent SDK, tính tiền bằng API credit, thêm kênh iMessage. Bưu tá, hộp thư, danh bạ, nhãn quyền, trợ lý riêng giữ nguyên. Tóm tắt bản cũ: `../TOM-TAT-GOC.md`.

## Khác gì bản cũ
- Không có công cụ "reply" với chat_id. Câu trả lời cuối của mô hình do chương trình gửi cho đúng người vừa nhắn, nên chặn nhắn nhầm người nằm trong code (thay hook `chan-gui-file.ts`).
- Mỗi người một phiên riêng (giữ ngữ cảnh 12 giờ), hai khách không bao giờ chung một lượt (hết rủi ro ở TIEN-DO.md:91).
- Mô hình chỉ thấy đúng một công cụ `tao_yeu_cau` (cộng `WebSearch` cho nhãn than, tin-cay). Không Read, Write, Bash. Danh bạ, trạng thái, chia-se do chương trình đọc rồi đưa vào tin; khách không có chia-se.
- `settingSources: []`, `strictMcpConfig`, `permissionMode: dontAsk`, `canUseTool` từ chối tất cả: không cài đặt, CLAUDE.md, plugin hay MCP nào lọt vào.
- Mô hình: tự định tuyến (src/dinh-tuyen.ts). Tin đơn giản của người thân trở lên dùng Haiku (LE_TAN_MO_HINH_NHE) trên phiên riêng "#nhe"; việc nặng (làm trang, PDF, nhiều file, bài dài, suy luận) dùng Sonnet (LE_TAN_MO_HINH). Haiku thấy việc vượt sức thì gọi nho_mo_hinh_manh, chương trình chạy lại tin bằng Sonnet. Người lạ luôn Haiku; nhắn "opus" thì Opus 30 phút (LE_TAN_MO_HINH_MANH). LE_TAN_TU_DINH_TUYEN=0 để tắt.
- Trang (tao_trang): mặc định bọc vào khung src/khung-trang.ts, mô hình chỉ viết nội dung. PDF có chữ được trích chữ (unpdf) trước khi gửi mô hình.
- Giới hạn mỗi tin: khach 0,5 USD, than 1,5, tin-cay 3, gia-dinh 5; 20 tin mỗi người mỗi giờ. Không giới hạn theo ngày (đặt `LE_TAN_TIEN_NGAY` nếu muốn có). Hết ngân sách thì trả lời mẫu và báo Phúc một lần.
- Lỗi API (key sai, hết credit) không bao giờ được gửi nguyên văn cho khách.

## Thử
```
npm install
npm test          # 24 phép thử, kênh giả, không tốn credit
npm run kiem      # kiểm tra kiểu
```

## Cài lên Mac mini (chưa làm, cần Phúc đồng ý)
1. Phúc tự tạo file key (không dán key vào chat):
   `mkdir -p ~/.tro-ly-kenh/anthropic && nano ~/.tro-ly-kenh/anthropic/.env && chmod 600 ~/.tro-ly-kenh/anthropic/.env`
   nội dung một dòng `ANTHROPIC_API_KEY=sk-ant-...`
2. Tạo một bot Telegram thử bằng BotFather, ghi token vào `~/.tro-ly-kenh/telegram-le-tan-sdk/.env` (`TELEGRAM_BOT_TOKEN=...`, quyền 600). Bot thật của lễ tân cũ vẫn chạy song song, không đụng tới.
3. Chép thư mục này sang `~/tro-ly/le-tan-sdk`, chạy `bun install`, `bun test`, rồi `bun src/chay.ts` và nhắn bot thử.
4. Khi Phúc thấy ổn: tắt lễ tân cũ, trỏ `LE_TAN_TELEGRAM` sang `~/.tro-ly-kenh/telegram-le-tan`, chạy bằng launchd.

## iMessage
- Cần Apple ID riêng cho lễ tân, đăng nhập Messages trên Mac mini, và cấp Full Disk Access cho chương trình chạy lễ tân (bun, hoặc trình khởi chạy launchd), vì phải đọc `~/Library/Messages/chat.db`.
- Chỉ nhận cuộc trò chuyện 1-1, dịch vụ iMessage (không SMS), bỏ qua tin mình gửi và tapback. Lần chạy đầu bắt đầu từ tin mới nhất, không trả lời lịch sử.
- Người được nhắn thêm vào `~/tro-ly/le-tan/danh-ba.json` với `kenh: "imessage"`, `id` là số `+84...` hoặc email Apple ID của họ. Người lạ vẫn được trả lời ở mức khach (giống Telegram).
- Bật bằng `LE_TAN_KENH=telegram,imessage`.

## Web (hoangphucle.com/tro-ly)
- Khách nhắn ở trang web; trang (personal-site, `trang/hoi_tro_ly.py`) giữ tin, lễ tân hỏi trang 2 giây một lần qua `http://127.0.0.1:8090/noi-bo/tro-ly/*` (đổi bằng `LE_TAN_WEB_URL`) với token riêng, không qua Internet. Code: `src/kenh-web.ts`.
- Khách web luôn là nhãn `khach` (danh tính chỉ là mã phiên trong cookie, `src/danh-ba.ts` không tra danh bạ cho kênh này), dùng Haiku, chung trần tiền người lạ mỗi ngày. Tin của họ có thêm khối `<thong_tin_cong_khai>`: những gì trang đã công khai về Phúc (CV, du học, nghiên cứu, liên hệ, các trang), lấy từ `/noi-bo/tro-ly/gioi-thieu`, giữ 10 phút.
- Không báo "người mới" và không ghi `nguoi-da-nhan.json` cho kênh web (mỗi trình duyệt một mã mới). Lời nhắn, việc gấp vẫn qua `tao_yeu_cau` và bưu tá. "duyệt <mã>" ở trợ lý riêng chạy như mọi kênh: bưu tá đưa câu trả lời vào khung trò chuyện của khách (`POST /noi-bo/tro-ly/phuc-tra`, cùng token trong `~/.tro-ly-kenh/web-le-tan/.env`), hiện dưới tên Phúc. Phúc vẫn trả lời thẳng được ở https://hoangphucle.com/admin/tro-ly.
- **Hẹn gặp** (mọi kênh, cần kênh web bật để có token): công cụ `xem_gio_hen` và `dat_lich_hen` (src/le-tan.ts) gọi `/noi-bo/tro-ly/hen/trong` và `/noi-bo/tro-ly/hen/dat`. Trang kiểm giờ như form /hen rồi báo Phúc trên Telegram kèm nút Nhận, Từ chối. Tên người trong danh bạ, nhãn và kênh do chương trình điền; người lạ phải cho tên, khách web phải cho email hoặc số điện thoại. Mỗi tin một lịch, mỗi người 2 lịch mỗi ngày (`HEN_MOI_NGUOI_MOI_NGAY`); trang có thêm trần chung 5 mỗi giờ, 15 mỗi ngày.
- Bật: trên Mac Mini chạy `cd ~/personal-site && .venv/bin/python bat_tro_ly_web.py` (tạo token, ghi `.env` của trang và `~/.tro-ly-kenh/web-le-tan/.env`), thêm `web` vào `LE_TAN_KENH` (file launchd đã có), khởi động lại trang và lễ tân. Thiếu file token thì kênh web tự tắt, các kênh khác vẫn chạy.

## Tệp
- `he-thong.md`: lời dặn hệ thống (chuyển từ `le-tan/CLAUDE.md`).
- `src/le-tan.ts`: lõi. `src/danh-ba.ts`, `src/yeu-cau.ts`: danh bạ và ghi yêu cầu cho bưu tá.
- `src/kenh-telegram.ts`, `src/kenh-imessage.ts`, `src/kenh-email.ts`, `src/kenh-discord.ts`, `src/kenh-web.ts`: các kênh. `src/chay.ts`: chạy thật.
- Dữ liệu chạy: `~/.le-tan-sdk/` (nhật ký, phiên, offset), quyền 700.

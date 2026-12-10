// Gửi một email từ hộp thư lễ tân. Bưu tá gọi khi Phúc duyệt kết quả cho người nhắn qua email.
// Dùng: bun src/gui-email.ts <người nhận> [đường dẫn file]   (nội dung chữ đọc từ stdin)
// Mật khẩu đọc từ ~/.tro-ly-kenh/email-le-tan/.env, không bao giờ in ra.

import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import nodemailer from "nodemailer";

function loi(s: string): never {
  console.error(`LỖI: ${s}`);
  process.exit(1);
}

const [nguoiNhan, tep] = process.argv.slice(2);
if (!nguoiNhan || !/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(nguoiNhan)) loi("người nhận không hợp lệ");
const p = join(homedir(), ".tro-ly-kenh", "email-le-tan", ".env");
if ((statSync(p).mode & 0o077) !== 0) loi(`${p} phải có quyền 600`);
const s = readFileSync(p, "utf8");
const diaChi = s.match(/^EMAIL_DIA_CHI=(\S+@\S+)\s*$/m)?.[1];
const matKhau = s.match(/^EMAIL_MAT_KHAU=([a-zA-Z ]{16,19})\s*$/m)?.[1]?.replace(/ /g, "");
if (!diaChi || !matKhau) loi("thiếu EMAIL_DIA_CHI hoặc EMAIL_MAT_KHAU");
const chu = readFileSync(0, "utf8");

const smtp = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: diaChi, pass: matKhau } });
try {
  await smtp.sendMail({
    from: { name: "Trợ lý AI của Phúc", address: diaChi },
    to: nguoiNhan,
    subject: "Trợ lý AI của Phúc",
    text: chu.trim() || "File đính kèm từ trợ lý AI của Phúc.",
    headers: { "Auto-Submitted": "auto-replied" },
    ...(tep ? { attachments: [{ filename: basename(tep), path: tep }] } : {}),
  });
} catch (e) {
  loi(`gửi email lỗi: ${(e as Error).message.slice(0, 200)}`);
}

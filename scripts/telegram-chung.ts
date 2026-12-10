// Phần Telegram dùng chung cho bưu tá (buu-ta.ts) và báo động (bao-dong.ts). Chỉ dùng thư viện chuẩn.
// Giữ file này nhỏ và ít sửa: báo động phải chạy được cả khi buu-ta.ts đang hỏng.
// Không bao giờ in hay ghi token. Mọi lỗi trả ra đều đã che token.

import { readFileSync } from "node:fs";
import { basename, join } from "node:path";

export class LoiDung extends Error {} // dừng hẳn (báo động)

/** Đọc token bot từ <thuMuc>/.env. Sai định dạng hay không có thì ném LoiDung. */
export function docToken(thuMuc: string): string {
  const m = readFileSync(join(thuMuc, ".env"), "utf8").match(/^TELEGRAM_BOT_TOKEN=([0-9]{6,12}:[A-Za-z0-9_-]{30,})\s*$/m);
  if (!m) throw new LoiDung(`không đọc được token trong ${basename(thuMuc)}/.env`);
  return m[1];
}

export function allowFrom(thuMuc: string): string[] {
  try {
    const a = JSON.parse(readFileSync(join(thuMuc, "access.json"), "utf8"));
    return Array.isArray(a?.allowFrom) ? a.allowFrom.filter((x: unknown) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/**
 * ID của Phúc: allowFrom của bot riêng phải có đúng MỘT mục, và mục đó là chuỗi số. Đọc mảng gốc (không lọc):
 * một mục thêm dạng số hay dạng khác vẫn được plugin gửi lời xin phép tới, nên cũng phải báo động.
 * Sai thì ném LoiDung (không biết chắc ai là Phúc).
 */
export function docIdPhucTu(thuMucRieng: string): string {
  let a: unknown;
  try {
    a = JSON.parse(readFileSync(join(thuMucRieng, "access.json"), "utf8"))?.allowFrom;
  } catch {
    a = undefined;
  }
  if (!Array.isArray(a) || a.length !== 1 || typeof a[0] !== "string" || !/^\d{1,20}$/.test(a[0])) {
    throw new LoiDung(`allowFrom của bot riêng có ${Array.isArray(a) ? a.length : 0} mục (phải đúng 1 ID dạng chuỗi số)`);
  }
  return a[0];
}

/** Che token trong một chuỗi lỗi. */
export function cheToken(s: string, token: string): string {
  return (token ? s.split(token).join("<token>") : s).replace(/bot\d{5,}:[A-Za-z0-9_-]{20,}/g, "bot<token>");
}

/** Gửi một tin chữ (không parse_mode, không xem trước đường link). Ném lỗi (đã che token) nếu không được. */
export async function guiTinTelegram(token: string, chatId: string, text: string): Promise<void> {
  let r: Response;
  try {
    r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: text.toWellFormed(), link_preview_options: { is_disabled: true } }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    throw new Error(cheToken(e instanceof Error ? e.message : String(e), token));
  }
  if (!r.ok) throw new Error(`Telegram trả lỗi ${r.status}`);
}

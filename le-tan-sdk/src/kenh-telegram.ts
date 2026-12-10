// Kênh Telegram của lễ tân: tự đọc tin bằng getUpdates (thay plugin Telegram) và gửi trả bằng sendMessage.
// Chỉ nhận chat riêng (private) từ người thật; bỏ qua nhóm, kênh, bot. Không bao giờ in hay ghi token.

import { readFileSync } from "node:fs";
import type { TinVao } from "./kieu.ts";

export function docTokenEnv(duongDanEnv: string): string {
  const m = readFileSync(duongDanEnv, "utf8").match(/^TELEGRAM_BOT_TOKEN=([0-9]{6,12}:[A-Za-z0-9_-]{30,})\s*$/m);
  if (!m) throw new Error("không đọc được TELEGRAM_BOT_TOKEN");
  return m[1];
}

export function cheToken(s: string, token: string): string {
  return token ? s.split(token).join("***") : s;
}

/** Chuyển một update của Telegram thành TinVao, hoặc null nếu phải bỏ qua. */
export function docUpdate(u: any): TinVao | null {
  const m = u?.message;
  if (!m || m.chat?.type !== "private" || !m.from || m.from.is_bot) return null;
  if (String(m.chat.id) !== String(m.from.id)) return null;
  const chu = typeof m.text === "string" ? m.text : typeof m.caption === "string" ? m.caption : "";
  const coDinhKem = !!(m.photo || m.document || m.voice || m.audio || m.video || m.video_note || m.sticker || m.animation || m.contact || m.location);
  if (!chu && !coDinhKem) return null;
  return {
    kenh: "telegram",
    nguoiGuiId: String(m.from.id),
    chatId: String(m.chat.id),
    noiDung: chu,
    luc: new Date((m.date ?? Date.now() / 1000) * 1000).toISOString(),
    coDinhKem,
    // @tên Telegram để Phúc nhận ra người lạ và làm tên tạm trên nút gắn nhãn. Không dùng để xác định quyền.
    ...(typeof m.from.username === "string" && /^[A-Za-z0-9_]{3,32}$/.test(m.from.username) ? { nhanDang: `@${m.from.username}` } : {}),
  };
}

/** Số đầu của token (id của bot), để mỗi bot có file offset riêng: đổi bot thì không bỏ sót tin vì offset của bot cũ. */
export function idBot(token: string): string {
  return token.split(":")[0];
}

export function taoTelegram(token: string, fetchFn: typeof fetch = fetch) {
  async function goi(phuongThuc: string, than: unknown, timeoutMs = 40_000): Promise<any> {
    try {
      const r = await fetchFn(`https://api.telegram.org/bot${token}/${phuongThuc}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(than),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const j: any = await r.json();
      if (!j.ok) throw new Error(`${phuongThuc}: ${j.error_code} ${j.description}`);
      return j.result;
    } catch (e) {
      throw new Error(cheToken((e as Error).message, token));
    }
  }
  return {
    /** Đợi tin mới (long poll 25 giây). Trả về tin và offset kế tiếp. */
    async layTin(offset: number): Promise<{ tin: TinVao[]; offset: number }> {
      const ds: any[] = await goi("getUpdates", { offset, timeout: 25, allowed_updates: ["message"] });
      let moi = offset;
      const tin: TinVao[] = [];
      for (const u of ds) {
        moi = Math.max(moi, u.update_id + 1);
        const t = docUpdate(u);
        if (t) tin.push(t);
      }
      return { tin, offset: moi };
    },
    /** nut: bàn phím trả lời một lần, mỗi phần tử là một hàng nút; bấm là gửi đúng chữ trên nút. */
    async gui(chatId: string, text: string, nut?: string[][]) {
      const hang = (nut ?? []).filter((h) => h.length);
      const banPhim = hang.length
        ? {
            reply_markup: {
              keyboard: hang.map((h) => h.map((t) => ({ text: t.slice(0, 40) }))),
              one_time_keyboard: true,
              resize_keyboard: true,
              input_field_placeholder: "Chọn nhãn",
            },
          }
        : {};
      await goi("sendMessage", { chat_id: chatId, text: text.toWellFormed(), link_preview_options: { is_disabled: true }, ...banPhim }, 20_000);
    },
  };
}

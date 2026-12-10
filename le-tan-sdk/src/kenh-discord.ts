// Kênh Discord: bot lễ tân chỉ nhận tin nhắn riêng (DM). Tin trong server hay nhóm bị bỏ qua.
// Người gửi được xác định bằng user id do Discord cấp (không giả được), nhãn tra theo id đó trong danh bạ.
// File đính kèm chỉ tải từ máy chủ của Discord (cdn.discordapp.com, media.discordapp.net).

import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { ChannelType, Client, GatewayIntentBits, Partials, type Message } from "discord.js";
import { laTepNguyHiem } from "./canh-gac.ts";
import type { TepDinhKem, TinVao } from "./kieu.ts";

export const DISCORD_TOI_DA = 1900;
const MAY_CHU_TEP = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
const TEP_TOI_DA = 25 * 1024 * 1024;

/** Discord chỉ cho 2000 ký tự mỗi tin. */
export function catDiscord(s: string, n = DISCORD_TOI_DA): string[] {
  const ra: string[] = [];
  let con = s.trim();
  while (con.length > n) {
    let cat = con.lastIndexOf("\n", n);
    if (cat < n / 2) cat = con.lastIndexOf(" ", n);
    if (cat < n / 2) cat = n;
    ra.push(con.slice(0, cat).trim());
    con = con.slice(cat).trim();
  }
  if (con) ra.push(con);
  return ra;
}

export function urlTepHopLe(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && MAY_CHU_TEP.has(u.hostname);
  } catch {
    return false;
  }
}

function tenAnToan(ten: string, i: number): string {
  const s = basename(ten || `tep-${i}`).replace(/[^\p{L}\p{N}._ -]/gu, "_").replace(/^\.+/, "").slice(0, 100);
  return s || `tep-${i}`;
}

type TinDiscord = {
  id: string;
  author: { id: string; bot: boolean; username: string };
  channelId: string;
  channelType: number;
  content: string;
  createdAt: Date;
  attachments: { url: string; name: string; contentType: string | null; size: number }[];
};

/** Đổi một tin Discord thành tin vào, hoặc null nếu bỏ qua (bot, không phải DM, trống). Không tải file. */
export function docTinDiscord(m: TinDiscord, botId: string): TinVao | null {
  if (m.author.bot || m.author.id === botId) return null;
  if (m.channelType !== ChannelType.DM) return null;
  const noiDung = m.content.trim().slice(0, 6000);
  if (!noiDung && !m.attachments.length) return null;
  return {
    kenh: "discord",
    nguoiGuiId: m.author.id,
    chatId: m.channelId,
    noiDung,
    luc: m.createdAt.toISOString(),
    coDinhKem: m.attachments.length > 0,
    nhanDang: `@${m.author.username}`,
  };
}

async function taiTep(m: TinDiscord, thuMuc: string, baoLoi: (s: string) => void): Promise<TepDinhKem[]> {
  const ra: TepDinhKem[] = [];
  const noi = join(thuMuc, m.id);
  for (const [i, a] of m.attachments.slice(0, 10).entries()) {
    if (laTepNguyHiem(a.name, a.contentType ?? "")) continue; // đã ghi vào tepBiChan, không tải
    if (!urlTepHopLe(a.url) || a.size > TEP_TOI_DA) {
      baoLoi(`discord: bỏ file ${i} (địa chỉ lạ hoặc quá 25 MB)`);
      continue;
    }
    try {
      const r = await fetch(a.url, { redirect: "error", signal: AbortSignal.timeout(60_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const du = Buffer.from(await r.arrayBuffer());
      if (du.length > TEP_TOI_DA) throw new Error("quá 25 MB");
      mkdirSync(noi, { recursive: true, mode: 0o700 });
      const ten = tenAnToan(a.name, i);
      const duongDan = join(noi, `${i}-${ten}`);
      writeFileSync(duongDan, du, { mode: 0o600 });
      ra.push({ duongDan, ten, mime: a.contentType ?? "", kichThuoc: du.length });
    } catch (e) {
      baoLoi(`discord: không tải được file ${i}: ${(e as Error).message.slice(0, 100)}`);
    }
  }
  return ra;
}

/** duocTaiTep: chỉ tải file của người có nhãn than trở lên (người lạ gửi file không tốn đĩa, mạng). */
export function taoDiscord(
  token: string,
  thuMucTep: string,
  nhan: (t: TinVao) => void,
  baoLoi: (s: string) => void,
  duocTaiTep: (id: string) => boolean = () => false,
) {
  mkdirSync(thuMucTep, { recursive: true, mode: 0o700 });
  const client = new Client({
    intents: [GatewayIntentBits.DirectMessages],
    partials: [Partials.Channel], // cần để nhận DM đầu tiên của một người
  });
  client.on("messageCreate", async (msg: Message) => {
    try {
      const m: TinDiscord = {
        id: msg.id,
        author: { id: msg.author.id, bot: msg.author.bot, username: msg.author.username },
        channelId: msg.channelId,
        channelType: msg.channel.type,
        content: msg.content ?? "",
        createdAt: msg.createdAt,
        attachments: [...msg.attachments.values()].map((a) => ({ url: a.url, name: a.name, contentType: a.contentType, size: a.size })),
      };
      const t = docTinDiscord(m, client.user?.id ?? "");
      if (!t) return;
      const chan = m.attachments.filter((x) => laTepNguyHiem(x.name, x.contentType ?? "")).map((x) => x.name.slice(0, 100));
      if (chan.length) t.tepBiChan = chan;
      if (m.attachments.length && duocTaiTep(m.author.id)) {
        const tep = await taiTep(m, thuMucTep, baoLoi);
        if (tep.length) t.tep = tep;
      }
      nhan(t);
    } catch (e) {
      baoLoi(`discord: lỗi đọc tin: ${(e as Error).message.slice(0, 200)}`);
    }
  });
  client.on("error", (e) => baoLoi(`discord lỗi: ${e.message.slice(0, 200)}`));

  async function kenhDM(chatId: string) {
    const c = await client.channels.fetch(chatId);
    if (!c || c.type !== ChannelType.DM) throw new Error("không phải tin nhắn riêng");
    return c;
  }
  return {
    batDau: () => client.login(token),
    async gui(chatId: string, text: string) {
      const c = await kenhDM(chatId);
      for (const phan of catDiscord(text)) await c.send({ content: phan, allowedMentions: { parse: [] } });
    },
    async guiTep(chatId: string, duongDan: string) {
      const c = await kenhDM(chatId);
      await c.send({ files: [duongDan], allowedMentions: { parse: [] } });
    },
  };
}

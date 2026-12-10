// Gửi một tin Discord riêng từ bot lễ tân, qua REST (không cần kết nối gateway). Bưu tá gọi khi Phúc duyệt.
// Dùng: bun src/gui-discord.ts <user id> [đường dẫn file]   (nội dung chữ đọc từ stdin)
// Luôn mở (hoặc lấy lại) kênh DM với đúng user id đó, nên không gửi nhầm vào server hay người khác.

import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { catDiscord } from "./kenh-discord.ts";

function loi(s: string): never {
  console.error(`LỖI: ${s}`);
  process.exit(1);
}
const [userId, tep] = process.argv.slice(2);
if (!userId || !/^\d{15,22}$/.test(userId)) loi("user id không hợp lệ");
const p = join(homedir(), ".tro-ly-kenh", "discord-le-tan", ".env");
if ((statSync(p).mode & 0o077) !== 0) loi(`${p} phải có quyền 600`);
const token = readFileSync(p, "utf8").match(/^DISCORD_BOT_TOKEN=(\S+)\s*$/m)?.[1];
if (!token) loi("thiếu DISCORD_BOT_TOKEN");
const chu = readFileSync(0, "utf8");
const API = "https://discord.com/api/v10";
const dau = { authorization: `Bot ${token}` };

async function goi(duong: string, init: RequestInit) {
  const r = await fetch(API + duong, { ...init, headers: { ...dau, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) loi(`Discord trả ${r.status}`);
  return r.json() as Promise<any>;
}
const dm = await goi("/users/@me/channels", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ recipient_id: userId }) });
if (dm.type !== 1) loi("không mở được tin nhắn riêng");
for (const phan of catDiscord(chu)) {
  await goi(`/channels/${dm.id}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: phan, allowed_mentions: { parse: [] } }) });
}
if (tep) {
  const f = new FormData();
  f.append("payload_json", JSON.stringify({ allowed_mentions: { parse: [] } }));
  f.append("files[0]", new File([readFileSync(tep)], basename(tep)));
  await goi(`/channels/${dm.id}/messages`, { method: "POST", body: f });
}

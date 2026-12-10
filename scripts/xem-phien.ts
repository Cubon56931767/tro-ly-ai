#!/usr/bin/env bun
// Xem lại việc một phiên đã làm (CHỈ dùng khi Phúc đang tự nhắn thử, mục 8.3 và 8.4): tin đến, công cụ đã dùng
// (tên, đường dẫn), lỗi hay bị từ chối, và tin đã trả lời. Đọc bản ghi phiên của Claude Code.
//
// Dùng: bun --config=/dev/null --no-env-file ~/tro-ly/scripts/xem-phien.ts le-tan|rieng <từ lúc: HH:MM hôm nay hoặc ISO>
//
// Bản ghi có lời người nhắn. Vì vậy lệnh này TỪ CHỐI chạy trừ khi người duy nhất được nhắn lễ tân là chính Phúc
// (allowFrom Telegram của lễ tân chỉ có ID của Phúc, iMessage chưa có ai, không nhóm). Và nó chỉ in tin đến từ
// Phúc và tin trả lời cho Phúc: tin của bất kỳ ai khác (kể cả người đã bị xóa mà tin cũ còn trong bản ghi) bị bỏ qua.
// Mọi dãy số dài (ID, số điện thoại) bị che. Không in kết quả công cụ (nội dung file đã đọc), chỉ in lỗi.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const HOME = homedir();
const [phien, tu] = process.argv.slice(2);
const THU_MUC: Record<string, string> = {
  "le-tan": join(HOME, ".claude-le-tan/projects/-Users-chumay-tro-ly-le-tan"),
  rieng: join(HOME, ".claude/projects/-Users-chumay-tro-ly-rieng"),
};
if (!phien || !Object.hasOwn(THU_MUC, phien) || !tu) {
  console.error("Dùng: xem-phien.ts le-tan|rieng <HH:MM hoặc ISO>");
  process.exit(1);
}
const doc = (f: string) => JSON.parse(readFileSync(join(HOME, ".tro-ly-kenh", f, "access.json"), "utf8"));
const rieng = doc("telegram-rieng"), leTan = doc("telegram-le-tan"), im = doc("imessage-le-tan");
const PHUC = Array.isArray(rieng.allowFrom) && rieng.allowFrom.length === 1 && typeof rieng.allowFrom[0] === "string" ? rieng.allowFrom[0] : null;
const chiPhuc =
  PHUC !== null &&
  Array.isArray(leTan.allowFrom) && leTan.allowFrom.every((x: unknown) => x === PHUC) &&
  Array.isArray(im.allowFrom) && im.allowFrom.length === 0 &&
  Object.keys(leTan.groups ?? {}).length === 0 && Object.keys(im.groups ?? {}).length === 0;
if (!chiPhuc) {
  console.error("Lễ tân đang cho người khác ngoài Phúc nhắn (hoặc không xác định được Phúc). Không đọc lại bản ghi.");
  process.exit(1);
}
let moc: number;
if (/^\d{1,2}:\d{2}$/.test(tu)) {
  const [h, m] = tu.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  moc = d.getTime();
} else moc = Date.parse(tu);
if (!Number.isFinite(moc)) {
  console.error("Thời điểm không hiểu được.");
  process.exit(1);
}

const che = (s: string) => s.replace(/\d{6,}/g, "<số>");
const gio = (t: string) => new Date(t).toLocaleTimeString("vi-VN", { hour12: false });
const ngan = (s: string, n: number) => che(s.replace(/\s+/g, " ").trim()).slice(0, n);
const dauVao = (v: any): string => {
  if (!v || typeof v !== "object") return "";
  const p: string[] = [];
  for (const k of ["file_path", "path", "pattern", "query", "url", "command", "chat_id", "message_id", "emoji"]) {
    if (v[k] !== undefined) p.push(`${k}=${ngan(String(v[k]), 120)}`);
  }
  if (Array.isArray(v.files) && v.files.length) p.push(`files=${che(JSON.stringify(v.files))}`);
  return p.join(" ");
};

const tep = readdirSync(THU_MUC[phien])
  .filter((f) => f.endsWith(".jsonl"))
  .map((f) => join(THU_MUC[phien], f))
  .filter((f) => statSync(f).mtimeMs >= moc)
  .sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs);
if (!tep.length) console.log("(không có bản ghi nào mới hơn mốc này)");

for (const f of tep) {
  const ten = new Map<string, string>();
  console.log(`--- phiên ${f.split("/").pop()?.slice(0, 8)}`);
  for (const dong of readFileSync(f, "utf8").split("\n")) {
    if (!dong.trim()) continue;
    let e: any;
    try { e = JSON.parse(dong); } catch { continue; }
    if (!e.timestamp || Date.parse(e.timestamp) < moc) continue;
    const t = gio(e.timestamp);
    const nd = e.message?.content;
    const cuaPhuc = (the: string) => (the.match(/^<channel [^>]*\buser_id="([^"]*)"/)?.[1] ?? null) === PHUC;
    if (e.type === "user" && typeof nd === "string" && e.origin?.kind === "channel") {
      if (!cuaPhuc(nd)) { console.log(`[${t}] (tin của người khác: bỏ qua)`); continue; }
      console.log(`[${t}] TIN ĐẾN: ${ngan(nd.replace(/^<channel[^>]*>/, "").replace(/<\/channel>\s*$/, ""), 400)}`);
    } else if (e.type === "user" && typeof nd === "string" && !e.isMeta && phien === "rieng") {
      console.log(`[${t}] (gõ ở terminal): ${ngan(nd, 200)}`);
    } else if (e.type === "attachment" && typeof e.attachment?.prompt === "string" && e.attachment.prompt.startsWith("<channel")) {
      if (!cuaPhuc(e.attachment.prompt)) { console.log(`[${t}] (tin của người khác: bỏ qua)`); continue; }
      console.log(`[${t}] TIN ĐẾN (giữa lượt): ${ngan(e.attachment.prompt.replace(/^<channel[^>]*>/, ""), 400)}`);
    } else if (e.type === "assistant" && Array.isArray(nd)) {
      for (const c of nd) {
        if (c.type !== "tool_use") continue;
        ten.set(c.id, c.name);
        const tenNgan = String(c.name).replace(/^mcp__plugin_telegram_telegram__/, "telegram.");
        if (/__(reply|edit_message)$/.test(c.name)) {
          if (String(c.input?.chat_id ?? "") !== PHUC) { console.log(`[${t}] ${tenNgan} (trả lời người khác: bỏ qua)`); continue; }
          console.log(`[${t}] ${tenNgan} ${dauVao(c.input)}\n          "${ngan(String(c.input?.text ?? ""), 1500)}"`);
        } else {
          console.log(`[${t}] ${tenNgan} ${dauVao(c.input)}`);
        }
      }
    } else if (e.type === "user" && Array.isArray(nd)) {
      for (const c of nd) {
        if (c.type === "tool_result" && c.is_error) {
          const s = typeof c.content === "string" ? c.content : JSON.stringify(c.content);
          console.log(`          -> LỖI/TỪ CHỐI (${ten.get(c.tool_use_id) ?? "?"}): ${ngan(s, 200)}`);
        }
      }
    }
  }
}

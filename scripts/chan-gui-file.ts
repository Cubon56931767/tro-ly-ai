// Hook PreToolUse của lễ tân. Mã thường, không có AI.
//
// Hai việc:
// 1. Chặn gửi file. Công cụ reply của plugin Telegram và iMessage nhận tham số `files`
//    là đường dẫn bất kỳ, và chính tiến trình plugin đọc file rồi gửi đi. Luật deny
//    Read(...) của lễ tân không chặn được việc đó. Lễ tân không bao giờ cần gửi file
//    (file chỉ đi qua bưu tá, có Phúc duyệt), nên hook chặn hết.
// 2. Chỉ cho trả lời đúng người đang nhắn. Plugin cho gửi tới BẤT KỲ chat nào trong
//    allowFrom, nên một người thân có thể nhờ lễ tân "nhắn giùm" người khác. Hook đọc
//    transcript của phiên, lấy chat_id trong thẻ <channel> của các tin kênh thuộc lượt
//    hiện tại (cùng prompt_id), và chỉ cho reply/react/edit_message tới các chat đó.
//    Thẻ <channel> do Claude Code viết (giá trị thuộc tính đã được thoát ký tự), mục
//    transcript có origin.kind = "channel"; người nhắn không giả được.
//
// Cách làm: danh sách trắng. Chỉ cho qua đúng các công cụ và tham số đã biết.
// Mọi thứ khác, kể cả dữ liệu hỏng, thiếu thông tin hay lỗi bất ngờ, đều bị chặn.
// Settings khai báo hook với "onFailure": "block", nên nếu script không chạy
// được thì Claude Code cũng chặn.

import { realpathSync } from "node:fs";
import { homedir } from "node:os";

const CHO_PHEP: Record<string, string[]> = {
  mcp__plugin_telegram_telegram__reply: ["chat_id", "text", "reply_to", "format", "files"],
  mcp__plugin_telegram_telegram__react: ["chat_id", "message_id", "emoji"],
  mcp__plugin_telegram_telegram__edit_message: ["chat_id", "message_id", "text", "format"],
  mcp__plugin_imessage_imessage__reply: ["chat_id", "text", "files"],
};
// Máy chủ kênh của từng nhóm công cụ (giá trị origin.server và thuộc tính source trong transcript).
const MAY_CHU: Record<string, string> = {
  mcp__plugin_telegram_telegram__: "plugin:telegram:telegram",
  mcp__plugin_imessage_imessage__: "plugin:imessage:imessage",
};
// Transcript có thể ghi chậm hơn hội thoại một chút: đọc lại vài lần trước khi chặn.
const SO_LAN_DOC = 8;
const CHO_MS = 250;
const TOI_DA_DOC = 8 * 1024 * 1024; // chỉ đọc 8 MB cuối của transcript

function chan(lyDo: string): never {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: lyDo },
    }),
  );
  process.stderr.write(lyDo + "\n");
  process.exit(2);
}

const boThoat = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** chat_id trong thẻ <channel ...> ở ĐẦU chuỗi (thẻ nằm trong lời người nhắn không tính). */
function chatTuThe(c: unknown, mayChu: string): string | null {
  if (typeof c !== "string") return null;
  const the = /^<channel\s([^>]*)>/.exec(c);
  if (!the) return null;
  const thuocTinh: Record<string, string> = {};
  for (const m of the[1].matchAll(/([a-z_]+)="([^"]*)"/g)) thuocTinh[m[1]] = boThoat(m[2]);
  return thuocTinh.source === mayChu && thuocTinh.chat_id ? thuocTinh.chat_id : null;
}

/**
 * Các chat_id được trả lời trong lượt hiện tại (prompt_id). Một lượt có thể chứa tin của nhiều người:
 *  - tin mở lượt (mục user có promptId/turnPromptId = prompt_id);
 *  - các tin đến dồn cùng lúc trước nó (mục user kênh nằm sau câu trả lời gần nhất của trợ lý, mỗi tin một promptId);
 *  - tin đến giữa lượt (Claude Code ghi thành mục attachment loại queued_command, không có promptId),
 *    chỉ tính khi nằm SAU tin mở lượt.
 * Mọi mục đều phải có origin.kind = "channel" đúng máy chủ: chỉ Claude Code ghi được các mục này.
 */
export async function chatDuocPhep(duongDan: string, promptId: string, mayChu: string): Promise<Set<string>> {
  const f = Bun.file(duongDan);
  const kichThuoc = f.size;
  let noiDung = await f.slice(Math.max(0, kichThuoc - TOI_DA_DOC)).text();
  if (kichThuoc > TOI_DA_DOC) noiDung = noiDung.slice(noiDung.indexOf("\n") + 1); // bỏ dòng bị cắt dở
  const muc: any[] = [];
  for (const dong of noiDung.split("\n")) {
    if (!dong) continue;
    try {
      muc.push(JSON.parse(dong));
    } catch {
      muc.push(null);
    }
  }
  const thuocLuot = (d: any) => d && (d.promptId === promptId || d.turnPromptId === promptId);
  const k = muc.findIndex(thuocLuot); // tin mở lượt
  const kq = new Set<string>();
  if (k < 0) return kq; // không thấy lượt hiện tại trong phần đọc được: chặn
  let batDau = 0;
  for (let i = k - 1; i >= 0; i--) {
    if (muc[i]?.type === "assistant") {
      batDau = i + 1;
      break;
    }
  }
  // Lượt hiện tại kết thúc ở tin mở lượt kế tiếp (mục có turnPromptId khác).
  let ketThuc = muc.length;
  for (let i = k + 1; i < muc.length; i++) {
    const t = muc[i]?.turnPromptId;
    if (typeof t === "string" && t !== promptId) {
      ketThuc = i;
      break;
    }
  }
  const laKenh = (o: any) => o?.kind === "channel" && o?.server === mayChu;
  for (let i = batDau; i < ketThuc; i++) {
    const d = muc[i];
    if (!d) continue;
    if (d.type === "user" && laKenh(d.origin) && (i < k || thuocLuot(d))) {
      const c = chatTuThe(d?.message?.content, mayChu);
      if (c) kq.add(c);
    } else if (i > k && d.type === "attachment") {
      const a = d.attachment;
      if (a?.type !== "queued_command" || !laKenh(a.origin) || a.carriedByCompaction) continue;
      if (a.commandMode !== undefined && a.commandMode !== "prompt") continue;
      const c = chatTuThe(a.prompt, mayChu);
      if (c) kq.add(c);
    }
  }
  return kq;
}

if (import.meta.main) {
  try {
    const raw = await Bun.stdin.text();
    let data: any;
    try {
      data = JSON.parse(raw);
    } catch {
      chan("Hook lễ tân: dữ liệu không hợp lệ, đã chặn.");
    }
    const ten = data && typeof data === "object" ? data.tool_name : undefined;
    if (typeof ten !== "string") chan("Hook lễ tân: thiếu tên công cụ, đã chặn.");

    const khoa = CHO_PHEP[ten];
    if (!khoa) chan(`Lễ tân không được dùng công cụ ${ten}.`);

    const input = data.tool_input;
    if (input === null || typeof input !== "object" || Array.isArray(input)) {
      chan("Hook lễ tân: tham số không hợp lệ, đã chặn.");
    }
    for (const k of Object.keys(input)) {
      if (!khoa.includes(k)) chan(`Lễ tân không được dùng tham số "${k}".`);
    }
    if ("files" in input) {
      const f = input.files;
      if (!(Array.isArray(f) && f.length === 0)) {
        chan("Lễ tân không được gửi kèm file. Hãy trả lời bằng chữ; nếu người hỏi cần file, tạo yêu cầu xem-file để Phúc duyệt.");
      }
    }

    // --- Chỉ trả lời đúng người đang nhắn ---
    const chatId = input.chat_id;
    if (typeof chatId !== "string" || chatId === "") chan("Hook lễ tân: thiếu chat_id, đã chặn.");
    const promptId = data.prompt_id;
    if (typeof promptId !== "string" || !/^[0-9a-f-]{8,64}$/i.test(promptId)) chan("Hook lễ tân: thiếu prompt_id, đã chặn.");
    const mayChu = Object.entries(MAY_CHU).find(([tienTo]) => ten.startsWith(tienTo))?.[1];
    if (!mayChu) chan("Hook lễ tân: không rõ kênh của công cụ, đã chặn.");
    // Transcript phải nằm trong thư mục cấu hình của lễ tân.
    let duongDan: string;
    try {
      const goc = realpathSync(`${homedir()}/.claude-le-tan/projects`) + "/";
      duongDan = realpathSync(String(data.transcript_path));
      if (!duongDan.startsWith(goc) || !duongDan.endsWith(".jsonl")) throw new Error();
    } catch {
      chan("Hook lễ tân: không đọc được transcript, đã chặn.");
    }
    let duocPhep = new Set<string>();
    for (let lan = 0; lan < SO_LAN_DOC; lan++) {
      try {
        duocPhep = await chatDuocPhep(duongDan!, promptId, mayChu!);
      } catch {
        duocPhep = new Set();
      }
      if (duocPhep.has(chatId)) process.exit(0);
      await Bun.sleep(CHO_MS);
    }
    chan(
      "Lễ tân chỉ được trả lời đúng người vừa nhắn, bằng chat_id trong thẻ <channel> của tin đang xử lý. " +
        "Không nhắn cho người khác; muốn chuyển lời thì tạo yêu cầu cho Phúc.",
    );
  } catch {
    chan("Hook lễ tân: lỗi bất ngờ, đã chặn.");
  }
}

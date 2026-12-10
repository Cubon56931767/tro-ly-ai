// Kênh iMessage của lễ tân: đọc ~/Library/Messages/chat.db (cần Full Disk Access cho chương trình chạy lễ tân)
// và gửi bằng osascript (nội dung đi qua argv, không nối vào mã AppleScript).
// Chỉ nhận: cuộc trò chuyện 1-1 (style 45), dịch vụ iMessage (không SMS), không phải tin mình gửi.

import { execFile } from "node:child_process";
import { homedir } from "node:os";
import type { TepDinhKem, TinVao } from "./kieu.ts";

export type Dong = {
  ROWID: number;
  text: string | null;
  attributedBody: Uint8Array | null;
  date: number | bigint;
  handle: string;
  chat_guid: string;
  cache_has_attachments: number;
};

export type MoCsdl = (duongDan: string) => { all(sql: string, ...thamSo: unknown[]): Dong[]; get(sql: string): any; close(): void };

export const SQL_TIN_MOI = `
SELECT m.ROWID, m.text, m.attributedBody, m.date, h.id AS handle, c.guid AS chat_guid, m.cache_has_attachments
FROM message m
JOIN handle h ON h.ROWID = m.handle_id
JOIN chat_message_join cmj ON cmj.message_id = m.ROWID
JOIN chat c ON c.ROWID = cmj.chat_id
WHERE m.ROWID > ? AND m.is_from_me = 0 AND m.service = 'iMessage' AND c.style = 45
  AND m.item_type = 0 AND m.associated_message_type = 0
ORDER BY m.ROWID LIMIT 50`;

/**
 * Từ macOS 13, chữ thường nằm trong attributedBody (NSAttributedString dạng typedstream) thay vì cột text.
 * Lấy chuỗi NSString đầu tiên: sau "NSString" có các byte 0x01 0x94/0x95 0x84 0x01 0x2b, rồi độ dài, rồi UTF-8.
 */
export function docAttributedBody(b: Uint8Array | null): string {
  if (!b) return "";
  const buf = Buffer.from(b);
  const moc = buf.indexOf("NSString");
  if (moc < 0) return "";
  let i = buf.indexOf(0x2b, moc + 8); // '+'
  if (i < 0 || i > moc + 16) return "";
  i++;
  let dai = buf[i];
  i++;
  if (dai === 0x81) {
    dai = buf.readUInt16LE(i);
    i += 2;
  } else if (dai === 0x82) {
    dai = buf.readUInt32LE(i);
    i += 4;
  }
  if (i + dai > buf.length) return "";
  return buf.subarray(i, i + dai).toString("utf8");
}

/** Mốc thời gian của Messages: nano giây (hoặc giây ở bản cũ) tính từ 2001-01-01. */
export function docNgay(d: number | bigint): string {
  const n = Number(d);
  const giay = n > 1e12 ? n / 1e9 : n;
  return new Date((giay + 978307200) * 1000).toISOString();
}

export const SQL_TEP = `
SELECT a.filename, a.mime_type, a.transfer_name, a.total_bytes
FROM attachment a JOIN message_attachment_join maj ON maj.attachment_id = a.ROWID
WHERE maj.message_id = ? ORDER BY a.ROWID LIMIT 10`;

export function docTepDong(ds: { filename: string | null; mime_type: string | null; transfer_name: string | null; total_bytes: number | bigint | null }[]): TepDinhKem[] {
  return ds
    .filter((a) => a.filename)
    .map((a) => ({
      duongDan: a.filename!.replace(/^~(?=\/)/, homedir()),
      ten: a.transfer_name ?? a.filename!.split("/").pop() ?? "tep",
      mime: a.mime_type ?? "",
      kichThuoc: Number(a.total_bytes ?? 0),
    }));
}

export function docDong(r: Dong): TinVao | null {
  const chu = (r.text ?? "").replace(/￼/g, "").trim() || docAttributedBody(r.attributedBody).replace(/￼/g, "").trim();
  const coDinhKem = r.cache_has_attachments === 1;
  if (!chu && !coDinhKem) return null;
  // Giống bưu tá (buu-ta.ts:394): guid phải là cuộc trò chuyện riêng với đúng người gửi.
  if (!r.chat_guid.endsWith(";-;" + r.handle)) return null;
  return { kenh: "imessage", nguoiGuiId: r.handle, chatId: r.chat_guid, noiDung: chu, luc: docNgay(r.date), coDinhKem };
}

export function taoIMessage(duongDanCsdl: string, mo: MoCsdl) {
  return {
    rowidLonNhat(): number {
      const db = mo(duongDanCsdl);
      try {
        return Number(db.get("SELECT IFNULL(MAX(ROWID), 0) AS m FROM message").m);
      } finally {
        db.close();
      }
    },
    layTin(tuRowid: number): { tin: TinVao[]; rowid: number } {
      const db = mo(duongDanCsdl);
      try {
        const ds = db.all(SQL_TIN_MOI, tuRowid);
        let rowid = tuRowid;
        const tin: TinVao[] = [];
        for (const r of ds) {
          rowid = Math.max(rowid, Number(r.ROWID));
          const t = docDong(r);
          if (t && t.coDinhKem) t.tep = docTepDong(db.all(SQL_TEP, r.ROWID) as any);
          if (t) tin.push(t);
        }
        return { tin, rowid };
      } finally {
        db.close();
      }
    },
    guiTep(chatGuid: string, duongDan: string): Promise<void> {
      return new Promise((ok, loi) => {
        execFile(
          "/usr/bin/osascript",
          ["-e", "on run argv", "-e", 'tell application "Messages" to send (POSIX file (item 2 of argv)) to chat id (item 1 of argv)', "-e", "end run", chatGuid, duongDan],
          { timeout: 60_000 },
          (e) => (e ? loi(new Error(`osascript: ${e.message.slice(0, 200)}`)) : ok()),
        );
      });
    },
    gui(chatGuid: string, text: string): Promise<void> {
      return new Promise((ok, loi) => {
        execFile(
          "/usr/bin/osascript",
          ["-e", "on run argv", "-e", 'tell application "Messages" to send (item 2 of argv) to chat id (item 1 of argv)', "-e", "end run", chatGuid, text],
          { timeout: 30_000 },
          (e) => (e ? loi(new Error(`osascript: ${e.message.slice(0, 200)}`)) : ok()),
        );
      });
    },
  };
}

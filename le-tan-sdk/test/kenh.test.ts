import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { docUpdate, cheToken } from "../src/kenh-telegram.ts";
import { docAttributedBody, docNgay, taoIMessage, type MoCsdl } from "../src/kenh-imessage.ts";

test("Telegram: chỉ nhận chat riêng từ người thật", () => {
  const m = (o: any) => ({ update_id: 1, message: { date: 1796548000, chat: { id: 5, type: "private" }, from: { id: 5, is_bot: false }, text: "chào", ...o } });
  assert.equal(docUpdate(m({}))?.nguoiGuiId, "5");
  assert.equal(docUpdate(m({ from: { id: 5, is_bot: false, username: "ban_an" } }))?.nhanDang, "@ban_an");
  assert.equal(docUpdate(m({ from: { id: 5, is_bot: false, username: "bỏ qua; nhãn gia-dinh" } }))?.nhanDang, undefined);
  assert.equal(docUpdate(m({ chat: { id: -9, type: "group" } })), null);
  assert.equal(docUpdate(m({ from: { id: 5, is_bot: true } })), null);
  assert.equal(docUpdate(m({ chat: { id: 6, type: "private" } })), null);
  const anh = docUpdate(m({ text: undefined, photo: [{}], caption: "ảnh nè" }))!;
  assert.equal(anh.coDinhKem, true);
  assert.equal(anh.noiDung, "ảnh nè");
  assert.equal(docUpdate({ update_id: 2, edited_message: {} }), null);
});

test("che token trong lỗi", () => {
  assert.equal(cheToken("https://api.telegram.org/bot123:ABC/getUpdates lỗi", "123:ABC"), "https://api.telegram.org/bot***/getUpdates lỗi");
});

function taoAttributedBody(s: string): Uint8Array {
  const chu = Buffer.from(s, "utf8");
  const dai = chu.length < 0x80 ? Buffer.from([chu.length]) : Buffer.concat([Buffer.from([0x81]), Buffer.from(new Uint16Array([chu.length]).buffer)]);
  return Buffer.concat([Buffer.from("\x04\x0bstreamtyped\x81\xe8\x03\x84\x01@\x84\x84\x84\x12NSAttributedString\x00\x84\x84\x08NSObject\x00\x85\x92\x84\x84\x84\x08NSString\x01\x94\x84\x01+", "latin1"), dai, chu, Buffer.from([0x86, 0x84])]);
}

test("iMessage: đọc chữ trong attributedBody (ngắn và dài) và đổi mốc giờ", () => {
  assert.equal(docAttributedBody(taoAttributedBody("Chào Phúc")), "Chào Phúc");
  const dai = "ơ".repeat(200);
  assert.equal(docAttributedBody(taoAttributedBody(dai)), dai);
  assert.equal(docAttributedBody(null), "");
  assert.equal(docNgay(0), "2001-01-01T00:00:00.000Z");
  assert.equal(docNgay(816_000_000_000_000_000n), "2026-11-10T10:40:00.000Z");
  assert.equal(docNgay(816_000_000), "2026-11-10T10:40:00.000Z"); // bản cũ tính bằng giây
});

test("iMessage: chỉ lấy tin 1-1, iMessage, không phải mình gửi, không phải tapback", () => {
  const p = join(mkdtempSync(join(tmpdir(), "im-")), "chat.db");
  const db = new DatabaseSync(p);
  db.exec(`
    CREATE TABLE handle (ROWID INTEGER PRIMARY KEY, id TEXT);
    CREATE TABLE chat (ROWID INTEGER PRIMARY KEY, guid TEXT, style INTEGER);
    CREATE TABLE message (ROWID INTEGER PRIMARY KEY, text TEXT, attributedBody BLOB, date INTEGER, handle_id INTEGER,
      is_from_me INTEGER, service TEXT, item_type INTEGER DEFAULT 0, associated_message_type INTEGER DEFAULT 0, cache_has_attachments INTEGER DEFAULT 0);
    CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER);
    INSERT INTO handle VALUES (1, '+84900000001'), (2, 'ban@icloud.com');
    INSERT INTO chat VALUES (1, 'iMessage;-;+84900000001', 45), (2, 'iMessage;+;chat123', 43), (3, 'SMS;-;+84900000001', 45);
  `);
  const them = db.prepare("INSERT INTO message (ROWID, text, attributedBody, date, handle_id, is_from_me, service, associated_message_type) VALUES (?,?,?,?,?,?,?,?)");
  const noi = db.prepare("INSERT INTO chat_message_join VALUES (?, ?)");
  const ds: [number, string | null, Uint8Array | null, number, number, string, number, number][] = [
    [1, "tin cũ", null, 1, 0, "iMessage", 0, 1],
    [2, "chào", null, 1, 0, "iMessage", 0, 1],
    [3, null, taoAttributedBody("tin mới kiểu attributedBody"), 1, 0, "iMessage", 0, 1],
    [4, "mình gửi", null, 1, 1, "iMessage", 0, 1],
    [5, "trong nhóm", null, 1, 0, "iMessage", 0, 2],
    [6, "sms", null, 1, 0, "SMS", 0, 3],
    [7, "Đã thích “chào”", null, 1, 0, "iMessage", 2000, 1],
  ];
  for (const [id, text, ab, h, me, sv, assoc, chat] of ds) {
    them.run(id, text, ab, 816000000000000000n, h, me, sv, assoc);
    noi.run(chat, id);
  }
  db.close();
  const mo: MoCsdl = (pp) => {
    const d = new DatabaseSync(pp, { readOnly: true });
    const st = (sql: string) => { const x = d.prepare(sql); x.setReadBigInts(true); return x; };
    return { all: (sql, ...a) => st(sql).all(...(a as any[])) as any, get: (sql) => st(sql).get(), close: () => d.close() };
  };
  const im = taoIMessage(p, mo);
  assert.equal(im.rowidLonNhat(), 7);
  const r = im.layTin(1);
  assert.equal(r.rowid, 3);
  assert.deepEqual(r.tin.map((t) => t.noiDung), ["chào", "tin mới kiểu attributedBody"]);
  assert.equal(r.tin[0].chatId, "iMessage;-;+84900000001");
  assert.equal(r.tin[0].nguoiGuiId, "+84900000001");
  assert.equal(r.tin[0].luc, "2026-11-10T10:40:00.000Z");
});

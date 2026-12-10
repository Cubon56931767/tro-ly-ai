import { test } from "node:test";
import assert from "node:assert/strict";
import { ChannelType } from "discord.js";
import { catDiscord, docTinDiscord, urlTepHopLe } from "../src/kenh-discord.ts";

const tin = (o: any = {}) => ({
  id: "1",
  author: { id: "111111111111111111", bot: false, username: "an" },
  channelId: "999999999999999999",
  channelType: ChannelType.DM,
  content: "Chào lễ tân",
  createdAt: new Date("2026-12-06T10:00:00Z"),
  attachments: [],
  ...o,
});

test("discord: tin riêng thành tin vào, id là user id do Discord cấp", () => {
  const t = docTinDiscord(tin(), "bot");
  assert.deepEqual(t, {
    kenh: "discord",
    nguoiGuiId: "111111111111111111",
    chatId: "999999999999999999",
    noiDung: "Chào lễ tân",
    luc: "2026-12-06T10:00:00.000Z",
    coDinhKem: false,
    nhanDang: "@an",
  });
});

test("discord: bỏ tin trong server, nhóm, của bot, và tin trống", () => {
  assert.equal(docTinDiscord(tin({ channelType: ChannelType.GuildText }), "bot"), null);
  assert.equal(docTinDiscord(tin({ channelType: ChannelType.GroupDM }), "bot"), null);
  assert.equal(docTinDiscord(tin({ author: { id: "2", bot: true, username: "x" } }), "bot"), null);
  assert.equal(docTinDiscord(tin({ author: { id: "bot", bot: false, username: "x" } }), "bot"), null);
  assert.equal(docTinDiscord(tin({ content: "  " }), "bot"), null);
  assert.equal(docTinDiscord(tin({ content: "", attachments: [{ url: "https://cdn.discordapp.com/a", name: "a", contentType: null, size: 1 }] }), "bot")?.coDinhKem, true);
});

test("discord: chỉ tải file từ máy chủ của Discord", () => {
  assert.ok(urlTepHopLe("https://cdn.discordapp.com/attachments/1/2/a.png"));
  assert.ok(urlTepHopLe("https://media.discordapp.net/attachments/1/2/a.png"));
  assert.ok(!urlTepHopLe("http://cdn.discordapp.com/a.png"));
  assert.ok(!urlTepHopLe("https://cdn.discordapp.com.evil.com/a.png"));
  assert.ok(!urlTepHopLe("https://127.0.0.1/a"));
});

test("discord: cắt tin dài dưới 2000 ký tự", () => {
  const ds = catDiscord("chữ ".repeat(1500));
  assert.ok(ds.length >= 3);
  for (const p of ds) assert.ok(p.length <= 1900);
  assert.deepEqual(catDiscord("ngắn"), ["ngắn"]);
});

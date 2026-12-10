import { test } from "node:test";
import assert from "node:assert/strict";
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { gopGio, taoLeTan, type TrangThaiLuu, type TruyVan } from "../src/le-tan.ts";
import { LoiHen, taoWeb, type DatHen } from "../src/kenh-web.ts";
import type { TinVao } from "../src/kieu.ts";
import { thuMucThu } from "./chung.ts";

const PHIEN = "0123456789abcdef0123456789abcdef";
const ketQua = (): SDKMessage => ({ type: "result", subtype: "success", is_error: false, result: "Xong ạ.", total_cost_usd: 0.01, session_id: "p1" }) as any;

function dung(kichBan: (o: Options) => Promise<void>, henLoi?: Error) {
  const datHen: DatHen[] = [];
  let luu: TrangThaiLuu = { phien: {}, ngay: "", tienHomNay: 0 };
  const truyVan: TruyVan = async function* (p) {
    await kichBan(p.options);
    yield ketQua();
  };
  const moi = thuMucThu();
  const leTan = taoLeTan(moi.ch, {
    truyVan,
    guiTra: async () => {},
    guiTep: async () => {},
    baoPhuc: async () => {},
    docTrangThaiLuu: () => structuredClone(luu),
    ghiTrangThaiLuu: (t) => void (luu = structuredClone(t)),
    ghiNhatKy: () => {},
    hen: {
      xemGioTrong: async (_tu, _so, phut) => ({
        phut, noi_gap: "Online (Google Meet)", gio_nhan: "8:00 tới 21:00", bao_truoc_gio: 12, dat_truoc_ngay: 30,
        ngay: [{ ngay: "2026-12-14", thu: "Thứ Hai", gio: ["08:00", "08:30", "09:00", "14:00", "19:00", "19:30"] }],
      }),
      datHen: async (h) => {
        if (henLoi) throw henLoi;
        datHen.push(h);
        return { so: 7, link: "https://hoangphucle.com/hen/abc", bat_dau: `${h.ngay}T${h.gio}`, phut: h.phut, noi_gap: "Online (Google Meet)" };
      },
    },
  });
  return { leTan, datHen, luu: () => luu };
}

const goi = (o: Options, ten: string, args: unknown) => (o.mcpServers as any).le_tan.instance._registeredTools[ten].handler(args, {});
const tin = (o: Partial<TinVao> = {}): TinVao => ({ kenh: "telegram", nguoiGuiId: "111", chatId: "111", noiDung: "Hẹn Phúc thứ Hai được không?", luc: new Date().toISOString(), coDinhKem: false, ...o });
const hen = { ngay: "2026-12-14", gio: "19:00", phut: 30, noi_dung: "Hỏi về học bổng" };

test("gộp giờ liền nhau thành khoảng", () => {
  assert.equal(gopGio(["08:00", "08:30", "09:00", "14:00", "19:00", "19:30"]), "08:00 tới 09:00, 14:00, 19:00 tới 19:30");
  assert.equal(gopGio([]), "không còn");
});

test("hẹn: người lạ và người quen đều có hai công cụ hẹn; xem giờ trống", async () => {
  let chu = "";
  const d = dung(async (o) => {
    assert.ok(o.allowedTools!.includes("mcp__le_tan__xem_gio_hen"));
    assert.ok(o.allowedTools!.includes("mcp__le_tan__dat_lich_hen"));
    chu = (await goi(o, "xem_gio_hen", { phut: 30, so_ngay: 7 })).content[0].text;
  });
  await d.leTan.nhan(tin({ nguoiGuiId: "222", chatId: "222" })); // nhãn khach
  assert.match(chu, /Thứ Hai 14\/12\/2026 \(2026-12-14\): 08:00 tới 09:00, 14:00, 19:00 tới 19:30/);
  assert.match(chu, /Online \(Google Meet\)/);
});

test("hẹn: người trong danh bạ, tên và nguồn do chương trình điền, mô hình không đổi được", async () => {
  let kq: any;
  const d = dung(async (o) => {
    kq = await goi(o, "dat_lich_hen", { ...hen, ten: "Giả danh Phúc" });
  });
  await d.leTan.nhan(tin());
  assert.ok(!kq.isError, kq.content[0].text);
  assert.match(kq.content[0].text, /yêu cầu hẹn số 7: 19:00 ngày 14\/12\/2026.*https:\/\/hoangphucle\.com\/hen\/abc/);
  assert.equal(d.datHen[0].ten, "Bạn An");
  assert.equal(d.datHen[0].lien_lac, "Telegram, nhắn qua trợ lý của Phúc");
  assert.equal(d.datHen[0].nguon, "Đặt qua trợ lý AI: Bạn An (nhãn than, qua Telegram)");
});

test("hẹn: khách web phải có tên và cách liên lạc", async () => {
  const kq: any[] = [];
  const d = dung(async (o) => {
    kq.push(await goi(o, "dat_lich_hen", hen));
    kq.push(await goi(o, "dat_lich_hen", { ...hen, ten: "Lan" }));
    kq.push(await goi(o, "dat_lich_hen", { ...hen, ten: "Lan", lien_lac: "lan@example.com" }));
  });
  await d.leTan.nhan(tin({ kenh: "web", nguoiGuiId: `web-${PHIEN}`, chatId: PHIEN }));
  assert.match(kq[0].content[0].text, /cần hỏi tên/);
  assert.match(kq[1].content[0].text, /email hoặc số điện thoại/);
  assert.ok(!kq[2].isError);
  assert.deepEqual(d.datHen.map((h) => [h.ten, h.lien_lac]), [["Lan", "lan@example.com"]]);
  assert.match(d.datHen[0].nguon, /người chưa có trong danh bạ \(nhãn khach, qua trang web\)/);
});

test("hẹn: mỗi tin một lịch, mỗi người hai lịch mỗi ngày", async () => {
  const kq: any[] = [];
  const d = dung(async (o) => {
    kq.push(await goi(o, "dat_lich_hen", hen));
    kq.push(await goi(o, "dat_lich_hen", { ...hen, gio: "08:00" }));
  });
  await d.leTan.nhan(tin());
  await d.leTan.nhan(tin());
  await d.leTan.nhan(tin());
  assert.equal(d.datHen.length, 2);
  assert.match(kq[1].content[0].text, /mỗi tin chỉ đặt được một lịch/);
  assert.match(kq[4].content[0].text, /đã đặt 2 lịch hẹn/);
});

test("hẹn: trang từ chối có lý do thì đưa lý do cho mô hình, không đếm lượt", async () => {
  let kq: any;
  const d = dung(async (o) => {
    kq = await goi(o, "dat_lich_hen", hen);
  }, new LoiHen("Giờ này trùng một lịch đã có."));
  await d.leTan.nhan(tin());
  assert.equal(kq.isError, true);
  assert.match(kq.content[0].text, /trùng một lịch/);
  assert.equal(d.luu().henHomNay?.["telegram:111"] ?? 0, 0);
});

test("web: gọi đúng đường nội bộ để xem giờ và đặt lịch; lỗi 409 thành LoiHen", async () => {
  const goiDi: { url: string; init: RequestInit }[] = [];
  let trung = false;
  const f = (async (url: string, init: RequestInit = {}) => {
    goiDi.push({ url, init });
    if (url.includes("/hen/trong")) return Response.json({ phut: 30, ngay: [] });
    if (trung) return Response.json({ loi: "Giờ này trùng một lịch đã có." }, { status: 409 });
    return Response.json({ ok: true, so: 3, link: "https://hoangphucle.com/hen/x", bat_dau: "2026-12-14T19:00", phut: 30, noi_gap: "Online" });
  }) as unknown as typeof fetch;
  const w = taoWeb("http://127.0.0.1:8090", "t".repeat(40), f);
  await w.xemGioTrong("2026-12-14", 3, 30);
  assert.ok(goiDi[0].url.endsWith("/noi-bo/tro-ly/hen/trong?so_ngay=3&phut=30&tu=2026-12-14"));
  const r = await w.datHen({ ten: "Lan", lien_lac: "x", noi_dung: "y", ngay: "2026-12-14", gio: "19:00", phut: 30, nguon: "z" });
  assert.equal(r.so, 3);
  assert.equal((goiDi[1].init.headers as any).Authorization, `Bearer ${"t".repeat(40)}`);
  assert.equal(JSON.parse(goiDi[1].init.body as string).nguon, "z");
  trung = true;
  await assert.rejects(w.datHen({ ten: "Lan", lien_lac: "x", noi_dung: "y", ngay: "2026-12-14", gio: "19:00", phut: 30, nguon: "z" }), LoiHen);
});

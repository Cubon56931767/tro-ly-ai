// Chạy lễ tân bản Agent SDK. Dùng: bun src/chay.ts  (hoặc node src/chay.ts)
//
// Biến môi trường (tuỳ chọn):
//   LE_TAN_KENH        danh sách kênh, cách nhau bằng dấu phẩy: telegram, imessage, email (mặc định "telegram")
//   Discord: ~/.tro-ly-kenh/discord-le-tan/.env (quyền 600) có DISCORD_BOT_TOKEN=...
//   Email: ~/.tro-ly-kenh/email-le-tan/.env (quyền 600) có EMAIL_DIA_CHI=... và EMAIL_MAT_KHAU=<mật khẩu ứng dụng Google>
//   Web (khách nhắn ở hoangphucle.com/tro-ly): ~/.tro-ly-kenh/web-le-tan/.env (quyền 600) có TRO_LY_WEB_TOKEN=<cùng giá trị
//                      trong .env của trang>. LE_TAN_WEB_URL đổi địa chỉ trang trong máy (mặc định http://127.0.0.1:8090).
//   LE_TAN_TELEGRAM    thư mục có .env chứa TELEGRAM_BOT_TOKEN của bot lễ tân
//                      (mặc định ~/.tro-ly-kenh/telegram-le-tan-sdk, tức BOT THỬ. Từ 9/12 Phúc đồng ý dùng bot thật:
//                      launchd đặt ~/.tro-ly-kenh/telegram-le-tan, và lễ tân cũ trong tmux phải tắt, vì hai bên cùng đọc
//                      getUpdates của một bot sẽ giành tin của nhau)
//   LE_TAN_MO_HINH     mô hình cho việc nặng, mặc định claude-sonnet-5-5
//   LE_TAN_MO_HINH_NHE mô hình cho tin đơn giản và người lạ, mặc định claude-haiku-5-5
//   LE_TAN_MO_HINH_MANH mô hình khi người thân trở lên nhắn "opus", mặc định claude-opus-5-5
//   LE_TAN_TU_DINH_TUYEN đặt 0 để tắt tự định tuyến (người thân trở lên luôn dùng LE_TAN_MO_HINH như trước)
//   LE_TAN_TIEN_NGAY   ngân sách mỗi ngày, USD; bỏ trống hoặc 0 là không giới hạn (mặc định không giới hạn, theo ý Phúc 2026-12-06)
//
// API key: ~/.tro-ly-kenh/anthropic/.env một dòng ANTHROPIC_API_KEY=... (quyền 600). Chương trình không in key.

import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync, renameSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { taoGoiNhanh } from "./doc-nhanh.ts";
import { taoChayMa } from "./chay-ma.ts";
import { taoLeTan, type TrangThaiLuu } from "./le-tan.ts";
import { taoTelegram, docTokenEnv, cheToken, idBot } from "./kenh-telegram.ts";
import { traDanhTinh } from "./danh-ba.ts";
import { taoIMessage, type MoCsdl } from "./kenh-imessage.ts";
import { taoEmail, donTepCu } from "./kenh-email.ts";
import { taoDiscord } from "./kenh-discord.ts";
import { taoWeb } from "./kenh-web.ts";
import { ganTatEm } from "./tat-em.ts";

const HOME = homedir();
const GOC = join(HOME, "tro-ly");
const KENH_DIR = join(HOME, ".tro-ly-kenh");
const RIENG = join(HOME, ".le-tan-sdk");
const DU_AN = join(dirname(fileURLToPath(import.meta.url)), "..");

function loi(s: string): never {
  console.error(`LỖI: ${s}`);
  process.exit(1);
}

function docKeyAnthropic(): string {
  const p = join(KENH_DIR, "anthropic", ".env");
  let st;
  try {
    st = statSync(p);
  } catch {
    loi(`chưa có ${p} (một dòng ANTHROPIC_API_KEY=..., quyền 600)`);
  }
  if ((st.mode & 0o077) !== 0) loi(`${p} phải có quyền 600 (chmod 600 ${p})`);
  const m = readFileSync(p, "utf8").match(/^ANTHROPIC_API_KEY=(sk-ant-[A-Za-z0-9_-]{20,})\s*$/m);
  if (!m) loi(`${p} không có dòng ANTHROPIC_API_KEY=sk-ant-... hợp lệ`);
  return m[1];
}

/** Thiếu hoặc sai file token Discord: tắt riêng kênh Discord, các kênh khác vẫn chạy. */
function docDiscordEnv(): string | null {
  const p = join(KENH_DIR, "discord-le-tan", ".env");
  try {
    if ((statSync(p).mode & 0o077) !== 0) {
      nhatKy(`discord: ${p} phải có quyền 600, tạm tắt kênh Discord`);
      return null;
    }
  } catch {
    nhatKy(`discord: chưa có ${p}, tạm tắt kênh Discord`);
    return null;
  }
  const t = readFileSync(p, "utf8").match(/^DISCORD_BOT_TOKEN=([A-Za-z0-9._-]{50,100})\s*$/m)?.[1];
  if (!t) nhatKy(`discord: ${p} thiếu DISCORD_BOT_TOKEN hợp lệ, tạm tắt kênh Discord`);
  return t ?? null;
}

/** Thiếu hoặc sai file mật khẩu email: tắt riêng kênh email (ghi nhật ký), các kênh khác vẫn chạy. */
function docEmailEnv(): { diaChi: string; matKhau: string } | null {
  const p = join(KENH_DIR, "email-le-tan", ".env");
  let st;
  try {
    st = statSync(p);
  } catch {
    nhatKy(`email: chưa có ${p}, tạm tắt kênh email`);
    return null;
  }
  if ((st.mode & 0o077) !== 0) {
    nhatKy(`email: ${p} phải có quyền 600, tạm tắt kênh email`);
    return null;
  }
  const s = readFileSync(p, "utf8");
  const dc = s.match(/^EMAIL_DIA_CHI=(\S+@\S+)\s*$/m)?.[1];
  const mk = s.match(/^EMAIL_MAT_KHAU=([a-zA-Z ]{16,19})\s*$/m)?.[1]?.replace(/ /g, "");
  if (!dc || !mk || mk.length !== 16) {
    nhatKy(`email: ${p} thiếu EMAIL_DIA_CHI hoặc EMAIL_MAT_KHAU (16 chữ cái), tạm tắt kênh email`);
    return null;
  }
  return { diaChi: dc, matKhau: mk };
}

/** Thiếu hoặc sai file token web: tắt riêng kênh web, các kênh khác vẫn chạy. */
function docWebEnv(): string | null {
  const p = join(KENH_DIR, "web-le-tan", ".env");
  try {
    if ((statSync(p).mode & 0o077) !== 0) {
      nhatKy(`web: ${p} phải có quyền 600, tạm tắt kênh web`);
      return null;
    }
  } catch {
    nhatKy(`web: chưa có ${p}, tạm tắt kênh web`);
    return null;
  }
  const t = readFileSync(p, "utf8").match(/^TRO_LY_WEB_TOKEN=([A-Za-z0-9_-]{32,128})\s*$/m)?.[1];
  if (!t) nhatKy(`web: ${p} thiếu TRO_LY_WEB_TOKEN hợp lệ, tạm tắt kênh web`);
  return t ?? null;
}

function nhatKy(s: string) {
  const dong = `${new Date().toISOString()} ${s}\n`;
  appendFileSync(join(RIENG, "nhat-ky.log"), dong, { mode: 0o600 });
}

function docJson<T>(p: string, macDinh: T): T {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return macDinh;
  }
}
function ghiJson(p: string, v: unknown) {
  const tam = p + ".tam";
  writeFileSync(tam, JSON.stringify(v, null, 2), { mode: 0o600 });
  renameSync(tam, p);
}

async function moCsdl(): Promise<MoCsdl> {
  if ((globalThis as any).Bun) {
    const { Database } = await import("bun:sqlite" as string);
    return (p) => {
      const db = new Database(p, { readonly: true });
      return { all: (sql, ...a) => db.query(sql).all(...a), get: (sql) => db.query(sql).get(), close: () => db.close() };
    };
  }
  const { DatabaseSync } = await import("node:sqlite");
  return (p) => {
    const db = new DatabaseSync(p, { readOnly: true });
    // Cột date của Messages là nano giây, vượt số nguyên an toàn: đọc dạng BigInt (node:sqlite ném lỗi nếu không).
    const st = (sql: string) => {
      const x = db.prepare(sql);
      x.setReadBigInts(true);
      return x;
    };
    return { all: (sql, ...a) => st(sql).all(...(a as any[])) as any, get: (sql) => st(sql).get(), close: () => db.close() };
  };
}

async function main() {
  mkdirSync(RIENG, { recursive: true, mode: 0o700 });
  chmodSync(RIENG, 0o700);
  const thuMucTrong = join(RIENG, "trong");
  mkdirSync(thuMucTrong, { recursive: true, mode: 0o700 });
  const yeuCau = join(GOC, "hop-thu", "yeu-cau");
  if (!existsSync(yeuCau)) loi(`không thấy ${yeuCau}`);

  const kenh = (process.env.LE_TAN_KENH ?? "telegram").split(",").map((s) => s.trim());
  const apiKey = docKeyAnthropic();

  // Báo Phúc qua bot riêng (giống bưu tá). Lỗi khi báo chỉ ghi nhật ký.
  let baoPhuc: (s: string, nut?: string[][]) => Promise<void> = async (s) => nhatKy(`bao-phuc (không gửi được): ${s}`);
  try {
    const thuMucRieng = join(KENH_DIR, "telegram-rieng");
    const token = docTokenEnv(join(thuMucRieng, ".env"));
    const ds = JSON.parse(readFileSync(join(thuMucRieng, "access.json"), "utf8")).allowFrom;
    if (!Array.isArray(ds) || ds.length !== 1 || !/^\d+$/.test(ds[0])) throw new Error("allowFrom của bot riêng phải có đúng 1 ID");
    const tg = taoTelegram(token);
    baoPhuc = async (s, nut) => {
      try {
        await tg.gui(ds[0], `[Lễ tân SDK] ${s}`, nut);
      } catch (e) {
        nhatKy(`bao-phuc lỗi: ${(e as Error).message}`);
      }
    };
  } catch (e) {
    nhatKy(`không dùng được bot riêng để báo Phúc: ${(e as Error).message}`);
  }

  const env: Record<string, string> = {
    HOME,
    PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
    TMPDIR: process.env.TMPDIR ?? "/tmp",
    LANG: "en_US.UTF-8",
    ANTHROPIC_API_KEY: apiKey,
    CLAUDE_CONFIG_DIR: join(RIENG, "claude"),
    DISABLE_AUTOUPDATER: "1",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  };

  const guiDi: Record<string, (chatId: string, s: string) => Promise<void>> = {};
  const guiTepDi: Record<string, (chatId: string, duongDan: string) => Promise<void>> = {};
  const tokenTg = kenh.includes("telegram") ? docTokenEnv(join(process.env.LE_TAN_TELEGRAM ?? join(KENH_DIR, "telegram-le-tan-sdk"), ".env")) : "";
  const tg = tokenTg ? taoTelegram(tokenTg) : null;
  if (tg) guiDi.telegram = tg.gui;
  const im = kenh.includes("imessage") ? taoIMessage(join(HOME, "Library", "Messages", "chat.db"), await moCsdl()) : null;
  const emEnv = kenh.includes("email") ? docEmailEnv() : null;
  // Chỉ nhận file của người trong danh bạ có nhãn than trở lên (người lạ gửi file thì bỏ, không lưu).
  const duocNhanTep = (k: "email" | "discord", id: string) =>
    traDanhTinh(join(GOC, "le-tan", "danh-ba.json"), join(GOC, "le-tan", "lien-ket.json"), k, id).nhan !== "khach";
  const em = emEnv ? taoEmail({ ...emEnv, thuMucTep: join(RIENG, "tep-email"), duocLuuTep: (dc) => duocNhanTep("email", dc) }, nhatKy) : null;
  if (em) {
    guiDi.email = em.gui;
    guiTepDi.email = em.guiTep;
  }
  // Token web dùng cho cả kênh web lẫn việc xin mã nhãn cho người quen (LaTeX Editor), nên đọc cả khi chưa bật kênh web.
  const webToken = docWebEnv();
  const trangWeb = webToken ? taoWeb(process.env.LE_TAN_WEB_URL ?? "http://127.0.0.1:8090", webToken) : null;
  const web = kenh.includes("web") ? trangWeb : null;
  if (web) guiDi.web = web.gui;
  if (im) {
    guiDi.imessage = im.gui;
    guiTepDi.imessage = im.guiTep;
  }

  const pTrangThai = join(RIENG, "trang-thai-luu.json");
  const leTan = taoLeTan(
    {
      heThong: join(DU_AN, "he-thong.md"),
      danhBa: join(GOC, "le-tan", "danh-ba.json"),
      trangThai: join(GOC, "le-tan", "trang-thai.md"),
      chiaSe: join(GOC, "le-tan", "chia-se.md"),
      yeuCau,
      thuMucTrong,
      // Tự định tuyến: tin đơn giản dùng Haiku, việc nặng (làm trang, đọc PDF, bài dài) dùng Sonnet (src/dinh-tuyen.ts).
      // Người lạ luôn Haiku; người thân trở lên nhắn "opus" thì được Opus 30 phút.
      moHinh: process.env.LE_TAN_MO_HINH ?? "claude-sonnet-5-5",
      moHinhNhe: process.env.LE_TAN_MO_HINH_NHE ?? "claude-haiku-5-5",
      moHinhManh: process.env.LE_TAN_MO_HINH_MANH ?? "claude-opus-5-5",
      moHinhManhPhut: 30,
      tuDinhTuyen: process.env.LE_TAN_TU_DINH_TUYEN !== "0",
      effort: "medium",
      tienMoiTinUsd: 0.5,
      // Mặc định 20 USD/ngày tổng, 3 USD/ngày cho mọi người lạ cộng lại (đổi bằng LE_TAN_TIEN_NGAY, LE_TAN_TIEN_KHACH_NGAY).
      tienMoiNgayUsd: Number(process.env.LE_TAN_TIEN_NGAY ?? 0) > 0 ? Number(process.env.LE_TAN_TIEN_NGAY) : 20,
      tienKhachMoiNgayUsd: Number(process.env.LE_TAN_TIEN_KHACH_NGAY ?? 0) > 0 ? Number(process.env.LE_TAN_TIEN_KHACH_NGAY) : 3,
      baoNguoiMoiMoiGio: 10,
      tinMoiGioMoiNguoi: 20,
      phienHetHanGio: 12,
      env,
      thuMucTrangRieng: join(RIENG, "trang"),
      thuMucTrangCongKhai: join(HOME, "personal-site", "data", "trang-khach"),
      urlTrangCongKhai: "https://hoangphucle.com/trang-khach",
      trangMoiNgayMoiNguoi: 5,
      tienMoiTinThanUsd: 1.5,
      tienMoiTinTinCayUsd: 3,
      tienMoiTinGiaDinhUsd: 5,
      // Người quen nhớ cuộc trò chuyện 7 ngày, gia đình 14 ngày; phiên quá 60k token thì Haiku tóm tắt rồi mở phiên mới.
      phienGiaDinhHetHanGio: 336,
      phienNguoiQuenHetHanGio: 168,
      ngucCanhTomTat: 60_000,
      nguoiDaNhan: join(GOC, "le-tan", "nguoi-da-nhan.json"),
      lienKet: join(GOC, "le-tan", "lien-ket.json"),
      // Trợ lý đa năng cho nhãn than trở lên (Phúc duyệt 2026-12-07): trần tiền mỗi người mỗi ngày,
      // Opus tối đa 2 lần/ngày cho nhãn than, tin-cay 30 tin/giờ, việc nặng tối đa 25 vòng.
      tienMoiNguoiMoiNgayUsd: { than: 3, "tin-cay": 6, "gia-dinh": 15 },
      opusMoiNgayThan: 2,
      tinMoiGioTinCay: 30,
      maxTurnsNang: 25,
      chayMaMoiNgay: { than: 10, "tin-cay": 30 },
    },
    {
      truyVan: query,
      // Mô hình nhỏ đọc tệp dài (src/doc-nhanh.ts).
      goiNhanh: taoGoiNhanh(apiKey, process.env.LE_TAN_MO_HINH_NHE ?? "claude-haiku-5-5"),
      // Chạy mã trong container của Anthropic, không chạy trên máy này (src/chay-ma.ts).
      chayMa: taoChayMa(apiKey, process.env.LE_TAN_MO_HINH ?? "claude-sonnet-5-5", join(RIENG, "tep-ra")),
      gioiThieuWeb: web ? web.layGioiThieu : undefined,
      // Giới thiệu hoangphucle.com cho người mới nhắn ở iMessage, Telegram, Discord, email (chỉ cần token web).
      danhSachTrangWeb: trangWeb ? trangWeb.layDanhSachTrang : undefined,
      xinMaNhan: trangWeb ? trangWeb.xinMaNhan : undefined,
      // Đặt lịch hẹn ở hoangphucle.com/hen giúp người đang nhắn, mọi kênh (cần kênh web bật để có token nội bộ).
      hen: web ? { xemGioTrong: web.xemGioTrong, datHen: web.datHen } : undefined,
      guiTra: async (k, chatId, s) => {
        const f = guiDi[k];
        if (!f) throw new Error(`kênh ${k} không bật`);
        await f(chatId, s);
      },
      guiTep: async (k, chatId, duongDan) => {
        const f = guiTepDi[k];
        if (!f) throw new Error(`kênh ${k} chưa gửi được file`);
        await f(chatId, duongDan);
      },
      baoPhuc,
      docTrangThaiLuu: () => docJson<TrangThaiLuu>(pTrangThai, { phien: {}, ngay: "", tienHomNay: 0 }),
      ghiTrangThaiLuu: (t) => ghiJson(pTrangThai, t),
      ghiNhatKy: nhatKy,
    },
  );

  // leTan được tạo bên dưới; Discord đẩy tin vào qua hàng chờ này.
  const dcToken = kenh.includes("discord") ? docDiscordEnv() : null;
  let nhanDiscord: (t: import("./kieu.ts").TinVao) => void = () => {};
  const dc = dcToken ? taoDiscord(dcToken, join(RIENG, "tep-discord"), (t) => nhanDiscord(t), nhatKy, (id) => duocNhanTep("discord", id)) : null;
  if (dc) {
    guiDi.discord = dc.gui;
    guiTepDi.discord = dc.guiTep;
  }
  nhanDiscord = (t) => void leTan.nhan(t);
  // launchd chờ tối đa ExitTimeOut (300 giây, xem launchd/*.plist) rồi mới giết hẳn; chờ 280 cho chắc.
  ganTatEm(leTan.dangXuLy, nhatKy, 280_000);
  nhatKy(`khởi động, kênh: ${kenh.filter((k) => (k !== "email" || em) && (k !== "discord" || dc) && (k !== "web" || web)).join(",")}`);
  const vong: Promise<void>[] = [];

  if (tg) {
    // Mỗi bot một file offset: số thứ tự update là riêng của từng bot, dùng offset của bot thử cho bot thật sẽ bỏ sót tin.
    const pOffset = join(RIENG, `telegram-offset-${idBot(tokenTg)}.json`);
    vong.push(
      (async () => {
        let offset = docJson<{ offset: number }>(pOffset, { offset: 0 }).offset;
        let loiLienTiep = 0;
        for (;;) {
          try {
            const r = await tg.layTin(offset);
            // Ghi offset TRƯỚC khi xử lý: khởi động lại không trả lời trùng một tin (thà sót còn hơn trùng).
            if (r.offset !== offset) ghiJson(pOffset, { offset: (offset = r.offset) });
            for (const t of r.tin) void leTan.nhan(t);
            loiLienTiep = 0;
          } catch (e) {
            loiLienTiep++;
            nhatKy(`telegram lỗi: ${(e as Error).message}`);
            if (loiLienTiep === 10) await baoPhuc("Lễ tân không đọc được Telegram 10 lần liền.");
            await new Promise((r) => setTimeout(r, Math.min(60_000, 2000 * loiLienTiep)));
          }
        }
      })(),
    );
  }

  if (im) {
    const pRowid = join(RIENG, "imessage-rowid.json");
    vong.push(
      (async () => {
        // Lần đầu: bắt đầu từ tin mới nhất, không trả lời lịch sử cũ.
        let rowid = docJson<{ rowid: number }>(pRowid, { rowid: -1 }).rowid;
        if (rowid < 0) ghiJson(pRowid, { rowid: (rowid = im.rowidLonNhat()) });
        let loiLienTiep = 0;
        for (;;) {
          try {
            const r = im.layTin(rowid);
            if (r.rowid !== rowid) ghiJson(pRowid, { rowid: (rowid = r.rowid) });
            for (const t of r.tin) void leTan.nhan(t);
            loiLienTiep = 0;
          } catch (e) {
            loiLienTiep++;
            nhatKy(`imessage lỗi: ${(e as Error).message}`);
            if (loiLienTiep === 10) await baoPhuc("Lễ tân không đọc được iMessage 10 lần liền (kiểm tra Full Disk Access).");
          }
          await new Promise((r) => setTimeout(r, 2500));
        }
      })(),
    );
  }

  if (em) {
    vong.push(
      (async () => {
        let loiLienTiep = 0;
        for (;;) {
          try {
            for (const t of await em.layTin()) void leTan.nhan(t);
            donTepCu(join(RIENG, "tep-email"));
            donTepCu(join(RIENG, "tep-discord"));
            loiLienTiep = 0;
          } catch (e) {
            loiLienTiep++;
            nhatKy(`email lỗi: ${(e as Error).message.slice(0, 200)}`);
            if (loiLienTiep === 10) await baoPhuc("Lễ tân không đọc được hộp thư email 10 lần liền (kiểm tra mật khẩu ứng dụng).");
          }
          await new Promise((r) => setTimeout(r, 20_000));
        }
      })(),
    );
  }

  if (web) {
    const pSau = join(RIENG, "web-sau.json");
    vong.push(
      (async () => {
        // Lần đầu: bắt đầu từ tin mới nhất trên trang, không trả lời tin cũ.
        let sau = docJson<{ sau: number }>(pSau, { sau: -1 }).sau;
        let loiLienTiep = 0;
        for (;;) {
          try {
            const r = await web.layTin(sau);
            // Ghi mốc TRƯỚC khi xử lý: khởi động lại không trả lời trùng một tin (thà sót còn hơn trùng).
            if (r.sau !== sau) ghiJson(pSau, { sau: (sau = r.sau) });
            for (const t of r.tin) void leTan.nhan(t);
            loiLienTiep = 0;
          } catch (e) {
            loiLienTiep++;
            if (loiLienTiep <= 3 || loiLienTiep % 100 === 0) nhatKy(`web lỗi: ${(e as Error).message.slice(0, 200)}`);
            // Trang khởi động lại (cập nhật) thì vài lần lỗi là thường; chỉ báo khi lỗi kéo dài khoảng 5 phút.
            if (loiLienTiep === 60) await baoPhuc("Lễ tân không hỏi được trang hoangphucle.com (kênh web) khoảng 5 phút. Khách nhắn ở /tro-ly sẽ thấy trợ lý đang nghỉ.");
          }
          await new Promise((r) => setTimeout(r, loiLienTiep ? 5000 : 2000));
        }
      })(),
    );
  }

  if (dc) {
    vong.push(
      (async () => {
        // discord.js tự nối lại khi rớt mạng; chỉ cần đăng nhập lại nếu lần đầu thất bại.
        for (let lan = 1; ; lan++) {
          try {
            await dc.batDau();
            return;
          } catch (e) {
            nhatKy(`discord: đăng nhập lỗi: ${(e as Error).message.slice(0, 200)}`);
            if (lan === 5) await baoPhuc("Lễ tân không đăng nhập được Discord 5 lần liền (kiểm tra token bot).");
            await new Promise((r) => setTimeout(r, Math.min(300_000, 10_000 * lan)));
          }
        }
      })(),
    );
  }

  if (!vong.length) loi("không bật kênh nào (LE_TAN_KENH)");
  await Promise.all(vong);
}

main().catch((e) => {
  console.error(`LỖI: ${(e as Error).message}`);
  process.exit(1);
});

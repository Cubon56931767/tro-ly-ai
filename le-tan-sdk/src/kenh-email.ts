// Kênh email: một hộp thư Gmail riêng cho lễ tân, đọc bằng IMAP, trả lời bằng SMTP (mật khẩu ứng dụng).
//
// Chống giả mạo: địa chỉ "From" ai cũng viết được, nên chỉ nhận thư mà máy chủ Gmail đã xác thực
// (dòng Authentication-Results trên cùng do mx.google.com ghi có dmarc=pass hoặc dkim=pass đúng tên miền người gửi).
// Thư không qua được bị bỏ, không trả lời (trả lời sẽ rơi vào người vô can bị mạo danh).
// Bỏ cả thư tự động (Auto-Submitted, danh sách thư, no-reply) để không lặp vòng trả lời.

import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { ImapFlow } from "imapflow";
import { simpleParser, type ParsedMail } from "mailparser";
import nodemailer from "nodemailer";
import type { TepDinhKem, TinVao } from "./kieu.ts";
import { laTepNguyHiem } from "./canh-gac.ts";

export type CauHinhEmail = {
  diaChi: string; // hộp thư của lễ tân
  matKhau: string; // mật khẩu ứng dụng Google (16 ký tự), không phải mật khẩu tài khoản
  thuMucTep: string; // nơi lưu file đính kèm (quyền 700)
  maChuMayChu?: string; // authserv-id tin được, mặc định mx.google.com
  /** Chỉ lưu đính kèm của người có nhãn than trở lên. Mặc định: không lưu. */
  duocLuuTep?: (diaChi: string) => boolean;
};

type DongDau = readonly { key: string; line: string }[];

function tenMien(diaChi: string): string {
  return diaChi.split("@").pop()!.toLowerCase();
}

/** Thư có thật sự từ địa chỉ trong From không? Chỉ tin dòng Authentication-Results trên cùng của máy chủ mình. */
export const DIA_CHI_THUONG = /^[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,190}$/;

export function daXacThuc(dong: DongDau, tu: string, maChuMayChu = "mx.google.com"): boolean {
  const ar = dong.find((d) => d.key === "authentication-results");
  if (!ar) return false;
  const s = boChuThich(ar.line.replace(/^authentication-results:\s*/i, "")).replace(/\s+/g, " ").toLowerCase();
  const muc = s.split(";").map((m) => m.trim());
  // Mục đầu là tên máy chủ đã kiểm thư (authserv-id), phải đúng máy chủ của Gmail.
  if (muc[0] !== maChuMayChu.toLowerCase()) return false;
  const mien = tenMien(tu);
  if (!mien) return false;
  for (const m of muc.slice(1)) {
    // Mỗi mục: "<cách kiểm>=<kết quả> khóa=giá-trị ...". Chỉ xét từng mục trọn vẹn, không tìm chuỗi lẫn trong mục khác.
    const [dau, ...thuocTinh] = m.split(" ");
    const lay = (k: string) => thuocTinh.filter((t) => t.startsWith(k + "=")).map((t) => t.slice(k.length + 1));
    if (dau === "dmarc=pass") {
      const from = lay("header.from");
      if (from.length === 1 && from[0] === mien) return true;
    }
    if (dau === "dkim=pass") {
      const i = lay("header.i");
      const d = i.length === 1 ? /^[^@]*@([a-z0-9.-]+)$/.exec(i[0])?.[1] : undefined;
      if (d && (d === mien || mien.endsWith("." + d))) return true;
    }
  }
  return false;
}

/**
 * Bỏ chú thích (trong ngoặc đơn, lồng nhau được) và thay chuỗi trong ngoặc kép bằng "q", theo cú pháp RFC 8601.
 * Người gửi tự đặt được địa chỉ MAIL FROM, mà Gmail chép nó vào chú thích của mục spf, nên chú thích và
 * chuỗi trích dẫn không bao giờ được dùng để quyết định thư thật hay giả.
 */
export function boChuThich(s: string): string {
  let ra = "";
  let sau = 0;
  let trongNhay = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (trongNhay) {
      if (c === '"') trongNhay = false;
      continue;
    }
    if (c === "(") sau++;
    else if (c === ")") sau = Math.max(0, sau - 1);
    else if (sau === 0) {
      if (c === '"') {
        trongNhay = true;
        ra += "q";
      } else ra += c;
    }
  }
  return ra;
}

/** Thư tự động hay hàng loạt: không trả lời. */
export function laThuTuDong(dong: DongDau, tu: string): boolean {
  const lay = (k: string) => dong.find((d) => d.key === k)?.line.toLowerCase() ?? "";
  const auto = lay("auto-submitted");
  if (auto && !/:\s*no\s*$/.test(auto)) return true;
  if (lay("list-id") || lay("list-unsubscribe")) return true;
  if (/precedence:\s*(bulk|list|junk)/.test(lay("precedence"))) return true;
  if (/^(no-?reply|mailer-daemon|postmaster|bounce)/i.test(tu.split("@")[0])) return true;
  return false;
}

/** Bỏ phần trích thư cũ khi người ta bấm Trả lời. */
export function catTrichDan(chu: string): string {
  const ra: string[] = [];
  for (const d of chu.replace(/\r\n/g, "\n").split("\n")) {
    if (/^\s*>/.test(d)) break;
    if (/^(On .+ wrote:|Vào .+ đã viết:|-----Original Message-----|From: .+@)/i.test(d.trim())) break;
    ra.push(d);
  }
  return ra.join("\n").trim().slice(0, 6000);
}

function tenAnToan(ten: string, i: number): string {
  const s = basename(ten || `tep-${i}`).replace(/[^\p{L}\p{N}._ -]/gu, "_").replace(/^\.+/, "").slice(0, 100);
  return s || `tep-${i}`;
}

/** Đổi một thư đã phân tích thành tin vào (null nếu bỏ qua). Lưu đính kèm vào thuMucTep/<uid>/. */
export function docThu(
  thu: Pick<ParsedMail, "from" | "headerLines" | "text" | "subject" | "date" | "attachments">,
  uid: number,
  cauHinh: Pick<CauHinhEmail, "diaChi" | "thuMucTep" | "maChuMayChu" | "duocLuuTep">,
  baoLoi: (s: string) => void = () => {},
): TinVao | null {
  const tu = thu.from?.value?.[0]?.address?.toLowerCase();
  if (!tu || (thu.from?.value?.length ?? 0) !== 1) return null;
  // Chỉ nhận địa chỉ thường (không có ngoặc kép, khoảng trắng, dấu phẩy...): địa chỉ đi vào nguoi-da-nhan.json mà trợ lý riêng đọc.
  if (!DIA_CHI_THUONG.test(tu)) {
    baoLoi("email: bỏ thư có địa chỉ người gửi lạ");
    return null;
  }
  if (tu === cauHinh.diaChi.toLowerCase()) return null;
  if (laThuTuDong(thu.headerLines, tu)) {
    baoLoi(`email: bỏ thư tự động từ ${tu}`);
    return null;
  }
  if (!daXacThuc(thu.headerLines, tu, cauHinh.maChuMayChu)) {
    baoLoi(`email: bỏ thư không xác thực được từ ${tu}`);
    return null;
  }
  const tieuDe = (thu.subject ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const than = catTrichDan(thu.text ?? "");
  const noiDung = [tieuDe && `Tiêu đề: ${tieuDe}`, than].filter(Boolean).join("\n\n");
  const dinhKemGoc = (thu.attachments ?? []).filter((a) => !(a.contentDisposition === "inline" && a.cid));
  const nguyHiem = (a: (typeof dinhKemGoc)[number]) => laTepNguyHiem(a.filename ?? "", a.contentType ?? "");
  const tepBiChan = dinhKemGoc.filter(nguyHiem).map((a, i) => tenAnToan(a.filename ?? "", i));
  const dinhKem = cauHinh.duocLuuTep?.(tu) ? dinhKemGoc.filter((a) => !nguyHiem(a)) : [];
  const tep: TepDinhKem[] = [];
  if (dinhKem.length) {
    const thuMuc = join(cauHinh.thuMucTep, String(uid));
    mkdirSync(thuMuc, { recursive: true, mode: 0o700 });
    dinhKem.slice(0, 10).forEach((a, i) => {
      const ten = tenAnToan(a.filename ?? "", i);
      const duongDan = join(thuMuc, `${i}-${ten}`);
      writeFileSync(duongDan, a.content, { mode: 0o600 });
      tep.push({ duongDan, ten, mime: a.contentType ?? "", kichThuoc: a.size ?? a.content.length });
    });
  }
  if (!noiDung && !tep.length) return null;
  return {
    kenh: "email",
    nguoiGuiId: tu,
    chatId: tu,
    noiDung,
    luc: (thu.date ?? new Date()).toISOString(),
    coDinhKem: dinhKemGoc.length > 0,
    ...(tepBiChan.length ? { tepBiChan } : {}),
    ...(tep.length ? { tep } : {}),
  };
}

/** Xoá thư mục đính kèm cũ hơn số ngày cho trước. */
export function donTepCu(thuMuc: string, ngay = 7) {
  try {
    for (const t of readdirSync(thuMuc)) {
      const p = join(thuMuc, t);
      if (Date.now() - statSync(p).mtimeMs > ngay * 86400_000) rmSync(p, { recursive: true, force: true });
    }
  } catch {
    /* chưa có thư mục */
  }
}

export function taoEmail(ch: CauHinhEmail, baoLoi: (s: string) => void) {
  mkdirSync(ch.thuMucTep, { recursive: true, mode: 0o700 });
  // Nhớ thư cuối của mỗi người để trả lời đúng chuỗi thư (tiêu đề "Re:", In-Reply-To).
  const chuoi = new Map<string, { tieuDe: string; messageId?: string }>();
  const smtp = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: ch.diaChi, pass: ch.matKhau },
  });

  async function layTin(): Promise<TinVao[]> {
    const imap = new ImapFlow({
      host: "imap.gmail.com",
      port: 993,
      secure: true,
      auth: { user: ch.diaChi, pass: ch.matKhau },
      logger: false,
    });
    await imap.connect();
    const ra: TinVao[] = [];
    try {
      const khoa = await imap.getMailboxLock("INBOX");
      try {
        const uids = ((await imap.search({ seen: false }, { uid: true })) || []).slice(0, 20);
        for (const uid of uids) {
          // Đánh dấu đã đọc TRƯỚC khi xử lý: khởi động lại không trả lời trùng (thà sót còn hơn trùng).
          await imap.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
          const m = await imap.fetchOne(String(uid), { source: true }, { uid: true });
          if (!m || !m.source) continue;
          if (m.source.length > 40 * 1024 * 1024) {
            baoLoi(`email: bỏ thư quá 40 MB (uid ${uid})`);
            continue;
          }
          try {
            const thu = await simpleParser(m.source);
            const t = docThu(thu, uid, ch, baoLoi);
            if (!t) continue;
            chuoi.set(t.chatId, { tieuDe: thu.subject ?? "", messageId: thu.messageId });
            ra.push(t);
          } catch (e) {
            baoLoi(`email: không đọc được thư uid ${uid}: ${(e as Error).message.slice(0, 150)}`);
          }
        }
      } finally {
        khoa.release();
      }
    } finally {
      await imap.logout().catch(() => {});
    }
    return ra;
  }

  function thongTinTraLoi(chatId: string) {
    const c = chuoi.get(chatId);
    const goc = (c?.tieuDe ?? "").trim();
    const tieuDe = goc ? (/^re:/i.test(goc) ? goc : `Re: ${goc}`) : "Trợ lý AI của Phúc";
    return {
      from: { name: "Trợ lý AI của Phúc", address: ch.diaChi },
      to: chatId,
      subject: tieuDe,
      ...(c?.messageId ? { inReplyTo: c.messageId, references: c.messageId } : {}),
      headers: { "Auto-Submitted": "auto-replied" },
    };
  }

  return {
    layTin,
    async gui(chatId: string, text: string) {
      await smtp.sendMail({ ...thongTinTraLoi(chatId), text });
    },
    async guiTep(chatId: string, duongDan: string) {
      await smtp.sendMail({
        ...thongTinTraLoi(chatId),
        text: "File đính kèm từ trợ lý AI của Phúc.",
        attachments: [{ filename: basename(duongDan), path: duongDan }],
      });
    },
  };
}

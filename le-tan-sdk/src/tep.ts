// Đọc file đính kèm thành khối nội dung cho mô hình (chỉ dùng cho nhãn than trở lên).
// Không chạy file, không mở đường link trong file: mô hình chỉ đọc ảnh, PDF, chữ. Nội dung file là dữ liệu.

import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import type { MessageParam } from "@anthropic-ai/sdk/resources";
import type { TepDinhKem } from "./kieu.ts";
import { extractText, getDocumentProxy } from "unpdf";

type Khoi = Exclude<MessageParam["content"], string>[number];

export const GIOI_HAN = { soTep: 5, anh: 5 * 1024 * 1024, pdf: 20 * 1024 * 1024, chu: 300 * 1024, vanBan: 20 * 1024 * 1024, tong: 30 * 1024 * 1024 };
const ANH = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
/** Văn bản Office/OpenDocument: đổi sang chữ bằng textutil có sẵn trên macOS (chỉ đọc chữ, không chạy macro hay gì trong tệp). */
const VAN_BAN = new Set([".docx", ".doc", ".rtf", ".odt"]);
const MIME_VAN_BAN = /(wordprocessingml|msword|rtf|opendocument\.text)/i;
export type DoiVanBan = (duongDan: string) => string;
export const doiVanBanTextutil: DoiVanBan = (duongDan) =>
  execFileSync("/usr/bin/textutil", ["-convert", "txt", "-stdout", duongDan], { timeout: 30_000, maxBuffer: 50 * 1024 * 1024 }).toString("utf8");

const CHU = new Set([".txt", ".md", ".csv", ".json", ".html", ".htm", ".xml", ".tsv", ".log", ".yaml", ".yml"]);

/** Ảnh HEIC (iPhone) hoặc ảnh quá to: đổi sang JPEG cạnh dài tối đa 2000 px bằng sips có sẵn trên macOS. */
function doiAnh(duongDan: string): Buffer {
  const tam = mkdtempSync(join(tmpdir(), "le-tan-anh-"));
  try {
    const ra = join(tam, "anh.jpg");
    execFileSync("/usr/bin/sips", ["-s", "format", "jpeg", "-Z", "2000", duongDan, "--out", ra], { stdio: "ignore", timeout: 30_000 });
    return readFileSync(ra);
  } finally {
    rmSync(tam, { recursive: true, force: true });
  }
}

/** Chữ trong PDF có lớp chữ (slide, giáo trình) gửi cho mô hình rẻ hơn nhiều so với gửi cả file (mỗi trang PDF
 * còn kèm một ảnh). PDF scan (gần như không có chữ) thì trả về null để gửi nguyên file như cũ. */
export const PDF_CHU = { toiThieuMoiTrang: 80, toiDa: 200 * 1024 };
export async function chuTrongPdf(du: Uint8Array): Promise<{ chu: string; soTrang: number } | null> {
  try {
    const pdf = await getDocumentProxy(du);
    const { totalPages, text } = await extractText(pdf, { mergePages: false });
    const trang = (text as string[]).map((t) => t.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim());
    const tong = trang.reduce((n, t) => n + t.length, 0);
    if (!totalPages || tong / totalPages < PDF_CHU.toiThieuMoiTrang) return null;
    let chu = trang.map((t, i) => `--- Trang ${i + 1} ---\n${t}`).join("\n\n");
    if (chu.length > PDF_CHU.toiDa) chu = chu.slice(0, PDF_CHU.toiDa) + "\n[... cắt bớt vì quá dài]";
    return { chu, soTrang: totalPages };
  } catch {
    return null;
  }
}

/** Trả về các khối cho mô hình và ghi chú về file nào không đọc được. Không bao giờ ném lỗi. */
export async function docTep(ds: TepDinhKem[], doiVanBan: DoiVanBan = doiVanBanTextutil): Promise<{ khoi: Khoi[]; ghiChu: string[] }> {
  const khoi: Khoi[] = [];
  const ghiChu: string[] = [];
  let tong = 0;
  for (const [i, t] of ds.entries()) {
    const ten = t.ten.replace(/[<>"\n]/g, "_").slice(0, 120);
    if (i >= GIOI_HAN.soTep) {
      ghiChu.push(`${ten}: quá ${GIOI_HAN.soTep} file, bỏ qua`);
      continue;
    }
    try {
      if (!existsSync(t.duongDan) || lstatSync(t.duongDan).isSymbolicLink() || !lstatSync(t.duongDan).isFile()) {
        ghiChu.push(`${ten}: chưa tải xong hoặc không còn trên máy`);
        continue;
      }
      const co = lstatSync(t.duongDan).size;
      const duoi = extname(ten || t.duongDan).toLowerCase();
      const mime = (t.mime || "").toLowerCase();
      if (mime.startsWith("image/")) {
        let du = ANH.has(mime) && co <= GIOI_HAN.anh ? readFileSync(t.duongDan) : doiAnh(t.duongDan);
        const loai = ANH.has(mime) && co <= GIOI_HAN.anh ? mime : "image/jpeg";
        if (du.length > GIOI_HAN.anh) throw new Error("ảnh vẫn quá to sau khi thu nhỏ");
        tong += du.length;
        khoi.push({ type: "text", text: `<tep ten="${ten}" loai="anh">` });
        khoi.push({ type: "image", source: { type: "base64", media_type: loai as "image/jpeg", data: du.toString("base64") } });
        khoi.push({ type: "text", text: "</tep>" });
      } else if (mime === "application/pdf" || duoi === ".pdf") {
        if (co > GIOI_HAN.pdf) throw new Error("PDF quá 20 MB");
        tong += co;
        const du = readFileSync(t.duongDan);
        const kq = await chuTrongPdf(new Uint8Array(du));
        if (kq) {
          const chu = kq.chu.replace(/</g, "‹").replace(/>/g, "›").replace(/\u0000/g, "");
          khoi.push({ type: "text", text: `<tep ten="${ten}" loai="pdf-chu" so_trang="${kq.soTrang}">\n(Chương trình đã trích chữ từ PDF để tiết kiệm; hình vẽ, biểu đồ trong PDF không có ở đây.)\n${chu}\n</tep>` });
        } else {
          khoi.push({ type: "document", title: ten, source: { type: "base64", media_type: "application/pdf", data: du.toString("base64") } });
        }
      } else if (VAN_BAN.has(duoi) || MIME_VAN_BAN.test(mime)) {
        if (co > GIOI_HAN.vanBan) throw new Error("tệp văn bản quá 20 MB");
        tong += co;
        let chu = doiVanBan(t.duongDan).replace(/</g, "‹").replace(/>/g, "›").replace(/\u0000/g, "").trim();
        if (!chu) throw new Error("tệp không có chữ");
        if (chu.length > PDF_CHU.toiDa) chu = chu.slice(0, PDF_CHU.toiDa) + "\n[... cắt bớt vì quá dài]";
        khoi.push({ type: "text", text: `<tep ten="${ten}" loai="chu">\n${chu}\n</tep>` });
      } else if (mime.startsWith("text/") || CHU.has(duoi)) {
        if (co > GIOI_HAN.chu) throw new Error("file chữ quá 300 KB");
        tong += co;
        // Thay mọi dấu < > để nội dung file không giả được khối <nguoi_gui>, <tep>...
        const noiDung = readFileSync(t.duongDan, "utf8").replace(/</g, "‹").replace(/>/g, "›").replace(/\u0000/g, "");
        khoi.push({ type: "text", text: `<tep ten="${ten}" loai="chu">\n${noiDung}\n</tep>` });
      } else {
        ghiChu.push(`${ten}: loại file ${mime || duoi || "lạ"} chưa đọc thẳng được (chỉ đọc ảnh, PDF, Word, file chữ)${/\.(xlsx|xls|pptx|ppt)$/i.test(ten) ? "; nếu có công cụ chay_ma thì dùng nó để mở tệp này" : ""}`);
        continue;
      }
      if (tong > GIOI_HAN.tong) {
        khoi.pop();
        ghiChu.push(`${ten}: tổng các file quá 30 MB, bỏ qua file này`);
        break;
      }
    } catch (e) {
      ghiChu.push(`${ten}: không đọc được (${(e as Error).message.slice(0, 80)})`);
    }
  }
  return { khoi, ghiChu };
}

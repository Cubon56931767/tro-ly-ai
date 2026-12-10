// Kênh web: khách nhắn ở https://hoangphucle.com/tro-ly. Trang web (personal-site, trang/hoi_tro_ly.py) chạy cùng máy;
// lễ tân hỏi trang qua địa chỉ trong máy (mặc định http://127.0.0.1:8090) với token riêng, không đi qua Internet.
//   GET  /noi-bo/tro-ly/cho?sau=<id>  tin khách mới
//   POST /noi-bo/tro-ly/tra           {"phien", "noi_dung"}: trang chỉ nhận trả lời vào phiên đã có tin của khách
//   GET  /noi-bo/tro-ly/gioi-thieu    những gì về Phúc trang đã công khai (CV, du học, liên hệ, các trang); bản mới
//                                     có thêm "trang": [{ten, url, mo_ta}] để giới thiệu web cho người mới ở kênh khác
//   POST /noi-bo/ma-nhan              {"nhan", "ten", "kenh", "nguoi_gui_id"}: mã nhãn cho người quen (LaTeX Editor)
//   GET  /noi-bo/tro-ly/hen/trong     giờ Phúc còn nhận hẹn gặp (cùng luật với trang /hen)
//   POST /noi-bo/tro-ly/hen/dat       đặt lịch hẹn giúp người đang nhắn (mọi kênh); Phúc duyệt bằng nút trên Telegram
// Khách web không đăng nhập: danh tính chỉ là mã phiên ngẫu nhiên trong cookie, nên luôn là nhãn khach
// (src/danh-ba.ts không bao giờ tra danh bạ cho kênh web).

import type { TinVao } from "./kieu.ts";

export const PHIEN = /^[0-9a-f]{32}$/;
const NOI_DUNG_TOI_DA = 1000;
const GIOI_THIEU_GIU_MS = 10 * 60_000;
const TRANG_TOI_DA = 80;
export const GOC_WEB = "https://hoangphucle.com";

/** Danh sách các trang (tính năng) của hoangphucle.com, mỗi dòng "- Tên (link): mô tả", để giới thiệu cho người mới.
 * Ưu tiên trường "trang" của trang web; trang bản cũ chưa có thì cắt phần "Các trang trên web:" trong gioi_thieu.
 * Chỉ nhận link thuộc hoangphucle.com. Luôn thêm trang Mọi trang ở cuối. Không có gì thì trả chuỗi rỗng. */
export function docDanhSachTrang(d: any): string {
  const dong: string[] = [];
  const sach = (x: unknown, toiDa: number) => (typeof x === "string" ? x.replace(/\s+/g, " ").replace(/</g, "‹").replace(/>/g, "›").trim().slice(0, toiDa) : "");
  if (Array.isArray(d?.trang)) {
    for (const t of d.trang.slice(0, TRANG_TOI_DA)) {
      const ten = sach(t?.ten, 80), url = sach(t?.url, 200), moTa = sach(t?.mo_ta, 240);
      if (!ten || !(url === GOC_WEB || url.startsWith(GOC_WEB + "/"))) continue;
      dong.push(`- ${ten} (${url})${moTa ? `: ${moTa}` : ""}`);
    }
  } else if (typeof d?.gioi_thieu === "string") {
    const i = d.gioi_thieu.indexOf("Các trang trên web:\n");
    if (i >= 0) {
      for (const l of d.gioi_thieu.slice(i).split("\n").slice(1, TRANG_TOI_DA + 1)) {
        if (!l.startsWith("- ")) break;
        if (l.includes(`(${GOC_WEB}`)) dong.push(sach(l, 400));
      }
    }
  }
  if (!dong.length) return "";
  if (!dong.some((l) => l.includes(`(${GOC_WEB}/trang)`))) dong.push(`- Mọi trang (${GOC_WEB}/trang): danh sách đầy đủ mọi trang trên web.`);
  return dong.join("\n");
}

export type GioTrong = {
  phut: number;
  noi_gap: string;
  gio_nhan: string;
  bao_truoc_gio: number;
  dat_truoc_ngay: number;
  ngay: { ngay: string; thu: string; gio: string[] }[];
};
export type DatHen = { ten: string; lien_lac: string; noi_dung: string; ngay: string; gio: string; phut: number; nguon: string };
export type KetQuaHen = { so: number; link: string; bat_dau: string; phut: number; noi_gap: string };
/** Trang từ chối có lý do (trùng giờ, ngoài giờ nhận, thiếu thông tin): đưa lý do lại cho mô hình. */
export class LoiHen extends Error {}

type TinTho = { id: unknown; phien: unknown; noi_dung: unknown; luc: unknown };

/** Đổi một tin trang trả về thành tin vào, hoặc null nếu sai dạng (bỏ qua, không tin dữ liệu lạ). */
export function docTinWeb(t: TinTho): TinVao | null {
  if (typeof t.phien !== "string" || !PHIEN.test(t.phien)) return null;
  if (typeof t.noi_dung !== "string" || !t.noi_dung.trim()) return null;
  const luc = typeof t.luc === "string" && !Number.isNaN(Date.parse(t.luc)) ? new Date(t.luc).toISOString() : new Date().toISOString();
  return {
    kenh: "web",
    nguoiGuiId: `web-${t.phien}`,
    chatId: t.phien,
    noiDung: t.noi_dung.slice(0, NOI_DUNG_TOI_DA),
    luc,
    coDinhKem: false,
  };
}

export function taoWeb(goc: string, token: string, goi: typeof fetch = fetch) {
  const dau = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  let gioiThieu: { chu: string; trang: string; luc: number } | null = null;

  async function json(duong: string, init: RequestInit = {}) {
    const r = await goi(goc + duong, { ...init, headers: { ...dau, ...(init.headers ?? {}) }, redirect: "error", signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`trang trả ${r.status} cho ${duong.split("?")[0]}`);
    return (await r.json()) as any;
  }

  async function layCongKhai() {
    if (gioiThieu && Date.now() - gioiThieu.luc < GIOI_THIEU_GIU_MS) return gioiThieu;
    try {
      const d = await json("/noi-bo/tro-ly/gioi-thieu");
      const chu = typeof d?.gioi_thieu === "string" ? d.gioi_thieu.slice(0, 8000) : "";
      gioiThieu = { chu, trang: docDanhSachTrang(d), luc: Date.now() };
      return gioiThieu;
    } catch {
      return gioiThieu;
    }
  }

  return {
    /** sau < 0: lần chạy đầu, chỉ lấy id mới nhất (không trả lời tin cũ). */
    async layTin(sau: number): Promise<{ tin: TinVao[]; sau: number }> {
      const d = await json(`/noi-bo/tro-ly/cho?sau=${Math.max(0, sau)}`);
      const moiNhat = Number.isInteger(d?.moi_nhat) ? d.moi_nhat : 0;
      if (sau < 0) return { tin: [], sau: moiNhat };
      const ds: TinTho[] = Array.isArray(d?.tin) ? d.tin : [];
      let cuoi = sau;
      const tin: TinVao[] = [];
      for (const t of ds) {
        if (Number.isInteger(t.id) && (t.id as number) > cuoi) cuoi = t.id as number;
        const v = docTinWeb(t);
        if (v) tin.push(v);
      }
      return { tin, sau: cuoi };
    },
    async gui(chatId: string, text: string) {
      if (!PHIEN.test(chatId)) throw new Error("mã phiên web không hợp lệ");
      await json("/noi-bo/tro-ly/tra", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phien: chatId, noi_dung: text.toWellFormed() }),
      });
    },
    /** Mã nhãn cho người quen (nhãn than, tin-cay, gia-dinh) để nhập ở web. Trang tự kiểm nhãn hợp lệ. */
    async xinMaNhan(nhan: string, ten: string, kenh: string, nguoiGuiId: string) {
      const d = await json("/noi-bo/ma-nhan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nhan, ten: ten.toWellFormed(), kenh, nguoi_gui_id: nguoiGuiId }),
      });
      if (typeof d?.ma !== "string" || !/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(d.ma)) throw new Error("trang trả mã sai dạng");
      return { ma: d.ma as string, muc: String(d.muc ?? ""), ngay: Number(d.ngay ?? 7), noi_nhap: String(d.noi_nhap ?? "https://hoangphucle.com/latex/tai-khoan") };
    },
    async xemGioTrong(tu: string | undefined, soNgay: number, phut: number): Promise<GioTrong> {
      const q = new URLSearchParams({ so_ngay: String(soNgay), phut: String(phut), ...(tu ? { tu } : {}) });
      const d = await json(`/noi-bo/tro-ly/hen/trong?${q}`);
      if (!Array.isArray(d?.ngay)) throw new Error("trang trả giờ trống sai dạng");
      return d as GioTrong;
    },
    async datHen(hen: DatHen): Promise<KetQuaHen> {
      const r = await goi(goc + "/noi-bo/tro-ly/hen/dat", {
        method: "POST",
        headers: { ...dau, "Content-Type": "application/json" },
        body: JSON.stringify({ ...hen, noi_dung: hen.noi_dung.toWellFormed(), ten: hen.ten.toWellFormed() }),
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
      const d = (await r.json().catch(() => null)) as any;
      if (r.ok && d?.ok) return { so: d.so, link: String(d.link), bat_dau: String(d.bat_dau), phut: d.phut, noi_gap: String(d.noi_gap ?? "") };
      if (r.status >= 400 && r.status < 500 && r.status !== 404 && typeof d?.loi === "string") throw new LoiHen(d.loi.slice(0, 300));
      throw new Error(`trang trả ${r.status} cho /noi-bo/tro-ly/hen/dat`);
    },
    /** Thông tin công khai về Phúc, giữ 10 phút. Lỗi thì trả bản cũ (hoặc rỗng): khách vẫn được trả lời. */
    async layGioiThieu(): Promise<string> {
      return (await layCongKhai())?.chu ?? "";
    },
    /** Danh sách các trang của hoangphucle.com (docDanhSachTrang), để giới thiệu web cho người mới nhắn ở kênh khác. */
    async layDanhSachTrang(): Promise<string> {
      return (await layCongKhai())?.trang ?? "";
    },
  };
}

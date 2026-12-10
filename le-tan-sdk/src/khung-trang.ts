// Khung giao diện cố định cho trang lễ tân làm (tao_trang).
//
// Mô hình chỉ viết NỘI DUNG (một đoạn HTML dùng các lớp có sẵn bên dưới); chương trình bọc vào khung có sẵn CSS,
// đầu trang, thanh chương, trắc nghiệm, bật tắt song ngữ. Nhờ vậy mọi trang về sau cùng một phong cách gọn, dễ đọc
// (học theo các trang ôn thi Claude làm cho Phúc), không phụ thuộc mô hình tự viết CSS mỗi lần.
//
// Nội dung mô hình viết bị lọc: bỏ <script>, <style>, <link>, <meta>, <iframe>, <form>..., bỏ thuộc tính on*= và style=.
// Toàn bộ CSS/JS là của chương trình, viết thẳng trong trang (hợp CSP của /trang-khach: không tải gì từ ngoài).

export const CAC_MAU = ["tai_lieu", "thong_bao", "tu_do"] as const;
export type Mau = (typeof CAC_MAU)[number];

const THOAT: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const thoat = (s: string) => s.replace(/[&<>"']/g, (c) => THOAT[c]);

/** Bỏ mọi thứ có thể chạy mã hay phá giao diện chung khỏi đoạn nội dung mô hình viết. */
export function locNoiDung(html: string): string {
  let s = html.trim();
  const than = s.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (than) s = than[1];
  s = s.replace(/<!doctype[^>]*>/gi, "").replace(/<\/?(?:html|head|body)\b[^>]*>/gi, "");
  s = s.replace(/<(script|style|title|noscript|template|iframe|object|embed|form|textarea|select)\b[\s\S]*?<\/\1\s*>/gi, "");
  s = s.replace(/<\/?(?:script|style|link|meta|base|iframe|object|embed|frame|frameset|form|title)\b[^>]*>/gi, "");
  // Thuộc tính sự kiện và style: mọi giao diện lấy từ khung; mọi hành vi do khung lo.
  s = s.replace(/\s(?:on[a-z]+|style|srcdoc|formaction)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  s = s.replace(/(href|src)\s*=\s*(["']?)\s*javascript:[^"'\s>]*\2/gi, '$1="#"');
  // Bảng nào chưa có khung cuộn ngang thì bọc vào, để không làm vỡ chiều ngang trên điện thoại.
  s = s.replace(/(<div class="tbl">\s*)?(<table\b[\s\S]*?<\/table>)/gi, (_m, coSan, bang) => (coSan ? coSan + bang : `<div class="tbl">${bang}</div>`));
  return s;
}

type Chuong = { id: string; nhan: string };

const laTiengViet = (t: string) => /[ăâđêôơưạảãáàặẳẵắằậẩẫấầẹẻẽéèệểễếềịỉĩíìọỏõóòộổỗốồợởỡớờụủũúùựửữứừỵỷỹýỳ]/i.test(t);

/** Chữ thuần của một đoạn HTML. */
const chuTron = (h: string) => h.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/[ \t]+/g, " ").trim();

/**
 * Câu trắc nghiệm mô hình viết bằng <details>: <summary>Câu hỏi<br>A. x B. y C. z</summary><p>B. giải thích</p>.
 * Đổi thành <div class="q" data-a="B"> để khung chấm điểm. Không nhận ra thì trả về null.
 */
function doiCauDetails(summary: string, than: string): string | null {
  const phan = summary.split(/<br\s*\/?>/i);
  let hoi = phan[0];
  let dsChu = phan.slice(1).join(" ");
  if (!dsChu.trim()) {
    const m = summary.match(/^([\s\S]*?)\s(A[.)]\s[\s\S]*)$/);
    if (!m) return null;
    [hoi, dsChu] = [m[1], m[2]];
  }
  const ds = [...chuTron(dsChu).matchAll(/(?:^|\s)([A-F])[.)]\s+([\s\S]*?)(?=\s+[A-F][.)]\s|$)/g)];
  if (ds.length < 2 || ds.some((m, i) => m[1] !== String.fromCharCode(65 + i))) return null;
  const dap = chuTron(than).match(/^(?:đáp án|answer|correct)?\s*:?\s*([A-F])\b/i)?.[1]?.toUpperCase();
  if (!dap || dap.charCodeAt(0) - 65 >= ds.length) return null;
  return `<div class="q" data-a="${dap}"><p>${hoi.trim()}</p><ol>${ds.map((m) => `<li>${thoat(m[2].trim())}</li>`).join("")}</ol><div class="why">${than.trim().replace(/^(<p>)?\s*(?:đáp án|answer|correct)?\s*:?\s*[A-F][.):]\s*/i, "$1")}</div></div>`;
}

/**
 * Sửa những chỗ mô hình hay viết lệch khung mà vẫn đoán được ý:
 * - <h1> trong thân (đầu trang đã có tiêu đề) thành bỏ đi;
 * - chuỗi <details> trắc nghiệm (summary có A. B. C.) thành .quiz .q;
 * - chuỗi từ 3 <details> trở lên nằm trơn (không trong .cards, .quiz) thành thẻ ghi nhớ .cards.
 */
export function suaNoiDung(html: string): string {
  let s = html.replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi, "");
  // Gạch đầu dòng song ngữ "câu Anh<br><em>câu Việt</em>": gắn lang để nút EN/VI ẩn hiện được.
  s = s.replace(/<li>([^<]{3,}?)\s*<br\s*\/?>\s*<(em|i|span)>([^<]{3,}?)<\/\2>\s*<\/li>/gi, (m, a: string, _t, b: string) => {
    const [la, lb] = [laTiengViet(a), laTiengViet(b)];
    if (la === lb) return m;
    return `<li class="hai-ngu"><span lang="${la ? "vi" : "en"}" class="chi-ngu">${a.trim()}</span><span lang="${lb ? "vi" : "en"}" class="chi-ngu">${b.trim()}</span></li>`;
  });
  const D = String.raw`<details\b[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>`;
  const chuoi = new RegExp(`(?:${D}\\s*){2,}`, "gi");
  s = s.replace(chuoi, (khoi, _a, _b, viTri: number, toan: string) => {
    const truoc = toan.slice(Math.max(0, viTri - 300), viTri);
    const moTruoc = truoc.lastIndexOf('class="cards"') > truoc.lastIndexOf("</div>") || truoc.lastIndexOf('class="quiz"') > truoc.lastIndexOf("</div>");
    if (moTruoc) return khoi;
    const cac = [...khoi.matchAll(new RegExp(D, "gi"))];
    const cau = cac.map((m) => doiCauDetails(m[1], m[2]));
    if (cau.filter(Boolean).length >= Math.ceil(cac.length * 0.6)) {
      return `<div class="quiz">${cac.map((m, i) => cau[i] ?? m[0]).join("\n")}</div>`;
    }
    return cac.length >= 3 ? `<div class="cards">${khoi}</div>` : khoi;
  });
  return s;
}

/** Nhãn nút ngắn từ tiêu đề chương: "Chương 2: Mô hình..." thành "Ch 2". */
function nhanNgan(h2: string): string {
  const chu = h2.replace(/<small\b[\s\S]*?<\/small>/gi, "").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim().split(/\s+[/|]\s+|:\s/)[0];
  const so = chu.match(/^(?:chương|chapter|ch\.?|phần|part|bài|lesson|unit|tuần|week)\s*(\d+)/iu);
  if (so) return `Ch ${so[1]}`;
  return chu.length <= 16 ? chu : chu.slice(0, 15).trimEnd() + "…";
}

/**
 * Mô hình hay quên bọc chương bằng <section data-tab>, khi đó cả trang thành một trang dài không có thanh chương.
 * Nếu không có section data-tab nào mà có từ 2 thẻ <h2> trở lên thì tự chia: mỗi <h2> mở một chương.
 * Phần trước <h2> đầu tiên (lời mở) gộp vào chương đầu.
 */
export function chiaTheoH2(html: string): string {
  if (/<section\b[^>]*\bdata-tab\b/i.test(html)) return html;
  // Bỏ các thẻ <section>/<article> trơn bao ngoài để chia không bị lệch thẻ.
  const tron = html.replace(/<\/?(?:section|article)\b[^>]*>/gi, "");
  const vt = [...tron.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)];
  if (vt.length < 2) return html;
  const phan: string[] = [];
  for (let i = 0; i < vt.length; i++) {
    const dau = i === 0 ? 0 : vt[i].index!;
    const cuoi = i + 1 < vt.length ? vt[i + 1].index! : tron.length;
    let khuc = tron.slice(dau, cuoi);
    if (i === 0) {
      // Lời mở trước <h2> đầu tiên: đặt vào hộp ý chính, sau tiêu đề chương.
      const mo = tron.slice(0, vt[0].index!).trim();
      if (mo && /^(?:<p\b[\s\S]*?<\/p>\s*)+$/i.test(mo)) khuc = vt[0][0] + `<div class="big">${mo}</div>` + tron.slice(vt[0].index! + vt[0][0].length, cuoi);
    }
    phan.push(`<section data-tab="${thoat(nhanNgan(vt[i][1]))}">${khuc}</section>`);
  }
  return phan.join("\n");
}

/** Đánh mã cho các <section data-tab="..."> (mỗi cái là một chương/thẻ), trả về nội dung đã gắn id và danh sách nút. */
function tachChuong(html: string): { html: string; chuong: Chuong[] } {
  html = chiaTheoH2(html);
  const chuong: Chuong[] = [];
  const ra = html.replace(/<section\b([^>]*)\bdata-tab\s*=\s*("([^"]*)"|'([^']*)')([^>]*)>/gi, (_m, a, _q, n1, n2, b) => {
    const id = `c${chuong.length + 1}`;
    const nhan = (n1 ?? n2 ?? "").trim() || `Phần ${chuong.length + 1}`;
    chuong.push({ id, nhan });
    const conLai = `${a}${b}`.replace(/\sid\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "").replace(/\s+$/, "");
    return `<section id="${id}" data-tab="${thoat(nhan)}"${conLai}>`;
  });
  return { html: ra, chuong };
}

const CSS = `
:root{color-scheme:dark;
--bg:#14171c;--card:#1b2027;--card2:#232a33;--ink:#dfe3e8;--strong:#f4f6f8;--muted:#98a2af;--line:#2c343f;--code:#10141a;
--accent:#7cbcff;--accent-bg:#172739;--accent-line:#2b4b6c;--on-accent:#0d1117;
--green:#5fcb95;--green-bg:#142820;--green-line:#24503a;
--amber:#e8b84a;--amber-bg:#2a2313;--amber-line:#574619;
--red:#f28b80;--red-bg:#331f1d;--red-line:#6b3530;
--purple:#c7adf6;--purple-bg:#221c31;--purple-line:#463a63;
--serif:"Iowan Old Style","Palatino Linotype","Book Antiqua",Palatino,Charter,"Noto Serif",Georgia,serif;
--sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans","Helvetica Neue",Arial,sans-serif;
--w:720px}
@media (prefers-color-scheme:light){:root{color-scheme:light;
--bg:#f6f7f9;--card:#fff;--card2:#eef1f4;--ink:#262d36;--strong:#0f141a;--muted:#5d6673;--line:#dfe3e8;--code:#f2f4f7;
--accent:#1663c7;--accent-bg:#ebf3fd;--accent-line:#bcd5f3;--on-accent:#fff;
--green:#17794a;--green-bg:#e9f6ef;--green-line:#b5dcc4;
--amber:#8f5f00;--amber-bg:#fff6de;--amber-line:#ebd38c;
--red:#b83a2c;--red-bg:#fdeeec;--red-line:#f1b9b2;
--purple:#6a48b5;--purple-bg:#f3eefc;--purple-line:#d6c8f1}}
*{box-sizing:border-box;min-width:0}
html,body{margin:0;background:var(--bg);color:var(--ink);font:16.5px/1.7 var(--sans);-webkit-text-size-adjust:100%}
body{overflow-x:clip}
img,svg{max-width:100%;height:auto}
a{color:var(--accent);text-underline-offset:2px}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
header.dau{max-width:1120px;margin:0 auto;padding:44px 24px 22px}
header.dau h1{font-family:var(--serif);font-size:clamp(28px,4.4vw,42px);line-height:1.15;font-weight:600;letter-spacing:-.012em;margin:0;color:var(--strong);max-width:28ch;text-wrap:balance}
header.dau p{margin:12px 0 0;color:var(--muted);font-size:17px;max-width:62ch}
.so-lieu{display:flex;flex-wrap:wrap;gap:6px 26px;margin:20px 0 0;padding:0;list-style:none;color:var(--muted);font-size:14px}
.so-lieu li{margin:0}
.so-lieu b{font-family:var(--serif);font-size:22px;font-weight:600;color:var(--strong);margin-right:5px}
.thanh{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line)}
@supports (backdrop-filter:blur(8px)){.thanh{background:color-mix(in srgb,var(--bg) 86%,transparent);backdrop-filter:blur(12px)}}
.thanh:not(:has(nav.chuong)){display:none}
.js.co-sn .thanh{display:block}
.thanh>.trong{max-width:1120px;margin:0 auto;padding:6px 24px;display:flex;gap:12px;align-items:center;min-height:48px}
.tien-do{height:2px;background:var(--accent);transform-origin:0 50%;transform:scaleX(0)}
nav.chuong{flex:1 1 auto;display:none;gap:2px;overflow-x:auto;scrollbar-width:none}
nav.chuong::-webkit-scrollbar{display:none}
.js nav.chuong{display:flex}
nav.chuong button{flex:0 0 auto;border:0;background:none;color:var(--muted);padding:8px 12px;border-radius:8px;font:inherit;font-size:14.5px;font-weight:500;cursor:pointer;white-space:nowrap}
nav.chuong button:hover{color:var(--strong);background:var(--card2)}
nav.chuong button.on{color:var(--strong);background:var(--card2);box-shadow:inset 0 -2px 0 var(--accent);font-weight:600}
.ngu{display:none;flex:0 0 auto;margin-left:auto;border:1px solid var(--line);border-radius:8px;overflow:hidden}
.js.co-sn .ngu{display:flex}
.ngu button{border:0;background:none;color:var(--muted);padding:5px 10px;font:inherit;font-size:13px;cursor:pointer}
.ngu button.on{background:var(--card2);color:var(--strong);font-weight:600}
main{max-width:calc(var(--w) + 48px);margin:0 auto;padding:34px 24px 8px}
aside.muc{display:none}
@media (min-width:1100px){
body.tai-lieu main{max-width:1120px;display:grid;grid-template-columns:210px minmax(0,var(--w));gap:0 64px}
body.tai-lieu main>.bai{grid-column:2}
.js.co-muc aside.muc{display:block;position:sticky;top:76px;align-self:start;max-height:calc(100vh - 96px);overflow:auto;font-size:13.5px;line-height:1.45}
.js.co-muc .muc-dt{display:none}}
.muc p{margin:0 0 10px;font-weight:600;color:var(--strong);font-size:13.5px}
.muc a,.muc-dt a{display:flex;gap:8px;color:var(--muted);text-decoration:none;padding:5px 0 5px 12px;border-left:2px solid var(--line)}
.muc a:hover,.muc-dt a:hover{color:var(--strong)}
.muc a.on{color:var(--strong);border-left-color:var(--accent)}
.muc a i,.muc-dt a i{font-style:normal;color:var(--accent);font-variant-numeric:tabular-nums;flex:0 0 auto}
.muc-dt{margin:18px 0 6px;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 14px}
.muc-dt>summary{color:var(--strong);font-weight:600;font-size:15px}
.muc-dt[open]>summary{margin-bottom:8px}
.muc-dt a{font-size:14.5px}
.js section[data-tab]{display:none}
.js section[data-tab].on{display:block}
section[data-tab]{scroll-margin-top:70px}
.tiep{display:none;margin:44px 0 6px;padding-top:20px;border-top:1px solid var(--line);text-align:right}
.js .tiep{display:block}
.tiep button{border:1px solid var(--line);background:var(--card);color:var(--strong);border-radius:10px;padding:10px 16px;font:inherit;font-size:15px;font-weight:600;cursor:pointer;text-align:left}
.tiep button small{display:block;font-weight:400;color:var(--muted);font-size:12.5px}
.tiep button:hover{border-color:var(--accent)}
h2{font-family:var(--serif);font-size:clamp(26px,3.4vw,34px);line-height:1.2;font-weight:600;letter-spacing:-.01em;margin:0 0 8px;color:var(--strong);text-wrap:balance}
h2[data-so]::before{content:attr(data-so);display:block;font-size:76px;line-height:.9;font-weight:500;color:var(--accent);opacity:.5;margin:0 0 14px;font-variant-numeric:lining-nums}
h2 small{display:block;font-family:var(--sans);font-size:16.5px;line-height:1.5;color:var(--muted);font-weight:400;letter-spacing:0;margin-top:8px}
h3{font-size:20px;line-height:1.35;font-weight:650;margin:46px 0 12px;color:var(--strong);scroll-margin-top:72px}
h3 .so{color:var(--accent);font-variant-numeric:tabular-nums;margin-right:.55em}
h3 small,h4 small{color:var(--muted);font-weight:400;font-size:.82em}
h4{font-size:16.5px;margin:24px 0 6px;color:var(--strong)}
p{margin:10px 0}
b,strong{color:var(--strong);font-weight:650}
ul,ol{padding-left:22px;margin:8px 0}
li{margin:6px 0;padding-left:2px}
li::marker{color:var(--accent)}
ol>li::marker{font-weight:600;font-variant-numeric:tabular-nums}
hr{border:0;border-top:1px solid var(--line);margin:28px 0}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 18px;margin:14px 0}
.big,.memo,.book,.warn,.ex{border-radius:10px;padding:14px 18px;margin:18px 0}
.big{background:var(--accent-bg);box-shadow:inset 3px 0 0 var(--accent);font-size:17px}
.memo{background:var(--purple-bg);box-shadow:inset 3px 0 0 var(--purple)}
.book{background:var(--green-bg);box-shadow:inset 3px 0 0 var(--green)}
.warn{background:var(--amber-bg);box-shadow:inset 3px 0 0 var(--amber)}
.ex{background:var(--card);border:1px dashed var(--line);box-shadow:inset 3px 0 0 var(--muted)}
.big b.t,.memo b.t,.book b.t,.warn b.t,.ex b.t{display:block;margin-bottom:4px;font-size:14.5px}
.big b.t{color:var(--accent)}.memo b.t{color:var(--purple)}.book b.t{color:var(--green)}.warn b.t{color:var(--amber)}.ex b.t{color:var(--muted)}
.big>:first-child,.memo>:first-child,.book>:first-child,.warn>:first-child,.ex>:first-child,.card>:first-child{margin-top:0}
.big>:last-child,.memo>:last-child,.book>:last-child,.warn>:last-child,.ex>:last-child,.card>:last-child{margin-bottom:0}
.en{color:var(--accent);font-weight:600}
.vi{color:var(--muted)}
.f{font-family:ui-monospace,"SFMono-Regular",Consolas,Menlo,monospace;background:var(--code);border:1px solid var(--line);border-radius:10px;padding:12px 16px;margin:12px 0;display:block;font-size:15px;overflow-x:auto;white-space:pre-wrap;color:var(--strong)}
code{font-family:ui-monospace,"SFMono-Regular",Consolas,Menlo,monospace;font-size:.9em;background:var(--code);border:1px solid var(--line);border-radius:5px;padding:0 4px}
pre{background:var(--code);border:1px solid var(--line);border-radius:10px;padding:12px 14px;overflow-x:auto}
pre code{border:0;padding:0;background:none}
.tbl{overflow-x:auto;margin:14px 0;border:1px solid var(--line);border-radius:10px;background:var(--card)}
table{border-collapse:collapse;width:100%;font-size:15px}
.tbl>table{margin:0}
th,td{padding:9px 12px;text-align:left;vertical-align:top;border-top:1px solid var(--line)}
th{background:var(--card2);color:var(--strong);font-size:13.5px;font-weight:650;border-top:0}
tr:first-child>td{border-top:0}
th+th,td+td{border-left:1px solid var(--line)}
td:first-child{color:var(--strong);font-weight:600}
td.num,th.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.pill{display:inline-block;font-size:12px;line-height:1.6;padding:0 8px;border-radius:999px;background:var(--card2);border:1px solid var(--line);color:var(--muted);margin-left:6px;vertical-align:middle;font-weight:400}
.grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.grid2,.grid3,.cards{align-items:start}
.grid2>*,.grid3>*{margin:0}
.flow{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:14px 0}
.flow>span{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:8px 12px;font-size:14.5px;font-weight:600;color:var(--strong)}
.flow>i{font-style:normal;color:var(--accent)}
details{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin:10px 0}
summary{cursor:pointer;font-weight:600;color:var(--strong)}
details[open]>summary{margin-bottom:6px}
.sn{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 28px;margin:10px 0}
.sn>[lang=vi]{color:var(--muted)}
.sn>*{margin:0}
li.hai-ngu>span{display:block}
li.hai-ngu>[lang=vi]{color:var(--muted);font-size:.94em;margin-top:2px}
[data-ngu=vi] li.hai-ngu>[lang=vi]{color:var(--ink);font-size:1em;margin-top:0}
ul:has(>li.sn),ol:has(>li.sn){list-style:none;padding-left:0}
li.sn{margin:0;padding:9px 0;border-top:1px solid var(--line)}
li.sn:first-child{border-top:0}
[data-ngu=en] .sn,[data-ngu=vi] .sn{display:block}
[data-ngu=en] .sn>[lang=vi],[data-ngu=vi] .sn>[lang=en],[data-ngu=en] [lang=vi].chi-ngu,[data-ngu=vi] [lang=en].chi-ngu{display:none}
[data-ngu=vi] .sn>[lang=vi]{color:var(--ink)}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;margin:16px 0}
.cards>details{margin:0;padding:16px 18px 14px;border-radius:12px;min-height:104px;transition:background-color .15s,border-color .15s}
.cards>details>summary{list-style:none;font-family:var(--serif);font-size:19px;line-height:1.3;font-weight:600}
.cards>details>summary::-webkit-details-marker{display:none}
.cards>details>summary::after{content:"Bấm để lật";display:block;font-family:var(--sans);font-size:12.5px;font-weight:400;color:var(--muted);margin-top:10px}
.cards>details[open]{background:var(--purple-bg);border-color:var(--purple-line)}
.cards>details[open]>summary::after{content:none}
.cards>details[open]>summary{margin-bottom:8px;color:var(--purple)}
.quiz .q{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 18px;margin:14px 0}
.quiz .q>p:first-child{margin:0 0 10px;font-weight:600;color:var(--strong);font-size:16.5px}
.quiz .q ol,.quiz .q ul{list-style:upper-alpha}
.quiz button.o{display:flex;align-items:flex-start;gap:12px;width:100%;text-align:left;border:1px solid var(--line);background:var(--bg);border-radius:10px;padding:10px 12px;margin:6px 0;font:inherit;font-size:15.5px;line-height:1.5;cursor:pointer;color:var(--ink)}
.quiz button.o>i{flex:0 0 26px;height:26px;border-radius:50%;display:grid;place-items:center;font-style:normal;font-weight:700;font-size:13px;color:var(--muted);border:1px solid var(--line);background:var(--card)}
.quiz button.o:hover:not(:disabled){border-color:var(--accent)}
.quiz button.o:disabled{cursor:default}
.quiz button.o.right{background:var(--green-bg);border-color:var(--green)}
.quiz button.o.right>i{background:var(--green);border-color:var(--green);color:var(--on-accent)}
.quiz button.o.wrong{background:var(--red-bg);border-color:var(--red)}
.quiz button.o.wrong>i{background:var(--red);border-color:var(--red);color:var(--on-accent)}
.quiz .why{margin-top:10px;font-size:15px;background:var(--code);border-radius:10px;padding:10px 14px;box-shadow:inset 3px 0 0 var(--green)}
.js .quiz .why{display:none}
.js .quiz .why.show{display:block}
.diem{display:none;align-items:center;gap:12px;margin:10px 0 4px;position:sticky;top:56px;z-index:2;background:var(--bg);padding:8px 0}
.js .diem{display:flex}
.diem span{font-weight:650;color:var(--strong)}
.diem .vach{flex:1;height:6px;border-radius:99px;background:var(--card2);overflow:hidden}
.diem .vach>i{display:block;height:100%;width:0;background:var(--green);transition:width .25s}
.diem button{border:1px solid var(--line);background:var(--card);color:var(--muted);border-radius:8px;padding:4px 12px;font:inherit;font-size:13px;cursor:pointer}
footer{max-width:1120px;margin:36px auto 0;padding:16px 24px 44px;color:var(--muted);font-size:13px;border-top:1px solid var(--line)}
body.thong-bao main,body.thong-bao header.dau,body.thong-bao footer{max-width:680px}
body.thong-bao main>.card:first-child{padding:24px 26px}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
@media (max-width:720px){nav.chuong{-webkit-mask-image:linear-gradient(90deg,#000 82%,transparent);mask-image:linear-gradient(90deg,#000 82%,transparent)}html,body{font-size:16px}header.dau{padding:28px 16px 16px}header.dau p{font-size:16px}.thanh>.trong{padding:4px 10px;min-height:44px}main{padding:22px 16px 8px}h2[data-so]::before{font-size:60px}h3{font-size:18.5px;margin-top:36px}.grid2,.grid3,.sn{grid-template-columns:minmax(0,1fr)}.sn>[lang=vi]{margin-top:2px}.ngu button{padding:5px 8px}footer{padding:14px 16px 36px}.diem{top:48px}}
@media (max-width:600px){table{font-size:14px}th,td{padding:8px 9px}}
@media print{.thanh,.ngu,.tiep,.diem button,.muc,.muc-dt{display:none!important}.js section[data-tab]{display:block!important}.js .quiz .why{display:block}body{background:#fff;color:#000}body.tai-lieu main{display:block}}
`;

const JS = `{
var d=document,R=d.documentElement;R.classList.add("js");
var secs=[].slice.call(d.querySelectorAll("section[data-tab]")),nav=d.querySelector("nav.chuong"),muc=d.querySelector("aside.muc"),td=d.querySelector(".tien-do"),hien=null;
function txt(e){var c=e.cloneNode(true);[].forEach.call(c.querySelectorAll("small,.so"),function(x){x.remove()});return c.textContent.replace(/\\s+/g," ").trim()}
secs.forEach(function(s){
  var h2=s.querySelector("h2"),lab=s.getAttribute("data-tab")||"",m=lab.match(/^Ch (\\d+)$/)||(h2&&txt(h2).match(/^(?:Chương|Chapter|Ch\\.?)\\s*(\\d+)/i)),so=m?m[1]:"";
  if(h2&&so&&!h2.closest(".big,.card,details")){h2.setAttribute("data-so",so);var tn=h2.firstChild;if(tn&&tn.nodeType===3){var bo=tn.nodeValue.replace(/^\\s*(?:Chương|Chapter|Ch\\.?)\\s*\\d+\\s*[:.\\-–]\\s*/i,"").replace(/(\\s\\/\\s*)(?:Chương|Chapter|Ch\\.?)\\s*\\d+\\s*[:.\\-–]\\s*/i,"$1");if(bo.trim())tn.nodeValue=bo}}
  var h3s=[].slice.call(s.querySelectorAll("h3")).filter(function(h){return !h.closest(".big,.memo,.book,.warn,.ex,.card,details,.q")});
  s._muc=h3s.map(function(h,k){
    if(!h.id)h.id=s.id+"-"+(k+1);
    var t=txt(h),n="";
    if(so&&!/^\\d+(\\.\\d+)*[.)]?\\s/.test(t)){n=so+"."+(k+1);var sp=d.createElement("span");sp.className="so";sp.textContent=n;h.insertBefore(sp,h.firstChild)}
    return {h:h,t:t,n:n}});
  if(s._muc.length>=3){
    var dt=d.createElement("details");dt.className="muc-dt";var su=d.createElement("summary");su.textContent="Trong phần này ("+s._muc.length+" mục)";dt.appendChild(su);
    s._muc.forEach(function(x){var a=d.createElement("a");a.href="#"+x.h.id;if(x.n){var i=d.createElement("i");i.textContent=x.n;a.appendChild(i)}a.appendChild(d.createTextNode(x.t));dt.appendChild(a)});
    var sau=h2&&h2.parentNode===s?h2:null;if(sau&&sau.nextElementSibling&&sau.nextElementSibling.matches(".big"))sau=sau.nextElementSibling;
    s.insertBefore(dt,sau?sau.nextSibling:s.firstChild)}
});
function veMuc(s){
  if(!muc)return;muc.innerHTML="";
  if(!s||!s._muc||s._muc.length<2){R.classList.remove("co-muc");return}
  R.classList.add("co-muc");var p=d.createElement("p");p.textContent="Trong phần này";muc.appendChild(p);
  s._muc.forEach(function(x){var a=d.createElement("a");a.href="#"+x.h.id;if(x.n){var i=d.createElement("i");i.textContent=x.n;a.appendChild(i)}a.appendChild(d.createTextNode(x.t));x.a=a;muc.appendChild(a)})}
var cho=false;
function cuon(){cho=false;
  var H=d.documentElement.scrollHeight-innerHeight;if(td)td.style.transform="scaleX("+(H>0?Math.min(1,scrollY/H):0)+")";
  if(!hien||!hien._muc)return;var cur=null;hien._muc.forEach(function(x){if(x.h.getBoundingClientRect().top<120)cur=x});
  hien._muc.forEach(function(x){if(x.a)x.a.classList.toggle("on",x===cur)})}
addEventListener("scroll",function(){if(!cho){cho=true;requestAnimationFrame(cuon)}},{passive:true});
function show(id,top){
  secs.forEach(function(s){var on=s.id===id;s.classList.toggle("on",on);if(on)hien=s});
  if(nav)[].forEach.call(nav.children,function(b){var on=b.getAttribute("data-id")===id;b.classList.toggle("on",on);b.setAttribute("aria-selected",on?"true":"false");if(on)b.parentNode.scrollLeft=b.offsetLeft-40});
  veMuc(hien);
  if(top){var t=d.querySelector(".thanh");scrollTo(0,t?Math.min(scrollY,t.offsetTop):0)}
  cuon()}
if(secs.length>1&&nav){
  [].forEach.call(nav.children,function(b){b.onclick=function(){show(b.getAttribute("data-id"),true)}});
  secs.forEach(function(s,i){if(i<secs.length-1){var t=d.createElement("div");t.className="tiep";var b=d.createElement("button");var sm=d.createElement("small");sm.textContent="Phần tiếp theo";b.appendChild(sm);b.appendChild(d.createTextNode(secs[i+1].getAttribute("data-tab")));b.onclick=function(){show(secs[i+1].id,true)};t.appendChild(b);s.appendChild(t)}});
  var h=(location.hash||"").slice(1),dau=secs[0].id;if(h){var e=d.getElementById(h),s=e&&e.closest&&e.closest("section[data-tab]");if(s)dau=s.id}
  show(dau,false)
}else{secs.forEach(function(s){s.classList.add("on")});hien=secs[0]||null;veMuc(hien);cuon()}
d.addEventListener("click",function(ev){var a=ev.target.closest&&ev.target.closest('a[href^="#"]');if(!a)return;var e=d.getElementById(a.getAttribute("href").slice(1));if(!e)return;var s=e.closest("section[data-tab]");ev.preventDefault();if(s&&s!==hien)show(s.id,false);var dt=a.closest(".muc-dt");if(dt)dt.open=false;e.scrollIntoView({block:"start"})});
if(d.querySelector(".sn,.chi-ngu")){R.classList.add("co-sn");var g=d.querySelector(".ngu");[].forEach.call(g.children,function(b){b.onclick=function(){R.setAttribute("data-ngu",b.getAttribute("data-n"));[].forEach.call(g.children,function(x){x.classList.toggle("on",x===b)})}})}
[].forEach.call(d.querySelectorAll(".quiz"),function(qz){
  var qs=[].slice.call(qz.querySelectorAll(".q"));if(!qs.length)return;
  var bar=d.createElement("div");bar.className="diem";var sp=d.createElement("span");var v=d.createElement("div");v.className="vach";var vi=d.createElement("i");v.appendChild(vi);var rs=d.createElement("button");rs.textContent="Làm lại";bar.appendChild(sp);bar.appendChild(v);bar.appendChild(rs);qz.insertBefore(bar,qz.firstChild);
  var dung=0,xong=0;function cap(){sp.textContent="Đúng "+dung+"/"+qs.length;vi.style.width=(100*xong/qs.length)+"%";v.title="Đã làm "+xong+"/"+qs.length+" câu"}
  var ds=[];
  qs.forEach(function(q){var l=q.querySelector("ol,ul");if(!l)return;var a=(q.getAttribute("data-a")||"").trim().toUpperCase();var dap=/^[A-Z]$/.test(a)?a.charCodeAt(0)-65:parseInt(a,10)-1;
    var box=d.createElement("div");var bs=[];[].slice.call(l.children).forEach(function(li,i){var b=d.createElement("button");b.className="o";var k=d.createElement("i");k.textContent=String.fromCharCode(65+i);var t=d.createElement("span");t.innerHTML=li.innerHTML;b.appendChild(k);b.appendChild(t);bs.push(b);box.appendChild(b)});
    l.parentNode.replaceChild(box,l);var why=q.querySelector(".why");
    bs.forEach(function(b,i){b.onclick=function(){bs.forEach(function(x,j){x.disabled=true;if(j===dap)x.classList.add("right")});if(i!==dap)b.classList.add("wrong");else dung++;xong++;if(why)why.classList.add("show");cap()}});
    ds.push(function(){bs.forEach(function(x){x.disabled=false;x.classList.remove("right","wrong")});if(why)why.classList.remove("show")})});
  rs.onclick=function(){ds.forEach(function(f){f()});dung=0;xong=0;cap()};cap()});
}`;


/** Số nguyên giả ngẫu nhiên ổn định theo chữ (cùng câu hỏi thì cùng thứ tự). */
function bam(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Trộn thứ tự phương án của mỗi câu .q và sửa data-a cho khớp.
 * Mô hình hay đặt đáp án đúng ở cùng một vị trí (thường là B), đoán mò cũng được điểm cao.
 * Câu nào có danh sách lồng nhau hoặc data-a không hiểu được thì để nguyên.
 */
export function tronDapAn(html: string): string {
  const moQ = /<div\b[^>]*\bclass\s*=\s*"q"[^>]*>/gi;
  let ra = "";
  let cuoi = 0;
  for (const m of html.matchAll(moQ)) {
    const batDau = m.index!;
    if (batDau < cuoi) continue;
    const the = m[0];
    const a = the.match(/\bdata-a\s*=\s*"([^"]*)"/i)?.[1]?.trim().toUpperCase() ?? "";
    const sau = batDau + the.length;
    const moDs = /<(ol|ul)\b[^>]*>/i.exec(html.slice(sau));
    if (!moDs) continue;
    const dauDs = sau + moDs.index + moDs[0].length;
    const dong = html.toLowerCase().indexOf(`</${moDs[1].toLowerCase()}>`, dauDs);
    if (dong < 0) continue;
    const trong = html.slice(dauDs, dong);
    if (/<(ol|ul)\b/i.test(trong)) continue;
    const cac = trong.split(/<li\b[^>]*>/i).slice(1).map((x) => x.replace(/<\/li>\s*$/i, "").trim());
    const dap = /^[A-Z]$/.test(a) ? a.charCodeAt(0) - 65 : parseInt(a, 10) - 1;
    if (cac.length < 2 || !(dap >= 0 && dap < cac.length)) continue;
    const thuTu = cac.map((_, i) => i);
    let h = bam(html.slice(sau, dauDs) + cac.join("|"));
    for (let i = thuTu.length - 1; i > 0; i--) {
      h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
      const j = h % (i + 1);
      [thuTu[i], thuTu[j]] = [thuTu[j], thuTu[i]];
    }
    const moi = String.fromCharCode(65 + thuTu.indexOf(dap));
    const theMoi = /\bdata-a\s*=/i.test(the) ? the.replace(/\bdata-a\s*=\s*"[^"]*"/i, `data-a="${moi}"`) : the;
    ra += html.slice(cuoi, batDau) + theMoi + html.slice(sau, dauDs) + thuTu.map((i) => `<li>${cac[i]}</li>`).join("");
    cuoi = dong;
  }
  return ra + html.slice(cuoi);
}

/**
 * Soát một trang tai_lieu kiểu ôn thi trước khi đăng. Trả về danh sách điều còn thiếu (rỗng là đạt).
 * Chỉ soát trang có vẻ là trang học (tiêu đề nói ôn, thi, học, quiz, hoặc có từ 2 chương trở lên).
 */
export function soatTrangHoc(tieuDe: string, noiDung: string): string[] {
  const s = chiaTheoH2(suaNoiDung(locNoiDung(noiDung)));
  const chuong = s.split(/<section\b[^>]*\bdata-tab\b[^>]*>/i).slice(1);
  const laTrangHoc = /(?<!\p{L})(?:ôn|thi|học|quiz|review|study|exam|chương|chapter)(?!\p{L})/iu.test(tieuDe) || chuong.length >= 2;
  if (!laTrangHoc) return [];
  const thieu: string[] = [];
  const soCau = (s.match(/<div\b[^>]*\bclass\s*=\s*"q"/gi) ?? []).length;
  if (!/class\s*=\s*"quiz"/i.test(s) || soCau === 0) {
    thieu.push('chưa có trắc nghiệm tự chấm điểm: dùng <div class="quiz"><div class="q" data-a="C">...<ol><li>...</li></ol><div class="why">...</div></div></div>, đừng làm câu hỏi bằng <details>');
  } else {
    const it = s.split(/<div\b[^>]*\bclass\s*=\s*"q"[^>]*>/i).slice(1).filter((q) => (q.split(/<\/(?:ol|ul)>/i)[0].match(/<li\b/gi) ?? []).length < 4).length;
    if (it) thieu.push(`${it} câu trắc nghiệm có dưới 4 phương án; mỗi câu nên có 4 phương án hợp lý`);
    const can = Math.max(1, chuong.length) * 6;
    if (soCau < can) thieu.push(`mới có ${soCau} câu trắc nghiệm; nên có 6 đến 10 câu mỗi chương (khoảng ${can} câu trở lên)`);
  }
  if (!/class\s*=\s*"cards"/i.test(s)) thieu.push('chưa có thẻ ghi nhớ <div class="cards"><details><summary>Thuật ngữ</summary>Định nghĩa</details>...</div>');
  const mong = chuong.filter((c) => c.length < 8000).length;
  if (chuong.length >= 2 && mong) thieu.push(`${mong}/${chuong.length} chương dưới 8 KB HTML, có thể quá mỏng để học thay slide; nếu tài liệu của chương đó dài thì viết đủ từng mục của tài liệu (định nghĩa, mô hình, tác giả, ví dụ), thêm bảng thuật ngữ, .ex, .memo, .warn`);
  return thieu;
}

export type DauVaoKhung = { tieuDe: string; moTa?: string; mau: Exclude<Mau, "tu_do">; noiDung: string; ngay?: string };

/** Bọc nội dung đã lọc vào khung. Tiêu đề, mô tả do chương trình thoát ký tự. */
export function dungTrang(v: DauVaoKhung): string {
  const { html, chuong } = tachChuong(tronDapAn(suaNoiDung(locNoiDung(v.noiDung))));
  const nav = chuong.length > 1
    ? `<nav class="chuong" aria-label="Các phần">${chuong.map((c) => `<button type="button" data-id="${c.id}">${thoat(c.nhan)}</button>`).join("")}</nav>`
    : "";
  const moTa = v.moTa?.trim() ? `<p>${thoat(v.moTa.trim())}</p>` : "";
  const ngay = v.ngay ? ` · ${thoat(v.ngay)}` : "";
  const soChuong = chuong.filter((c) => /^Ch\s*\d+$/i.test(c.nhan)).length;
  const soThe = (html.match(/<div\b[^>]*class="cards"[^>]*>[\s\S]*?<\/div>/gi) ?? []).reduce((n, k) => n + (k.match(/<details\b/gi) ?? []).length, 0);
  const soCau = (html.match(/<div\b[^>]*\bclass="q"/gi) ?? []).length;
  const soLieu = [
    soChuong ? `<li><b>${soChuong}</b>chương</li>` : chuong.length > 1 ? `<li><b>${chuong.length}</b>phần</li>` : "",
    soThe ? `<li><b>${soThe}</b>thẻ ghi nhớ</li>` : "",
    soCau ? `<li><b>${soCau}</b>câu trắc nghiệm</li>` : "",
  ].join("");
  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${thoat(v.tieuDe)}</title>
<style>${CSS}</style>
</head>
<body class="${v.mau === "thong_bao" ? "thong-bao" : "tai-lieu"}">
<header class="dau">
<h1>${thoat(v.tieuDe)}</h1>${moTa}${soLieu && v.mau !== "thong_bao" ? `<ul class="so-lieu">${soLieu}</ul>` : ""}
</header>
<div class="thanh"><div class="trong">${nav}
<div class="ngu" role="group" aria-label="Ngôn ngữ"><button type="button" data-n="" class="on">EN + VI</button><button type="button" data-n="en">EN</button><button type="button" data-n="vi">VI</button></div></div><div class="tien-do"></div></div>
<main>
<aside class="muc" aria-label="Mục lục phần này"></aside>
<div class="bai">
${html}
</div>
</main>
<footer>Trang do lễ tân AI của Phúc soạn theo yêu cầu${ngay}. Nội dung có thể chưa chính xác hoàn toàn, nên đối chiếu với tài liệu gốc.</footer>
<script>${JS}</script>
</body>
</html>`;
}

/** Hướng dẫn cho mô hình, đưa vào mô tả công cụ tao_trang. Giữ ngắn: đây là thứ quyết định trang đẹp hay xấu. */
export const HUONG_DAN_KHUNG = `Chọn mau:
- "tai_lieu" ĐÃ CÓ SẴN thẻ ghi nhớ lật, trắc nghiệm tự chấm điểm, nút đổi EN/VI, thanh chương, chế độ sáng tối. Không cần "tu_do" để có những thứ này.
- "tai_lieu" (mặc định: ôn thi, tóm tắt, ghi chú, hướng dẫn, bảng so sánh, lịch) và "thong_bao" (thiệp, thông báo, lời mời ngắn): noi_dung CHỈ là phần thân trang bằng HTML, không <html>/<head>/<style>/<script>, không style="". Chương trình tự thêm đầu trang (tieu_de, mo_ta), CSS, thanh chương, chấm điểm trắc nghiệm, nút EN/VI. Mọi thứ ngoài danh sách lớp dưới đây sẽ trông như chữ thường.
- "tu_do": CHỈ khi chính người nhắn yêu cầu giao diện riêng (màu, bố cục khác) hoặc thứ khung không làm được (trò chơi, công cụ tính có ô nhập). Phải điền yeu_cau_giao_dien bằng nguyên văn câu họ đã nhắn để yêu cầu điều đó; chương trình đối chiếu với tin họ gửi gần đây, không khớp thì từ chối. Trang ôn thi, tóm tắt, tài liệu luôn dùng "tai_lieu", kể cả khi trang cũ từng làm kiểu khác.
Lớp có sẵn (tai_lieu, thong_bao):
- Chương/thẻ: <section data-tab="Ch 1">...</section>. Từ 2 section trở lên thì hiện thanh nút, mỗi lần một chương. Nhãn ngắn (2 đến 12 ký tự). Mở đầu chương bằng <h2>Tên chương (không cần ghi "Chương 1:", khung tự hiện số chương)<small>một dòng nói chương này về gì</small></h2>, rồi các mục <h3>, <h4>. Khung tự đánh số mục (1.1, 1.2) và làm mục lục bên cạnh từ các <h3>, nên đừng tự đánh số; mỗi mục lớn của tài liệu là một <h3> có tên ngắn, rõ.
- Hộp: <div class="big"><b class="t">Ý chính</b>...</div> (xanh dương: ý chính, kết luận), .memo (tím: mẹo nhớ), .book (xanh lá: bổ sung, nguồn), .warn (vàng: lưu ý, dễ nhầm), .ex (ví dụ), .card (khối trắng). Lưới .grid2, .grid3.
- Thuật ngữ: <span class="en">term</span>, chữ phụ <span class="vi">...</span>. Công thức: <div class="f">NPV = ...</div>. Quy trình: <div class="flow"><span>Bước 1</span><i>→</i><span>Bước 2</span></div>. Nhãn nhỏ: <span class="pill">Slide 12</span>. Bảng: <table> thường (td.num cho số). Phần dài ít dùng: <details><summary>...</summary>...</details>.
- Song ngữ: chỉ dùng khi người dùng yêu cầu song ngữ, cho đoạn thật sự cần cả hai thứ tiếng: <div class="sn"><p lang="en">...</p><p lang="vi">...</p></div> (hai cột, người xem bật EN/VI). Cách gọn hơn và nên ưu tiên: giải thích tiếng Việt, giữ thuật ngữ tiếng Anh bằng .en, và bảng 3 cột Term | Definition | Hiểu đơn giản.
- Thẻ ghi nhớ: <div class="cards"><details><summary>Mặt trước</summary>Mặt sau</details>...</div>.
- Trắc nghiệm: <div class="quiz"><div class="q" data-a="B"><p>Câu hỏi</p><ol><li>Đáp án A</li><li>Đáp án B</li></ol><div class="why">Giải thích</div></div>...</div>. Chương trình tự chấm điểm và tự trộn thứ tự phương án. Mỗi câu 4 phương án hợp lý, phương án sai phải là chỗ người học hay nhầm. Không làm trắc nghiệm bằng <details>.
Cách trình bày cho đẹp: mỗi chương mở bằng một hộp .big nói ý chính; ưu tiên bảng, danh sách, hộp hơn đoạn văn dài; đoạn văn 1 đến 3 câu; chữ in đậm chỉ cho từ khoá; không lặp lại cùng nội dung hai lần; không emoji trang trí. Không dồn cả chương vào một danh sách gạch đầu dòng.
Độ sâu (quan trọng nhất, trang mỏng là trang xấu): trang ôn thi làm từ tài liệu phải đủ để học thay cho slide. Đi theo đúng từng mục của tài liệu (1.1, 1.2...), mỗi mục một <h3>, giữ mọi định nghĩa, mô hình, phân loại, tên tác giả và năm, số liệu, ví dụ có trong tài liệu. Mỗi chương nên có: hộp .big ý chính; bảng thuật ngữ Term | Definition | Hiểu đơn giản; mỗi mô hình hay phân loại thành bảng hoặc .flow; ít nhất một hộp .ex ví dụ và một hộp .memo mẹo nhớ; .warn cho chỗ dễ nhầm khi thi; thẻ ghi nhớ .cards; và .quiz 6 đến 10 câu có .why giải thích. Một chương từ slide thường dài 8 đến 20 KB HTML; đừng tóm lược thành vài dòng. Nếu không thấy nội dung tài liệu trong cuộc trò chuyện, nói thật và nhờ họ gửi lại file thay vì viết từ trí nhớ.`;

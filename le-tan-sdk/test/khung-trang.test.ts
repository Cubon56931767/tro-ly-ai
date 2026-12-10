import { test } from "node:test";
import assert from "node:assert/strict";
import { dungTrang, soatTrangHoc, tronDapAn } from "../src/khung-trang.ts";

const cau = (i: number, a = "B") =>
  `<div class="q" data-a="${a}"><p>Câu ${i}?</p><ol><li>sai ${i}a</li><li>ĐÚNG ${i}</li><li>sai ${i}c</li><li>sai ${i}d</li></ol><div class="why">vì</div></div>`;

test("tronDapAn: trộn phương án, data-a vẫn chỉ đúng đáp án, không còn dồn vào B", () => {
  const goc = `<div class="quiz">${Array.from({ length: 15 }, (_, i) => cau(i)).join("")}</div>`;
  const ra = tronDapAn(goc);
  const cacCau = [...ra.matchAll(/<div class="q" data-a="([A-D])">([\s\S]*?)<\/ol>/g)];
  assert.equal(cacCau.length, 15);
  const dem: Record<string, number> = {};
  for (const [, a, than] of cacCau) {
    const li = [...than.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
    assert.equal(li.length, 4);
    assert.match(li[a.charCodeAt(0) - 65], /^ĐÚNG/);
    dem[a] = (dem[a] ?? 0) + 1;
  }
  assert.ok(Math.max(...Object.values(dem)) <= 8, JSON.stringify(dem));
  assert.ok(Object.keys(dem).length >= 3, JSON.stringify(dem));
  // Ổn định: dựng lại cho cùng kết quả; phần ngoài câu hỏi giữ nguyên.
  assert.equal(tronDapAn(goc), ra);
  assert.ok(ra.startsWith('<div class="quiz">') && ra.endsWith("</div>"));
});

test("tronDapAn: data-a số, danh sách lồng, data-a lạ thì xử lý an toàn", () => {
  const so = tronDapAn(`<div class="q" data-a="2"><p>x</p><ol><li>a</li><li>b</li><li>c</li></ol></div>`);
  const [, a, than] = so.match(/data-a="([A-C])">[\s\S]*?<ol>([\s\S]*?)<\/ol>/)!;
  assert.equal([...than.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1])[a.charCodeAt(0) - 65], "b");
  const long = `<div class="q" data-a="A"><ol><li>a<ul><li>x</li></ul></li><li>b</li></ol></div>`;
  assert.equal(tronDapAn(long), long);
  const la = `<div class="q" data-a="Z"><ol><li>a</li><li>b</li></ol></div>`;
  assert.equal(tronDapAn(la), la);
});

test("dungTrang trộn đáp án trắc nghiệm", () => {
  const html = dungTrang({ tieuDe: "t", mau: "tai_lieu", noiDung: `<div class="quiz">${Array.from({ length: 12 }, (_, i) => cau(i)).join("")}</div>` });
  const cacA = [...html.matchAll(/data-a="([A-D])"/g)].map((m) => m[1]);
  assert.equal(cacA.length, 12);
  assert.ok(cacA.filter((a) => a === "B").length < 12);
});

test("soatTrangHoc: trang học thiếu trắc nghiệm, thẻ, quá mỏng thì nêu ra; trang đủ hay thiệp thì đạt", () => {
  const mong = `<section data-tab="Ch 1"><p>ít</p><details><summary>Câu 1?</summary>B</details></section><section data-tab="Ch 2"><p>ít</p></section>`;
  const t = soatTrangHoc("Ôn thi Change Management", mong);
  assert.equal(t.length, 3);
  assert.match(t[0], /trắc nghiệm tự chấm điểm/);
  assert.match(t[1], /thẻ ghi nhớ/);
  assert.match(t[2], /2\/2 chương dưới 8 KB/);
  const dai = "<p>" + "nội dung ".repeat(1000) + "</p>";
  const day = (n: string) => `<section data-tab="${n}">${dai}<div class="cards"><details><summary>a</summary>b</details></div><div class="quiz">${Array.from({ length: 6 }, (_, i) => cau(i)).join("")}</div></section>`;
  assert.deepEqual(soatTrangHoc("Ôn thi", day("Ch 1") + day("Ch 2")), []);
  assert.deepEqual(soatTrangHoc("Thiệp mời sinh nhật", "<p>Mời bạn tới dự</p>"), []);
});

test("dungTrang: trang không có section data-tab thì tự chia tab theo <h2>, đổi <details> thành thẻ và trắc nghiệm", async () => {
  const { chiaTheoH2, suaNoiDung } = await import("../src/khung-trang.ts");
  const than = `<h1>Trùng tiêu đề</h1><p>Lời mở.</p>
<h2>Chương 1: Nền tảng / Chapter 1</h2><ul><li>Change is constant.<br><em>Thay đổi là hằng số.</em></li></ul>
<h2>Chapter 2: Models</h2><p>x</p>
<h2>Thẻ ghi nhớ / Flashcards</h2><details><summary>Tuning</summary><p>a</p></details><details><summary>Adaptation</summary><p>b</p></details><details><summary>Re-creation</summary><p>c</p></details>
<h2>Trắc nghiệm / Quiz</h2><details><summary>1. Hỏi?<br>A. một &nbsp; B. hai &nbsp; C. ba &nbsp; D. bốn</summary><p>B. hai đúng.</p></details><details><summary>2. Hỏi nữa?<br>A. x B. y C. z D. w</summary><p>D. w.</p></details>`;
  const html = dungTrang({ tieuDe: "Ôn thi", mau: "tai_lieu", noiDung: than });
  const nut = [...html.matchAll(/data-id="c\d">([^<]*)</g)].map((m) => m[1]);
  assert.deepEqual(nut, ["Ch 1", "Ch 2", "Thẻ ghi nhớ", "Trắc nghiệm"]);
  assert.ok(!html.includes("Trùng tiêu đề"));
  assert.match(html, /<div class="big"><p>Lời mở\.<\/p><\/div>/);
  assert.match(html, /<li class="hai-ngu"><span lang="en" class="chi-ngu">Change is constant\.<\/span><span lang="vi" class="chi-ngu">Thay đổi là hằng số\.<\/span><\/li>/);
  assert.match(html, /<div class="cards"><details>/);
  const cau = [...html.matchAll(/<div class="q" data-a="([A-D])"><p>([^<]*)<\/p><ol>([\s\S]*?)<\/ol><div class="why">([\s\S]*?)<\/div>/g)];
  assert.equal(cau.length, 2);
  const dung = cau.map(([, a, , ol]) => [...ol.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1])[a.charCodeAt(0) - 65]);
  assert.deepEqual(dung, ["hai", "w"]);
  assert.equal(cau[0][4], "<p>hai đúng.</p>");
  // Đã có section data-tab thì để nguyên; <details> trong .cards có sẵn không bị bọc lại.
  assert.equal(chiaTheoH2('<section data-tab="A"><h2>x</h2></section><h2>y</h2>'), '<section data-tab="A"><h2>x</h2></section><h2>y</h2>');
  const coSan = '<div class="cards"><details><summary>a</summary>b</details><details><summary>c</summary>d</details><details><summary>e</summary>f</details></div>';
  assert.equal(suaNoiDung(coSan), coSan);
});

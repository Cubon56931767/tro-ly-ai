// Tắt êm: khi launchd (hoặc người) gửi lệnh tắt lúc đang có tin trả lời dở, chờ các tin đó xong rồi mới thoát.
// Trước đây tắt ngay làm mất hẳn tin (Discord không gửi lại tin cũ khi chạy lại), người nhắn không nhận được gì.

/** Chờ tới khi dangXuLy() về 0 hoặc hết toiDaMs. Trả về số tin còn dở lúc thôi chờ (0 là xong hết). */
export async function choXong(
  dangXuLy: () => number,
  toiDaMs: number,
  buocMs = 1000,
  ngu: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<number> {
  let daCho = 0;
  while (dangXuLy() > 0 && daCho < toiDaMs) {
    await ngu(buocMs);
    daCho += buocMs;
  }
  return dangXuLy();
}

/** Gắn xử lý SIGTERM/SIGINT: ghi nhật ký, chờ tin dở (tối đa toiDaMs), rồi thoát. Lệnh tắt lần hai thì thoát ngay. */
export function ganTatEm(dangXuLy: () => number, nhatKy: (s: string) => void, toiDaMs: number) {
  let dangTat = false;
  const xuLy = async (tinHieu: string) => {
    if (dangTat) process.exit(0);
    dangTat = true;
    const n = dangXuLy();
    nhatKy(`nhận ${tinHieu}, ${n ? `chờ ${n} người đang được trả lời (tối đa ${Math.round(toiDaMs / 1000)} giây)` : "không có tin dở"}`);
    const con = await choXong(dangXuLy, toiDaMs);
    if (con) nhatKy(`tắt khi còn ${con} người chưa trả lời xong`);
    process.exit(0);
  };
  process.on("SIGTERM", () => void xuLy("SIGTERM"));
  process.on("SIGINT", () => void xuLy("SIGINT"));
}

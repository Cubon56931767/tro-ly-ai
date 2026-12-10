#!/bin/bash
# Bật các tác vụ tự chạy của macOS (LaunchAgent, giai đoạn 5). Cũng là lệnh bật lại sau khi đã tat.sh.
# Dùng: ~/tro-ly/scripts/khoi-dong.sh            bật hết: trợ lý riêng, bưu tá (và dọn nhật ký hằng ngày); lễ tân là le-tan-sdk
#       ~/tro-ly/scripts/khoi-dong.sh le-tan     chỉ bật lễ tân (tương tự: rieng, buu-ta)
# Bật xong thì:
#   - lúc đăng nhập, mỗi phần tự chạy;
#   - mỗi phút, trạm canh mở lại trợ lý riêng / lễ tân nếu phiên tmux không còn (không mở trùng);
#   - lễ tân tự khởi động lại sau 4 giờ sáng mỗi ngày, và ngay khi nó tự kết thúc hội thoại;
#   - bưu tá thoát lỗi thì chạy lại sau 30 giây (trừ khi nó dừng vì báo động).
# File plist gốc nằm trong ~/tro-ly/launchd/, được chép sang ~/Library/LaunchAgents/ khi khác nhau.
# Xem nhật ký: ~/tro-ly/nhat-ky/giu.log
set -euo pipefail
. "$HOME/tro-ly/scripts/chung.sh"

loi() { echo "LỖI: $*" >&2; exit 1; }

CAI="${1:-tat-ca}"
case "$CAI" in
  # Lễ tân cũ (Claude Code trong tmux, plugin Telegram) đã thay bằng lễ tân bản SDK (launchd local.tro-ly.le-tan-sdk)
  # từ 9/12, kể cả Telegram. Hai bên cùng đọc một bot Telegram sẽ giành tin của nhau, nên "bật hết" không bật lễ tân cũ.
  tat-ca) PHAN=(rieng buu-ta don-nhat-ky) ;;
  le-tan)
    [ "${LE_TAN_CU:-}" = 1 ] || loi "lễ tân cũ đã thay bằng le-tan-sdk (khởi động lại: launchctl kickstart -k gui/\$(id -u)/local.tro-ly.le-tan-sdk). Thật sự muốn bật bản cũ: tắt Telegram ở le-tan-sdk trước, rồi LE_TAN_CU=1 khoi-dong.sh le-tan."
    PHAN=(le-tan) ;;
  rieng|buu-ta) PHAN=("$CAI") ;;
  *) loi "không hiểu '$CAI'. Dùng: tat-ca, rieng, le-tan, buu-ta." ;;
esac

mkdir -p -m 700 "$NHAT_KY"
[ "$(stat -f '%Su %Lp' "$NHAT_KY")" = "$(id -un) 700" ] || loi "$NHAT_KY phải thuộc bạn, quyền 700."
mkdir -p "$DICH_LAUNCHD"

# Giữ bản Claude Code đã kiểm (scripts/phien-ban-claude) bằng liên kết cứng: không tốn chỗ, và trình cập nhật
# có xóa bản cũ thì hai trợ lý vẫn chạy được đúng bản này.
PB=$(tr -d '[:space:]' <"$SCRIPTS/phien-ban-claude" 2>/dev/null || true)
case "$PB" in ''|*[!0-9.]*) loi "scripts/phien-ban-claude thiếu hoặc sai." ;; esac
GIU_BAN="$HOME/.local/share/claude-da-kiem"
mkdir -p -m 700 "$GIU_BAN"
if [ ! -x "$GIU_BAN/$PB" ]; then
  [ -x "$HOME/.local/share/claude/versions/$PB" ] || loi "không còn Claude Code bản $PB để giữ. Cần kiểm tra lại với bản đang có."
  ln "$HOME/.local/share/claude/versions/$PB" "$GIU_BAN/$PB"
  echo "Đã giữ Claude Code bản $PB."
fi

bat() {
  local phan="$1" nhan nguon dich
  nhan=$(nhan_cua "$phan")
  nguon="$NGUON_LAUNCHD/$nhan.plist"
  dich="$DICH_LAUNCHD/$nhan.plist"
  [ -f "$nguon" ] || loi "thiếu $nguon."
  plutil -lint -s "$nguon" >/dev/null || loi "$nguon hỏng."
  if ! cmp -s "$nguon" "$dich"; then
    go_tac_vu "$nhan" || loi "không gỡ được bản cũ của $nhan."
    install -m 644 "$nguon" "$dich"
    echo "Đã cài $nhan."
  fi
  # Bật lại thì báo động cũ của phần này không còn chặn báo động mới (giới hạn 30 phút).
  rm -f "$NHAT_KY"/.thong-bao-"$phan"-* "$NHAT_KY"/.thong-bao-may-"$phan"-*
  launchctl enable "$MIEN/$nhan"
  if dang_nap "$nhan"; then
    # Đã nạp: chạy ngay một lượt (trạm canh kiểm tra, hoặc bưu tá đang đứng vì báo động thì chạy lại).
    # Dọn nhật ký thì không: nó chỉ chạy lúc 4 giờ 30 sáng.
    [ "$phan" = don-nhat-ky ] || launchctl kickstart "$MIEN/$nhan" >/dev/null 2>&1 || true
  else
    launchctl bootstrap "$MIEN" "$dich" || loi "launchd không nhận $nhan."
  fi
  ghi_giu "$phan khoi_dong=bat"
}

# Bưu tá đang chạy ngoài launchd (ví dụ bản cũ trong tmux) thì tắt trước, không thì bản của launchd
# sẽ bị khóa pid chặn và chạy lại liên tục.
if printf '%s\n' "${PHAN[@]}" | grep -qx buu-ta && ! dang_nap local.tro-ly.buu-ta; then
  if pid=$(pid_buu_ta); then
    kill -TERM "$pid" 2>/dev/null || true
    for i in $(seq 1 40); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done
  fi
  "$TMUX_BIN" -S "$SOCK_DIR/tro-ly-buu-ta" kill-server 2>/dev/null || true
fi

for p in "${PHAN[@]}"; do bat "$p"; done

sleep 5
echo "Đang chạy:"
for p in rieng le-tan; do
  if "$TMUX_BIN" -S "$SOCK_DIR/tro-ly-$p" has-session -t "=tro-ly-$p" 2>/dev/null; then echo "  $p: có"; else echo "  $p: chưa (xem nhat-ky/giu.log)"; fi
done
if pid_buu_ta >/dev/null; then echo "  buu-ta: có"; else echo "  buu-ta: chưa (xem nhat-ky/buu-ta.log, nhat-ky/buu-ta-loi.log)"; fi

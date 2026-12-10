#!/bin/bash
# Khởi động trợ lý riêng trong phiên tmux "tro-ly-rieng" (giai đoạn 2).
# Dùng: ~/tro-ly/scripts/chay-rieng.sh           chạy nền
#       ~/tro-ly/scripts/chay-rieng.sh --attach  chạy (nếu chưa chạy) rồi mở ra xem
# Thoát khỏi màn hình tmux mà không tắt trợ lý: bấm control+B, thả ra, rồi bấm D.
# Phiên nằm trên máy chủ tmux riêng (socket cố định SOCK bên dưới), không chung với tmux khác.
#   Xem: ~/.local/bin/tmux -S /private/tmp/tmux-$(id -u)/tro-ly-rieng ls
# Không in biến môi trường, không dùng set -x (S12).
set -euo pipefail

TMUX_BIN="$HOME/.local/bin/tmux"
# Chạy đúng bản Claude Code đã kiểm tra (ghi trong scripts/phien-ban-claude), không theo ~/.local/bin/claude
# (bản này có thể tự cập nhật khi ai đó dùng claude trong Terminal). Bản đã kiểm được giữ bằng một liên kết cứng
# trong ~/.local/share/claude-da-kiem/ (khoi-dong.sh tạo), nên trình cập nhật có xóa bản cũ cũng không mất.
# Muốn nâng cấp: (1) chạy lại các phép kiểm tra (8.1, 8.2, vài câu 8.3) với bản mới; (2) sửa file phien-ban-claude;
# (3) chạy khoi-dong.sh (tạo liên kết cứng); (4) khởi động lại ngay để thấy mở được, đừng đợi 4 giờ sáng:
#     tat.sh le-tan && khoi-dong.sh le-tan (rồi tương tự với rieng); (5) xóa ~/.local/share/claude-da-kiem/<bản cũ>.
PHIEN_BAN=$(tr -d '[:space:]' <"$HOME/tro-ly/scripts/phien-ban-claude" 2>/dev/null || true)
case "$PHIEN_BAN" in
  [0-9]*.[0-9]*.[0-9]*) ;;
  *) echo "LỖI: scripts/phien-ban-claude thiếu hoặc sai (phải như 2.1.332)." >&2; exit 1 ;;
esac
case "$PHIEN_BAN" in *[!0-9.]*) echo "LỖI: scripts/phien-ban-claude sai." >&2; exit 1 ;; esac
CLAUDE_BIN="$HOME/.local/share/claude-da-kiem/$PHIEN_BAN"
PHIEN="tro-ly-rieng"
THU_MUC="$HOME/tro-ly/rieng"
THU_MUC_SOCK="/private/tmp/tmux-$(id -u)"
SOCK="$THU_MUC_SOCK/$PHIEN"
T=("$TMUX_BIN" -S "$SOCK")

loi() { echo "LỖI: $*" >&2; exit 1; }

case "${1:-}" in
  ""|--attach) ;;
  *) loi "không hiểu tham số '$1'. Chỉ dùng --attach hoặc không có gì." ;;
esac

# Môi trường sạch (env -i): claude chỉ nhận đúng các biến dưới đây.
# Lý do: chạy từ khung terminal của app Claude desktop thì môi trường có sẵn
# ANTHROPIC_BASE_URL, CLAUDECODE, CLAUDE_CODE_* (có cả token nhắn tin giữa các phiên).
# Không để chúng lọt vào trợ lý. TELEGRAM_BOT_TOKEN cũng bị bỏ (nó thắng file .env).
SACH=(
  HOME="$HOME"
  USER="$(id -un)"
  LOGNAME="$(id -un)"
  SHELL=/bin/zsh
  PATH="$HOME/.local/bin:$HOME/.bun/bin:/usr/bin:/bin:/usr/sbin:/sbin"
  TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"
  LANG=en_US.UTF-8
  TERM=tmux-256color
  DISABLE_AUTOUPDATER=1
)

if "${T[@]}" has-session -t "=$PHIEN" 2>/dev/null; then
  echo "Phiên $PHIEN đang chạy, không mở thêm."
else
  # Chưa có liên kết cứng tới bản đã kiểm mà bản đó còn trong thư mục cài đặt: tạo luôn (như khoi-dong.sh).
  if [ ! -x "$CLAUDE_BIN" ] && [ -x "$HOME/.local/share/claude/versions/$PHIEN_BAN" ]; then
    mkdir -p -m 700 "$HOME/.local/share/claude-da-kiem"
    ln "$HOME/.local/share/claude/versions/$PHIEN_BAN" "$CLAUDE_BIN" 2>/dev/null || true
  fi
  [ -x "$CLAUDE_BIN" ] || loi "không có bản Claude Code đã kiểm $PHIEN_BAN ($CLAUDE_BIN). Chạy ~/tro-ly/scripts/khoi-dong.sh để tạo lại."
  # Thiếu thư mục thì tmux lặng lẽ chạy ở $HOME, mất hết luật quyền của trợ lý riêng: không cho chạy.
  [ -f "$THU_MUC/.claude/settings.json" ] || loi "thiếu $THU_MUC/.claude/settings.json, không khởi động."
  mkdir -p -m 700 "$THU_MUC_SOCK"
  [ "$(stat -f '%Su %Lp' "$THU_MUC_SOCK")" = "$(id -un) 700" ] || loi "$THU_MUC_SOCK không thuộc riêng bạn (phải là chủ sở hữu, quyền 700)."
  # tmux cũng chạy trong môi trường sạch: máy chủ tmux riêng này không giữ biến của nơi gọi.
  # Lớp env -i bên trong là lớp chính cho claude.
  # TELEGRAM_STATE_DIR đặt rõ ràng: bot riêng không bao giờ dùng thư mục mặc định.
  /usr/bin/env -i "${SACH[@]}" "${T[@]}" new-session -d -s "$PHIEN" -c "$THU_MUC" \
    /usr/bin/env -i "${SACH[@]}" \
      TELEGRAM_STATE_DIR="$HOME/.tro-ly-kenh/telegram-rieng" \
      "$CLAUDE_BIN" --channels plugin:telegram@claude-plugins-official \; \
    set-option -w -t "=$PHIEN:" remain-on-exit on
  # tmux báo thành công kể cả khi claude chết ngay. Đợi một chút rồi xem phiên còn không.
  sleep 3
  # Trong 3 giây đầu, màn hình được giữ lại nếu claude thoát (remain-on-exit), để biết lý do.
  if [ "$("${T[@]}" display-message -p -t "=$PHIEN:" '#{pane_dead}' 2>/dev/null)" != 0 ]; then
    ly_do=$("${T[@]}" capture-pane -p -S -200 -t "=$PHIEN:" 2>/dev/null | grep -v -e '^[[:space:]]*$' -e '^Pane is dead' | tail -3 | tr '\n' ' ' | LC_ALL=C tr -cd '[:print:]' | cut -c1-200)
    "${T[@]}" kill-server 2>/dev/null
    loi "claude thoát ngay sau khi khởi động, trợ lý riêng KHÔNG chạy. Màn hình cuối: ${ly_do:-trống}. Thử chạy '$CLAUDE_BIN --version' trong Terminal.app."
  fi
  "${T[@]}" set-option -w -t "=$PHIEN:" remain-on-exit off 2>/dev/null
  echo "Đã mở phiên $PHIEN."
fi

if [ "${1:-}" = "--attach" ]; then
  if [ -n "${TMUX:-}" ]; then
    # Đang ở trong chính máy chủ tmux này thì chuyển sang phiên; ở tmux khác thì không lồng vào.
    if [ "${TMUX%%,*}" = "$SOCK" ]; then exec "${T[@]}" switch-client -t "=$PHIEN"; fi
    loi "bạn đang ở trong một phiên tmux khác. Thoát ra (control+B rồi D) rồi chạy lại lệnh này."
  fi
  exec "${T[@]}" attach -t "=$PHIEN"
fi

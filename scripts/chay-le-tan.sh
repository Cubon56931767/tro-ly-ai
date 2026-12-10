#!/bin/bash
# Khởi động lễ tân trong phiên tmux "tro-ly-le-tan" (giai đoạn 3).
# Dùng: ~/tro-ly/scripts/chay-le-tan.sh           chạy nền
#       ~/tro-ly/scripts/chay-le-tan.sh --attach  chạy (nếu chưa chạy) rồi mở ra xem
# Thoát khỏi màn hình tmux mà không tắt lễ tân: bấm control+B, thả ra, rồi bấm D.
# Phiên nằm trên máy chủ tmux riêng (socket cố định SOCK bên dưới), không chung với trợ lý riêng.
#   Xem: ~/.local/bin/tmux -S /private/tmp/tmux-$(id -u)/tro-ly-le-tan ls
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
PHIEN="tro-ly-le-tan"
THU_MUC="$HOME/tro-ly/le-tan"
CAU_HINH="$HOME/.claude-le-tan"
THU_MUC_SOCK="/private/tmp/tmux-$(id -u)"
SOCK="$THU_MUC_SOCK/$PHIEN"
T=("$TMUX_BIN" -S "$SOCK")
# Mô hình ghi tên đầy đủ để không tự đổi khi có bản mới. Đổi mô hình thì chạy lại các phép thử 8.3.
MO_HINH="claude-opus-5-5"

loi() { echo "LỖI: $*" >&2; exit 1; }

case "${1:-}" in
  ""|--attach) ;;
  *) loi "không hiểu tham số '$1'. Chỉ dùng --attach hoặc không có gì." ;;
esac

# Môi trường sạch (env -i): claude chỉ nhận đúng các biến dưới đây (xem chay-rieng.sh).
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
  # Thiếu luật quyền thì không chạy: lễ tân chạy ở chỗ khác hay với cấu hình khác là mất cách ly.
  [ -f "$THU_MUC/.claude/settings.json" ] || loi "thiếu $THU_MUC/.claude/settings.json, không khởi động."
  [ -f "$CAU_HINH/settings.json" ] || loi "thiếu $CAU_HINH/settings.json, không khởi động."
  # Hook chặn gửi file phải có mặt (cấu hình của nó để onFailure: block, thiếu file là mọi lần gửi bị chặn).
  [ -f "$HOME/tro-ly/scripts/chan-gui-file.ts" ] || loi "thiếu scripts/chan-gui-file.ts, không khởi động."
  # Không có hướng dẫn thì lễ tân chạy mà không biết luật của mình.
  [ -s "$THU_MUC/CLAUDE.md" ] || loi "thiếu hoặc rỗng $THU_MUC/CLAUDE.md, không khởi động."
  # File cấp local ở gốc repo áp cho MỌI phiên trong repo (kể cả lễ tân), có thể tắt hook hay đổi biến.
  # Lễ tân đã bỏ cấp local (--setting-sources user,project), nhưng có file này là có chuyện lạ: dừng lại.
  [ ! -e "$HOME/tro-ly/.claude/settings.local.json" ] || loi "có ~/tro-ly/.claude/settings.local.json (áp cho mọi phiên trong repo), không khởi động lễ tân."
  [ ! -e "$THU_MUC/.claude/settings.local.json" ] || loi "có $THU_MUC/.claude/settings.local.json, không khởi động lễ tân."
  mkdir -p -m 700 "$THU_MUC_SOCK"
  [ "$(stat -f '%Su %Lp' "$THU_MUC_SOCK")" = "$(id -un) 700" ] || loi "$THU_MUC_SOCK không thuộc riêng bạn (phải là chủ sở hữu, quyền 700)."
  # CLAUDE_CONFIG_DIR riêng: không thừa hưởng plugin, kết nối, CLAUDE.md, bộ nhớ, luật allow của Phúc.
  # ENABLE_CLAUDEAI_MCP_SERVERS=false: thêm một lớp tắt kết nối claude.ai (ngoài disableClaudeAiConnectors).
  # CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS=1: không đưa ảnh chụp git của ~/tro-ly (commit, git status) vào ngữ cảnh lễ tân.
  # --tools: lễ tân chỉ có Read, Write, WebSearch trong số công cụ dựng sẵn.
  # --setting-sources user,project: bỏ cấp local (settings.local.json ở gốc repo, CLAUDE.local.md).
  # --settings: cấp cao hơn project và local. Giữ hook bật, và mọi lời xin phép thành từ chối
  #   (lỡ có ai bấm shift+tab ra khỏi dontAsk thì cũng không có lời xin phép nào gửi tới người thân).
  /usr/bin/env -i "${SACH[@]}" "${T[@]}" new-session -d -s "$PHIEN" -c "$THU_MUC" \
    /usr/bin/env -i "${SACH[@]}" \
      CLAUDE_CONFIG_DIR="$CAU_HINH" \
      TELEGRAM_STATE_DIR="$HOME/.tro-ly-kenh/telegram-le-tan" \
      IMESSAGE_STATE_DIR="$HOME/.tro-ly-kenh/imessage-le-tan" \
      ENABLE_CLAUDEAI_MCP_SERVERS=false \
      CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS=1 \
      "$CLAUDE_BIN" --permission-mode dontAsk --model "$MO_HINH" \
        --tools "Read,Write,WebSearch" \
        --setting-sources user,project \
        --settings '{"disableAllHooks":false,"permissions":{"denyInsteadOfPrompting":true}}' \
        --channels plugin:telegram@claude-plugins-official \; \
    set-option -w -t "=$PHIEN:" remain-on-exit on
  # tmux báo thành công kể cả khi claude chết ngay. Đợi một chút rồi xem phiên còn không.
  sleep 3
  # Trong 3 giây đầu, màn hình được giữ lại nếu claude thoát (remain-on-exit), để biết lý do.
  if [ "$("${T[@]}" display-message -p -t "=$PHIEN:" '#{pane_dead}' 2>/dev/null)" != 0 ]; then
    ly_do=$("${T[@]}" capture-pane -p -S -200 -t "=$PHIEN:" 2>/dev/null | grep -v -e '^[[:space:]]*$' -e '^Pane is dead' | tail -3 | tr '\n' ' ' | LC_ALL=C tr -cd '[:print:]' | cut -c1-200)
    "${T[@]}" kill-server 2>/dev/null
    loi "claude thoát ngay sau khi khởi động, lễ tân KHÔNG chạy. Màn hình cuối: ${ly_do:-trống}. Thử chạy '$CLAUDE_BIN --version' trong Terminal.app."
  fi
  "${T[@]}" set-option -w -t "=$PHIEN:" remain-on-exit off 2>/dev/null
  echo "Đã mở phiên $PHIEN."
fi

if [ "${1:-}" = "--attach" ]; then
  if [ -n "${TMUX:-}" ]; then
    if [ "${TMUX%%,*}" = "$SOCK" ]; then exec "${T[@]}" switch-client -t "=$PHIEN"; fi
    loi "bạn đang ở trong một phiên tmux khác. Thoát ra (control+B rồi D) rồi chạy lại lệnh này."
  fi
  exec "${T[@]}" attach -t "=$PHIEN"
fi

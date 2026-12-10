# Phần dùng chung cho các script chạy 24/7 (giai đoạn 5). Chỉ để `source`, không chạy trực tiếp.
# Không in biến môi trường, không dùng set -x (S12). Không đọc file .env.

TRO_LY="$HOME/tro-ly"
SCRIPTS="$TRO_LY/scripts"
NHAT_KY="$TRO_LY/nhat-ky"
TMUX_BIN="$HOME/.local/bin/tmux"
BUN_BIN="$HOME/.bun/bin/bun"
SOCK_DIR="/private/tmp/tmux-$(id -u)"
MIEN="gui/$(id -u)"                      # miền launchd của phiên đăng nhập
NGUON_LAUNCHD="$TRO_LY/launchd"           # bản gốc các file plist (có trong git)
DICH_LAUNCHD="$HOME/Library/LaunchAgents" # nơi launchd đọc

# Tên tác vụ launchd của từng phần.
nhan_cua() {
  case "$1" in
    rieng) echo local.tro-ly.rieng ;;
    le-tan) echo local.tro-ly.le-tan ;;
    buu-ta) echo local.tro-ly.buu-ta ;;
    don-nhat-ky) echo local.tro-ly.don-nhat-ky ;;
    *) return 1 ;;
  esac
}

# Một dòng vào nhat-ky/giu.log. Chỉ ghi việc đã làm, không ghi nội dung tin nhắn hay token.
ghi_giu() {
  mkdir -p -m 700 "$NHAT_KY"
  printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >>"$NHAT_KY/giu.log"
  chmod 600 "$NHAT_KY/giu.log" 2>/dev/null || true
}

# Báo động: hiện thông báo trên máy VÀ nhắn Phúc qua bot riêng (scripts/bao-dong.ts, câu chữ cố định theo mã).
# Mỗi mã nhiều nhất một lần mỗi 30 phút cho mỗi đường. Tin Telegram gửi lỗi (mạng) thì xếp hàng trong
# nhat-ky/.bao-dong-cho/ để trạm canh gửi lại (gui_lai_bao_dong, mỗi 2 phút, bỏ sau 1 ngày).
# $1 = mã (phải có trong bao-dong.ts), $2 = câu thông báo trên máy (chữ cố định do script viết).
HANG_BAO_DONG="$NHAT_KY/.bao-dong-cho"
con_han() { [ -f "$1" ] && [ $(($(date +%s) - $(stat -f %m "$1"))) -lt "$2" ]; } # $1 file đánh dấu, $2 giây
gui_telegram() { # $1 = mã; trả mã thoát của bao-dong.ts (0 đã gửi, 3 không biết gửi ai, 4 lỗi mạng)
  local ma
  /usr/bin/env -i HOME="$HOME" PATH=/usr/bin:/bin:/usr/sbin:/sbin LANG=en_US.UTF-8 TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)" \
    "$BUN_BIN" --config=/dev/null --no-env-file "$SCRIPTS/bao-dong.ts" "$1" >/dev/null 2>>"$NHAT_KY/giu.log"
  ma=$?
  ghi_giu "bao_dong $1 telegram=$([ "$ma" = 0 ] && echo da_gui || echo "loi_$ma")"
  return "$ma"
}
bao_dong() {
  local ma
  if ! con_han "$NHAT_KY/.thong-bao-may-$1" 1800; then
    touch "$NHAT_KY/.thong-bao-may-$1"
    /usr/bin/osascript -e 'on run argv' -e 'display notification (item 1 of argv) with title "Trợ lý"' -e 'end run' \
      "$2" >/dev/null 2>&1 || true
  fi
  con_han "$NHAT_KY/.thong-bao-$1" 1800 && return 0
  gui_telegram "$1"
  ma=$?
  if [ "$ma" = 0 ]; then
    touch "$NHAT_KY/.thong-bao-$1"
    rm -f "$HANG_BAO_DONG/$1"
  elif [ "$ma" = 4 ]; then
    mkdir -p -m 700 "$HANG_BAO_DONG"
    [ -e "$HANG_BAO_DONG/$1" ] || touch "$HANG_BAO_DONG/$1" # giữ giờ xếp hàng đầu tiên
    touch "$HANG_BAO_DONG/.thu-$1"                           # lần thử vừa rồi: thử lại sau 2 phút
  fi
  return 0
}
# Gửi lại tin báo động đang xếp hàng. Trạm canh gọi mỗi phút; khóa bằng mkdir để hai trạm canh không gửi trùng.
gui_lai_bao_dong() {
  local f ma
  [ -d "$HANG_BAO_DONG" ] && [ ! -L "$HANG_BAO_DONG" ] || return 0
  for f in "$HANG_BAO_DONG"/*; do
    [ -f "$f" ] && [ ! -L "$f" ] || continue
    ma=$(basename "$f")
    case "$ma" in '' | *[!a-z-]*) rm -f "$f"; continue ;; esac
    if [ $(($(date +%s) - $(stat -f %m "$f"))) -gt 86400 ]; then
      rm -f "$f" "$HANG_BAO_DONG/.thu-$ma"
      ghi_giu "bao_dong $ma bo (xep hang qua 1 ngay)"
      continue
    fi
    con_han "$HANG_BAO_DONG/.thu-$ma" 120 && continue
    # Khóa bị bỏ lại (trạm canh bị giết giữa chừng) quá 5 phút thì gỡ.
    if [ -d "$HANG_BAO_DONG/.khoa-$ma" ] && [ $(($(date +%s) - $(stat -f %m "$HANG_BAO_DONG/.khoa-$ma"))) -gt 300 ]; then
      rmdir "$HANG_BAO_DONG/.khoa-$ma" 2>/dev/null
    fi
    mkdir "$HANG_BAO_DONG/.khoa-$ma" 2>/dev/null || continue
    touch "$HANG_BAO_DONG/.thu-$ma"
    if gui_telegram "$ma"; then
      rm -f "$f" "$HANG_BAO_DONG/.thu-$ma"
      touch "$NHAT_KY/.thong-bao-$ma"
    fi
    rmdir "$HANG_BAO_DONG/.khoa-$ma" 2>/dev/null
  done
  return 0
}

# Tổ tiên của tiến trình hiện tại (để không tự giết mình khi chạy từ bên trong một phiên).
to_tien() {
  local p=$$ q
  while [ -n "$p" ] && [ "$p" -gt 1 ]; do
    echo "$p"
    q=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')
    [ "$q" = "$p" ] && break
    p=$q
  done
}

# Mọi tiến trình con cháu của một pid.
con_chau() {
  local p
  for p in $(pgrep -P "$1" 2>/dev/null); do
    echo "$p"
    con_chau "$p"
  done
}

# Tắt hẳn một máy chủ tmux riêng (socket $SOCK_DIR/$1) cùng mọi tiến trình bên trong
# (claude, poller Telegram), đợi tới 10 giây cho chúng thoát, còn sót thì giết.
# Trả về 0 nếu lúc gọi máy chủ đó đang chạy, 1 nếu không.
tat_phien_tmux() {
  local sock="$SOCK_DIR/$1" spid pids p con i
  spid=$("$TMUX_BIN" -S "$sock" display-message -p -t "=$1:" '#{pid}' 2>/dev/null) || spid=""
  if [ -z "$spid" ]; then
    "$TMUX_BIN" -S "$sock" kill-server 2>/dev/null && return 0
    return 1
  fi
  pids=""
  local tt
  tt=" $(to_tien | tr '\n' ' ') "
  for p in $spid $(con_chau "$spid"); do
    case "$tt" in *" $p "*) ;; *) pids="$pids $p" ;; esac
  done
  "$TMUX_BIN" -S "$sock" kill-server 2>/dev/null || true
  for i in $(seq 1 40); do
    con=""
    for p in $pids; do kill -0 "$p" 2>/dev/null && con="$con $p"; done
    [ -z "$con" ] && return 0
    sleep 0.25
  done
  # Còn sót sau 10 giây: chỉ giết những tiến trình vẫn đúng là tmux/claude/bun/node (tránh số pid đã bị dùng lại).
  for p in $con; do
    if ps -o command= -p "$p" 2>/dev/null | grep -q -E 'tmux|claude|bun|node'; then kill -KILL "$p" 2>/dev/null || true; fi
  done
  return 0
}

# Tác vụ launchd đang được nạp hay không.
dang_nap() { launchctl print "$MIEN/$1" >/dev/null 2>&1; }

# Gỡ một tác vụ khỏi launchd và đợi gỡ xong (tối đa 25 giây).
go_tac_vu() {
  local i
  dang_nap "$1" || return 0
  launchctl bootout "$MIEN/$1" 2>/dev/null || true
  for i in $(seq 1 50); do dang_nap "$1" || return 0; sleep 0.5; done
  return 1
}

# Bưu tá thật đang chạy (theo file khóa) thì in pid của nó.
pid_buu_ta() {
  local pid
  pid=$(cat "$NHAT_KY/buu-ta.pid" 2>/dev/null || true)
  case "$pid" in ''|*[!0-9]*) return 1 ;; esac
  ps -o command= -p "$pid" 2>/dev/null | grep -q 'buu-ta.ts' || return 1
  echo "$pid"
}

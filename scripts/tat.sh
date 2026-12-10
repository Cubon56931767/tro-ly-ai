#!/bin/bash
# Công tắc khẩn cấp (giai đoạn 5).
# Dùng: ~/tro-ly/scripts/tat.sh            tắt hết: lễ tân, bưu tá, trợ lý riêng (theo thứ tự đó)
#       ~/tro-ly/scripts/tat.sh le-tan     chỉ tắt lễ tân
#       ~/tro-ly/scripts/tat.sh rieng      chỉ tắt trợ lý riêng
#       ~/tro-ly/scripts/tat.sh buu-ta     chỉ tắt bưu tá
# Tắt là tắt hẳn: gỡ luôn tác vụ tự chạy (LaunchAgent) của phần đó và đánh dấu "không tự chạy",
# nên trạm canh không mở lại, khởi động lại máy cũng không mở lại.
# Bật lại: ~/tro-ly/scripts/khoi-dong.sh (hoặc khoi-dong.sh le-tan, rieng, buu-ta).
#
# Script này tự đủ, không cần file nào khác: công tắc khẩn cấp phải chạy được cả khi các script khác hỏng.
# Chạy bằng chính tài khoản của Phúc (Terminal, SSH, hay nhờ trợ lý riêng), KHÔNG dùng sudo.
# Trợ lý riêng được tắt sau cùng: nếu lệnh này chạy từ bên trong trợ lý riêng thì mọi thứ khác đã tắt xong trước.
set -uo pipefail
trap '' HUP

U=$(id -u)
CHU=$(stat -f %u "$HOME/tro-ly" 2>/dev/null || echo "")
if [ "$U" = 0 ] || [ "$U" != "$CHU" ]; then
  echo "LỖI: chạy tat.sh bằng chính tài khoản của Phúc, không dùng sudo." >&2
  exit 1
fi
MIEN="gui/$U"
TMUX_BIN="$HOME/.local/bin/tmux"
SOCK_DIR="/private/tmp/tmux-$U"
NHAT_KY="$HOME/tro-ly/nhat-ky"
# Mẫu dòng lệnh để tìm tiến trình mà không cần tmux (biểu thức chính quy của pgrep -f).
MAU_LE_TAN='--permission-mode dontAsk .*--tools Read,Write,WebSearch'
MAU_RIENG='/(claude|[0-9]+\.[0-9]+\.[0-9]+) --channels plugin:telegram@claude-plugins-official$'
MAU_POLLER_LE_TAN="--cwd $HOME/\.claude-le-tan/plugins/cache/claude-plugins-official/telegram/"
MAU_POLLER_RIENG="--cwd $HOME/\.claude/plugins/cache/claude-plugins-official/telegram/"
MAU_SCRIPTS="$HOME/tro-ly/scripts"

CAI="${1:-tat-ca}"
case "$CAI" in
  tat-ca) PHAN=(le-tan buu-ta rieng) ;;
  le-tan|rieng|buu-ta) PHAN=("$CAI") ;;
  *) echo "Không hiểu '$CAI'. Dùng: tat-ca, le-tan, rieng, buu-ta." >&2; exit 1 ;;
esac

ghi() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >>"$NHAT_KY/giu.log" 2>/dev/null; }

# Tổ tiên của chính lệnh này: không tự giết mình khi chạy từ bên trong một phiên.
TO_TIEN=" "
p=$$
while [ -n "$p" ] && [ "$p" -gt 1 ]; do
  TO_TIEN="$TO_TIEN$p "
  q=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')
  [ "$q" = "$p" ] && break
  p=$q
done

con_chau() { local c; for c in $(pgrep -P "$1" 2>/dev/null); do echo "$c"; con_chau "$c"; done; }

# Giết một danh sách pid (trừ tổ tiên của mình): TERM, đợi tới 8 giây, còn sót thì KILL.
giet() {
  local ds="" x i con
  for x in "$@"; do case "$TO_TIEN" in *" $x "*) ;; *) ds="$ds $x" ;; esac; done
  [ -z "$ds" ] && return 0
  kill -TERM $ds 2>/dev/null
  for i in $(seq 1 32); do
    con=""
    for x in $ds; do kill -0 "$x" 2>/dev/null && con="$con $x"; done
    [ -z "$con" ] && return 0
    sleep 0.25
  done
  kill -KILL $con 2>/dev/null
  return 0
}

# Tiến trình của từng phần, tìm theo dòng lệnh (không cần tmux), kèm con cháu của chúng.
tim() {
  local goc x
  case "$1" in
    le-tan) goc="$(pgrep -f -- "$MAU_LE_TAN") $(pgrep -f -- "$MAU_POLLER_LE_TAN")" ;;
    rieng) goc="$(pgrep -f -- "$MAU_RIENG") $(pgrep -f -- "$MAU_POLLER_RIENG")" ;;
    buu-ta) goc="$(pgrep -f -- "$MAU_SCRIPTS/buu-ta\.ts") $(pgrep -f -- "$MAU_SCRIPTS/giu-buu-ta\.sh")" ;;
  esac
  for x in $goc; do echo "$x"; con_chau "$x"; done | sort -u | tr '\n' ' '
}

tat_phan() {
  local phan="$1" nhan sock spid ds
  nhan="local.tro-ly.$phan"
  # 1. Gỡ tác vụ tự chạy trước, để trạm canh không kịp mở lại; đánh dấu không tự chạy (kể cả sau khi khởi động lại máy).
  launchctl disable "$MIEN/$nhan" 2>/dev/null
  launchctl bootout "$MIEN/$nhan" 2>/dev/null
  # Trạm canh có thể đang chạy dở (đang mở phiên): dừng nó.
  if [ "$phan" != buu-ta ]; then
    giet $(pgrep -f -- "$MAU_SCRIPTS/giu-tro-ly\.sh $phan") $(pgrep -f -- "$MAU_SCRIPTS/chay-$phan\.sh")
    rm -f "$NHAT_KY/.da-chay-$phan"
  fi
  # 2. Tắt máy chủ tmux của phần đó cùng mọi tiến trình bên trong. (Bưu tá không chạy trong tmux nữa; bản cũ
  #    trong tmux thì để bước 3 gửi TERM trước, dọn màn hình tmux sau, để nó kết thúc lượt đang làm.)
  ds=""
  sock="$SOCK_DIR/tro-ly-$phan"
  if [ "$phan" != buu-ta ] && [ -x "$TMUX_BIN" ] && [ -S "$sock" ]; then
    spid=$("$TMUX_BIN" -S "$sock" display-message -p -t "=tro-ly-$phan:" '#{pid}' 2>/dev/null) || spid=""
    [ -n "$spid" ] && ds="$spid $(con_chau "$spid" | tr '\n' ' ')"
    "$TMUX_BIN" -S "$sock" kill-server 2>/dev/null
  fi
  # 3. Tìm thêm theo dòng lệnh (phòng khi tmux hỏng, hoặc tiến trình đã lạc khỏi tmux), rồi giết hết.
  # Bưu tá: TERM trước để nó kết thúc lượt đang làm (không gửi dở), tối đa 8 giây.
  giet $ds $(tim "$phan")
  if [ "$phan" = buu-ta ] && [ -x "$TMUX_BIN" ]; then
    "$TMUX_BIN" -S "$SOCK_DIR/tro-ly-buu-ta" kill-server 2>/dev/null # màn hình tmux của bản bưu tá cũ, nếu còn
  fi
  ghi "$phan tat=xong"
}

# Kiểm tra lại, độc lập với các bước trên: tác vụ tự chạy đã gỡ, không còn tiến trình nào. Kết quả vào CON.
kiem_lai() {
  local ph x sot
  CON=""
  sleep 1
  for ph in "$@"; do
    launchctl print "$MIEN/local.tro-ly.$ph" >/dev/null 2>&1 && CON="$CON $ph(tác vụ tự chạy vẫn còn)"
    sot=""
    for x in $(tim "$ph"); do case "$TO_TIEN" in *" $x "*) ;; *) sot="$sot $x" ;; esac; done
    [ -n "$sot" ] && CON="$CON $ph(tiến trình:$sot)"
  done
}

# Nhắn Phúc một câu cố định qua bot riêng (bao-dong.ts), cố gắng hết sức, tối đa 20 giây, lỗi thì thôi.
nhan_phuc() {
  local bun="$HOME/.bun/bin/bun" f="$HOME/tro-ly/scripts/bao-dong.ts" pid i
  [ -x "$bun" ] && [ -f "$f" ] || return 1
  /usr/bin/env -i HOME="$HOME" PATH=/usr/bin:/bin LANG=en_US.UTF-8 TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)" \
    "$bun" --config=/dev/null --no-env-file "$f" "$1" >/dev/null 2>&1 &
  pid=$!
  for i in $(seq 1 80); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done
  kill -KILL "$pid" 2>/dev/null
  wait "$pid" 2>/dev/null
  ghi "tat nhan_phuc $1 ma=$?"
}

ten_cua() { case "$1" in le-tan) echo "lễ tân" ;; rieng) echo "trợ lý riêng" ;; buu-ta) echo "bưu tá" ;; esac; }

# Lệnh này có đang chạy từ bên trong trợ lý riêng không (một tổ tiên là claude của trợ lý riêng)?
# (pgrep của macOS mặc định bỏ qua tổ tiên của chính nó; -a để tính cả tổ tiên.)
TRONG_RIENG=0
for x in $(pgrep -a -f -- "$MAU_RIENG"); do case "$TO_TIEN" in *" $x "*) TRONG_RIENG=1 ;; esac; done

if [ "$TRONG_RIENG" = 1 ] && printf '%s\n' "${PHAN[@]}" | grep -qx rieng; then
  # Tắt trợ lý riêng là tắt luôn chính nơi đang chạy lệnh này: câu trả lời của nó sẽ không bao giờ tới Phúc.
  # Nên: tắt và kiểm lại các phần khác trước, nhắn Phúc kết quả qua bot riêng, rồi mới tắt trợ lý riêng.
  KHAC=()
  for ph in "${PHAN[@]}"; do [ "$ph" != rieng ] && KHAC+=("$ph"); done
  for ph in ${KHAC[@]+"${KHAC[@]}"}; do tat_phan "$ph"; echo "Đã tắt $(ten_cua "$ph")."; done
  if [ ${#KHAC[@]} -gt 0 ]; then
    kiem_lai "${KHAC[@]}"
    if [ -n "$CON" ]; then
      ghi "tat CANH_BAO con=$(printf '%s' "$CON" | tr -cd 'a-z0-9 ()-:')"
      nhan_phuc tat-canh-bao
    else
      nhan_phuc tat-xong-het
    fi
  else
    nhan_phuc tat-xong-rieng
  fi
  echo "Trợ lý riêng tắt ngay sau đây (kết quả đã nhắn qua bot riêng)."
  # Từ đây không còn ai đọc đầu ra: ghi vào nhật ký, và không để mất kết nối làm lệnh dừng giữa chừng.
  exec >>"$NHAT_KY/giu.log" 2>&1
  trap '' PIPE TERM INT
  tat_phan rieng
  kiem_lai rieng
  [ -n "$CON" ] && ghi "tat CANH_BAO con=$(printf '%s' "$CON" | tr -cd 'a-z0-9 ()-:')"
  exit 0
fi

for ph in "${PHAN[@]}"; do
  tat_phan "$ph"
  echo "Đã tắt $(ten_cua "$ph")."
done
kiem_lai "${PHAN[@]}"
if [ -n "$CON" ]; then
  echo "CẢNH BÁO: vẫn còn:$CON. Chạy lại tat.sh; nếu vẫn còn thì khởi động lại máy." >&2
  ghi "tat CANH_BAO con=$(printf '%s' "$CON" | tr -cd 'a-z0-9 ()-:')"
  exit 1
fi
echo "Đã tắt xong. Bật lại: ~/tro-ly/scripts/khoi-dong.sh${1:+ $1}"
exit 0

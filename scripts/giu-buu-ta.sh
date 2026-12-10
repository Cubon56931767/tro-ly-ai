#!/bin/bash
# Giữ bưu tá luôn chạy (giai đoạn 5). launchd chạy script này lúc đăng nhập và chạy lại khi nó thoát lỗi.
#   - Bưu tá thoát 0 (tắt êm: tat.sh, launchctl): không chạy lại.
#   - Bưu tá thoát 3 (BÁO ĐỘNG: allowFrom bot riêng sai, thư mục hộp thư là liên kết, không đọc được token...):
#     không chạy lại (chạy lại cũng dừng tiếp và báo lặp); nhắn Phúc qua bot riêng (bao-dong.ts) và hiện
#     thông báo trên máy. Sửa xong thì chạy khoi-dong.sh buu-ta.
#   - Thoát vì lỗi khác: launchd chạy lại sau 30 giây (ThrottleInterval trong plist); 5 lần trong 10 phút thì nhắn Phúc.
# Lỗi in ra của bưu tá (đã che token) vào nhat-ky/buu-ta-loi.log. Bưu tá không in nội dung tin nhắn.
set -uo pipefail
umask 077
. "$HOME/tro-ly/scripts/chung.sh"
# Lỗi in ra đi qua một vòng đọc từng dòng, mỗi dòng mở file rồi đóng: xoay vòng nhật ký lúc bưu tá đang chạy
# vẫn an toàn (dòng sau vào file mới).
exec >/dev/null 2> >(while IFS= read -r dong; do printf '%s\n' "$dong" >>"$NHAT_KY/buu-ta-loi.log"; done)

# Môi trường sạch: không token, không biến của nơi khác.
SACH=(
  HOME="$HOME"
  USER="$(id -un)"
  LOGNAME="$(id -un)"
  SHELL=/bin/zsh
  PATH="$HOME/.local/bin:$HOME/.bun/bin:/usr/bin:/bin:/usr/sbin:/sbin"
  TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"
  LANG=en_US.UTF-8
)

cd "$NHAT_KY" || exit 1
# --config=/dev/null và --no-env-file: bun không đọc bunfig.toml hay .env ở thư mục đang đứng.
/usr/bin/env -i "${SACH[@]}" "$BUN_BIN" --config=/dev/null --no-env-file "$SCRIPTS/buu-ta.ts" &
con=$!
trap 'kill -TERM "$con" 2>/dev/null' TERM INT HUP
wait "$con"
ma=$?
# wait bị tín hiệu cắt ngang thì đợi tiếp cho bưu tá thoát hẳn, lấy đúng mã thoát.
while kill -0 "$con" 2>/dev/null; do
  wait "$con"
  ma=$?
done

case "$ma" in
  0)
    exit 0
    ;;
  3)
    ghi_giu "buu-ta dung=bao_dong (khong tu chay lai)"
    bao_dong buu-ta-bao-dong "Bưu tá dừng vì báo động. Xem nhat-ky/buu-ta.log, sửa xong chạy khoi-dong.sh buu-ta."
    exit 0
    ;;
  *)
    ghi_giu "buu-ta thoat ma=$ma (launchd se chay lai)"
    # Đếm số lần thoát lỗi trong 10 phút gần nhất; từ 5 lần trở lên thì báo động (vẫn để launchd chạy lại).
    dem="$NHAT_KY/.buu-ta-thoat-loi"
    bay_gio=$(date +%s)
    { [ -f "$dem" ] && awk -v t="$((bay_gio - 600))" '$1 ~ /^[0-9]+$/ && $1 >= t' "$dem"; echo "$bay_gio"; } >"$dem.moi" 2>/dev/null
    mv -f "$dem.moi" "$dem" 2>/dev/null
    if [ "$(wc -l <"$dem" | tr -d ' ')" -ge 5 ]; then
      bao_dong buu-ta-chay-lai-lien-tuc "Bưu tá thoát lỗi và chạy lại liên tục. Xem nhat-ky/buu-ta-loi.log."
    fi
    exit "$ma"
    ;;
esac

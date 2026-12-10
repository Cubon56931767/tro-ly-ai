#!/bin/bash
# Trạm canh của trợ lý riêng và lễ tân (giai đoạn 5). launchd chạy lúc đăng nhập và mỗi phút một lần.
# Dùng (launchd gọi): giu-tro-ly.sh rieng | giu-tro-ly.sh le-tan
#   - Phiên tmux không còn thì mở lại bằng chay-rieng.sh / chay-le-tan.sh (hai script này không mở trùng).
#   - Riêng lễ tân:
#       * Claude tự kết thúc hội thoại (công cụ EndConversation ghi dòng {"type":"ended-by-model"} vào bản ghi):
#         phiên vẫn sống nhưng không trả lời ai nữa, nên khởi động lại ngay.
#       * Mỗi ngày sau 4 giờ sáng, phiên nào mở trước mốc đó thì khởi động lại, để lễ tân quên chuyện hôm trước.
#         Đang bận (bản ghi vừa đổi trong 2 phút) thì đợi lượt sau, nhưng không quá 5 giờ sáng.
#       * danh-ba.json, chia-se.md, CLAUDE.md hay trang-thai.md đổi sau lúc phiên mở: khởi động lại (mục 3 và 5).
# Ghi việc đã làm vào nhat-ky/giu.log (không ghi nội dung tin nhắn). Muốn tắt hẳn: tat.sh (nó gỡ cả tác vụ này).
set -uo pipefail
umask 077
. "$HOME/tro-ly/scripts/chung.sh"

CAI="${1:-}"
case "$CAI" in rieng|le-tan) ;; *) echo "Dùng: giu-tro-ly.sh rieng|le-tan" >&2; exit 2 ;; esac
PHIEN="tro-ly-$CAI"
T=("$TMUX_BIN" -S "$SOCK_DIR/$PHIEN")
DAU_DA_CHAY="$NHAT_KY/.da-chay-$CAI"   # có mặt = lần trước script này đã mở được phiên
exec >>"$NHAT_KY/giu.log" 2>&1           # lỗi lạ của chính script cũng vào nhật ký

gui_lai_bao_dong # tin báo động lần trước gửi lỗi (mạng) thì gửi lại

ten_viet() { [ "$CAI" = rieng ] && echo "Trợ lý riêng" || echo "Lễ tân"; }

bat_phien() { # $1 = lý do (ghi log)
  local ra dong
  if ra=$("$SCRIPTS/chay-$CAI.sh" 2>&1); then
    touch "$DAU_DA_CHAY"
    ghi_giu "$CAI bat=ok lydo=$1"
  else
    dong=$(printf '%s' "$ra" | grep -m1 'LỖI' | tr -cd '[:print:] ' | cut -c1-200)
    ghi_giu "$CAI bat=loi lydo=$1 ${dong:-khong_ro}"
    bao_dong "$CAI-khong-mo-duoc" "$(ten_viet) không mở được. Xem nhat-ky/giu.log."
  fi
}

khoi_dong_lai() { # $1 = lý do
  tat_phien_tmux "$PHIEN" || true
  bat_phien "$1"
}

# 1. Phiên không còn: mở lại.
if ! "${T[@]}" has-session -t "=$PHIEN" 2>/dev/null; then
  ly_do=dang_nhap
  if [ -f "$DAU_DA_CHAY" ]; then
    # "{ sec = 1794819213, usec = 321319 } ..." -> 1794819213 (neo vào "{ sec", không bắt nhầm usec)
    khoi_may=$(sysctl -n kern.boottime | sed -E 's/^\{ sec = ([0-9]+),.*/\1/')
    case "$khoi_may" in ''|*[!0-9]*) khoi_may=0 ;; esac
    # Lần mở trước là sau lần bật máy này: phiên đã tắt giữa chừng (claude thoát, bị giết).
    if [ "$(stat -f %m "$DAU_DA_CHAY")" -gt "$khoi_may" ]; then
      ly_do=tat_bat_ngo
      bao_dong "$CAI-tat-bat-ngo" "$(ten_viet) vừa tắt bất ngờ, đã tự mở lại."
    fi
  fi
  bat_phien "$ly_do"
  exit 0
fi

if [ "$CAI" = rieng ]; then
  # Có Claude Code bản mới (do ai đó chạy claude trong Terminal và nó tự cập nhật): báo một lần mỗi bản.
  # Hai trợ lý vẫn chạy bản đã kiểm (scripts/phien-ban-claude), không tự lên bản mới.
  da_kiem=$(tr -d '[:space:]' <"$SCRIPTS/phien-ban-claude" 2>/dev/null)
  moi=$(basename "$(readlink "$HOME/.local/bin/claude" 2>/dev/null)" 2>/dev/null)
  if [ -n "$da_kiem" ] && [ -n "$moi" ] && [ "$moi" != "$da_kiem" ] && printf '%s' "$moi" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$' \
    && [ ! -f "$NHAT_KY/.ban-moi-$moi" ]; then
    touch "$NHAT_KY/.ban-moi-$moi"
    ghi_giu "claude ban_moi=$moi da_kiem=$da_kiem"
    bao_dong claude-ban-moi "Có Claude Code bản mới; hai trợ lý vẫn chạy bản đã kiểm."
  fi
  # Plugin Telegram tự cập nhật (của trợ lý riêng hay của lễ tân): báo một lần mỗi bản (scripts/phien-ban-telegram).
  tg_da_kiem=$(tr -d '[:space:]' <"$SCRIPTS/phien-ban-telegram" 2>/dev/null)
  for f in "$HOME/.claude/plugins/installed_plugins.json" "$HOME/.claude-le-tan/plugins/installed_plugins.json"; do
    v=$(/usr/bin/plutil -extract 'plugins.telegram@claude-plugins-official.0.version' raw -o - "$f" 2>/dev/null)
    if [ -n "$tg_da_kiem" ] && [ -n "$v" ] && [ "$v" != "$tg_da_kiem" ] && printf '%s' "$v" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$' \
      && [ ! -f "$NHAT_KY/.telegram-moi-$v" ]; then
      touch "$NHAT_KY/.telegram-moi-$v"
      ghi_giu "telegram ban_moi=$v da_kiem=$tg_da_kiem"
      bao_dong telegram-ban-moi "Plugin Telegram vừa đổi bản."
    fi
  done
  exit 0
fi

# 2. Lễ tân: các bản ghi của phiên hiện tại (sửa sau lúc phiên mở).
mo_luc=$("${T[@]}" display-message -p -t "=$PHIEN:" '#{session_created}' 2>/dev/null || echo 0)
case "$mo_luc" in ''|*[!0-9]*) mo_luc=0 ;; esac
BAN_GHI="$HOME/.claude-le-tan/projects/-Users-chumay-tro-ly-le-tan"
sua_cuoi=0
ket_thuc=0
for f in "$BAN_GHI"/*.jsonl; do
  [ -f "$f" ] && [ ! -L "$f" ] || continue
  m=$(stat -f %m "$f")
  # Chỉ bản ghi sửa SAU lúc phiên mở (cùng giây thì bỏ: có thể là dòng cuối của phiên cũ lúc thoát).
  [ "$m" -gt "$mo_luc" ] || continue
  [ "$m" -gt "$sua_cuoi" ] && sua_cuoi=$m
  # Dòng này do chính Claude Code ghi ở đầu dòng; lời người nhắn nằm trong chuỗi JSON nên không giả được.
  grep -q '^{"type":"ended-by-model"' "$f" && ket_thuc=1
done

if [ "$ket_thuc" = 1 ]; then
  bao_dong le-tan-ket-thuc "Lễ tân đã tự kết thúc hội thoại, đã khởi động lại."
  khoi_dong_lai ket_thuc_hoi_thoai
  exit 0
fi

# 3. File của lễ tân đổi sau lúc phiên mở (Phúc đổi nhãn, xóa người, sửa chia-se.md hay CLAUDE.md, hay trợ lý riêng
#    cập nhật trang-thai.md). Phiên dài không chắc đọc lại file dù CLAUDE.md dặn (thử thật 29/11: đổi nhãn khach thành
#    than, lễ tân vẫn dùng nhãn cũ), nên phải khởi động lại; phiên mới đọc file mới ở tin đầu tiên.
#    Dùng ctime (không chỉnh lùi được bằng touch, cp -p, mv), nên chép đè bằng bản cũ cũng bị phát hiện. File quan trọng
#    bị xóa thì tính theo lúc thư mục le-tan/ đổi. Lễ tân không ghi được gì trong le-tan/ (luật cấm Edit), nên không tự
#    gây khởi động lại.
#    doi_qt_som: lúc SỚM NHẤT một file quan trọng (danh-ba.json, chia-se.md, CLAUDE.md) đổi; doi_tt: trang-thai.md đổi.
bay_gio=$(date +%s)
doi_qt_som=0
doi_tt=0
if [ "$mo_luc" -gt 0 ]; then
  for f in danh-ba.json chia-se.md CLAUDE.md; do
    p="$TRO_LY/le-tan/$f"
    if [ -f "$p" ]; then c=$(stat -f %c "$p"); else c=$(stat -f %c "$TRO_LY/le-tan" 2>/dev/null || echo 0); fi
    if [ "$c" -gt "$mo_luc" ] && { [ "$doi_qt_som" = 0 ] || [ "$c" -lt "$doi_qt_som" ]; }; then doi_qt_som=$c; fi
  done
  p="$TRO_LY/le-tan/trang-thai.md"
  [ -f "$p" ] && [ "$(stat -f %c "$p")" -gt "$mo_luc" ] && doi_tt=1
fi
# Đang trả lời ai đó: bản ghi vừa đổi trong 2 phút (một lượt có thể im lâu: nghĩ lâu, tìm kiếm, câu trả lời dài).
ban=0
[ $((bay_gio - sua_cuoi)) -lt 120 ] && ban=1
# Danh bạ hay luật đổi đã quá 5 phút: phải áp dụng dù đang bận (hạ nhãn hay xóa người phải có hiệu lực sớm).
qua_han=0
[ "$doi_qt_som" -gt 0 ] && [ $((bay_gio - doi_qt_som)) -ge 300 ] && qua_han=1

# Có bản Claude Code đã kiểm để mở lại lễ tân không (không có thì khởi động lại sẽ không mở lên được).
co_ban_da_kiem() {
  local pb
  pb=$(tr -d '[:space:]' <"$SCRIPTS/phien-ban-claude" 2>/dev/null)
  case "$pb" in '' | *[!0-9.]*) return 1 ;; esac
  [ -x "$HOME/.local/share/claude-da-kiem/$pb" ] || [ -x "$HOME/.local/share/claude/versions/$pb" ]
}
bao_chua_ap_dung() {
  [ "$doi_qt_som" -gt 0 ] && bao_dong le-tan-chua-nhan-thay-doi "Danh bạ hay luật của lễ tân đổi nhưng chưa áp dụng được."
  return 0
}
bao_khi_ban() {
  [ "$ban" = 1 ] && bao_dong le-tan-khoi-dong-khi-ban "Lễ tân được khởi động lại trong lúc đang trả lời; ai vừa nhắn có thể phải nhắn lại."
  return 0
}

# 4. Khởi động lại hằng ngày sau 4 giờ sáng.
moc=$(date -j -f '%Y-%m-%d %H:%M:%S' "$(date +%Y-%m-%d) 04:00:00" +%s)
if [ "$bay_gio" -ge "$moc" ] && [ "$mo_luc" -lt "$moc" ]; then
  # Không còn bản Claude Code đã kiểm thì giữ phiên đang chạy, báo Phúc.
  if ! co_ban_da_kiem; then
    bao_dong ban-da-kiem-mat "Không còn bản Claude Code đã kiểm; lễ tân giữ phiên cũ."
    bao_chua_ap_dung
    exit 0
  fi
  # Đang trả lời ai đó: đợi phút sau, tối đa tới 5 giờ, trừ khi danh bạ hay luật đổi đã quá hạn.
  if [ "$ban" = 1 ] && [ "$bay_gio" -lt $((moc + 3600)) ] && [ "$qua_han" = 0 ]; then
    exit 0
  fi
  [ "$qua_han" = 1 ] && bao_khi_ban
  khoi_dong_lai hang_ngay
  exit 0
fi

# 5. Khởi động lại khi file của lễ tân đổi (xem mục 3).
if [ "$doi_qt_som" -gt 0 ] || [ "$doi_tt" = 1 ]; then
  if ! co_ban_da_kiem; then
    bao_chua_ap_dung # giữ phiên cũ (khởi động lại sẽ không mở lên được); Phúc tự quyết, ví dụ tat.sh le-tan
    exit 0
  fi
  if [ "$ban" = 1 ]; then
    # trang-thai.md: đợi tới lúc rảnh. Danh bạ, luật, chia-se.md: đợi tối đa 5 phút kể từ lần đổi sớm nhất.
    [ "$qua_han" = 1 ] || exit 0
    bao_khi_ban
  fi
  khoi_dong_lai doi_cau_hinh
fi
exit 0

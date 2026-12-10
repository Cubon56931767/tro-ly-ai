#!/bin/bash
# Phép thử cho các script giai đoạn 5 (giu-tro-ly.sh, giu-buu-ta.sh, don-nhat-ky.sh).
# Chạy trong một thư mục nhà GIẢ: không đụng launchd, không đụng phiên tmux thật, không hiện thông báo thật.
# Bản sao chung.sh được sửa để socket tmux và osascript trỏ vào thư mục giả.
# Dùng: bash ~/tro-ly/scripts/kiem-tra-giai-doan-5.sh
set -uo pipefail
THAT="$HOME"
GIA=$(mktemp -d "${TMPDIR:-/tmp}/gd5.XXXXXX")
GIA=$(cd "$GIA" && pwd -P)
dat=0
truot=0
ok() { echo "ĐẠT   $1"; dat=$((dat + 1)); }
hong() { echo "TRƯỢT $1"; truot=$((truot + 1)); }
kiem() { if eval "$2"; then ok "$1"; else hong "$1"; fi; }

TMUXB="$THAT/.local/bin/tmux"
SOCKG="$GIA/sock"
don_dep() {
  for s in "$SOCKG"/*; do [ -S "$s" ] && "$TMUXB" -S "$s" kill-server 2>/dev/null; done
  # Tiến trình thử nào còn sót (chạy từ thư mục giả) thì dừng, rồi mới xóa thư mục giả.
  pkill -TERM -f -- "$GIA/" 2>/dev/null
  sleep 0.5
  pkill -KILL -f -- "$GIA/" 2>/dev/null
  rm -rf "$GIA"
}
trap don_dep EXIT

mkdir -p "$GIA/tro-ly/scripts" "$GIA/tro-ly/nhat-ky" "$GIA/.bun/bin" "$GIA/.local/bin" "$GIA/bin" "$SOCKG" \
  "$GIA/.claude-le-tan/projects/-Users-chumay-tro-ly-le-tan"
chmod 700 "$GIA/tro-ly/nhat-ky" "$SOCKG"
ln -s "$THAT/.bun/bin/bun" "$GIA/.bun/bin/bun"
ln -s "$TMUXB" "$GIA/.local/bin/tmux"
for f in giu-tro-ly.sh giu-buu-ta.sh don-nhat-ky.sh; do cp "$THAT/tro-ly/scripts/$f" "$GIA/tro-ly/scripts/"; done
# chung.sh giả: socket và osascript trong thư mục giả.
sed -e "s|^SOCK_DIR=.*|SOCK_DIR=\"$SOCKG\"|" -e "s|/usr/bin/osascript|$GIA/bin/osascript|" \
  "$THAT/tro-ly/scripts/chung.sh" >"$GIA/tro-ly/scripts/chung.sh"
grep -q "SOCK_DIR=\"$SOCKG\"" "$GIA/tro-ly/scripts/chung.sh" || { echo "không sửa được chung.sh giả"; exit 1; }
cat >"$GIA/bin/osascript" <<'EOF'
#!/bin/bash
printf '%s\n' "${@: -1}" >>"$HOME/thong-bao.txt"
EOF
chmod 700 "$GIA/bin/osascript"
# bao-dong.ts giả: ghi lại mã báo động thay vì nhắn Telegram.
cat >"$GIA/tro-ly/scripts/bao-dong.ts" <<'EOF2'
import { appendFileSync, existsSync } from "node:fs";
if (existsSync(process.env.HOME + "/mang-hong")) process.exit(4);
appendFileSync(process.env.HOME + "/bao-dong.txt", (process.argv[2] ?? "") + "\n");
EOF2
echo 2.1.332 >"$GIA/tro-ly/scripts/phien-ban-claude"
mkdir -p "$GIA/.local/share/claude/versions" && : >"$GIA/.local/share/claude/versions/2.1.332" && chmod 700 "$GIA/.local/share/claude/versions/2.1.332"
echo 0.0.7 >"$GIA/tro-ly/scripts/phien-ban-telegram"
mkdir -p "$GIA/.claude/plugins" "$GIA/.claude-le-tan/plugins"
for d in .claude .claude-le-tan; do
  printf '%s' '{"version":2,"plugins":{"telegram@claude-plugins-official":[{"scope":"user","version":"0.0.7"}]}}' >"$GIA/$d/plugins/installed_plugins.json"
done
ln -s "$GIA/.local/share/claude/versions/2.1.332" "$GIA/.local/bin/claude"
NK="$GIA/tro-ly/nhat-ky"
BG="$GIA/.claude-le-tan/projects/-Users-chumay-tro-ly-le-tan"
LT="$GIA/tro-ly/le-tan"
mkdir -p "$LT"
for f in danh-ba.json chia-se.md CLAUDE.md trang-thai.md; do echo x >"$LT/$f"; done

# chay-le-tan.sh giả: mở một phiên tmux giả (hoặc báo lỗi nếu có file $HOME/chay-loi).
for p in le-tan rieng; do
  cat >"$GIA/tro-ly/scripts/chay-$p.sh" <<EOF
#!/bin/bash
[ -f "\$HOME/chay-loi" ] && { echo "LỖI: thử lỗi khởi động" >&2; exit 1; }
"$TMUXB" -S "$SOCKG/tro-ly-$p" -f /dev/null has-session -t "=tro-ly-$p" 2>/dev/null && { echo "đang chạy"; exit 0; }
"$TMUXB" -S "$SOCKG/tro-ly-$p" -f /dev/null new-session -d -s "tro-ly-$p" "sleep 10000"
echo "\$(date +%s)" >>"\$HOME/so-lan-chay-$p"
EOF
  chmod 700 "$GIA/tro-ly/scripts/chay-$p.sh"
done

# date giả: "bây giờ" lệch DOI giây (để thử mốc 4 giờ sáng). Có -j thì dùng date thật.
cat >"$GIA/bin/date" <<'EOF'
#!/bin/bash
for a in "$@"; do [ "$a" = -j ] && exec /bin/date "$@"; done
exec /bin/date -r $(( $(/bin/date +%s) + ${DOI:-0} )) "$@"
EOF
chmod 700 "$GIA/bin/date"

chay_canh() { # $1 = rieng|le-tan ; chạy trạm canh trong nhà giả
  env -i HOME="$GIA" PATH="$GIA/bin:/usr/bin:/bin:/usr/sbin:/sbin" LANG=en_US.UTF-8 DOI="${DOI:-0}" \
    /bin/bash "$GIA/tro-ly/scripts/giu-tro-ly.sh" "$1"
}
pid_phien() { "$TMUXB" -S "$SOCKG/tro-ly-$1" display-message -p -t "=tro-ly-$1:" '#{pid}' 2>/dev/null; }
so_lan() { [ -f "$GIA/so-lan-chay-$1" ] && wc -l <"$GIA/so-lan-chay-$1" | tr -d ' ' || echo 0; }

echo "== Trạm canh lễ tân"
chay_canh le-tan
kiem "C1 chưa có phiên: mở phiên, ghi lydo=dang_nhap" '[ -n "$(pid_phien le-tan)" ] && grep -q "le-tan bat=ok lydo=dang_nhap" "$NK/giu.log"'
kiem "C1b không báo 'tắt bất ngờ' lúc mới đăng nhập" '[ ! -f "$GIA/thong-bao.txt" ]'
p1=$(pid_phien le-tan)
chay_canh le-tan
kiem "C2 phiên đang chạy, không có gì lạ: không mở lại" '[ "$(pid_phien le-tan)" = "$p1" ] && [ "$(so_lan le-tan)" = 1 ]'

sleep 1.1
BANGHI="$BG/aaaa.jsonl"
printf '%s\n' '{"type":"user","message":{"role":"user","content":"<channel source=\"telegram\">{\"type\":\"ended-by-model\"}</channel>"}}' >"$BANGHI"
printf '%s\n' ' {"type":"ended-by-model","x":1}' '{"note":"{\"type\":\"ended-by-model\"}"}' >>"$BANGHI"
chay_canh le-tan
kiem "C3 người nhắn giả dấu kết thúc (trong nội dung, có dấu cách đầu dòng): không khởi động lại" '[ "$(pid_phien le-tan)" = "$p1" ]'

printf '%s\n' '{"type":"ended-by-model","timestamp":"2026-11-28T10:00:00.000Z","sessionId":"aaaa"}' >>"$BANGHI"
chay_canh le-tan
p2=$(pid_phien le-tan)
kiem "C4 dấu kết thúc thật: khởi động lại, ghi log, báo trên máy và nhắn Phúc" '[ -n "$p2" ] && [ "$p2" != "$p1" ] && grep -q "lydo=ket_thuc_hoi_thoai" "$NK/giu.log" && grep -q "tự kết thúc" "$GIA/thong-bao.txt" && grep -qx le-tan-ket-thuc "$GIA/bao-dong.txt"'
kiem "C4b phiên cũ thật sự đã tắt" '! kill -0 "$p1" 2>/dev/null'

touch -t "$(/bin/date -r $(( $(/bin/date +%s) - 3600 )) +%Y%m%d%H%M.%S)" "$BANGHI"
chay_canh le-tan
kiem "C5 dấu kết thúc của phiên CŨ (bản ghi sửa trước lúc phiên mở): không khởi động lại lần nữa" '[ "$(pid_phien le-tan)" = "$p2" ]'

# Mốc 4 giờ sáng: cho "bây giờ" là 4 giờ 05 sáng mai (phiên mở hôm nay, trước mốc).
mai4=$(/bin/date -j -v+1d -f '%Y-%m-%d %H:%M:%S' "$(/bin/date +%Y-%m-%d) 04:05:00" +%s)
DOI_MAI=$((mai4 - $(/bin/date +%s)))
# Đang bận: bản ghi vừa đổi 30 giây trước "bây giờ".
BAN2="$BG/bbbb.jsonl"
echo '{"type":"user"}' >"$BAN2"
touch -t "$(/bin/date -r $((mai4 - 30)) +%Y%m%d%H%M.%S)" "$BAN2"
DOI=$DOI_MAI chay_canh le-tan
kiem "C6 sau 4 giờ nhưng lễ tân đang bận: đợi" '[ "$(pid_phien le-tan)" = "$p2" ]'
touch -t "$(/bin/date -r $((mai4 - 600)) +%Y%m%d%H%M.%S)" "$BAN2"
DOI=$DOI_MAI chay_canh le-tan
p3=$(pid_phien le-tan)
kiem "C7 sau 4 giờ, không bận: khởi động lại hằng ngày" '[ -n "$p3" ] && [ "$p3" != "$p2" ] && grep -q "lydo=hang_ngay" "$NK/giu.log"'
rm -f "$BAN2"
# Mất bản Claude Code đã kiểm: không khởi động lại hằng ngày, nhắn Phúc.
"$TMUXB" -S "$SOCKG/tro-ly-le-tan" kill-server 2>/dev/null; chay_canh le-tan; p3=$(pid_phien le-tan)
chmod 600 "$GIA/.local/share/claude/versions/2.1.332"
DOI=$DOI_MAI chay_canh le-tan
kiem "C7b không còn bản đã kiểm: giữ phiên cũ, nhắn Phúc 'ban-da-kiem-mat'" '[ "$(pid_phien le-tan)" = "$p3" ] && grep -qx ban-da-kiem-mat "$GIA/bao-dong.txt"'
chmod 700 "$GIA/.local/share/claude/versions/2.1.332"
rm -f "$NK"/.thong-bao-*le-tan-tat-bat-ngo # lần tắt ở trên là do phép thử, không tính vào giới hạn 30 phút
# Bận kéo dài quá 5 giờ: vẫn khởi động lại. (Phiên p3 mở "bây giờ" thật, tức trước mốc 4 giờ sáng mai.)
mai5=$((mai4 + 3600))
echo '{"type":"user"}' >"$BAN2"
touch -t "$(/bin/date -r $((mai5 - 10)) +%Y%m%d%H%M.%S)" "$BAN2"
DOI=$((mai5 + 5 - $(/bin/date +%s))) chay_canh le-tan
kiem "C8 bận tới quá 5 giờ sáng: vẫn khởi động lại" '[ "$(pid_phien le-tan)" != "$p3" ]'
rm -f "$BAN2"
p4=$(pid_phien le-tan)
DOI=0 chay_canh le-tan
kiem "C9 phiên mở sau mốc 4 giờ hôm nay: không khởi động lại nữa" '[ "$(pid_phien le-tan)" = "$p4" ]'

# File của lễ tân đổi sau lúc phiên mở: khởi động lại (thử thật 29/11: phiên dài giữ nhãn cũ). Bận thì đợi tới lúc rảnh
# (bản ghi im 2 phút); danh bạ, luật, chia-se.md thì đợi tối đa 5 phút kể từ lần đổi sớm nhất, quá hạn vẫn khởi động lại
# và nhắn Phúc; trang-thai.md thì chỉ khởi động lại lúc rảnh. Phát hiện theo ctime (cả xóa file, chép đè giữ mtime cũ).
tuong_lai() { touch -t "$(/bin/date -r $(( $(/bin/date +%s) + $1 )) +%Y%m%d%H%M.%S)" "$2"; } # đặt mtime = bây giờ + $1 giây
so_lydo() { grep -c "le-tan bat=ok lydo=" "$NK/giu.log"; }
DOI=0 chay_canh le-tan
kiem "C13 file của lễ tân không đổi từ lúc phiên mở: không khởi động lại" '[ "$(pid_phien le-tan)" = "$p4" ]'
sleep 1.1
echo y >"$LT/danh-ba.json"
BAN3="$BG/cccc.jsonl"
echo '{"type":"user"}' >"$BAN3" # lễ tân vừa trả lời ai đó (bản ghi sửa ngay bây giờ)
DOI=0 chay_canh le-tan
kiem "C14 danh bạ đổi nhưng lễ tân đang trả lời ai đó: đợi" '[ "$(pid_phien le-tan)" = "$p4" ]'
tuong_lai 200 "$BAN3"
DOI=230 chay_canh le-tan
kiem "C14b vẫn bận (bản ghi đổi 30 giây trước), danh bạ đổi chưa tới 5 phút: vẫn đợi (ngưỡng rảnh 2 phút)" '[ "$(pid_phien le-tan)" = "$p4" ]'
tuong_lai 305 "$BAN3"
DOI=310 chay_canh le-tan
p5=$(pid_phien le-tan)
kiem "C15 danh bạ đổi quá 5 phút mà vẫn bận: khởi động lại (lydo=doi_cau_hinh) và nhắn Phúc" '[ -n "$p5" ] && [ "$p5" != "$p4" ] && grep -q "le-tan bat=ok lydo=doi_cau_hinh" "$NK/giu.log" && grep -qx le-tan-khoi-dong-khi-ban "$GIA/bao-dong.txt"'
rm -f "$BAN3"
DOI=0 chay_canh le-tan
kiem "C16 phiên mới (mở sau lần đổi): không khởi động lại nữa" '[ "$(pid_phien le-tan)" = "$p5" ]'
# Hạn 5 phút tính từ lần đổi SỚM NHẤT: sửa thêm một file sau đó không được đẩy lùi lần hạ nhãn trước.
sleep 1.1
echo y2 >"$LT/danh-ba.json"
sleep 5
echo y2 >"$LT/CLAUDE.md"
echo '{"type":"user"}' >"$BAN3"
tuong_lai 293 "$BAN3"
# "Bây giờ" giả = 298 giây sau lần sửa CLAUDE.md (chưa tới 5 phút), tức hơn 303 giây sau lần sửa danh bạ (đã quá hạn).
DOI=298 chay_canh le-tan
p5b=$(pid_phien le-tan)
kiem "C16b danh bạ đổi trước 5 phút, CLAUDE.md đổi sau 3 giây, vẫn bận: hạn tính từ lần đổi sớm nhất, khởi động lại" '[ -n "$p5b" ] && [ "$p5b" != "$p5" ]'
rm -f "$BAN3"
p5=$p5b
sleep 1.1
echo z >"$LT/chia-se.md"
DOI=0 chay_canh le-tan
p6=$(pid_phien le-tan)
kiem "C17 chia-se.md đổi, lễ tân rảnh: khởi động lại ngay, không nhắn Phúc" '[ -n "$p6" ] && [ "$p6" != "$p5" ] && [ "$(grep -cx le-tan-khoi-dong-khi-ban "$GIA/bao-dong.txt")" = 1 ]'
sleep 1.1
echo z >"$LT/CLAUDE.md"
DOI=0 chay_canh le-tan
p7=$(pid_phien le-tan)
kiem "C18 CLAUDE.md đổi: khởi động lại" '[ -n "$p7" ] && [ "$p7" != "$p6" ]'
sleep 1.1
echo t >"$LT/trang-thai.md"
echo '{"type":"user"}' >"$BAN3"
tuong_lai 595 "$BAN3"
DOI=600 chay_canh le-tan
kiem "C19 trang-thai.md đổi lúc đang bận, dù đã lâu: chỉ đợi (không khởi động lại giữa lượt)" '[ "$(pid_phien le-tan)" = "$p7" ]'
rm -f "$BAN3"
DOI=0 chay_canh le-tan
p8=$(pid_phien le-tan)
kiem "C19b trang-thai.md đổi, lễ tân rảnh: khởi động lại" '[ -n "$p8" ] && [ "$p8" != "$p7" ]'
sleep 1.1
rm -f "$LT/chia-se.md"
DOI=0 chay_canh le-tan
p9=$(pid_phien le-tan)
kiem "C20 chia-se.md bị xóa (Phúc thôi chia sẻ): khởi động lại" '[ -n "$p9" ] && [ "$p9" != "$p8" ]'
echo z >"$LT/chia-se.md"; DOI=0 chay_canh le-tan; p9=$(pid_phien le-tan) # tạo lại (cũng là một lần đổi)
sleep 1.1
echo cu >"$GIA/danh-ba-cu.json"; touch -t "$(/bin/date -r $(( $(/bin/date +%s) - 86400 )) +%Y%m%d%H%M.%S)" "$GIA/danh-ba-cu.json"
cp -p "$GIA/danh-ba-cu.json" "$LT/danh-ba.json" # chép đè, giữ mtime cũ một ngày
DOI=0 chay_canh le-tan
p10=$(pid_phien le-tan)
kiem "C21 danh bạ bị chép đè bằng bản cũ (mtime cũ): vẫn phát hiện, khởi động lại" '[ -n "$p10" ] && [ "$p10" != "$p9" ]'
# Mất bản Claude Code đã kiểm mà danh bạ đổi: giữ phiên (mở lại sẽ hỏng), nhắn Phúc là chưa áp dụng.
chmod 600 "$GIA/.local/share/claude/versions/2.1.332"
sleep 1.1
echo w >"$LT/danh-ba.json"
DOI=0 chay_canh le-tan
kiem "C22 mất bản đã kiểm, danh bạ đổi: giữ phiên, nhắn Phúc 'le-tan-chua-nhan-thay-doi'" '[ "$(pid_phien le-tan)" = "$p10" ] && grep -qx le-tan-chua-nhan-thay-doi "$GIA/bao-dong.txt"'
chmod 700 "$GIA/.local/share/claude/versions/2.1.332"
DOI=0 chay_canh le-tan
p11=$(pid_phien le-tan)
kiem "C22b có lại bản đã kiểm: áp dụng thay đổi đang chờ" '[ -n "$p11" ] && [ "$p11" != "$p10" ]'
# 4 giờ 05 sáng mai, đang bận, có danh bạ đổi (lâu hơn 5 phút trước đó): khởi động lại đúng một lần (hằng ngày),
# không đợi tới 5 giờ.
sleep 1.1
echo v >"$LT/danh-ba.json"
echo '{"type":"user"}' >"$BAN3"
touch -t "$(/bin/date -r $((mai4 - 5)) +%Y%m%d%H%M.%S)" "$BAN3"
truoc=$(so_lydo)
DOI=$DOI_MAI chay_canh le-tan
p12=$(pid_phien le-tan)
kiem "C23 4 giờ sáng, đang bận, danh bạ đổi đã quá hạn: khởi động lại đúng một lần (hang_ngay), không đợi" '[ -n "$p12" ] && [ "$p12" != "$p11" ] && [ $(( $(so_lydo) - truoc )) = 1 ] && tail -n 1 "$NK/giu.log" | grep -q "lydo=hang_ngay"'
rm -f "$BAN3"

# Phiên chết giữa chừng.
"$TMUXB" -S "$SOCKG/tro-ly-le-tan" kill-server
rm -f "$GIA/thong-bao.txt"
chay_canh le-tan
kiem "C10 phiên tắt bất ngờ: mở lại, ghi tat_bat_ngo, báo trên máy và nhắn Phúc" '[ -n "$(pid_phien le-tan)" ] && grep -q "lydo=tat_bat_ngo" "$NK/giu.log" && grep -q "tắt bất ngờ" "$GIA/thong-bao.txt" && grep -qx le-tan-tat-bat-ngo "$GIA/bao-dong.txt"'

# Mở lỗi.
"$TMUXB" -S "$SOCKG/tro-ly-le-tan" kill-server
touch "$GIA/chay-loi"
rm -f "$NK"/.thong-bao-*
chay_canh le-tan
kiem "C11 mở lỗi: ghi bat=loi kèm dòng LỖI, báo trên máy và nhắn Phúc" 'grep -q "le-tan bat=loi .*LỖI: thử lỗi khởi động" "$NK/giu.log" && grep -q "không mở được" "$GIA/thong-bao.txt" && grep -qx le-tan-khong-mo-duoc "$GIA/bao-dong.txt"'
n=$(grep -c "không mở được" "$GIA/thong-bao.txt")
chay_canh le-tan
kiem "C12 thông báo lặp bị giới hạn (30 phút một lần)" '[ "$(grep -c "không mở được" "$GIA/thong-bao.txt")" = "$n" ]'
rm -f "$GIA/chay-loi"

echo "== Trạm canh trợ lý riêng"
chay_canh rieng
r1=$(pid_phien rieng)
kiem "R1 mở phiên trợ lý riêng" '[ -n "$r1" ]'
DOI=$DOI_MAI chay_canh rieng
kiem "R2 trợ lý riêng không bị khởi động lại lúc 4 giờ" '[ "$(pid_phien rieng)" = "$r1" ]'
kiem "R3 tham số lạ bị từ chối" '! env -i HOME="$GIA" PATH=/usr/bin:/bin /bin/bash "$GIA/tro-ly/scripts/giu-tro-ly.sh" "../x" 2>/dev/null'
kiem "R4 giu.log quyền 600" '[ "$(stat -f %Lp "$NK/giu.log")" = 600 ]'
chay_canh rieng
kiem "R5 cùng bản đã kiểm: không báo bản mới" '! grep -q claude-ban-moi "$GIA/bao-dong.txt"'
: >"$GIA/.local/share/claude/versions/2.2.0"; ln -sfh "$GIA/.local/share/claude/versions/2.2.0" "$GIA/.local/bin/claude"
chay_canh rieng; chay_canh rieng
kiem "R6 có bản mới: nhắn Phúc đúng một lần, ghi log" '[ "$(grep -c claude-ban-moi "$GIA/bao-dong.txt")" = 1 ] && grep -q "claude ban_moi=2.2.0 da_kiem=2.1.332" "$NK/giu.log"'
kiem "R7 trạm canh không tự đổi bản đã kiểm" '[ "$(cat "$GIA/tro-ly/scripts/phien-ban-claude")" = 2.1.332 ]'
kiem "R8 plugin Telegram đúng bản đã kiểm: không báo" '! grep -q telegram-ban-moi "$GIA/bao-dong.txt"'
printf '%s' '{"version":2,"plugins":{"telegram@claude-plugins-official":[{"scope":"user","version":"0.0.8"}]}}' >"$GIA/.claude-le-tan/plugins/installed_plugins.json"
chay_canh rieng; chay_canh rieng
kiem "R9 plugin Telegram của lễ tân đổi bản: nhắn Phúc đúng một lần" '[ "$(grep -c telegram-ban-moi "$GIA/bao-dong.txt")" = 1 ] && grep -q "telegram ban_moi=0.0.8" "$NK/giu.log"'

echo "== Báo động gửi lỗi: xếp hàng, gửi lại"
touch "$GIA/mang-hong"; rm -f "$NK"/.thong-bao-*-tat-bat-ngo
"$TMUXB" -S "$SOCKG/tro-ly-rieng" kill-server
chay_canh rieng
kiem "Q1 mạng hỏng: tin báo động được xếp hàng, không đánh dấu đã gửi" '[ -f "$NK/.bao-dong-cho/rieng-tat-bat-ngo" ] && [ ! -f "$NK/.thong-bao-rieng-tat-bat-ngo" ]'
rm -f "$GIA/mang-hong"
chay_canh rieng
kiem "Q2 chưa tới giờ thử lại (2 phút): chưa gửi" '! grep -qx rieng-tat-bat-ngo "$GIA/bao-dong.txt"'
touch -t "$(/bin/date -v-3M +%Y%m%d%H%M.%S)" "$NK/.bao-dong-cho/.thu-rieng-tat-bat-ngo"
chay_canh rieng; chay_canh rieng
kiem "Q3 tới giờ, mạng lại: gửi đúng một lần, hàng đợi trống" '[ "$(grep -cx rieng-tat-bat-ngo "$GIA/bao-dong.txt")" = 1 ] && [ ! -e "$NK/.bao-dong-cho/rieng-tat-bat-ngo" ]'
touch "$NK/.bao-dong-cho/la_lung..x"; touch "$NK/.bao-dong-cho/toString"
chay_canh rieng
kiem "Q4 tên lạ trong hàng đợi: bị xóa, không gửi" '[ ! -e "$NK/.bao-dong-cho/la_lung..x" ] && ! grep -qx "la_lung..x" "$GIA/bao-dong.txt"'

echo "== Giữ bưu tá"
BT="$GIA/tro-ly/scripts/buu-ta.ts"
chay_bt() { env -i HOME="$GIA" PATH="$GIA/bin:/usr/bin:/bin:/usr/sbin:/sbin" LANG=en_US.UTF-8 BI_MAT_THU=lo-ra \
  /bin/bash "$GIA/tro-ly/scripts/giu-buu-ta.sh"; }
echo 'process.exit(3)' >"$BT"
rm -f "$GIA/thong-bao.txt"
chay_bt; ma=$?
kiem "B1 bưu tá báo động (thoát 3): người giữ thoát 0 (launchd không chạy lại), ghi log, báo trên máy và nhắn Phúc" '[ "$ma" = 0 ] && grep -q "buu-ta dung=bao_dong" "$NK/giu.log" && grep -q "báo động" "$GIA/thong-bao.txt" && grep -qx buu-ta-bao-dong "$GIA/bao-dong.txt"'
echo 'process.exit(1)' >"$BT"
chay_bt; ma=$?
kiem "B2 thoát lỗi khác (1): người giữ thoát 1 (launchd chạy lại), chưa báo chạy lại liên tục" '[ "$ma" = 1 ] && ! grep -q buu-ta-chay-lai-lien-tuc "$GIA/bao-dong.txt"'
for i in 1 2 3 4; do chay_bt; done
kiem "B2b thoát lỗi 5 lần trong 10 phút: nhắn Phúc 'chạy lại liên tục' (một lần)" '[ "$(grep -c buu-ta-chay-lai-lien-tuc "$GIA/bao-dong.txt")" = 1 ]'
cat >"$BT" <<'EOF'
import { writeFileSync } from "node:fs";
writeFileSync(process.env.HOME + "/bt-env.txt", Object.keys(process.env).sort().join("\n"));
process.stdout.write("noi dung stdout\n");
process.stderr.write("loi thu\n");
process.on("SIGTERM", () => { setTimeout(() => process.exit(0), 300); });
setInterval(() => {}, 1000);
EOF
( exec env -i HOME="$GIA" PATH="$GIA/bin:/usr/bin:/bin:/usr/sbin:/sbin" LANG=en_US.UTF-8 \
    /bin/bash "$GIA/tro-ly/scripts/giu-buu-ta.sh" ) &
w=$!
sleep 1.5
con=$(pgrep -P "$w" | head -1)
kill -TERM "$w"
for i in $(seq 1 20); do kill -0 "$w" 2>/dev/null || break; sleep 0.25; done
wait "$w"; ma=$?
kiem "B3 SIGTERM tới người giữ: chuyển cho bưu tá, cả hai thoát, mã 0" '[ "$ma" = 0 ] && [ -n "$con" ] && ! kill -0 "$con" 2>/dev/null'
kiem "B4 bưu tá chỉ nhận môi trường sạch (không lọt biến lạ)" '[ -f "$GIA/bt-env.txt" ] && ! grep -q BI_MAT_THU "$GIA/bt-env.txt"'
kiem "B5 lỗi của bưu tá vào buu-ta-loi.log (600), stdout bị bỏ" 'grep -q "loi thu" "$NK/buu-ta-loi.log" && ! grep -q "noi dung stdout" "$NK/buu-ta-loi.log" && [ "$(stat -f %Lp "$NK/buu-ta-loi.log")" = 600 ]'

echo "== Xoay vòng nhật ký"
chay_don() { env -i HOME="$GIA" PATH="$GIA/bin:/usr/bin:/bin:/usr/sbin:/sbin" LANG=en_US.UTF-8 DOI="${DOI:-0}" \
  /bin/bash "$GIA/tro-ly/scripts/don-nhat-ky.sh"; }
rm -rf "$NK/cu"
echo "a" >"$NK/buu-ta.log"; : >"$NK/rong.log"; echo '{}' >"$NK/buu-ta-trang-thai.json"; echo 1 >"$NK/buu-ta.pid"
echo "bi mat" >"$GIA/bi-mat.log"; ln -s "$GIA/bi-mat.log" "$NK/lien-ket.log"
chay_don
ngay=$(/bin/date +%Y-%m-%d)
kiem "D1 log có nội dung được dời sang cu/ (600)" '[ -f "$NK/cu/buu-ta-$ngay.log" ] && [ ! -e "$NK/buu-ta.log" ] && [ "$(stat -f %Lp "$NK/cu/buu-ta-$ngay.log")" = 600 ]'
kiem "D2 log rỗng, file trạng thái, pid giữ nguyên" '[ -e "$NK/rong.log" ] && [ -f "$NK/buu-ta-trang-thai.json" ] && [ -f "$NK/buu-ta.pid" ]'
kiem "D3 liên kết .log không bị dời, file nó trỏ tới còn nguyên" '[ -L "$NK/lien-ket.log" ] && [ "$(cat "$GIA/bi-mat.log")" = "bi mat" ] && [ ! -e "$NK/cu/lien-ket-$ngay.log" ]'
echo "b" >"$NK/buu-ta.log"
chay_don
kiem "D4 chạy lần hai cùng ngày: không ghi đè bản đã xoay" '[ "$(cat "$NK/cu/buu-ta-$ngay.log")" = a ]'
echo x >"$NK/cu/cu-15-ngay.log"; touch -t "$(/bin/date -v-15d +%Y%m%d%H%M.%S)" "$NK/cu/cu-15-ngay.log"
echo x >"$NK/cu/cu-13-ngay.log"; touch -t "$(/bin/date -v-13d +%Y%m%d%H%M.%S)" "$NK/cu/cu-13-ngay.log"
echo x >"$NK/cu/khong-phai-log.txt"; touch -t "$(/bin/date -v-30d +%Y%m%d%H%M.%S)" "$NK/cu/khong-phai-log.txt"
chay_don
kiem "D5 xóa bản cũ hơn 14 ngày, giữ bản 13 ngày, không xóa file không phải .log" '[ ! -e "$NK/cu/cu-15-ngay.log" ] && [ -e "$NK/cu/cu-13-ngay.log" ] && [ -e "$NK/cu/khong-phai-log.txt" ]'
rm -rf "$NK/cu"; mkdir -p "$GIA/noi-khac"; ln -s "$GIA/noi-khac" "$NK/cu"; echo c >"$NK/x.log"
chay_don
kiem "D6 cu/ là liên kết: không dời gì" '[ -f "$NK/x.log" ] && [ -z "$(ls -A "$GIA/noi-khac")" ]'

echo "== Công tắc khẩn cấp (tat.sh)"
TAG="$(basename "$GIA")"
cp "$THAT/tro-ly/scripts/tat.sh" "$GIA/tro-ly/scripts/tat.sh"
# Mẫu tìm claude được đổi thành chuỗi riêng của lần thử này: tuyệt đối không khớp tiến trình thật.
sed -i '' -e "s|^SOCK_DIR=.*|SOCK_DIR=\"$SOCKG\"|" -e "s|^MAU_LE_TAN=.*|MAU_LE_TAN='lt-gia-$TAG'|" \
  -e "s|^MAU_RIENG=.*|MAU_RIENG='rg-gia-$TAG'|" "$GIA/tro-ly/scripts/tat.sh"
grep -q "MAU_LE_TAN='lt-gia-$TAG'" "$GIA/tro-ly/scripts/tat.sh" && grep -q "MAU_RIENG='rg-gia-$TAG'" "$GIA/tro-ly/scripts/tat.sh" \
  && grep -q "SOCK_DIR=\"$SOCKG\"" "$GIA/tro-ly/scripts/tat.sh" || { echo "không sửa được tat.sh giả, dừng để an toàn"; exit 1; }
cat >"$GIA/bin/launchctl" <<'EOF2'
#!/bin/bash
echo "$*" >>"$HOME/launchctl.log"
[ "$1" = print ] && { [ -f "$HOME/van-nap" ] && exit 0; exit 113; }
exit 0
EOF2
chmod 700 "$GIA/bin/launchctl"
chay_tat() { env -i HOME="$GIA" PATH="$GIA/bin:/usr/bin:/bin:/usr/sbin:/sbin" LANG=en_US.UTF-8 /bin/bash "$GIA/tro-ly/scripts/tat.sh" "$@"; }
gia_tien_trinh() { /bin/sh -c 'sleep 1000; :' "$@" >/dev/null 2>&1 & echo $!; }
mo_gia() { # $1 = le-tan | rieng : một phiên tmux giả + tiến trình giả lạc ngoài tmux + poller giả
  "$TMUXB" -S "$SOCKG"/tro-ly-$1 kill-server 2>/dev/null
  local mau; [ "$1" = le-tan ] && mau="lt-gia-$TAG" || mau="rg-gia-$TAG"
  "$TMUXB" -S "$SOCKG/tro-ly-$1" -f /dev/null new-session -d -s "tro-ly-$1" "/bin/sh -c 'sleep 1000; :' $mau"
}
"$TMUXB" -S "$SOCKG/tro-ly-le-tan" kill-server 2>/dev/null; "$TMUXB" -S "$SOCKG/tro-ly-rieng" kill-server 2>/dev/null
mo_gia le-tan; mo_gia rieng
lac=$(gia_tien_trinh "lt-gia-$TAG")
pol=$(gia_tien_trinh --cwd "$GIA/.claude-le-tan/plugins/cache/claude-plugins-official/telegram/0.0.7")
polr=$(gia_tien_trinh --cwd "$GIA/.claude/plugins/cache/claude-plugins-official/telegram/0.0.7")
bt=$(gia_tien_trinh "$GIA/tro-ly/scripts/buu-ta.ts")
sleep 0.5
rm -f "$GIA/launchctl.log"
t0=$(/bin/date +%s)
ra=$(chay_tat 2>&1); ma=$?
dt=$(( $(/bin/date +%s) - t0 ))
sleep 0.3
kiem "K1 tat.sh: thoát 0, báo 'Đã tắt xong'" '[ "$ma" = 0 ] && printf "%s" "$ra" | grep -q "Đã tắt xong"'
kiem "K2 hai phiên tmux đã tắt" '! "$TMUXB" -S "$SOCKG/tro-ly-le-tan" has-session 2>/dev/null && ! "$TMUXB" -S "$SOCKG/tro-ly-rieng" has-session 2>/dev/null'
kiem "K3 tiến trình lạc ngoài tmux, hai poller, bưu tá đều đã tắt" '! kill -0 $lac 2>/dev/null && ! kill -0 $pol 2>/dev/null && ! kill -0 $polr 2>/dev/null && ! kill -0 $bt 2>/dev/null'
kiem "K4 xong trong 10 giây" '[ "$dt" -le 10 ]'
thu_tu=$(grep -E "^(disable|bootout)" "$GIA/launchctl.log" | sed -E "s|.*local\.tro-ly\.||" | uniq | tr '\n' ' ')
kiem "K5 gỡ tác vụ tự chạy (disable + bootout) theo thứ tự lễ tân, bưu tá, trợ lý riêng" '[ "$thu_tu" = "le-tan buu-ta rieng " ] && grep -q "^disable gui/$(id -u)/local.tro-ly.le-tan" "$GIA/launchctl.log" && grep -q "^bootout gui/$(id -u)/local.tro-ly.rieng" "$GIA/launchctl.log"'
kiem "K6 ghi giu.log" 'grep -q "le-tan tat=xong" "$NK/giu.log" && grep -q "rieng tat=xong" "$NK/giu.log"'

mo_gia le-tan; mo_gia rieng
chay_tat le-tan >/dev/null 2>&1; ma=$?
kiem "K7 tat.sh le-tan: chỉ tắt lễ tân, trợ lý riêng vẫn chạy" '[ "$ma" = 0 ] && ! "$TMUXB" -S "$SOCKG/tro-ly-le-tan" has-session 2>/dev/null && "$TMUXB" -S "$SOCKG/tro-ly-rieng" has-session 2>/dev/null'
"$TMUXB" -S "$SOCKG/tro-ly-rieng" kill-server 2>/dev/null

touch "$GIA/van-nap"
ra=$(chay_tat buu-ta 2>&1); ma=$?
kiem "K8 tác vụ tự chạy vẫn còn sau khi gỡ: thoát 1, CẢNH BÁO" '[ "$ma" = 1 ] && printf "%s" "$ra" | grep -q "CẢNH BÁO"'
rm -f "$GIA/van-nap"

mo_gia le-tan
rm -f "$GIA/.local/bin/tmux"
chay_tat le-tan >/dev/null 2>&1; ma=$?
sleep 0.3
kiem "K9 không có tmux: vẫn tìm và tắt tiến trình lễ tân theo dòng lệnh" '[ "$ma" = 0 ] && [ -z "$(pgrep -f -- "lt-gia-$TAG")" ]'
ln -s "$TMUXB" "$GIA/.local/bin/tmux"
"$TMUXB" -S "$SOCKG/tro-ly-le-tan" kill-server 2>/dev/null
kiem "K10 tham số lạ: từ chối" '! chay_tat "le-tan; x" >/dev/null 2>&1'

# Chạy từ BÊN TRONG trợ lý riêng: một tổ tiên khớp mẫu của trợ lý riêng.
chay_tat_trong() { /bin/sh -c 'env -i HOME="$1" PATH="$1/bin:/usr/bin:/bin:/usr/sbin:/sbin" LANG=en_US.UTF-8 /bin/bash "$1/tro-ly/scripts/tat.sh" $2 >/dev/null 2>&1; echo "$?" >"$1/ket-qua-trong"; :' "rg-gia-$TAG" "$GIA" "$1"; }
mo_gia le-tan; mo_gia rieng
bt=$(gia_tien_trinh "$GIA/tro-ly/scripts/buu-ta.ts")
: >"$GIA/bao-dong.txt"; : >"$NK/giu.log"
chay_tat_trong ""
sleep 0.3
kiem "K11 từ trong trợ lý riêng: tắt lễ tân, bưu tá, trợ lý riêng; lệnh không tự giết mình (thoát 0)" '[ "$(cat "$GIA/ket-qua-trong")" = 0 ] && ! "$TMUXB" -S "$SOCKG/tro-ly-le-tan" has-session 2>/dev/null && ! "$TMUXB" -S "$SOCKG/tro-ly-rieng" has-session 2>/dev/null && ! kill -0 $bt 2>/dev/null'
kiem "K12 nhắn Phúc 'tat-xong-het' qua bot riêng TRƯỚC khi tắt trợ lý riêng" 'grep -qx tat-xong-het "$GIA/bao-dong.txt" && [ "$(grep -n "nhan_phuc tat-xong-het" "$NK/giu.log" | cut -d: -f1)" -lt "$(grep -n "rieng tat=xong" "$NK/giu.log" | cut -d: -f1)" ]'
mo_gia le-tan; mo_gia rieng
touch "$GIA/van-nap"; : >"$GIA/bao-dong.txt"
chay_tat_trong ""
rm -f "$GIA/van-nap"
kiem "K13 từ trong trợ lý riêng mà còn sót: nhắn 'tat-canh-bao'" 'grep -qx tat-canh-bao "$GIA/bao-dong.txt"'
"$TMUXB" -S "$SOCKG/tro-ly-le-tan" kill-server 2>/dev/null
mo_gia rieng; : >"$GIA/bao-dong.txt"
chay_tat_trong rieng
kiem "K14 từ trong trợ lý riêng, chỉ tắt trợ lý riêng: nhắn 'tat-xong-rieng', rồi tắt" 'grep -qx tat-xong-rieng "$GIA/bao-dong.txt" && ! "$TMUXB" -S "$SOCKG/tro-ly-rieng" has-session 2>/dev/null'
mo_gia le-tan; : >"$GIA/bao-dong.txt"
chay_tat_trong le-tan
kiem "K15 từ trong trợ lý riêng, chỉ tắt lễ tân: không nhắn gì (trợ lý riêng tự trả lời được)" '[ ! -s "$GIA/bao-dong.txt" ] && ! "$TMUXB" -S "$SOCKG/tro-ly-le-tan" has-session 2>/dev/null'

echo
echo "Kết quả: $dat đạt, $truot trượt."
[ "$truot" = 0 ]

#!/bin/bash
# Kiểm tra hai file .env của bot mà KHÔNG in token (quy tắc 4.1, kiểm tra S1, S3).
# Chạy: ~/tro-ly/scripts/kiem-tra-env.sh   (thoát 0 nếu đạt hết)
set -uo pipefail
K="$HOME/.tro-ly-kenh"
dat=1

for b in telegram-rieng telegram-le-tan; do
  f="$K/$b/.env"
  if [ ! -f "$f" ] || [ -L "$f" ]; then echo "$b: chưa có .env (hoặc là symlink)"; dat=0; continue; fi
  quyen=$(stat -f '%Lp' "$f")
  so_dong_token=$(grep -c '^TELEGRAM_BOT_TOKEN=' "$f")
  so_dong=$(grep -c '' "$f")
  dung_dang=$(grep -cE '^TELEGRAM_BOT_TOKEN=[0-9]{6,12}:[A-Za-z0-9_-]{30,}$' "$f")
  echo "$b: quyền $quyen | dòng TELEGRAM_BOT_TOKEN=: $so_dong_token | tổng số dòng: $so_dong | đúng dạng token: $dung_dang"
  if [ "$quyen" != "600" ] || [ "$so_dong_token" != "1" ] || [ "$dung_dang" != "1" ]; then dat=0; else so_hop_le=$(( ${so_hop_le:-0} + 1 )); fi
done

# S3: hai bot phải khác token. So bằng mã băm, không in mã băm hay giá trị.
if [ "${so_hop_le:-0}" = 2 ]; then
  h1=$(grep '^TELEGRAM_BOT_TOKEN=' "$K/telegram-rieng/.env" | shasum -a 256)
  h2=$(grep '^TELEGRAM_BOT_TOKEN=' "$K/telegram-le-tan/.env" | shasum -a 256)
  if [ "$h1" = "$h2" ]; then echo "S3: KHÔNG ĐẠT, hai bot đang dùng chung một token"; dat=0; else echo "S3: hai token khác nhau"; fi
else
  echo "S3: chưa so được (cần cả hai token đúng dạng)"
fi

# Biến môi trường TELEGRAM_BOT_TOKEN sẽ thắng .env: không được đặt.
if [ -n "${TELEGRAM_BOT_TOKEN+x}" ]; then echo "CẢNH BÁO: shell đang có biến TELEGRAM_BOT_TOKEN"; dat=0; fi

# S6: thư mục mặc định không được có token.
if [ -e "$HOME/.claude/channels/telegram/.env" ]; then echo "S6: KHÔNG ĐẠT, ~/.claude/channels/telegram/.env tồn tại"; dat=0; else echo "S6: thư mục mặc định không có .env"; fi

[ "$dat" = 1 ] && echo "=> ĐẠT" || echo "=> CHƯA ĐẠT"
[ "$dat" = 1 ]

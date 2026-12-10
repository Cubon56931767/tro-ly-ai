#!/bin/bash
# Xoay vòng nhật ký (giai đoạn 5). launchd chạy mỗi ngày lúc 4 giờ 30 sáng.
#   nhat-ky/<tên>.log  ->  nhat-ky/cu/<tên>-<ngày>.log   (quyền 600)
#   Xóa bản cũ trong nhat-ky/cu/ không được ghi thêm trong hơn 14 ngày.
# Các chương trình ghi nhật ký đều mở file, ghi một dòng rồi đóng, nên đổi tên lúc chúng đang chạy vẫn an toàn:
# dòng sau sẽ tạo file mới (quyền 600).
set -uo pipefail
umask 077
. "$HOME/tro-ly/scripts/chung.sh"

CU="$NHAT_KY/cu"
[ -d "$NHAT_KY" ] && [ ! -L "$NHAT_KY" ] || exit 1
mkdir -p -m 700 "$CU"
[ -d "$CU" ] && [ ! -L "$CU" ] || { ghi_giu "don-nhat-ky loi=cu_khong_phai_thu_muc"; exit 1; }

ngay=$(date +%Y-%m-%d)
xoay=0
for f in "$NHAT_KY"/*.log; do
  [ -f "$f" ] && [ ! -L "$f" ] && [ -s "$f" ] || continue
  dich="$CU/$(basename "$f" .log)-$ngay.log"
  [ -e "$dich" ] && continue # hôm nay đã xoay rồi
  mv "$f" "$dich" && chmod 600 "$dich" && xoay=$((xoay + 1))
done
xoa=$(find "$CU" -maxdepth 1 -type f -name '*.log' -mtime +14 -print -delete 2>/dev/null | wc -l | tr -d ' ')
ghi_giu "don-nhat-ky xoay=$xoay xoa=$xoa"

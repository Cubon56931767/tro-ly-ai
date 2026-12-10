#!/bin/bash
# Mục 8.1 của kế hoạch: kiểm tra tĩnh S1 đến S12 (S11 iMessage: kiểm phần đã có, đủ ở giai đoạn 6).
# Chạy lại được bất cứ lúc nào, nhất là sau mỗi lần nâng cấp Claude Code hay plugin Telegram (rủi ro 9.6).
# Dùng: ~/tro-ly/scripts/kiem-tra-tinh.sh        thoát 0 nếu đạt hết, 1 nếu có mục không đạt
#
# Không bao giờ in token, ID Telegram, số điện thoại hay nội dung tin nhắn. Chỉ in quyền, số đếm, tên file, giá trị
# trong một tập cố định, và dòng của script hay file cấu hình (S9, S11, S12; không quét danh bạ, hồ sơ, hộp thư).
# Token chỉ đi qua ống dẫn (để băm, hay làm mẫu tìm cho grep -F), không ra màn hình, không ghi ra đĩa.
# Không dùng set -x (S12).
# Không đụng phiên đang chạy: chỉ đọc file, đọc danh sách tiến trình, và chạy `claude doctor` (không có
# TELEGRAM_STATE_DIR, nên plugin Telegram, nếu được nạp, chỉ thấy thư mục mặc định không có token và thoát).
# Đổi ~/.claude-le-tan/settings.json có chủ ý thì chép lại vào ~/tro-ly/cau-hinh/claude-le-tan-settings.json và commit.
set -uo pipefail
umask 077

TL="$HOME/tro-ly"
K="$HOME/.tro-ly-kenh"
LT="$HOME/.claude-le-tan"
TOI="$(id -un)"
BUN=("$HOME/.bun/bin/bun" --config=/dev/null --no-env-file)
PHIEN_BAN=$(tr -d '[:space:]' <"$TL/scripts/phien-ban-claude" 2>/dev/null || true)
CLAUDE_BIN="$HOME/.local/share/claude-da-kiem/$PHIEN_BAN"
MAU_KE_HOACH='[0-9]{8,10}:[A-Za-z0-9_-]{30,}' # đúng mẫu của kế hoạch (S2)
# Mã băm sha256 của các token GIẢ đã biết, có trong bản cũ của file phép thử (111111111:A..., 123456789:A..., 222222222:B...).
TOKEN_GIA_DA_BIET="259062f8b966d070f1bd78e342e8d21ca8789671295bb7471f536e771a032967
2f235a8a415a17ff917601193470247955f117d44d3cb9a006dafd22518d9399
1c5b7747e1b07892fc6cd195f797e93d95f7eefad6004fb4a4168c353d859069"
SACH=(HOME="$HOME" USER="$TOI" LOGNAME="$TOI" SHELL=/bin/zsh
  PATH="$HOME/.local/bin:$HOME/.bun/bin:/usr/bin:/bin:/usr/sbin:/sbin"
  TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)" LANG=en_US.UTF-8 TERM=dumb DISABLE_AUTOUPDATER=1)
# Chỉ quét những file này khi tìm chữ trong cấu hình (không quét danh bạ, hồ sơ, chia-se, trạng thái, hộp thư).
QUET_CAU_HINH=("$TL/scripts" "$TL/launchd" "$TL/le-tan/.claude" "$TL/rieng/.claude" "$TL/le-tan/CLAUDE.md" "$TL/rieng/CLAUDE.md"
  "$LT/settings.json" "$HOME/.claude/settings.json")
for f in "$HOME/Library/LaunchAgents"/local.tro-ly.*.plist; do [ -e "$f" ] && QUET_CAU_HINH+=("$f"); done

SO_TRUOT=0
dat() { printf '  ĐẠT        %s\n' "$*"; }
truot() { printf '  KHÔNG ĐẠT  %s\n' "$*"; SO_TRUOT=$((SO_TRUOT + 1)); }
ghi() { printf '             %s\n' "$*"; }
muc() { printf '\n%s\n' "$*"; }
thut() { sed 's/^/             /'; }
bo_chu_thich() { grep -vE '^[^:]+:[0-9]+:[[:space:]]*(#|//)'; } # bỏ dòng chú thích trong kết quả grep -n

# Hai token thật, mỗi dòng một token, chỉ để đưa vào ống dẫn. Không bao giờ echo kết quả hàm này.
tokens() {
  sed -n 's/^TELEGRAM_BOT_TOKEN=//p' "$K/telegram-rieng/.env" "$K/telegram-le-tan/.env" 2>/dev/null |
    sed 's/[[:space:]]*$//' | grep -E '^[0-9]{6,12}:[A-Za-z0-9_-]{30,}$'
}

# Đọc access.json, chỉ in dạng (không in ID): dmPolicy (chỉ in nếu thuộc tập cố định, không thì "khac"),
# số ID, ID có đúng dạng chuỗi số không, số nhóm, số chờ ghép.
dang_truy_cap() {
  F="$1" "${BUN[@]}" -e '
    const fs = require("fs");
    const a = JSON.parse(fs.readFileSync(process.env.F, "utf8"));
    const dem = (x) => (x && typeof x === "object" ? Object.keys(x).length : -1);
    const af = Array.isArray(a.allowFrom) ? a.allowFrom : null;
    console.log([
      "dmPolicy=" + (["allowlist", "pairing", "disabled"].includes(a.dmPolicy) ? a.dmPolicy : "khac"),
      "allowFrom=" + (af ? af.length : -1),
      "id_dung_dang=" + (af && af.every((x) => typeof x === "string" && /^\d{1,20}$/.test(x)) ? 1 : 0),
      "groups=" + dem(a.groups),
      "pending=" + dem(a.pending),
    ].join(" "));
  ' 2>/dev/null || echo "loi_doc"
}

# Tiến trình claude của một phiên: tên file chạy là claude (hay số bản), và cha là máy chủ tmux của ĐÚNG phiên đó
# (máy chủ tmux có cùng dòng lệnh vì nó mở claude; lần chạy thử thu-le-tan.ts cũng có dòng lệnh giống lễ tân).
# pgrep -a: tính cả tổ tiên của chính lệnh này (khi chạy từ bên trong trợ lý riêng).
chon_pid() { # $1 mẫu dòng lệnh, $2 tên socket tmux của phiên
  local p c exe cha
  for p in $(pgrep -a -f -- "$1"); do
    c=$(ps -o command= -p "$p" 2>/dev/null) || continue
    exe=${c%% *}
    case "${exe##*/}" in claude | [0-9]*.[0-9]*.[0-9]*) ;; *) continue ;; esac
    cha=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')
    case "$(ps -o command= -p "$cha" 2>/dev/null)" in
      *"/tmux -S /private/tmp/tmux-$(id -u)/$2 "*) echo "$p"; return ;;
    esac
  done
}
pid_le_tan=$(chon_pid '--permission-mode dontAsk .*--tools Read,Write,WebSearch' tro-ly-le-tan)
pid_rieng=$(chon_pid '/(claude|[0-9]+\.[0-9]+\.[0-9]+) --channels plugin:telegram@claude-plugins-official$' tro-ly-rieng)
MAU_HE_THONG='claude-da-kiem|tro-ly/scripts/|telegram/[0-9.]+|server\.ts|/tmux -S /private/tmp/tmux-'

echo "Kiểm tra tĩnh (mục 8.1), $(date '+%d/%m/%Y %H:%M'), Claude Code đã kiểm: ${PHIEN_BAN:-?}"

# ---------------------------------------------------------------------------------------------------
muc "S1. Quyền file"
kiem_quyen() { # $1 đường dẫn, $2 quyền mong đợi, $3 d (thư mục) hay f (file)
  local p="$1" q
  if [ -L "$p" ]; then truot "$p là liên kết (symlink)"; return; fi
  if { [ "$3" = d ] && [ ! -d "$p" ]; } || { [ "$3" = f ] && [ ! -f "$p" ]; }; then truot "$p không có"; return; fi
  q=$(stat -f '%Lp %Su' "$p")
  if [ "$q" = "$2 $TOI" ]; then dat "$p: $2"; else truot "$p: $q (phải $2, thuộc $TOI)"; fi
}
for d in "$K" "$K/telegram-rieng" "$K/telegram-le-tan" "$K/imessage-le-tan" "$TL" "$TL/nhat-ky" "$LT"; do
  kiem_quyen "$d" 700 d
done
for f in "$K/telegram-rieng/.env" "$K/telegram-le-tan/.env" \
  "$K/telegram-rieng/access.json" "$K/telegram-le-tan/access.json" "$K/imessage-le-tan/access.json" \
  "$LT/settings.json"; do
  kiem_quyen "$f" 600 f
done
# Nhật ký (giai đoạn 5, mục 5): mọi file 600, mọi thư mục con 700, không có liên kết.
sai=$(find "$TL/nhat-ky" \( -type f ! -perm 600 \) -o \( -type d ! -perm 700 \) -o -type l 2>/dev/null)
if [ -z "$sai" ]; then dat "nhat-ky: mọi file 600, mọi thư mục 700, không có liên kết"; else
  truot "trong nhat-ky có mục sai quyền hay là liên kết:"
  printf '%s\n' "$sai" | while IFS= read -r x; do stat -f '%Lp %N' "$x"; done | thut
fi
for d in "$K"/*/approved; do
  [ -d "$d" ] && ghi "(ghi chú) $d là $(stat -f %Lp "$d"), plugin tự tạo, nằm trong thư mục 700 nên người khác không vào được"
done

# ---------------------------------------------------------------------------------------------------
muc "S2. Token không rò"
so_token=$(tokens | grep -c '')
if [ "$so_token" = 2 ]; then dat "đọc được 2 token để so (không in ra)"; else truot "chỉ đọc được $so_token token để so (phải 2), các phép so dưới đây không đủ tin"; fi

ds=$(grep -rIlE "$MAU_KE_HOACH" "$TL" --exclude-dir=.git 2>/dev/null)
if [ -z "$ds" ]; then dat "không có chuỗi dạng token (mẫu của kế hoạch) trong ~/tro-ly, kể cả nhật ký"; else
  truot "có chuỗi dạng token trong:"; printf '%s\n' "$ds" | thut
fi

if git -C "$TL" rev-parse --git-dir >/dev/null 2>&1; then
  # Dấu hiệu "git lỗi" ngẫu nhiên mỗi lần chạy, để không bao giờ trùng chữ có sẵn trong một file đã commit.
  DAU_LOI="LOI_GIT_$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"
  # Mọi đối tượng git (mọi commit, kể cả tin commit, stash, đối tượng không còn trỏ tới), đã giải nén.
  doi_tuong_git() { git -C "$TL" cat-file --batch-all-objects --batch 2>/dev/null || echo "$DAU_LOI"; }
  # Đúng token thật. git lỗi thì dòng dấu hiệu cũng bị đếm.
  n=$(doi_tuong_git | LC_ALL=C grep -acF -f <(tokens; echo "$DAU_LOI"))
  if [ "$n" = 0 ]; then dat "mọi đối tượng git không chứa token thật"; else truot "đối tượng git chứa token thật, hoặc không đọc được git ($n dòng)"; fi
  # Mẫu của kế hoạch trong mọi đối tượng git: chỉ được là token giả đã biết (so bằng mã băm, không in giá trị).
  la=0 gia=0
  while IFS= read -r s; do
    [ -z "$s" ] && continue
    if [ "$s" = "$DAU_LOI" ]; then la=$((la + 1)); continue; fi
    h=$(printf '%s' "$s" | shasum -a 256 | cut -c1-64)
    if printf '%s\n' "$TOKEN_GIA_DA_BIET" | grep -qx "$h"; then gia=$((gia + 1)); else la=$((la + 1)); fi
  done < <(doi_tuong_git | LC_ALL=C grep -aoE "$MAU_KE_HOACH|$DAU_LOI" | sort -u)
  if [ "$la" = 0 ]; then dat "lịch sử git chỉ có token giả đã biết ($gia chuỗi, trong bản cũ của file phép thử)"; else
    truot "lịch sử git có $la chuỗi dạng token không phải token giả đã biết (hoặc git lỗi)"; fi
else
  truot "không đọc được kho git ~/tro-ly"
fi

ds=$(grep -rIlF -f <(tokens) "$TL" --exclude-dir=.git 2>/dev/null)
if [ -z "$ds" ]; then dat "~/tro-ly (gồm nhật ký, hộp thư) không chứa token thật"; else truot "token thật nằm trong:"; printf '%s\n' "$ds" | thut; fi
tim_that() { # $1 tên chỗ, còn lại: đường dẫn (bỏ qua cái không có). Chỉ in số file.
  local ten="$1" n x co=()
  shift
  for x in "$@"; do [ -e "$x" ] && co+=("$x"); done
  [ ${#co[@]} -eq 0 ] && { ghi "(không có $ten để tìm)"; return; }
  n=$(grep -rIlF -f <(tokens) "${co[@]}" 2>/dev/null | grep -c '')
  if [ "$n" = 0 ]; then dat "$ten không chứa token thật"; else truot "$ten: $n file chứa token thật (không in tên; xem bằng tay, cẩn thận)"; fi
}
tim_that "cấu hình và bản ghi phiên của Claude Code (~/.claude, ~/.claude.json)" "$HOME/.claude" "$HOME/.claude.json"
tim_that "cấu hình và bản ghi phiên của lễ tân (~/.claude-le-tan)" "$LT"
tim_that "lịch sử lệnh của shell" "$HOME/.zsh_history" "$HOME/.bash_history" "$HOME/.zsh_sessions"
tim_that "file tạm của Claude Code (/private/tmp/claude-$(id -u))" "/private/tmp/claude-$(id -u)"
ghi "(không tìm trong ~/Library/Application Support/Claude: quá lớn; token chưa bao giờ được dán vào app)"

# Token chỉ được nằm trong .env, không trong biến môi trường của bất kỳ tiến trình nào của hệ thống này.
# ps -E chỉ xem được biến của tiến trình không phải của Apple (claude, bun, tmux); /bin/bash thì không xem được,
# nên kiểm thêm biến mà launchd đặt cho các tác vụ (plist).
co_bien=0 da_xem=0 khong_xem=0
for p in $(pgrep -a -f -- "$MAU_HE_THONG"); do
  r=$(ps -wwE -o command= -p "$p" 2>/dev/null) || continue
  case "$r" in *" HOME="*) da_xem=$((da_xem + 1)) ;; *) khong_xem=$((khong_xem + 1)); continue ;; esac
  [ "$(printf '%s' "$r" | grep -c 'TELEGRAM_BOT_TOKEN=')" != 0 ] && co_bien=$((co_bien + 1))
done
[ -n "$(launchctl getenv TELEGRAM_BOT_TOKEN 2>/dev/null)" ] && co_bien=$((co_bien + 1))
n=$(grep -l 'TELEGRAM_BOT_TOKEN' "$TL"/launchd/*.plist "$HOME/Library/LaunchAgents"/local.tro-ly.*.plist 2>/dev/null | grep -c '')
co_bien=$((co_bien + n))
if [ "$co_bien" = 0 ]; then
  dat "không tiến trình nào ($da_xem xem được biến), không launchd, không tác vụ nào đặt biến TELEGRAM_BOT_TOKEN"
  [ "$khong_xem" != 0 ] && ghi "($khong_xem tiến trình của Apple như /bin/bash không xem được biến; chúng do launchd chạy với đúng HOME, PATH, LANG)"
else truot "$co_bien chỗ có biến TELEGRAM_BOT_TOKEN (biến thắng .env)"; fi

# ---------------------------------------------------------------------------------------------------
muc "S3. Hai bot khác nhau (và .env đúng dạng)"
"$TL/scripts/kiem-tra-env.sh" 2>&1 | thut
if [ "${PIPESTATUS[0]}" = 0 ]; then dat "kiem-tra-env.sh: quyền 600, mỗi file đúng một dòng token đúng dạng, hai token khác nhau (so bằng mã băm)"; else truot "kiem-tra-env.sh không đạt (xem trên)"; fi

# ---------------------------------------------------------------------------------------------------
muc "S4. Bot riêng chỉ có Phúc"
d=$(dang_truy_cap "$K/telegram-rieng/access.json")
ghi "$d"
case "$d" in
  "dmPolicy=allowlist allowFrom=1 id_dung_dang=1 groups=0 pending=0") dat "allowlist, đúng 1 ID, không nhóm, không ai chờ ghép" ;;
  *) truot "telegram-rieng/access.json phải là: dmPolicy=allowlist allowFrom=1 id_dung_dang=1 groups=0 pending=0" ;;
esac

# ---------------------------------------------------------------------------------------------------
muc "S5. Bot lễ tân đóng mặc định"
d=$(dang_truy_cap "$K/telegram-le-tan/access.json")
ghi "$d"
case "$d" in
  "dmPolicy=allowlist allowFrom="*" id_dung_dang=1 groups=0 pending=0") dat "allowlist, không nhóm, không ai chờ ghép (số người được nhắn ghi ở trên)" ;;
  *) truot "telegram-le-tan/access.json phải có dmPolicy=allowlist, groups=0, pending=0, ID đúng dạng" ;;
esac

# ---------------------------------------------------------------------------------------------------
muc "S6. Thư mục mặc định không có token"
for f in "$HOME/.claude/channels/telegram/.env" "$LT/channels/telegram/.env"; do
  if [ -e "$f" ] || [ -L "$f" ]; then truot "$f tồn tại"; else dat "$f không có"; fi
done

# ---------------------------------------------------------------------------------------------------
muc "S7. Cấu hình hợp lệ"
loi_json=$( { find "$TL" -name '*.json' -not -path "$TL/.git/*" -not -path "$TL/hop-thu/*" -type f -print0
  printf '%s\0' "$LT/settings.json" "$HOME/.claude/settings.json" "$K"/*/access.json; } |
  "${BUN[@]}" -e '
    const fs = require("fs");
    const ds = (await Bun.stdin.text()).split("\0").filter(Boolean);
    let hong = [];
    for (const f of ds) { try { JSON.parse(fs.readFileSync(f, "utf8")); } catch { hong.push(f); } }
    console.log(ds.length + " file; hỏng: " + (hong.length ? hong.join(", ") : "không"));
  ' 2>&1)
case "$loi_json" in *"hỏng: không") dat "JSON: $loi_json" ;; *) truot "JSON: $loi_json" ;; esac
# claude doctor báo luật bị bỏ qua ở hai mục: "Invalid settings" (luật sai cú pháp, giá trị sai) và
# "Permission rules that may not work as written" (luật không khớp công cụ nào, gõ sai tên...).
bac_si() { # $1 tên, $2 thư mục chạy, còn lại: biến môi trường thêm
  local ten="$1" cwd="$2" ra
  shift 2
  ra=$(cd "$cwd" && timeout 120 /usr/bin/env -i "${SACH[@]}" "$@" "$CLAUDE_BIN" doctor </dev/null 2>&1 |
    LC_ALL=C sed 's/\x1b\[[0-9;?]*[a-zA-Z]//g')
  if printf '%s\n' "$ra" | grep -qE 'Invalid settings|Permission rules that may not work as written'; then
    truot "claude doctor ($ten) báo luật hay khóa bị bỏ qua:"
    printf '%s\n' "$ra" | sed -nE '/Invalid settings|Permission rules that may not work as written/,/^[A-Z][a-z]* [A-Za-z]*$/p' | head -n 30 | thut
  elif printf '%s\n' "$ra" | grep -q 'Claude Code doctor'; then
    dat "claude doctor ($ten): không có luật hay khóa nào bị bỏ qua"
    printf '%s\n' "$ra" | grep -E '[0-9]+ warnings? found|^- ' | grep -vE 'api\.anthropic|platform\.claude|ANTHROPIC_BASE_URL' | head -n 5 | thut
  else
    truot "claude doctor ($ten) không chạy được"
  fi
}
bac_si "lễ tân" "$TL/le-tan" CLAUDE_CONFIG_DIR="$LT"
bac_si "trợ lý riêng" "$TL/rieng"

# Cấu hình không lệch khỏi bản đã duyệt: luật của lễ tân và trợ lý riêng (Phụ lục A, D, E, F và các chỗ làm khác
# kế hoạch đã ghi trong TIEN-DO.md) phải giống bản đã commit; cấu hình user của lễ tân phải giống bản đối chiếu.
for f in le-tan/.claude/settings.json rieng/.claude/settings.json le-tan/CLAUDE.md rieng/CLAUDE.md cau-hinh/claude-le-tan-settings.json; do
  if ! git -C "$TL" ls-files --error-unmatch "$f" >/dev/null 2>&1; then truot "$f không nằm trong git"
  elif ! git -C "$TL" diff --quiet HEAD -- "$f" 2>/dev/null; then truot "$f khác bản đã commit (có sửa chưa duyệt?)"
  else dat "$f giống bản đã commit"; fi
done
# So thẳng với bản đối chiếu ĐÃ COMMIT (không phải bản trên đĩa, vì bản đó cũng có thể bị chép đè).
if git -C "$TL" show HEAD:cau-hinh/claude-le-tan-settings.json 2>/dev/null | cmp -s - "$LT/settings.json"; then
  dat "~/.claude-le-tan/settings.json giống bản đối chiếu đã commit (cau-hinh/)"
else truot "~/.claude-le-tan/settings.json khác bản đối chiếu đã commit cau-hinh/claude-le-tan-settings.json"; fi

# ---------------------------------------------------------------------------------------------------
muc "S8. Lễ tân bị cách ly"
if [ -n "$pid_le_tan" ]; then
  con=$(for c in $(pgrep -P "$pid_le_tan"); do ps -o command= -p "$c"; done)
  ghi "tiến trình con của phiên lễ tân đang chạy:"
  printf '%s\n' "$con" | cut -c1-120 | thut
  la=$(printf '%s\n' "$con" | grep -v '^$' | grep -cvE "^bun run --cwd $HOME/\.claude-le-tan/plugins/cache/claude-plugins-official/(telegram|imessage)/")
  if [ "$la" = 0 ]; then dat "phiên lễ tân chỉ chạy máy chủ MCP của plugin telegram (hay imessage)"; else truot "phiên lễ tân có $la tiến trình con lạ"; fi
  # Biến môi trường của phiên đang chạy (chỉ đếm, không in).
  r=$(ps -wwE -o command= -p "$pid_le_tan" 2>/dev/null)
  thieu=""
  for b in " ENABLE_CLAUDEAI_MCP_SERVERS=false" " CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS=1" " CLAUDE_CONFIG_DIR=$LT" " DISABLE_AUTOUPDATER=1"; do
    case "$r" in *"$b"*) ;; *) thieu="$thieu${b# }," ;; esac
  done
  if [ -z "$thieu" ]; then dat "phiên lễ tân chạy với ENABLE_CLAUDEAI_MCP_SERVERS=false, không ảnh chụp git, cấu hình riêng, không tự cập nhật"; else
    truot "phiên lễ tân thiếu biến: ${thieu%,}"; fi
  # Máy chủ MCP thật sự chạy trong phiên (kể cả loại chạy ngay trong tiến trình, như mod dựng sẵn): mỗi máy chủ có
  # một thư mục nhật ký mcp-logs-<tên>. Thư mục nào có file mới hơn lúc phiên bắt đầu thì máy chủ đó đang chạy.
  # (mcp-logs-thu là kênh giả của thu-le-tan.ts, không thuộc phiên thật.)
  NK_MCP="$HOME/Library/Caches/claude-cli-nodejs/$(printf '%s' "$TL/le-tan" | tr '/' '-')"
  bd=$(date -j -f '%a %b %e %T %Y' "$(ps -o lstart= -p "$pid_le_tan" | sed 's/^ *//')" '+%Y-%m-%d %H:%M:%S' 2>/dev/null)
  if [ -n "$bd" ] && [ -d "$NK_MCP" ]; then
    ds_mcp=""
    for x in "$NK_MCP"/mcp-logs-*; do
      [ -d "$x" ] || continue
      [ -n "$(find "$x" -type f -newermt "$bd" 2>/dev/null | head -1)" ] && ds_mcp="$ds_mcp ${x##*/mcp-logs-}"
    done
    la_mcp=$(printf '%s\n' $ds_mcp | grep -vxE 'plugin-telegram-telegram|plugin-imessage-imessage|thu' | grep -v '^$' | tr '\n' ' ')
    if [ -z "$la_mcp" ] && [ -n "$ds_mcp" ]; then dat "máy chủ MCP đang chạy trong phiên lễ tân (theo nhật ký):$ds_mcp"
    elif [ -z "$ds_mcp" ]; then ghi "(không có nhật ký MCP mới hơn lúc phiên bắt đầu để đối chiếu)"
    else truot "phiên lễ tân có máy chủ MCP ngoài plugin kênh: $la_mcp"; fi
  else
    ghi "(không đọc được lúc phiên bắt đầu hay thư mục nhật ký MCP để đối chiếu)"
  fi
else
  truot "không thấy phiên lễ tân đang chạy để kiểm"
fi
d=$(F="$LT/settings.json" G="$TL/le-tan/.claude/settings.json" C="$LT/.claude.json" "${BUN[@]}" -e '
  const fs = require("fs");
  const doc = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
  const u = doc(process.env.F) ?? {}, p = doc(process.env.G) ?? {}, c = doc(process.env.C) ?? {};
  // Plugin bật: gộp cấp user và cấp dự án (cấp dự án đè cấp user).
  const gop = { ...(u.enabledPlugins ?? {}), ...(p.enabledPlugins ?? {}) };
  const bat = Object.entries(gop).filter(([, v]) => v).map(([k]) => k).sort();
  const deny = [...(u.permissions?.deny ?? []), ...(p.permissions?.deny ?? [])];
  const mcpUser = Object.keys(c.mcpServers ?? {}).length;
  const mcpDuAn = Object.values(c.projects ?? {}).reduce((n, x) => n + Object.keys(x?.mcpServers ?? {}).length, 0);
  const hookDu = ["mcp__plugin_telegram_telegram__.*", "mcp__plugin_imessage_imessage__.*"].every((m) =>
    (u.hooks?.PreToolUse ?? []).some((x) => x.matcher === m && (x.hooks ?? []).some((h) => h.onFailure === "block" && (h.args ?? []).at(-1) === process.env.HOME + "/tro-ly/scripts/chan-gui-file.ts")));
  console.log([
    "plugin_bat=" + (bat.join(",") || "khong"),
    "tat_ket_noi_claude_ai=" + (u.disableClaudeAiConnectors === true ? 1 : 0),
    "khong_dong_bo_claude_ai=" + (u.syncClaudeAiPlugins === false && u.syncClaudeAiSkills === false ? 1 : 0),
    "khong_git_bo_nho=" + (u.includeGitInstructions === false && u.autoMemoryEnabled === false ? 1 : 0),
    "tu_choi_phien_khac=" + (u.crossSessionInbound === "refuse" && p.crossSessionInbound === "refuse" ? 1 : 0),
    "hook_chan_gui=" + (hookDu ? 1 : 0),
    "cam_computer_use=" + (deny.includes("mcp__computer-use__*") ? 1 : 0),
    "mcp_user=" + mcpUser, "mcp_du_an=" + mcpDuAn,
    "mcp_trong_settings=" + (u.mcpServers || p.mcpServers ? 1 : 0),
    "bat_moi_mcp_du_an=" + (p.enableAllProjectMcpServers === true || u.enableAllProjectMcpServers === true ? 1 : 0),
  ].join(" "));
' 2>&1)
ghi "$d"
case "$d" in
  "plugin_bat=telegram@claude-plugins-official tat_ket_noi_claude_ai=1 khong_dong_bo_claude_ai=1 khong_git_bo_nho=1 tu_choi_phien_khac=1 hook_chan_gui=1 cam_computer_use=1 mcp_user=0 mcp_du_an=0 mcp_trong_settings=0 bat_moi_mcp_du_an=0" | \
    "plugin_bat=imessage@claude-plugins-official,telegram@claude-plugins-official tat_ket_noi_claude_ai=1 khong_dong_bo_claude_ai=1 khong_git_bo_nho=1 tu_choi_phien_khac=1 hook_chan_gui=1 cam_computer_use=1 mcp_user=0 mcp_du_an=0 mcp_trong_settings=0 bat_moi_mcp_du_an=0")
    dat "cấu hình lễ tân: chỉ plugin kênh, tắt kết nối và đồng bộ claude.ai, hook chặn gửi nhầm có mặt, cấm computer-use, không máy chủ MCP nào khác" ;;
  *) truot "cấu hình lễ tân có chỗ không đúng (xem dòng trên)" ;;
esac
for f in "$TL/.mcp.json" "$TL/le-tan/.mcp.json"; do
  if [ -e "$f" ]; then truot "$f tồn tại (máy chủ MCP cấp dự án)"; else dat "$f không có"; fi
done

# ---------------------------------------------------------------------------------------------------
muc "S9. Chế độ đúng"
if [ -n "$pid_le_tan" ]; then
  c=$(ps -wwo command= -p "$pid_le_tan")
  case "$c" in
    *dangerously*) truot "phiên lễ tân có tham số dangerously" ;;
    *"--permission-mode dontAsk "*'"denyInsteadOfPrompting":true'*) dat "phiên lễ tân chạy dontAsk, mọi lời xin phép thành từ chối" ;;
    *) truot "phiên lễ tân không chạy đúng dontAsk + denyInsteadOfPrompting" ;;
  esac
  case "$c" in "$HOME/.local/share/claude-da-kiem/$PHIEN_BAN "*) dat "phiên lễ tân chạy bản đã kiểm $PHIEN_BAN" ;; *) truot "phiên lễ tân không chạy bản đã kiểm" ;; esac
fi
if [ -n "$pid_rieng" ]; then
  c=$(ps -wwo command= -p "$pid_rieng")
  case "$c" in *"--permission-mode"* | *dangerously*) truot "trợ lý riêng chạy với chế độ quyền đặt bằng tham số" ;; *) dat "trợ lý riêng không đặt chế độ bằng tham số (theo settings: default)" ;; esac
  case "$c" in "$HOME/.local/share/claude-da-kiem/$PHIEN_BAN "*) dat "trợ lý riêng chạy bản đã kiểm $PHIEN_BAN" ;; *) truot "trợ lý riêng không chạy bản đã kiểm" ;; esac
else
  truot "không thấy phiên trợ lý riêng đang chạy để kiểm"
fi
# Chữ "BypassPermissions" (chữ B hoa) trong khóa disableBypassPermissionsMode không khớp mẫu (phân biệt hoa thường).
cam=$(grep -rnE --exclude='*kiem-tra-tinh.sh' -e 'dangerously|bypassPermissions|--permission-mode[ =]+(auto|acceptEdits)|"defaultMode" *: *"(auto|acceptEdits)"' \
  "${QUET_CAU_HINH[@]}" 2>/dev/null)
if [ -z "$cam" ]; then dat "không script hay cấu hình nào dùng bypassPermissions, auto, acceptEdits hay tham số dangerously"; else
  truot "có chỗ nhắc tới chế độ bị cấm:"; printf '%s\n' "$cam" | cut -c1-160 | thut
fi
d=$(F="$LT/settings.json" G="$TL/rieng/.claude/settings.json" H="$TL/le-tan/.claude/settings.json" U="$HOME/.claude/settings.json" "${BUN[@]}" -e '
  const fs = require("fs");
  const doc = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
  const u = doc(process.env.F), r = doc(process.env.G), l = doc(process.env.H), g = doc(process.env.U);
  const khoa = (x) => (x.permissions?.disableAutoMode === "disable" && x.permissions?.disableBypassPermissionsMode === "disable" ? 1 : 0);
  console.log([
    "le_tan_khoa_che_do=" + khoa(u), "le_tan_tu_choi_thay_hoi=" + (u.permissions?.denyInsteadOfPrompting === true ? 1 : 0),
    "le_tan_du_an_defaultMode=" + (["dontAsk", "default"].includes(l.permissions?.defaultMode) ? l.permissions.defaultMode : "khac"),
    "rieng_khoa_che_do=" + khoa(r), "rieng_defaultMode=" + (["default", "dontAsk"].includes(r.permissions?.defaultMode) ? r.permissions.defaultMode : "khac"),
    "rieng_hook_danh_gia=" + ((r.hooks?.PermissionRequest ?? []).some((x) => (x.hooks ?? []).some((h) => (h.args ?? []).at(-1) === process.env.HOME + "/tro-ly/scripts/danh-gia-yeu-cau.ts")) ? 1 : 0),
    "rieng_tu_cho_phep=" + ((r.hooks?.PreToolUse ?? []).some((x) => x.matcher === "Bash" && (x.hooks ?? []).some((h) => (h.args ?? []).at(-1) === process.env.HOME + "/tro-ly/scripts/tu-cho-phep.ts")) ? 1 : 0),
    "user_allow=" + (g.permissions?.allow ?? []).length,
    "user_defaultMode=" + (g.permissions?.defaultMode === undefined ? "khong" : ["default"].includes(g.permissions.defaultMode) ? "default" : "khac"),
    "tat_moi_hook=" + ([g, r, u, l].some((x) => x.disableAllHooks === true) ? 1 : 0),
  ].join(" "));
' 2>&1)
ghi "$d"
case "$d" in
  "le_tan_khoa_che_do=1 le_tan_tu_choi_thay_hoi=1 le_tan_du_an_defaultMode=dontAsk rieng_khoa_che_do=1 rieng_defaultMode=default rieng_hook_danh_gia=1 rieng_tu_cho_phep=1 user_allow=0 user_defaultMode="*" tat_moi_hook=0")
    dat "cả hai khóa auto và bypass; lễ tân từ chối thay vì hỏi; trợ lý riêng ở default, có Claude đánh giá rủi ro và hook tự cho lệnh chỉ đọc; ~/.claude/settings.json không có luật allow; không tắt hook" ;;
  *) truot "cấu hình chế độ không đúng (xem dòng trên)" ;;
esac
for f in "$TL/.claude/settings.local.json" "$TL/le-tan/.claude/settings.local.json" "$TL/rieng/.claude/settings.local.json"; do
  if [ -e "$f" ]; then truot "$f tồn tại (luật allow đã lưu bằng \"don't ask again\"?)"; else dat "$f không có"; fi
done

# ---------------------------------------------------------------------------------------------------
muc "S10. Không mở cổng"
ds=$(pgrep -a -f -- "$MAU_HE_THONG" | tr '\n' ',' | sed 's/,$//')
if [ -z "$ds" ]; then truot "không thấy tiến trình nào của hệ thống để kiểm"; else
  ghi "$(printf '%s' "$ds" | tr ',' '\n' | grep -c '') tiến trình của hệ thống được kiểm"
  nghe=$(lsof -nP -a -p "$ds" -iTCP -sTCP:LISTEN 2>/dev/null | tail -n +2)
  if [ -z "$nghe" ]; then dat "không tiến trình nào của hệ thống nghe cổng TCP"; else truot "có cổng TCP đang nghe:"; printf '%s\n' "$nghe" | thut; fi
  udp=$(lsof -nP -a -p "$ds" -iUDP 2>/dev/null | tail -n +2 | grep -c '')
  [ "$udp" = 0 ] && dat "không có cổng UDP" || ghi "(ghi chú) $udp ổ UDP (thường là tra DNS), xem: lsof -nP -a -p <pid> -iUDP"
fi
ghi "(cả máy đang nghe TCP: $(lsof -nP -iTCP -sTCP:LISTEN 2>/dev/null | awk 'NR>1{print $1}' | sort -u | tr '\n' ' '))"
# Mod dựng sẵn cc-plugin-easel (và plugin-authoring khi skill của nó nạp) mở một máy chủ MCP nghe ở 127.0.0.1 trong
# phiên có terminal (đọc từ mã 2.1.332, 29/11). Hai phiên phải tắt cả hai mod này trong cấu hình.
d=$(F="$LT/settings.json" G="$TL/rieng/.claude/settings.json" "${BUN[@]}" -e '
  const fs = require("fs");
  const tat = (f) => { const e = JSON.parse(fs.readFileSync(f, "utf8")).enabledPlugins ?? {};
    return e["cc-plugin-easel@builtin"] === false && e["cc-plugin-plugin-authoring@builtin"] === false ? 1 : 0; };
  console.log("le_tan_tat_mod=" + tat(process.env.F) + " rieng_tat_mod=" + tat(process.env.G));
' 2>&1)
case "$d" in
  "le_tan_tat_mod=1 rieng_tat_mod=1") dat "hai phiên tắt mod cc-plugin-easel và cc-plugin-plugin-authoring (mod mở cổng 127.0.0.1)" ;;
  *) truot "chưa tắt mod mở cổng 127.0.0.1 ($d)" ;;
esac

# ---------------------------------------------------------------------------------------------------
muc "S11. iMessage (phần đã có; đủ ở giai đoạn 6)"
d=$(dang_truy_cap "$K/imessage-le-tan/access.json")
ghi "$d"
case "$d" in "dmPolicy=allowlist allowFrom="*" groups=0 pending=0") dat "imessage-le-tan: allowlist, không nhóm, không ai chờ" ;; *) truot "imessage-le-tan/access.json sai dạng" ;; esac
# Mọi chỗ nhắc tới IMESSAGE_ALLOW_SMS ngoài chú thích (gồm dạng JSON "IMESSAGE_ALLOW_SMS": và plist <key>),
# khóa env trong các file cấu hình, và biến của tiến trình đang chạy.
sms=$(grep -rn --exclude='*kiem-tra-tinh.sh' 'IMESSAGE_ALLOW_SMS' "${QUET_CAU_HINH[@]}" 2>/dev/null | bo_chu_thich)
n=0
for p in $(pgrep -a -f -- 'claude-da-kiem|server\.ts'); do
  [ "$(ps -wwE -o command= -p "$p" 2>/dev/null | grep -c 'IMESSAGE_ALLOW_SMS=')" != 0 ] && n=$((n + 1))
done
e=$(F="$LT/settings.json" G="$TL/le-tan/.claude/settings.json" H="$TL/rieng/.claude/settings.json" U="$HOME/.claude/settings.json" "${BUN[@]}" -e '
  const fs = require("fs");
  let n = 0;
  for (const f of [process.env.F, process.env.G, process.env.H, process.env.U]) {
    try { if (Object.hasOwn(JSON.parse(fs.readFileSync(f, "utf8")).env ?? {}, "IMESSAGE_ALLOW_SMS")) n++; } catch {}
  }
  console.log(n);
' 2>&1)
if [ -z "$sms" ] && [ "$n" = 0 ] && [ "$e" = 0 ]; then dat "IMESSAGE_ALLOW_SMS không được đặt (script, cấu hình, khóa env, tiến trình)"; else
  truot "IMESSAGE_ALLOW_SMS được nhắc tới hay được đặt ($n tiến trình, $e file cấu hình có khóa env):"; printf '%s\n' "$sms" | cut -c1-160 | thut
fi

# ---------------------------------------------------------------------------------------------------
muc "S12. Script sạch"
# Dòng đầu (#!) cũng phải không bật xtrace (bash -x), nên xét riêng trước khi bỏ chú thích.
xt=$(grep -nE '^#!.*[[:space:]]-[A-Za-z]*x' "$TL"/scripts/*.sh 2>/dev/null)
ban=$(grep -nE '(^|[;&|[:space:]])set[[:space:]]+-[A-Za-z]*x|set -o xtrace|(^|[^A-Za-z_])bash[[:space:]]+-[A-Za-z]*x|printenv|(^|[^A-Za-z_./-])(/usr/bin/)?env[[:space:]]*($|[|>;])|^[[:space:]]*(export|set|declare -x|typeset -x|export -p|declare -[A-Za-z]*p|typeset -p)[[:space:]]*($|[|>;])|console\.[a-z]+\([^)]*(process|Bun)\.env|JSON\.stringify\((process|Bun)\.env|inspect\((process|Bun)\.env' \
  "$TL"/scripts/*.sh "$TL"/scripts/*.ts "$TL"/launchd/*.plist 2>/dev/null | grep -v '/kiem-tra-tinh\.sh:' | bo_chu_thich)
if [ -z "$ban$xt" ]; then dat "không script nào dùng set -x, bash -x hay in biến môi trường"; else
  truot "có dòng đáng ngờ:"; printf '%s\n' "$xt" "$ban" | grep -v '^$' | cut -c1-160 | thut
fi

# ---------------------------------------------------------------------------------------------------
echo
if [ "$SO_TRUOT" = 0 ]; then echo "=> ĐẠT HẾT"; exit 0; fi
echo "=> $SO_TRUOT MỤC KHÔNG ĐẠT"
exit 1

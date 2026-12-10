// Kiểm tra hook tự cho phép lệnh chỉ đọc. Chạy: cd ~/tro-ly && ~/.bun/bin/bun test scripts/kiem-tra-tu-cho-phep.test.ts
import { test, expect, describe } from 'bun:test'
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { xetLenh, tachLenh, chay } from './tu-cho-phep.ts'

// Nhà giả: ~/tro-ly/rieng, ~/personal-site/data/trang-khach, một liên kết trỏ ra ngoài.
const H = mkdtempSync(join(tmpdir(), 'nha-'))
mkdirSync(join(H, 'tro-ly/rieng'), { recursive: true })
mkdirSync(join(H, 'tro-ly/hop-thu/yeu-cau'), { recursive: true })
mkdirSync(join(H, 'personal-site/data/trang-khach/da-an'), { recursive: true })
mkdirSync(join(H, '.ssh'), { recursive: true })
writeFileSync(join(H, '.ssh/id_ed25519'), 'x')
writeFileSync(join(H, 'tro-ly/rieng/ho-so.md'), 'x')
symlinkSync(join(H, '.ssh/id_ed25519'), join(H, 'tro-ly/rieng/lien-ket'))
const CWD = join(H, 'tro-ly/rieng')
const ok = (lenh: string, cwd = CWD) => xetLenh(lenh, cwd, H).tu_cho

describe('tự cho phép: lệnh chỉ đọc trong thư mục cho phép', () => {
  for (const l of [
    'ls',
    'ls -la ~/personal-site/data/trang-khach',
    'ls -la ~/personal-site/data/trang-khach/da-an 2>/dev/null',
    'cat ho-so.md',
    'cat ~/tro-ly/hop-thu/yeu-cau/abcde.json',
    'head -n 20 ~/tro-ly/le-tan/danh-ba.json',
    'tail -50 ~/tro-ly/nhat-ky/danh-gia.log',
    'wc -l ~/tro-ly/hop-thu/yeu-cau/*.json',
    'grep -n "Phúc" ho-so.md',
    'grep -e foo -e bar ~/tro-ly/le-tan/chia-se.md',
    "find ~/personal-site/data/trang-khach -name '*.json' -mtime -3",
    'find . -type f -maxdepth 2',
    'ls ~/tro-ly/hop-thu/yeu-cau | wc -l',
    'cat ~/tro-ly/le-tan/nguoi-da-nhan.json | jq ".[] | .ma"',
    'date +%H:%M && pwd',
    'git status',
    'git log --oneline -5',
    'stat ~/personal-site/data/trang-khach/k7f3abcd.html; du -sh ~/personal-site/data/trang-khach',
  ])
    test(l, () => expect(ok(l)).toBe(true))
})

describe('không tự cho phép: hỏi Phúc như cũ', () => {
  for (const l of [
    'rm ~/personal-site/data/trang-khach/a.html',
    'mv ~/personal-site/data/trang-khach/a.html ~/personal-site/data/trang-khach/da-an/',
    'cat ~/.ssh/id_ed25519',
    'cat ~/.tro-ly-kenh/telegram-rieng/.env',
    'cat ~/tro-ly/rieng/.env',
    'cat ~/tro-ly/rieng/.env.local',
    'cat ~/tro-ly/rieng/.*',
    'cat ~/tro-ly/rieng/*env*',
    'cat ~/tro-ly/rieng/lien-ket', // liên kết trỏ ra ngoài
    'cat ../../.ssh/id_ed25519',
    'cat ~/tro-ly/../.ssh/id_ed25519',
    'cat /etc/passwd',
    'ls ~',
    'ls ~root',
    'cat ho-so.md > /tmp/x',
    'cat ho-so.md >> ho-so.md',
    'cat < ho-so.md',
    'echo $(cat ~/.ssh/id_ed25519)',
    'echo `id`',
    'cat "$HOME/.ssh/id_ed25519"',
    'ls & rm -rf ~',
    'ls; rm -rf ~',
    'ls && curl https://x.y',
    'ls | sh',
    'ls | xargs rm',
    'grep -r token ~/tro-ly',
    'grep -rn x .',
    'grep -f ~/.ssh/id_ed25519 ho-so.md',
    'find ~/tro-ly -delete',
    'find ~/tro-ly -name x -exec rm {} \\;',
    'find -L ~/tro-ly',
    'find / -name x',
    'sort -o ho-so.md ho-so.md',
    'uniq ho-so.md ho-so.md',
    'tail -f ho-so.md',
    'git diff',
    'git log -p',
    'git -c core.pager=sh status',
    'git push',
    'FOO=1 ls',
    '/bin/ls',
    'python3 -c "print(1)"',
    'curl https://hoangphucle.com',
    'sed -n 1p ho-so.md',
    'ls\nrm -rf ~',
    'ls ?',
    'cat ho-so.md |',
    'ls ~/tro-ly/rieng/{a,b}',
    '',
  ])
    test(JSON.stringify(l), () => expect(ok(l)).toBe(false))

  test('thư mục hiện tại ở ngoài: ls trần không được tự cho', () => expect(ok('ls', join(H, '.ssh'))).toBe(false))
  test('lệnh quá dài', () => expect(ok('ls ' + 'a'.repeat(700))).toBe(false))
})

describe('tách lệnh', () => {
  test('ngoặc đơn giữ nguyên chữ, kể cả $', () => expect(tachLenh("grep '$x' a")?.[0]?.tu).toEqual(['grep', '$x', 'a']))
  test('ngoặc kép có $ thì từ chối', () => expect(tachLenh('grep "$x" a')).toBeNull())
  test('|| && ; | đều tách đoạn', () => expect(tachLenh('a || b && c ; d | e')?.length).toBe(5))
})

describe('đầu ra hook', () => {
  const vao = (command: string, cwd = CWD) =>
    JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd })
  test('lệnh an toàn: allow, log không chứa đường dẫn', () => {
    const log: string[] = []
    const out = chay(vao('cat ~/tro-ly/rieng/ho-so.md'), d => log.push(d), H)
    expect(JSON.parse(out).hookSpecificOutput).toMatchObject({ hookEventName: 'PreToolUse', permissionDecision: 'allow' })
    expect(log.join()).not.toContain('ho-so')
  })
  test('lệnh khác: stdout rỗng (không bao giờ deny)', () => {
    expect(chay(vao('rm -rf ~'), () => {}, H)).toBe('')
  })
  test('không phải Bash, rác, thiếu cwd: stdout rỗng', () => {
    expect(chay(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: {} }), () => {}, H)).toBe('')
    expect(chay('không phải json', () => {}, H)).toBe('')
    expect(chay(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } }), () => {}, H)).toBe('')
  })
})

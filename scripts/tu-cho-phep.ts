#!/usr/bin/env bun
// Hook PreToolUse (matcher Bash) của trợ lý riêng (rieng/.claude/settings.json).
//
// Lệnh CHỈ ĐỌC, nằm gọn trong các thư mục cho phép, được cho chạy luôn: Phúc không nhận lời xin phép nào.
// Mọi lệnh khác: hook im lặng (stdout rỗng), Claude Code hỏi Phúc như cũ.
//
// Vì sao PreToolUse mà không phải PermissionRequest: Claude Code gửi lời xin phép 🔐 qua Telegram song song với hook
// PermissionRequest, không chờ (TIEN-DO.md). Chỉ PreToolUse chạy trước, nên chỉ nó chặn được tin 🔐 thừa.
//
// Nguyên tắc: thấy gì không chắc là trả về "không tự cho phép". Không bao giờ in "deny", không bao giờ ném lỗi.
// Hook lỗi hay hết giờ thì Claude Code hỏi Phúc như thường (không có onFailure).

import { appendFileSync, chmodSync, existsSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, normalize } from 'node:path'

const HOME = homedir()

/** Thư mục được đọc tự do. Ngoài các thư mục này, mọi lệnh vẫn phải hỏi Phúc. */
export const GOC_CHO_PHEP = (home = HOME) => [
  `${home}/tro-ly`,
  `${home}/personal-site/data/trang-khach`, // trang công khai lễ tân làm cho khách
]

/** Tên file chứa bí mật: không bao giờ tự cho đọc, kể cả trong thư mục cho phép. */
const BI_MAT = /(^|\/)(\.env[^/]*|bunfig\.toml|access\.json|\.ssh|\.tro-ly-kenh|\.claude[^/]*|\.git\/config|[^/]*(token|secret|passw|credential|private[-_]?key)[^/]*|[^/]*\.(pem|key|p12|keychain[^/]*))(\/|$)/i

export type KetQua = { tu_cho: true; ly_do: string } | { tu_cho: false; ly_do: string }
const khong = (ly_do: string): KetQua => ({ tu_cho: false, ly_do })

// ---------- Tách lệnh ----------

type Doan = { tu: string[]; coGlob: boolean[] }

/**
 * Tách một dòng lệnh shell thành các đoạn nối bằng | || && ;. Chỉ hiểu một phần nhỏ của shell:
 * ngoặc đơn, ngoặc kép (không có $ hay ` bên trong), và đúng ba kiểu chuyển hướng vô hại
 * (2>/dev/null, >/dev/null, 2>&1). Gặp gì khác ($, `, <, >, (, ), {, }, \, &, xuống dòng) thì trả null.
 */
export function tachLenh(lenh: string): Doan[] | null {
  const doan: Doan[] = []
  let tu: string[] = []
  let glob: boolean[] = []
  let hienTai = ''
  let coTu = false
  let coGlob = false
  const ketTu = () => {
    if (coTu) {
      tu.push(hienTai)
      glob.push(coGlob)
    }
    hienTai = ''
    coTu = false
    coGlob = false
  }
  const ketDoan = () => {
    ketTu()
    if (!tu.length) return false
    doan.push({ tu, coGlob: glob })
    tu = []
    glob = []
    return true
  }
  let i = 0
  while (i < lenh.length) {
    const c = lenh[i]!
    const sau = lenh.slice(i)
    if (c === "'") {
      const j = lenh.indexOf("'", i + 1)
      if (j < 0) return null
      hienTai += lenh.slice(i + 1, j)
      coTu = true
      i = j + 1
      continue
    }
    if (c === '"') {
      const j = lenh.indexOf('"', i + 1)
      if (j < 0) return null
      const trong = lenh.slice(i + 1, j)
      if (/[$`\\!]/.test(trong)) return null
      hienTai += trong
      coTu = true
      i = j + 1
      continue
    }
    if (c === ' ' || c === '\t') {
      ketTu()
      i++
      continue
    }
    // Chuyển hướng vô hại: bỏ qua hẳn. Phải đứng riêng (trước là khoảng trắng hoặc đầu lệnh).
    const ch = /^(2>&1|2>\/dev\/null|>\/dev\/null)(?=[\s;|&]|$)/.exec(sau)
    if (ch && !coTu) {
      i += ch[0].length
      continue
    }
    if (sau.startsWith('&&') || sau.startsWith('||')) {
      if (!ketDoan()) return null
      i += 2
      continue
    }
    if (c === '|' || c === ';') {
      if (!ketDoan()) return null
      i++
      continue
    }
    if (/[$`<>(){}\\&\n\r!]/.test(c)) return null
    if (c === '*') coGlob = true
    if (c === '?' || c === '[' || c === ']') return null
    // Ký tự điều khiển hay ký tự định dạng vô hình: không đoán.
    if (/[\p{Cc}\p{Cf}]/u.test(c)) return null
    hienTai += c
    coTu = true
    i++
  }
  ketTu()
  if (tu.length) doan.push({ tu, coGlob: glob })
  else if (doan.length) return null // lệnh kết thúc bằng | hay &&
  return doan.length ? doan : null
}

// ---------- Đường dẫn ----------

/** Đường dẫn có nằm trong thư mục cho phép không (sau khi mở ~, ghép cwd, bỏ .., theo liên kết). */
export function trongGoc(arg: string, cwd: string, coGlob: boolean, home = HOME, goc = GOC_CHO_PHEP(home)): boolean {
  if (arg.startsWith('~') && !(arg === '~' || arg.startsWith('~/'))) return false // ~ten-nguoi-khac
  let p = arg === '~' ? home : arg.startsWith('~/') ? home + arg.slice(1) : arg
  if (!isAbsolute(p)) p = join(cwd, p)
  p = normalize(p).replace(/\/+$/, '') || '/'
  if (BI_MAT.test(p)) return false
  // Glob: chỉ xét phần trước chữ * đầu tiên; không cho glob bắt đầu bằng dấu chấm (khớp được file ẩn như .env).
  if (coGlob) {
    if (p.split('/').some(s => s.includes('*') && (s.startsWith('.') || /env|key|tok|sec|pass|cred|pem/i.test(s)))) return false
    const truoc = p.slice(0, p.indexOf('*'))
    p = truoc.slice(0, truoc.lastIndexOf('/')) || '/'
  }
  const trong = (x: string) => goc.some(g => x === g || x.startsWith(g + '/'))
  if (!trong(p)) return false
  // Liên kết tượng trưng trỏ ra ngoài thì không tính.
  try {
    if (existsSync(p)) {
      const that = realpathSync(p)
      const gocThat = goc.map(g => {
        try {
          return realpathSync(g)
        } catch {
          return g
        }
      })
      if (!gocThat.some(g => that === g || that.startsWith(g + '/'))) return false
      if (BI_MAT.test(that)) return false
    }
  } catch {
    return false
  }
  return true
}

// ---------- Từng lệnh ----------

type MoTa = {
  /** Số đối số đầu (không tính cờ) là mẫu/chữ, không phải đường dẫn. 'het' = mọi đối số đều là chữ. */
  chu?: number | 'het'
  /** Cờ cấm (so khớp cả cờ dính liền như -rn). */
  camCo?: RegExp
  /** Cờ nhận giá trị ở đối số kế tiếp (giá trị đó không phải đường dẫn). */
  coGiaTri?: RegExp
  /** Đối số kiểu đường dẫn tối đa (uniq in out ghi file). */
  toiDaDuongDan?: number
  /** Cờ -e của grep: đã có mẫu thì đối số đầu không còn là mẫu. */
  coMauRieng?: RegExp
}

const LENH: Record<string, MoTa> = {
  ls: {},
  pwd: { chu: 'het' },
  cat: {},
  head: { coGiaTri: /^-[nc]$/ },
  tail: { camCo: /^-[a-zA-Z]*[fF]|^--follow/, coGiaTri: /^-[nc]$/ },
  wc: {},
  stat: { coGiaTri: /^-f$/ },
  file: {},
  du: { coGiaTri: /^-d$/ },
  basename: { chu: 'het' },
  dirname: { chu: 'het' },
  realpath: {},
  readlink: {},
  shasum: { camCo: /^-c|^--check/ },
  md5: {},
  grep: {
    chu: 1,
    // -r/-R/--recursive đọc cả thư mục (có thể có .env); -f đọc mẫu từ file bất kỳ.
    camCo: /^-[a-zA-Z]*[rRfd]|^--(recursive|dereference-recursive|file|directories|exclude-from)/,
    coGiaTri: /^-[eABCm]$/,
    coMauRieng: /^-e$|^--regexp/,
  },
  egrep: { chu: 1, camCo: /^-[a-zA-Z]*[rRfd]|^--(recursive|file|directories)/, coGiaTri: /^-[eABCm]$/, coMauRieng: /^-e$/ },
  sort: { camCo: /^-[a-zA-Z]*o|^--output|^-T|^--temporary/, coGiaTri: /^-[kt]$/ },
  uniq: { toiDaDuongDan: 1 },
  cut: { coGiaTri: /^-[dfcb]$/ },
  tr: { chu: 'het' },
  nl: {},
  column: { coGiaTri: /^-[st]$/ },
  echo: { chu: 'het' },
  printf: { chu: 'het' },
  date: { chu: 'het', camCo: /^-[a-zA-Z]*[sfj]|^--set|^--file/ },
  jq: { chu: 1, camCo: /^--(rawfile|slurpfile|from-file|args|jsonargs)|^-[a-zA-Z]*f/, coGiaTri: /^--(arg|argjson|indent)$/ },
  find: {}, // xử lý riêng
  git: {}, // xử lý riêng
}

const FIND_CAM = /^-(exec|execdir|ok|okdir|delete|fprint|fprint0|fprintf|fls)$/
const FIND_CO_GIA_TRI = /^-(name|iname|path|ipath|wholename|iwholename|regex|iregex|type|maxdepth|mindepth|mtime|mmin|atime|amin|ctime|cmin|newer|size|perm|user|group|printf|links|inum|samefile)$/

function xetFind(tu: string[], glob: boolean[], cwd: string, home: string): KetQua {
  let i = 1
  // -H -L -P đứng đầu (theo liên kết): -L có thể đi ra ngoài qua liên kết, không cho.
  while (i < tu.length && /^-[HP]$/.test(tu[i]!)) i++
  if (tu[i] === '-L') return khong('find -L')
  let soDuongDan = 0
  for (; i < tu.length && !/^[-(!]/.test(tu[i]!); i++) {
    if (!trongGoc(tu[i]!, cwd, glob[i]!, home)) return khong(`find ngoài thư mục cho phép: ${tu[i]}`)
    soDuongDan++
  }
  if (!soDuongDan && !trongGoc('.', cwd, false, home)) return khong('find ở thư mục hiện tại, ngoài thư mục cho phép')
  for (; i < tu.length; i++) {
    const t = tu[i]!
    if (FIND_CAM.test(t)) return khong(`find ${t}`)
    if (FIND_CO_GIA_TRI.test(t)) i++
  }
  return { tu_cho: true, ly_do: 'find' }
}

const GIT_DUOC = new Set(['status', 'log'])
// -p/--patch/--stat chạy bộ so sánh (có thể là textconv/ext-diff do cấu hình chỉ định); -c đổi cấu hình; --output ghi file.
const GIT_CAM = /^(-[a-zA-Z]*p|--patch|-u$|--stat|--numstat|--shortstat|--name-|--output|--ext-diff|--textconv|--exec|-c$|-C$|--git-dir|--work-tree|--follow|-L)/

function xetGit(tu: string[], cwd: string, home: string): KetQua {
  const lenhCon = tu[1]
  if (!lenhCon || !GIT_DUOC.has(lenhCon)) return khong(`git ${lenhCon ?? ''}`)
  if (!trongGoc('.', cwd, false, home)) return khong('git ngoài thư mục cho phép')
  for (const t of tu.slice(2)) {
    if (GIT_CAM.test(t)) return khong(`git ${lenhCon} ${t}`)
    if (!t.startsWith('-') && lenhCon === 'status' && !trongGoc(t, cwd, false, home)) return khong(`git status ${t}`)
  }
  return { tu_cho: true, ly_do: `git ${lenhCon}` }
}

function xetDoan(d: Doan, cwd: string, home: string): KetQua {
  const [ten, ...thamSo] = d.tu
  if (!ten || ten.includes('=') || ten.includes('/')) return khong(`lệnh lạ: ${ten ?? ''}`)
  const mt = LENH[ten]
  if (!mt) return khong(`lệnh ${ten} không nằm trong danh sách chỉ đọc`)
  if (ten === 'find') return xetFind(d.tu, d.coGlob, cwd, home)
  if (ten === 'git') return xetGit(d.tu, cwd, home)
  let conChu = mt.chu === 'het' ? Infinity : (mt.chu ?? 0)
  let soDuongDan = 0
  let hetCo = false
  for (let k = 0; k < thamSo.length; k++) {
    const t = thamSo[k]!
    const glob = d.coGlob[k + 1]!
    if (!hetCo && t === '--') {
      hetCo = true
      continue
    }
    if (!hetCo && t.startsWith('-') && t !== '-') {
      if (mt.camCo?.test(t)) return khong(`${ten} ${t}`)
      if (mt.coMauRieng?.test(t)) conChu = 0
      if (mt.coGiaTri?.test(t)) k++
      continue
    }
    if (conChu > 0) {
      conChu--
      continue
    }
    if (!trongGoc(t, cwd, glob, home)) return khong(`${ten} đọc ngoài thư mục cho phép: ${t}`)
    soDuongDan++
  }
  if (mt.toiDaDuongDan !== undefined && soDuongDan > mt.toiDaDuongDan) return khong(`${ten} có quá nhiều đối số`)
  // ls, du, find, wc... không đối số thì đọc thư mục hiện tại.
  if (!soDuongDan && mt.chu === undefined && !trongGoc('.', cwd, false, home)) return khong(`${ten} ở thư mục hiện tại, ngoài thư mục cho phép`)
  return { tu_cho: true, ly_do: ten }
}

/** Xét một lệnh Bash. Chỉ trả tu_cho=true khi MỌI đoạn đều là lệnh chỉ đọc trong thư mục cho phép. */
export function xetLenh(lenh: string, cwd: string, home = HOME): KetQua {
  if (typeof lenh !== 'string' || !lenh.trim()) return khong('lệnh trống')
  if (lenh.length > 600) return khong('lệnh quá dài')
  if (typeof cwd !== 'string' || !isAbsolute(cwd)) return khong('không rõ thư mục hiện tại')
  const doan = tachLenh(lenh.trim())
  if (!doan) return khong('có ký tự shell đặc biệt')
  if (doan.length > 6) return khong('quá nhiều lệnh nối nhau')
  const ten: string[] = []
  for (const d of doan) {
    const kq = xetDoan(d, cwd, home)
    if (!kq.tu_cho) return kq
    ten.push(kq.ly_do)
  }
  return { tu_cho: true, ly_do: ten.join(' | ') }
}

/** Đầu ra cho Claude Code khi tự cho phép. Ngoài trường hợp này, stdout luôn rỗng. */
export function dauRaChoPhep(lyDo: string): string {
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      permissionDecisionReason: `Tự cho phép: lệnh chỉ đọc (${lyDo}) trong thư mục cho phép`,
    },
  })
}

/** Luồng chính: trả về chuỗi in ra stdout ('' = không quyết, hỏi Phúc như cũ). Không bao giờ ném lỗi. */
export function chay(raw: string, ghiLog: (dong: string) => void, home = HOME): string {
  try {
    const vao = JSON.parse(raw)
    if (!vao || vao.hook_event_name !== 'PreToolUse' || vao.tool_name !== 'Bash') return ''
    const kq = xetLenh(vao.tool_input?.command, vao.cwd, home)
    // Log không chứa lệnh (có thể chứa nội dung riêng), chỉ kết luận và tên lệnh.
    ghiLog(kq.tu_cho ? `tu_cho=co lenh=${kq.ly_do.slice(0, 80)}` : `tu_cho=khong`)
    return kq.tu_cho ? dauRaChoPhep(kq.ly_do) : ''
  } catch {
    return ''
  }
}

function ghiNhatKy(dong: string) {
  try {
    const p = `${HOME}/tro-ly/nhat-ky/tu-cho-phep.log`
    const moi = !existsSync(p)
    appendFileSync(p, `${new Date().toISOString()} ${dong}\n`, { mode: 0o600 })
    if (moi) chmodSync(p, 0o600)
  } catch {}
}

if (import.meta.main) {
  let out = ''
  try {
    out = chay(await new Response(Bun.stdin.stream()).text(), ghiNhatKy)
  } catch {}
  if (out) process.stdout.write(out + '\n')
  process.exit(0)
}

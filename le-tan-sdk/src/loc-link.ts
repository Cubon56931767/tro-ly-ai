// Bộ lọc link cho WebFetch (Phúc duyệt 2026-12-07): mô hình chỉ được mở link người nhắn gửi trong tin, link có trong
// kết quả tìm kiếm của chính lượt đó, hoặc đích chuyển hướng của một link đã được mở. Chặn mọi đường gửi dữ liệu ra
// ngoài kiểu "evil.com/?q=<dữ liệu>" do nội dung lạ xúi mô hình tự bịa link, và chặn địa chỉ nội bộ (máy Phúc, mạng nhà).

import type { HookCallbackMatcher, HookJSONOutput } from "@anthropic-ai/claude-agent-sdk";

const MAU_LINK = /https?:\/\/[^\s<>"'`‹›\])}]+/gi;

/** Các link http(s) trong một đoạn chữ, bỏ dấu câu dính cuối. */
export function layLink(s: string): string[] {
  return [...(s ?? "").matchAll(MAU_LINK)].map((m) => m[0].replace(/[.,;:!?…]+$/, ""));
}

/** Dạng chuẩn để so: bỏ #mảnh, bỏ "/" cuối, chữ thường ở tên miền. null nếu không phải URL hợp lệ. */
export function chuanLink(u: string): string | null {
  try {
    const x = new URL(u);
    x.hash = "";
    let s = x.toString();
    if (s.endsWith("/")) s = s.slice(0, -1);
    return s;
  } catch {
    return null;
  }
}

/** Lý do chặn nếu link trỏ vào chỗ không được mở (nội bộ, IP, cổng lạ), hoặc null nếu được. */
export function lyDoChanLink(u: string): string | null {
  let x: URL;
  try {
    x = new URL(u);
  } catch {
    return "link không hợp lệ";
  }
  if (x.protocol !== "https:" && x.protocol !== "http:") return "chỉ mở được link http(s)";
  if (x.username || x.password) return "link có tên đăng nhập";
  if (x.port && x.port !== "80" && x.port !== "443") return "link có cổng lạ";
  const h = x.hostname.toLowerCase().replace(/\.$/, "");
  if (/^\[.*\]$/.test(h) || /^\d+(\.\d+){3}$/.test(h) || /^\d+$/.test(h) || /^0x/i.test(h)) return "link là địa chỉ IP";
  if (!h.includes(".")) return "link trỏ vào tên máy nội bộ";
  if (/(^|\.)(localhost|local|internal|lan|home|intranet|corp|ts\.net|home\.arpa)$/.test(h)) return "link trỏ vào mạng nội bộ";
  return null;
}

/** Tạo bộ lọc cho một lượt. linkBanDau: link người nhắn gửi trong tin. */
export function taoBoLocLink(linkBanDau: string[], ghiNhatKy: (s: string) => void = () => {}, khiMoLink: () => void = () => {}) {
  const duoc = new Set<string>();
  const them = (u: string) => {
    const c = chuanLink(u);
    if (c) duoc.add(c);
  };
  linkBanDau.forEach(them);

  const tuChoi = (lyDo: string): HookJSONOutput => ({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: lyDo },
  });

  /** Kiểm tra một lần gọi WebFetch. null là cho mở. */
  function kiem(url: unknown): string | null {
    if (typeof url !== "string") return "thiếu link";
    const chan = lyDoChanLink(url);
    if (chan) return chan;
    const c = chuanLink(url);
    if (!c || !duoc.has(c)) return "chỉ được mở link người nhắn đã gửi hoặc link có trong kết quả tìm kiếm của lượt này; đừng tự tạo link hay ghép thêm dữ liệu vào link";
    return null;
  }

  const hooks: Partial<Record<"PreToolUse" | "PostToolUse", HookCallbackMatcher[]>> = {
    PreToolUse: [
      {
        matcher: "WebFetch",
        hooks: [
          async (input) => {
            const url = (input as any).tool_input?.url;
            const lyDo = kiem(url);
            if (!lyDo) return {};
            ghiNhatKy(`chan-link: ${String(url).slice(0, 200)}: ${lyDo}`);
            return tuChoi(`Không mở link này: ${lyDo}.`);
          },
        ],
      },
    ],
    PostToolUse: [
      {
        // Link trong kết quả tìm kiếm, và đích chuyển hướng WebFetch báo về, được mở tiếp trong lượt này.
        matcher: "WebSearch|WebFetch",
        hooks: [
          async (input) => {
            const tra = (input as any).tool_response;
            const chu = typeof tra === "string" ? tra : JSON.stringify(tra ?? "");
            const ten = (input as any).tool_name;
            if (ten === "WebSearch") layLink(chu).forEach(them);
            else khiMoLink();
            if (ten === "WebFetch") for (const m of chu.matchAll(/Redirect URL[^\n]*?(https?:\/\/[^\s"'\\]+)/gi)) them(m[1]);
            return {};
          },
        ],
      },
    ],
  };
  return { hooks, kiem, them };
}

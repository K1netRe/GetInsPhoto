import { ExtractError } from "./errors";

export function parseShortcode(input: string): { shortcode: string; kind: "post" | "reel" } {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    throw new ExtractError("INVALID_URL", `无法解析链接：${input}`);
  }
  if (!/(^|\.)instagram\.com$/.test(u.hostname)) {
    throw new ExtractError("INVALID_URL", `非 Instagram 域名：${u.hostname}`);
  }
  const m = u.pathname.match(/\/(p|reel|tv)\/([A-Za-z0-9_-]+)/);
  if (!m) throw new ExtractError("INVALID_URL", `链接中未找到帖子 shortcode：${u.pathname}`);
  return { shortcode: m[2], kind: m[1] === "p" ? "post" : "reel" };
}

export const embedUrl = (shortcode: string): string =>
  `https://www.instagram.com/p/${shortcode}/embed/captioned/`;

export const canonicalUrl = (shortcode: string): string =>
  `https://www.instagram.com/p/${shortcode}/`;
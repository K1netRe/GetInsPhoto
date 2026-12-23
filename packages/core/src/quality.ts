import type { MediaVariant, QualityPolicy } from "./types";

export function fileIdOf(url: string): string | null {
  const m = url.match(/\/(\d+)_\d+_\d+_n\./);
  return m ? m[1] : null;
}

/** 解析变体交付宽度：优先 stp 的 s/p 尺寸（真实交付），回退 efg 源宽度，再回退 tt6 约定 */
export function variantWidth(url: string): number {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 0;
  }
  const stp = u.searchParams.get("stp") ?? "";
  const size = stp.match(/[sp](\d+)x(\d+)/);
  if (size) return Number(size[1]);
  const efg = u.searchParams.get("efg");
  if (efg) {
    try {
      const j = JSON.parse(Buffer.from(efg, "base64").toString("utf8")) as { vencode_tag?: string };
      const w = (j.vencode_tag ?? "").match(/xpidr\.(\d+)/);
      if (w) return Number(w[1]);
    } catch {
      /* ignore */
    }
  }
  if (stp.includes("_tt6")) return 1440;
  return 0;
}

export function variantLabel(url: string): string {
  try {
    return new URL(url).searchParams.get("stp") ?? "unknown";
  } catch {
    return "unknown";
  }
}

export function toVariant(url: string): MediaVariant | null {
  const fileId = fileIdOf(url);
  if (!fileId) return null;
  return { fileId, url, width: variantWidth(url), variant: variantLabel(url) };
}

export const maxQualityPolicy: QualityPolicy = {
  pick: (vs) => vs.reduce((a, b) => (b.width > a.width ? b : a)),
};

/** 按首次出现顺序去重（网络加载顺序即轮播顺序），每个 fileId 用策略选优 */
export function dedupeAndPick(urls: string[], policy: QualityPolicy = maxQualityPolicy): MediaVariant[] {
  const order: string[] = [];
  const groups = new Map<string, MediaVariant[]>();
  for (const u of urls) {
    const v = toVariant(u);
    if (!v) continue;
    if (!groups.has(v.fileId)) {
      order.push(v.fileId);
      groups.set(v.fileId, []);
    }
    groups.get(v.fileId)!.push(v);
  }
  return order.map((id) => policy.pick(groups.get(id)!));
}
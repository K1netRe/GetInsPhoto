import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import type { Page } from "playwright";
import { ExtractError } from "./errors";
import { parseShortcode, embedUrl, canonicalUrl } from "./url";
import { dedupeAndPick, maxQualityPolicy } from "./quality";
import { PlaywrightDriver, anonymousAuth } from "./browser";
import { collectMedia, type Collected } from "./collect";
import { saveVerified } from "./download";
import type { ExtractOptions, ExtractionResult, ImageInfo, MediaVariant } from "./types";

function fileStamp(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** 博主名前三个字符（字母或符号），过滤文件系统非法字符 */
function authorPrefix(author?: string): string {
  const pre = Array.from((author ?? "").trim()).slice(0, 3).join("");
  const clean = pre.replace(/[\\/:*?"<>|\s]/g, "");
  return clean || "ins";
}

export async function extractPost(url: string, opts: ExtractOptions): Promise<ExtractionResult> {
  const progress = opts.onProgress ?? ((): void => {});
  const timeout = opts.timeoutMs ?? 45000;
  const { shortcode, kind } = parseShortcode(url);
  progress({ stage: "normalize", message: `shortcode=${shortcode}（${kind}）` });

  const driver = opts.driver ?? new PlaywrightDriver();
  const auth = opts.auth ?? anonymousAuth;
  const policy = opts.quality ?? maxQualityPolicy;
  const outDir = opts.outDir;
  const stamp = fileStamp(new Date());

  // 采集与下载都在同一浏览器会话内完成，下载走浏览器网络栈（绕开 Node 直连 CDN 的不稳定）
  const run = async (): Promise<{ collected: Collected; images: ImageInfo[] }> =>
    driver.withPage(async (page: Page) => {
      await auth.apply(page.context());
      progress({ stage: "open", message: "打开公开嵌入页" });
      const resp = await page.goto(embedUrl(shortcode), { waitUntil: "domcontentloaded", timeout });
      const status = resp?.status() ?? 0;
      if (status === 429) throw new ExtractError("RATE_LIMITED", "嵌入页被限流（429）");
      if (status === 404) throw new ExtractError("NOT_FOUND", "帖子不存在（404）");
      if (page.url().includes("/accounts/login"))
        throw new ExtractError("LOGIN_REQUIRED", "被重定向到登录页");
      await page.waitForSelector("img", { timeout }).catch(() => {
        throw new ExtractError("LOGIN_REQUIRED", "嵌入页未渲染出图片，可能仅登录可见");
      });

      const collected = await collectMedia(page, progress);
      let variants: MediaVariant[] = dedupeAndPick(collected.orderedUrls, policy);
      if (variants.length === 0) throw new ExtractError("PARSE_FAILED", "未采集到任何图片地址");
      if (kind === "reel") variants = variants.slice(0, 1);
      progress({ stage: "select", message: `选定 ${variants.length} 张（指示 ${collected.total}）`, total: variants.length });

      await mkdir(outDir, { recursive: true });
      const images: ImageInfo[] = [];
      for (let i = 0; i < variants.length; i++) {
        const v = variants[i];
        const file = `${stamp}-${authorPrefix(collected.meta.author)}-${String(i + 1).padStart(2, "0")}.jpg`;
        progress({ stage: "download", message: `下载 ${file}`, current: i + 1, total: variants.length });
        let buf = collected.bodies.get(v.url) ?? null;
        if (!buf || buf.length === 0) {
          // 响应体未捕获时，用浏览器直接导航到图片 URL 取字节
          const r = await page.goto(v.url, { timeout }).catch(() => null);
          if (!r || !r.ok()) throw new ExtractError("URL_EXPIRED", `图片地址不可达（${r?.status() ?? "network"}）`);
          buf = await r.body();
        }
        const verified = await saveVerified(buf, join(outDir, file));
        progress({ stage: "verify", message: `${file} ${verified.width}x${verified.height}`, current: i + 1, total: variants.length });
        images.push({
          index: i + 1, fileId: v.fileId, file, url: v.url,
          width: verified.width, height: verified.height, bytes: verified.bytes, variant: v.variant,
        });
      }
      return { collected, images };
    });

  // 遇 CDN 失效重新采集一次（有界重试）
  let collected: Collected;
  let images: ImageInfo[];
  try {
    const first = await run();
    collected = first.collected;
    images = first.images;
  } catch (e) {
    if (e instanceof ExtractError && e.code === "URL_EXPIRED") {
      progress({ stage: "collect", message: "CDN 失效，重新采集一次" });
      const second = await run();
      collected = second.collected;
      images = second.images;
    } else {
      throw e;
    }
  }

  const result: ExtractionResult = {
    meta: {
      shortcode,
      sourceUrl: canonicalUrl(shortcode),
      kind,
      author: collected.meta.author,
      caption: collected.meta.caption,
      note: kind === "reel" ? "Reel 视频帖仅提取封面图" : undefined,
    },
    images,
    outDir,
  };

  if (opts.contactSheet) {
    await mkdir(join(outDir, ".meta"), { recursive: true });
    const thumbs = await Promise.all(
      images.map((im) => sharp(join(outDir, im.file)).resize(240, 320, { fit: "inside" }).toBuffer()),
    );
    const metas = await Promise.all(thumbs.map((t) => sharp(t).metadata()));
    const w = metas.reduce((s, m) => s + (m.width ?? 0), 0) + 10 * (thumbs.length + 1);
    const h = Math.max(...metas.map((m) => m.height ?? 0)) + 20;
    let x = 10;
    const composite = thumbs.map((t, i) => {
      const left = x;
      x += (metas[i].width ?? 0) + 10;
      return { input: t, left, top: 10 };
    });
    const sheet = join(outDir, ".meta", `${shortcode}-contact.jpg`);
    await sharp({ create: { width: w, height: h, channels: 3, background: { r: 240, g: 240, b: 235 } } })
      .composite(composite).jpeg().toFile(sheet);
    result.contactSheet = sheet;
  }

  await mkdir(join(outDir, ".meta"), { recursive: true });
  await writeFile(join(outDir, ".meta", `${shortcode}.json`), JSON.stringify(result, null, 2));
  progress({ stage: "done", message: `完成：${images.length} 张 → ${outDir}`, total: images.length });
  return result;
}
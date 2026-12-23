import type { Page } from "playwright";
import type { PostMeta, ProgressReporter } from "./types";
import { fileIdOf, variantWidth } from "./quality";

export interface Collected {
  /** 网络首次出现顺序的原始 URL（含多变体），去重保序后即为轮播顺序 */
  orderedUrls: string[];
  total: number;
  meta: Pick<PostMeta, "author" | "caption">;
  /** 浏览器已下载的图片响应体（URL → 字节），落盘优先用它，绕开 Node 网络栈 */
  bodies: Map<string, Buffer>;
}

const MEDIA_RE = /t51\.\d+-15/;
const NEXT_SEL = '[aria-label="Next"], [aria-label="下一步"], [aria-label="Go to next"]';

export async function collectMedia(page: Page, onProgress?: ProgressReporter): Promise<Collected> {
  const bodies = new Map<string, Buffer>();
  page.on("response", (r) => {
    const u = r.url();
    if (!MEDIA_RE.test(u)) return;
    void r
      .body()
      .then((b) => {
        if (b && b.length > 0) bodies.set(u, b);
      })
      .catch(() => {});
  });

  // 等翻页控件就绪（headless 下控件渲染晚于首图）
  await page.waitForSelector(NEXT_SEL, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(1500);

  // 总张数 = 指示器 li 数量（程序化计数；为 0 时以采集结果兜底）
  let total = await page.locator("ul li").count();
  onProgress?.({ stage: "count", message: `指示器计数：${total} 张`, total });

  const orderedUrls: string[] = [];
  const seen = new Set<string>();
  const grab = async (): Promise<void> => {
    const urls = await page.evaluate(() => {
      const res = performance.getEntriesByType("resource").map((r) => r.name);
      const imgs = Array.from(document.querySelectorAll("img")).map((i) => i.src);
      return [...res, ...imgs];
    });
    for (const u of urls) {
      if (!MEDIA_RE.test(u) || !fileIdOf(u)) continue;
      // 过滤头像/缩略图等非轮播媒体（轮播最小 1080，头像 ≤320）
      if (variantWidth(u) < 640) continue;
      if (!seen.has(u)) {
        seen.add(u);
        orderedUrls.push(u);
      }
    }
  };

  await grab();
  // 上限 30 仅作保护；真正终止条件是 Next 按钮消失
  for (let i = 0; i < 30; i++) {
    const next = page.locator(NEXT_SEL).first();
    if ((await next.count()) === 0) break;
    await next.click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(1000);
    await grab();
    onProgress?.({ stage: "collect", message: `翻页采集 ${i + 1}`, current: i + 1, total });
  }

  const meta = await page.evaluate(() => {
    const author = Array.from(document.querySelectorAll("a"))
      .map((a) => (a.textContent ?? "").trim())
      .find((t) => /^[A-Za-z0-9._]{3,30}$/.test(t));
    const caption = (document.body.innerText ?? "").slice(0, 2000);
    return { author, caption };
  });

  if (total === 0) total = new Set(orderedUrls.map((u) => fileIdOf(u))).size;
  return { orderedUrls, total, meta, bodies };
}
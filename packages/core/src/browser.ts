import { chromium, type Page } from "playwright";
import type { BrowserDriver, AuthProvider } from "./types";
import { UA } from "./types";

export class PlaywrightDriver implements BrowserDriver {
  async withPage<T>(fn: (page: Page) => Promise<T>): Promise<T> {
    const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
    const browser = await chromium.launch({
      headless: true,
      proxy: proxy ? { server: proxy } : undefined,
    });
    try {
      const context = await browser.newContext({
        userAgent: UA,
        locale: "en-US",
        viewport: { width: 1280, height: 900 },
      });
      const page = await context.newPage();
      return await fn(page);
    } finally {
      await browser.close();
    }
  }
}

/** 匿名登录态（本期默认）；日后 Cookie 注入实现同一接口 */
export const anonymousAuth: AuthProvider = { apply: async () => {} };
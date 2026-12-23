import type { Page, BrowserContext } from "playwright";

export interface PostMeta {
  shortcode: string;
  sourceUrl: string;
  kind: "post" | "reel";
  author?: string;
  caption?: string;
  note?: string;
}

export interface MediaVariant {
  fileId: string;
  url: string;
  width: number;
  variant: string;
}

export interface ImageInfo {
  index: number;
  fileId: string;
  file: string;
  url: string;
  width: number;
  height: number;
  bytes: number;
  variant: string;
}

export interface ExtractionResult {
  meta: PostMeta;
  images: ImageInfo[];
  outDir: string;
  contactSheet?: string;
}

export type ProgressStage =
  | "normalize" | "open" | "count" | "collect" | "select" | "download" | "verify" | "done" | "error";

export interface ProgressEvent {
  stage: ProgressStage;
  message: string;
  current?: number;
  total?: number;
}

export type ProgressReporter = (e: ProgressEvent) => void;

/** 登录态扩展点：本期匿名实现，日后可注入 Cookie */
export interface AuthProvider {
  apply(context: BrowserContext): Promise<void>;
}

/** 画质策略扩展点 */
export interface QualityPolicy {
  pick(variants: MediaVariant[]): MediaVariant;
}

/** 浏览器驱动抽象：Playwright 实现，可替换 */
export interface BrowserDriver {
  withPage<T>(fn: (page: Page) => Promise<T>): Promise<T>;
}

export interface ExtractOptions {
  outDir: string;
  driver?: BrowserDriver;
  auth?: AuthProvider;
  quality?: QualityPolicy;
  onProgress?: ProgressReporter;
  timeoutMs?: number;
  contactSheet?: boolean;
}

export const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
/** 扩展点：整账号批量任务队列（本期只留接口，不实现） */
export interface BatchQueue {
  enqueue(urls: string[]): Promise<string[]>;
}

/** 扩展点：限速调度（本期只留接口，不实现） */
export interface RateLimiter {
  acquire(): Promise<void>;
}

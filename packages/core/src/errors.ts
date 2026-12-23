export type ExtractErrorCode =
  | "INVALID_URL" | "RATE_LIMITED" | "LOGIN_REQUIRED" | "NOT_FOUND" | "URL_EXPIRED" | "PARSE_FAILED";

export class ExtractError extends Error {
  constructor(
    public code: ExtractErrorCode,
    message: string,
    public suggestion?: string,
  ) {
    super(message);
    this.name = "ExtractError";
  }
}

export const SUGGESTIONS: Record<ExtractErrorCode, string> = {
  INVALID_URL: "请提供形如 https://www.instagram.com/p/xxxx/ 的帖子链接",
  RATE_LIMITED: "Instagram 限流，稍等几分钟再试，或配置 HTTPS_PROXY 更换出口",
  LOGIN_REQUIRED: "该帖私密或仅登录可见，匿名无法提取；可日后通过 AuthProvider 注入登录态",
  NOT_FOUND: "帖子不存在或已删除，请核对链接",
  URL_EXPIRED: "CDN 链接失效，将重新采集一次；若仍失败请稍后重试",
  PARSE_FAILED: "页面结构变化或内容非图文帖，请反馈链接以便适配",
};
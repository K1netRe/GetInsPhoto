import { describe, it, expect } from "vitest";
import { parseShortcode, embedUrl } from "../src/url";
import { ExtractError } from "../src/errors";

describe("parseShortcode", () => {
  it("剥离跟踪参数提取 shortcode", () => {
    expect(
      parseShortcode("https://www.instagram.com/p/DV3C_jMkX06/?utm_source=ig_web_copy_link&evlk=x").shortcode,
    ).toBe("DV3C_jMkX06");
  });
  it("识别 reel", () => {
    expect(parseShortcode("https://www.instagram.com/reel/ABC123/").kind).toBe("reel");
  });
  it("非法域名报错", () => {
    expect(() => parseShortcode("https://example.com/p/abc/")).toThrow(ExtractError);
  });
  it("无 shortcode 报错", () => {
    expect(() => parseShortcode("https://www.instagram.com/")).toThrow(ExtractError);
  });
  it("embed 地址", () => {
    expect(embedUrl("X")).toBe("https://www.instagram.com/p/X/embed/captioned/");
  });
});
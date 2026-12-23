import { describe, it, expect } from "vitest";
import { fileIdOf, variantWidth, dedupeAndPick } from "../src/quality";

const efg = Buffer.from(JSON.stringify({ vencode_tag: "CAROUSEL_ITEM.xpidr.1440.sdr.regular_photo" })).toString("base64");
const u1440 = `https://scontent-phx1-1.cdninstagram.com/v/t51.82787-15/652196763_18438095950114081_2465268784931338286_n.jpg?stp=dst-jpg_e35_tt6&efg=${efg}`;
const u1080 = "https://scontent-phx1-1.cdninstagram.com/v/t51.82787-15/652196763_18438095950114081_2465268784931338286_n.jpg?stp=dst-jpg_e35_p1080x1080_sh2.08_tt6";
const u2 = "https://scontent-phx1-1.cdninstagram.com/v/t51.82787-15/651434911_18438095962114081_2941843014255281627_n.jpg?stp=dst-jpg_e35_tt6";

describe("quality", () => {
  it("fileId 提取", () => expect(fileIdOf(u1440)).toBe("652196763"));
  it("efg 解码宽度", () => expect(variantWidth(u1440)).toBe(1440));
  it("stp 回退宽度", () => expect(variantWidth(u1080)).toBe(1080));
  it("去重保序且选最大", () => {
    const picked = dedupeAndPick([u1440, u1080, u2]);
    expect(picked.map((p) => p.fileId)).toEqual(["652196763", "651434911"]);
    expect(picked[0].width).toBe(1440);
  });
});
#!/usr/bin/env node
import { parseArgs } from "node:util";
import { join } from "node:path";
import { homedir } from "node:os";
import { extractPost, ExtractError, SUGGESTIONS, parseShortcode } from "@ins/core";

const { values, positionals } = parseArgs({
  options: {
    out: { type: "string", default: join(homedir(), "INS图片素材") },
    sheet: { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
  allowPositionals: true,
});

if (values.help || positionals.length === 0) {
  console.log("用法: ins-extract <Instagram帖子链接> [--out 目录] [--sheet]");
  process.exit(values.help ? 0 : 1);
}

const url = positionals[0];
parseShortcode(url); // 校验链接
const outDir = values.out;

try {
  const result = await extractPost(url, {
    outDir,
    contactSheet: values.sheet,
    onProgress: (e) => console.log(`[${e.stage}] ${e.message}`),
  });
  console.log(`\n完成：${result.images.length} 张 → ${result.outDir}`);
  for (const im of result.images) console.log(`  ${im.file}  ${im.width}x${im.height}  ${im.bytes}B`);
  console.log(`作者：${result.meta.author ?? "未知"}｜源：${result.meta.sourceUrl}`);
  console.log("提示：图片版权归原作者，仅供个人参考，勿商用。");
} catch (e) {
  if (e instanceof ExtractError) {
    console.error(`错误[${e.code}]：${e.message}`);
    console.error(`建议：${e.suggestion ?? SUGGESTIONS[e.code]}`);
  } else {
    console.error("未知错误：", e);
  }
  process.exit(1);
}
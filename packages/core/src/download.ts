import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import { ExtractError } from "./errors";

export interface Verified {
  width: number;
  height: number;
  bytes: number;
}

/** 校验并原字节落盘：不重编码、不注入任何元数据 */
export async function saveVerified(buf: Buffer, dest: string): Promise<Verified> {
  const md = await sharp(buf).metadata();
  if (!md.width || !md.height) throw new ExtractError("PARSE_FAILED", "下载内容无法解码为图片");
  await writeFile(dest, buf);
  return { width: md.width, height: md.height, bytes: buf.length };
}
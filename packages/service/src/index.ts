import Fastify from "fastify";
import { z } from "zod";
import { readFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { spawn } from "node:child_process";
import { join, extname, dirname, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import {
  extractPost, parseShortcode, ExtractError, SUGGESTIONS,
  type ProgressEvent, type ExtractionResult,
} from "@ins/core";

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(HERE, "..", "public");
const PORT = Number(process.env.PORT ?? 8787);
const OUT_BASE = process.env.OUT_DIR ?? join(homedir(), "INS图片素材");

type Msg = { type: "progress" | "done" | "error"; data: unknown };

interface Task {
  id: string;
  url: string;
  status: "running" | "done" | "error";
  progress: ProgressEvent[];
  result?: ExtractionResult;
  error?: { code: string; message: string; suggestion: string };
  subs: Set<(m: Msg) => void>;
}

const tasks = new Map<string, Task>();
const thumbCache = new Map<string, Buffer>();
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
};

const bodySchema = z.object({ url: z.string().min(1) });
const broadcast = (t: Task, m: Msg): void => { for (const s of t.subs) s(m); };

export function buildServer() {
  const app = Fastify({ logger: false });

  app.post("/api/extract", async (req, reply) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "请求体需为 { url: string }" });
    let shortcode: string;
    try {
      shortcode = parseShortcode(parsed.data.url).shortcode;
    } catch (e) {
      const err = e as ExtractError;
      return reply.code(400).send({ error: err.message, code: err.code, suggestion: SUGGESTIONS[err.code] });
    }
    const task: Task = { id: randomUUID(), url: parsed.data.url, status: "running", progress: [], subs: new Set() };
    tasks.set(task.id, task);
    void extractPost(parsed.data.url, {
      outDir: OUT_BASE,
      contactSheet: false,
      onProgress: (e) => { task.progress.push(e); broadcast(task, { type: "progress", data: e }); },
    })
      .then((result) => {
        task.result = result;
        task.status = "done";
        broadcast(task, { type: "done", data: result });
      })
      .catch((e: unknown) => {
        const err = e instanceof ExtractError ? e : new ExtractError("PARSE_FAILED", String(e));
        task.error = { code: err.code, message: err.message, suggestion: err.suggestion ?? SUGGESTIONS[err.code] };
        task.status = "error";
        broadcast(task, { type: "error", data: task.error });
      });
    return reply.code(202).send({ taskId: task.id });
  });

  app.get("/api/tasks/:id", async (req, reply) => {
    const task = tasks.get((req.params as { id: string }).id);
    if (!task) return reply.code(404).send({ error: "任务不存在" });
    return task;
  });

  // SSE 推送：进度延迟从轮询的 ~400ms 降到毫秒级
  app.get("/api/tasks/:id/events", (req, reply) => {
    const task = tasks.get((req.params as { id: string }).id);
    if (!task) return reply.code(404).send({ error: "任务不存在" });
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const send = (m: Msg): void => { res.write(`data: ${JSON.stringify(m)}\n\n`); };
    for (const p of task.progress) send({ type: "progress", data: p });
    if (task.status === "done") { send({ type: "done", data: task.result }); res.end(); return; }
    if (task.status === "error") { send({ type: "error", data: task.error }); res.end(); return; }
    const sub = (m: Msg): void => {
      send(m);
      if (m.type !== "progress") { task.subs.delete(sub); res.end(); }
    };
    task.subs.add(sub);
    req.raw.on("close", () => { task.subs.delete(sub); });
  });

  const serveFile = async (path: string, reply: import("fastify").FastifyReply, cache: string) => {
    try {
      const buf = await readFile(path);
      return reply.header("Cache-Control", cache).type(MIME[extname(path)] ?? "application/octet-stream").send(buf);
    } catch {
      return reply.code(404).send({ error: "not found" });
    }
  };

  // 单文件首屏：HTML 内联 CSS/JS，一次请求即首绘
  app.get("/", (_req, reply) => serveFile(join(PUBLIC_DIR, "index.html"), reply, "no-cache"));

  const safeAbs = (rel: string): string | null => {
    const clean = normalize(rel).replace(/^(\.\.[/\\])+/, "");
    const abs = join(OUT_BASE, clean);
    return abs.startsWith(OUT_BASE) ? abs : null;
  };

  // 原图（预览灯箱用），长缓存
  app.get("/output/*", async (req, reply) => {
    const abs = safeAbs((req.params as { "*": string })["*"]);
    if (!abs) return reply.code(403).send({ error: "forbidden" });
    return serveFile(abs, reply, "public, max-age=31536000, immutable");
  });

  // 缩略图（网格用）：sharp 现缩 + 内存缓存，避免网格加载原图
  app.get("/thumb/*", async (req, reply) => {
    const rel = (req.params as { "*": string })["*"];
    const abs = safeAbs(rel);
    if (!abs) return reply.code(403).send({ error: "forbidden" });
    let buf = thumbCache.get(rel);
    if (!buf) {
      try {
        buf = await sharp(abs).resize(480, 480, { fit: "cover" }).jpeg({ quality: 80 }).toBuffer();
        thumbCache.set(rel, buf);
      } catch {
        return reply.code(404).send({ error: "not found" });
      }
    }
    return reply.header("Cache-Control", "public, max-age=31536000, immutable").type("image/jpeg").send(buf);
  });

  app.get("/api/config", async () => ({ outDir: OUT_BASE }));
  app.post("/api/open-folder", async () => {
    await mkdir(OUT_BASE, { recursive: true });
    spawn("open", [OUT_BASE], { detached: true, stdio: "ignore" }).unref();
    return { ok: true, outDir: OUT_BASE };
  });
  app.get("/bg.jpg", (_req, reply) => serveFile(join(PUBLIC_DIR, "bg.jpg"), reply, "public, max-age=31536000, immutable"));
  app.get("/folder-icon.png", (_req, reply) => serveFile(join(PUBLIC_DIR, "folder-icon.png"), reply, "public, max-age=31536000, immutable"));

  return app;
}

export async function startServer() {
  await mkdir(OUT_BASE, { recursive: true });
  const app = buildServer();
  await app.listen({ port: PORT, host: "127.0.0.1" });
  console.log(`GetInsPhoto service listening on http://127.0.0.1:${PORT}`);
  return app;
}

if (process.argv[1] && process.argv[1].endsWith("index.ts")) {
  startServer().catch((e) => { console.error(e); process.exit(1); });
}
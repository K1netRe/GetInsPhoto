# GetInsPhoto

轻量级 Instagram 公开帖图片提取工具（个人参考用途）。匿名提取公开图文帖轮播图，按"时间-博主前三字符-序号"命名落盘到 `~/INS图片素材`，保留作者署名与版权提示。

## 两个桌面壳
- **Tauri 轻量版（主路线，apps/desktop-tauri）**：Rust + 系统 WebView（mac WKWebView / win WebView2）内采集 + reqwest 下载 + JPEG SOF 校验 + IPC 推送 + canvas 缩略图。零 Node、零内置浏览器内核；mac 安装包约 9MB。
- **Electron 兜底版（apps/desktop）**：Node + Playwright + 本地 Fastify 服务 + 单文件 Web 界面。体积较大，作为系统 WebView 受限时的回退。

## 结构
- packages/core：提取核心（嵌入页采集、画质选择、下载校验、命名）
- packages/service：本地 Fastify 服务 + Web 界面（Electron 路线用）
- apps/cli：命令行入口
- apps/desktop：Electron 壳
- apps/desktop-tauri：Tauri 壳（Rust 后端 + ui/ 前端 + src/collect.js 采集脚本）
- docs/：分发改造方案 v2 与实现提示词

## 构建
- Tauri（mac）：需 Rust stable + Xcode/CLT；`cd apps/desktop-tauri && pnpm install && pnpm exec tauri build`
- Electron：`pnpm install && pnpm exec tsx packages/service/src/index.ts`（Web）或 `cd apps/desktop && pnpm exec electron .`
- 自检：Tauri 二进制带 `<帖子URL>` 参数做无头端到端自检；`--boot` 测启动。

## 合规
仅提取公开帖、匿名不登录；图片版权归原作者，仅供个人学习参考，勿商用；默认限速与有界重试；Reel 仅取封面。

## 已知边界
- IG 对本机 IP 间歇限流可致采集超时，重试即可；下载侧已用强制 IPv4 解析规避 IPv6 黑洞。
- mac 冷启动约 2s（含 WebKit 首载）；免签首启需右键打开或 xattr 去隔离（见 apps/desktop-tauri/README.md）。
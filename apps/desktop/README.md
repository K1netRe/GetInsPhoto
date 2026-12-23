# apps/desktop · Electron 桌面壳（已实现）

路线：Electron（纯 Node，无 Rust 依赖）。main 进程拉起本地 service（仅 127.0.0.1），
原生 BrowserWindow 加载 Web 界面；退出时按进程组回收 service（含 tsx 孙进程）。

## 运行
- 开发：`npx pnpm@9 exec electron .`（在 apps/desktop 目录）
- 冒烟：`npx pnpm@9 exec electron . --smoke`（加载后打印 SMOKE_OK 并退出）
- 打包：`npx pnpm@9 run pack`（electron-packager，darwin/arm64）
- 产物：`release/InsExtractor-darwin-arm64/InsExtractor.app`，双击或 `open` 启动

## 环境变量
- INS_PROJECT：项目根目录（默认本工作空间 ins-extractor）
- INS_NODE：node 可执行名（默认 node）
- PORT：服务端口（默认 8787）

## 契约落实
- startService：spawn node+tsx 拉起 packages/service，detached 进程组；就绪以 stdout "listening" 判定
- 端口被既有 service 占用时复用，不重复拉起
- rendererUrl：http://127.0.0.1:PORT/（即 service 托管的单文件界面）
- 退出回收：window-all-closed / before-quit → process.kill(-pid)

## 边界（如实说明）
- 本机专用壳：.app 内不含 Node 与项目源码，运行时依赖本机 Node 与 INS_PROJECT 指向的项目目录；
  属个人工具封装，非跨机分发安装包。换机需同步项目并设 INS_PROJECT。
- 未签名/未公证：首次打开可能需右键→打开 或 xattr 去除隔离属性。
- 备选 Tauri 路线未采用（需 Rust 工具链）。

> AI生成

## 安装位置（聚焦搜索可达）
- 已安装：/Applications/Ins 图片提取器.app（Spotlight 与启动台标准索引位置）
- 显示名：Ins 图片提取器（CFBundleDisplayName/CFBundleName 已设中文）
- 聚焦搜索关键词：Ins / 图片提取器 均可命中（mdfind 验证通过）
- release/ 仅为打包输出目录；安装后以 /Applications 副本为准
- 注意：CFBundleName 必须保持 InsExtractor（Electron 依此定位 Helper.app）；
  中文仅用于文件夹名与 CFBundleDisplayName，改 CFBundleName 会导致 "Unable to find helper app"。

> AI生成
- 修复：GUI 启动（聚焦/访达）PATH 精简导致找不到 node → main 现自动发现 node
  （PATH/Homebrew/nvm/volta/fnm/TeleAgent 运行时），并把 node 目录注入子进程 PATH；
  loadURL 失败时显示可读错误页而非崩溃。已用精简 PATH 复验 SMOKE_OK。

> AI生成

# GetInsPhoto（Tauri 轻量版）· 安装与初始化

面向个人用户。macOS 11+（WKWebView 系统自带）；Windows 10 1803+（WebView2，缺则约 2MB bootstrapper）。
零 Node、零内置浏览器内核；安装包目标 mac ≤15MB / win ≤10MB。

## 安装（macOS）
1. 下载 GetInsPhoto-<ver>-universal.dmg（或 .app.zip），核对 SHA256。
2. 打开 dmg，拖 GetInsPhoto.app 入 Applications。
3. 免签首启：右键 → 打开 → 仍打开；或终端：
   xattr -dr com.apple.quarantine "/Applications/GetInsPhoto.app"
4. 首启自检：自动创建 ~/INS图片素材、检端口/单实例；WKWebView 无需下载。
5. 粘贴链接提取；素材落 ~/INS图片素材（界面可改目录）。

## 安装（Windows，后续版本）
1. 下载 GetInsPhoto-<ver>-x64.exe，核对 SHA256。
2. SmartScreen：更多信息 → 仍要运行（未签名预期）。
3. nsis 安装；缺 WebView2 自动跑约 2MB bootstrapper。
4. 首启自检建 %USERPROFILE%\INS图片素材。

## 初始化 / 首启自检项
- 素材目录不存在则创建；config.json 存于 userData（outDir 可改）。
- 单实例锁：重复启动聚焦既有窗口。
- 退出回收：关闭即释放采集 webview 与下载任务，无残留进程。

## 合规
- 仅提取公开帖；匿名、不登录。图片版权归原作者，界面保留署名与"仅供个人参考、勿商用"提示。
- 默认请求限速、有界重试；Reel 仅取封面。

## 构建（开发侧）
- 需 Rust stable + Xcode/CLT（mac）；pnpm 装 @tauri-apps/cli。Windows 由 CI（windows-latest）原生构建 nsis 安装包。
- cd apps/desktop-tauri && pnpm exec tauri build（产物 target/release/bundle）。
- 体积/速度硬指标：mac ≤15MB、冷启动 ≤1.5s、首屏 ≤300ms、进度反馈 ≤50ms、内存 ≤150MB。

## 兜底
若系统 WebView 采集受 IG 限制，回退 Electron + 系统 Chrome CDP（约 90MB，不满足体积硬指标需另评审）。

> AI生成

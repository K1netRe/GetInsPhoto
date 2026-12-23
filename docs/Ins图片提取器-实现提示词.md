# 角色
你是一名资深 Node/TypeScript 工程师，为我构建一个本地运行的「Instagram 单帖图片提取」工具。

# 工作流约束（最高优先级）
1. 动手前先复述你对需求的理解，给出分层架构与实施计划，列出关键决策点，等我确认后再写代码。
2. 本期不封装桌面 APP：只交付核心库 + 本地服务 + CLI + 最小 Web 界面；桌面壳仅预留接口契约与说明，不实现。
3. 不过度设计：不做登录、不做批量、不引入数据库和云依赖。

# 背景：已实测验证的提取链路（按此实现，不要另辟蹊径）
目标：公开的 Instagram 图文帖（含多图轮播），匿名、不登录。
1. URL 规范化：剥离 utm_source 等跟踪参数，从 /p/{code}/ 或 /reel/{code}/ 提取 shortcode。
2. 不要直抓主站：匿名请求主页面会被 429 限流或撞登录墙；无头浏览器打开主页面同样撞硬登录墙。
3. 正确路线：用 Playwright Chromium 打开公开嵌入页 https://www.instagram.com/p/{shortcode}/embed/captioned/（无登录墙），等待渲染完成。
4. 轮播采集：
   - 总张数 = 嵌入页指示器 li 节点数量（程序化计数，不要靠截图目测）；
   - 点击 [aria-label="Next"] 或本地化文案「下一步」翻页，每次点击后等待约 1 秒懒加载；按钮消失即已到最后一张；
   - 图片地址双通道采集：DOM img[src] + performance.getEntriesByType("resource") 网络记录（按 CDN 媒体路径如 t51.82787-15 过滤）。部分轮播节点不暴露在 DOM/可访问性树中，网络记录是兜底事实来源；
   - 按 URL 文件名前导文件 ID 去重，保留轮播顺序。
5. 画质选择：同一图存在多个 stp 变体（如 dst-jpg_e35_tt6 为 1440 宽、p1080x1080 为 1080 宽），取宽度最大者；不要试图删除 stp 参数取"原图"——CDN 的 oh 签名通常拒绝改参，失败时回退到可用最大变体。
6. 下载：携带浏览器 UA 与 Referer: https://www.instagram.com/；CDN 链接有时效（oe 参数），采集后立即下载；遇 403/失效重新采集一次。
7. 保存：按轮播顺序将 CDN 字节原样写入 01.jpg…NN.jpg，不重编码、不注入任何元数据；同时产出 metadata.json（shortcode、作者、标题文案、源链接、每张分辨率/字节数/画质变体）。
8. 校验：用 sharp 逐张解码核对尺寸与字节；可选拼一张缩略联系表供顺序抽查。
9. Reel 视频帖：仅提取封面图，并在结果中明确说明该边界。

# 错误处理（显式失败，不静默）
分类报错：RATE_LIMITED / LOGIN_REQUIRED（私密或仅登录可见帖）/ NOT_FOUND / URL_EXPIRED / PARSE_FAILED，各附人类可读原因与建议；重试有界（≤2 次），不高频轮询。

# 架构（为桌面 APP 封装预留）
pnpm workspace + TypeScript strict：
- packages/core：纯提取逻辑，暴露 extractPost(url, opts): Promise<ExtractionResult>；抽象 BrowserDriver（Playwright 实现）、AuthProvider（匿名实现，预留 Cookie 注入接口）、QualityPolicy、ProgressReporter（事件流，供未来 UI 显示进度）。不依赖 HTTP/UI。
- packages/service：Fastify 本地服务，仅监听 127.0.0.1；POST /api/extract、GET /api/tasks/:id（进度/事件）、静态托管结果与最小 Web 界面（输入链接 → 进度 → 图片画廊 → 署名信息）。该 Web 界面即未来桌面壳的渲染层。
- apps/cli：命令行入口，直接调用 core。
- apps/desktop：仅占位，写接口契约与封装路线说明（Electron 或 Tauri 加载 service + Web UI），本期不实现。
- 输入校验用 zod；测试用 vitest。

# 扩展点（只留接口，不实现）
登录态 Cookie 注入（AuthProvider）、整账号批量下载（任务队列 + 限速调度）、画质策略配置。

# 验收标准
1. 实测 https://www.instagram.com/p/DV3C_jMkX06/ ：按序输出 5 张图、1440×1919、metadata 完整；
2. 另选一个公开轮播帖通过（通用性）；
3. 单测覆盖：URL 规范化、去重排序、画质选择；错误路径：无效链接、私密帖；
4. CLI 与 Web 界面均可用；服务仅监听本机。

# 合规与边界
仅供个人学习参考；metadata 保留作者署名，界面展示版权提示（图片版权归原作者，勿商用）；单浏览器上下文、顺序翻页、对目标站点友好。

> AI生成

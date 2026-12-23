// 桌面壳契约（占位，本期不实现）。封装时 Electron/Tauri 依此对接。
export interface DesktopShellContract {
  /** 启动本地服务子进程，返回就绪后的基地址 */
  startService(opts: { port: number; outDir: string }): Promise<{ baseUrl: string; stop: () => Promise<void> }>;
  /** 渲染层入口：加载 service 托管的单页界面 */
  rendererUrl(baseUrl: string): string;
}

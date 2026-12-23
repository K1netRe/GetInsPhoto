// 在隐藏 webview（远程 embed 页）内运行；通过自定义 scheme 导航把结果回传 Rust。
(async () => {
  const send = (kind, obj) => {
    location.href = "inscollect://" + kind + "?payload=" + encodeURIComponent(JSON.stringify(obj));
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const NEXT = '[aria-label="Next"], [aria-label="下一步"], [aria-label="Go to next"]';
  const MEDIA = /t51\.\d+-15/;
  const fileId = (u) => (u.match(/\/(\d+)_\d+_\d+_n\./) || [])[1] || null;
  const widthOf = (u) => {
    try {
      const q = new URL(u).searchParams;
      const stp = q.get("stp") || "";
      const size = stp.match(/[sp](\d+)x(\d+)/);
      if (size) return +size[1];
      const efg = q.get("efg");
      if (efg) {
        const tag = (JSON.parse(atob(efg)).vencode_tag || "");
        const w = tag.match(/xpidr\.(\d+)/);
        if (w) return +w[1];
      }
      if (stp.includes("_tt6")) return 1440;
    } catch (e) {}
    return 0;
  };
  await sleep(1500);
  const total = document.querySelectorAll("ul li").length;
  const urls = [];
  const seen = new Set();
  const grab = () => {
    const res = performance.getEntriesByType("resource").map((r) => r.name);
    const imgs = Array.from(document.querySelectorAll("img")).map((i) => i.src);
    for (const u of [...res, ...imgs]) {
      if (!MEDIA.test(u) || !fileId(u) || widthOf(u) < 640) continue;
      if (!seen.has(u)) { seen.add(u); urls.push(u); }
    }
  };
  grab();
  for (let i = 0; i < 30; i++) {
    const btn = document.querySelector(NEXT);
    if (!btn) break;
    btn.click();
    await sleep(1000);
    grab();
    send("progress", { stage: "collect", current: i + 1, total });
  }
  const author = Array.from(document.querySelectorAll("a"))
    .map((a) => (a.textContent || "").trim())
    .find((t) => /^[A-Za-z0-9._]{3,30}$/.test(t)) || "";
  send("result", { urls, total, author });
})();
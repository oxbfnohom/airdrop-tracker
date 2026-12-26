export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const db = (await import("./lib/db")).default;
    const { initLlmUsage } = await import("./lib/llm");
    initLlmUsage(db); // counter pemakaian LLM per hari (biar kelihatan hematnya)
    if (process.env.DISABLE_SCHEDULER === "1") {
      console.log("[scheduler] disabled via DISABLE_SCHEDULER=1 (local isolated mode)");
      if (process.env.DISABLE_TELEGRAM === "1") {
        console.log("[ws-bot] pollers disabled via DISABLE_TELEGRAM=1");
        return;
      }
      // Tetap aktifkan poller untuk bot pribadi milik user (selain token VPS global!)
      const { startAllWorkspaceBotPollers } = await import("./lib/workspaceBot");
      startAllWorkspaceBotPollers();
      return;
    }
    const { startScheduler } = await import("./lib/scheduler");
    startScheduler();
  }
}

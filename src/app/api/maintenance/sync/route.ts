import { NextResponse } from "next/server";
import { cleanupOldData } from "@/lib/news";
import { syncAllProjectsFromArchive } from "@/lib/taskSync";
import { requireAdminOrNotFound } from "@/lib/workspaceAuth";

/**
 * Bersihkan data di luar 3 grup Telegram terkunci & sinkronkan berita + gabungkan task
 * untuk seluruh garapan aktif dari 3 grup sumber.
 */
export async function POST() {
  const denied = await requireAdminOrNotFound();
  if (denied) return denied;
  try {
    cleanupOldData();
    const results = syncAllProjectsFromArchive({ pruneWrongNews: true, pruneWrongTasks: true });
    const newsAdded = results.reduce((n, r) => n + r.newsAdded, 0);
    const newsPruned = results.reduce((n, r) => n + r.newsPruned, 0);
    const tasksPruned = results.reduce((n, r) => n + r.tasksPruned, 0);
    const tasksAdded = results.reduce((n, r) => n + r.tasksAdded.length, 0);
    return NextResponse.json({
      ok: true,
      newsAdded,
      newsPruned,
      tasksPruned,
      tasksAdded,
      projects: results,
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message ?? "gagal" }, { status: 500 });
  }
}

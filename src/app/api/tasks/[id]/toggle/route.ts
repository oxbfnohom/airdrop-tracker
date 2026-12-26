import { NextResponse } from "next/server";
import db from "@/lib/db";
import { bumpGlobalStreak, toggleTask, updateProgressCard } from "@/lib/tracker";
import { ADMIN_WORKSPACE_ID, getCurrentWorkspaceId } from "@/lib/workspaceAuth";
import { updateWorkspaceProgressCard } from "@/lib/workspaceBot";

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const wsId = await getCurrentWorkspaceId();
  if (!wsId) return NextResponse.json({ error: "unauthorized", authRequired: true }, { status: 401 });

  const { id } = await ctx.params;
  const tid = Number(id);
  const owned = db
    .prepare(
      `SELECT t.id FROM tasks t JOIN projects p ON p.id = t.project_id
       WHERE t.id = ? AND p.workspace_id = ?`,
    )
    .get(tid, wsId);
  if (!owned) return NextResponse.json({ error: "not found" }, { status: 404 });

  const done = toggleTask(tid);
  bumpGlobalStreak(wsId);
  if (wsId === ADMIN_WORKSPACE_ID) void updateProgressCard();
  else void updateWorkspaceProgressCard(wsId);
  return NextResponse.json({ taskId: tid, doneToday: done });
}

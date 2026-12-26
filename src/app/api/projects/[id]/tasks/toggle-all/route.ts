import { NextResponse } from "next/server";
import db from "@/lib/db";
import { bumpGlobalStreak, setAllProjectTasks, updateProgressCard } from "@/lib/tracker";
import { ADMIN_WORKSPACE_ID, getCurrentWorkspaceId } from "@/lib/workspaceAuth";
import { updateWorkspaceProgressCard } from "@/lib/workspaceBot";

/** Ceklis semua atau batalkan semua misi pada 1 garapan sekaligus + sinkron kartu TG. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const wsId = await getCurrentWorkspaceId();
  if (!wsId) return NextResponse.json({ error: "unauthorized", authRequired: true }, { status: 401 });

  const { id } = await ctx.params;
  const projectId = Number(id);
  if (!projectId) {
    return NextResponse.json({ error: "project id tidak valid" }, { status: 400 });
  }
  const owned = db.prepare("SELECT id FROM projects WHERE id = ? AND workspace_id = ?").get(projectId, wsId);
  if (!owned) return NextResponse.json({ error: "not found" }, { status: 404 });

  const body = await req.json().catch(() => null);
  const done = Boolean(body?.done);
  const rawScope = body?.scope;
  const scope: "all" | "once" | "recurring" =
    rawScope === "once" || rawScope === "recurring" ? rawScope : "all";

  const { affected, total } = setAllProjectTasks(projectId, done, scope);
  bumpGlobalStreak(wsId);
  if (wsId === ADMIN_WORKSPACE_ID) void updateProgressCard();
  else void updateWorkspaceProgressCard(wsId);

  return NextResponse.json({ ok: true, done, affected, total });
}

import { NextResponse } from "next/server";
import db from "@/lib/db";
import { deepBackfillProject } from "@/lib/news";
import { invalidateTierIntelCache } from "@/lib/tierScore";
import { getCurrentWorkspaceId } from "@/lib/workspaceAuth";

/** Re-run deep scan for an existing project owned by this workspace. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const wsId = await getCurrentWorkspaceId();
  if (!wsId) return NextResponse.json({ error: "unauthorized", authRequired: true }, { status: 401 });
  const { id } = await ctx.params;
  const projectId = Number(id);
  if (!Number.isInteger(projectId) || projectId <= 0) return NextResponse.json({ error: "id wajib" }, { status: 400 });
  const owned = db.prepare("SELECT id FROM projects WHERE id = ? AND workspace_id = ?").get(projectId, wsId);
  if (!owned) return NextResponse.json({ error: "not found" }, { status: 404 });
  try {
    const r = await deepBackfillProject(projectId);
    invalidateTierIntelCache();
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    invalidateTierIntelCache();
    return NextResponse.json({ error: (e as Error).message ?? "gagal" }, { status: 500 });
  }
}

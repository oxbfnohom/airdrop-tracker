import { NextResponse } from "next/server";
import db from "@/lib/db";
import { getCurrentWorkspaceId } from "@/lib/workspaceAuth";

/** TGE radar scoped per workspace — auto-purges non-portfolio & expired events. */
export async function GET() {
  const wsId = await getCurrentWorkspaceId();
  if (!wsId) return NextResponse.json({ events: [], guest: true });

  db.prepare("DELETE FROM tge_events WHERE tge_date IS NOT NULL AND tge_date < date('now', 'localtime', '-1 day')").run();
  db.prepare(
    `DELETE FROM tge_events WHERE project_id IS NULL OR project_id NOT IN (SELECT id FROM projects WHERE status = 'active')`,
  ).run();

  const rows = db
    .prepare(
      `SELECT t.*, p.name AS project_name FROM tge_events t
       JOIN projects p ON p.id = t.project_id
       WHERE t.status = 'new' AND p.status = 'active' AND p.workspace_id = ?
       ORDER BY CASE WHEN t.tge_date IS NULL THEN 1 ELSE 0 END, t.tge_date ASC, t.id DESC
       LIMIT 100`,
    )
    .all(wsId);
  return NextResponse.json({ events: rows });
}

/** Dismiss a TGE event owned by this workspace. */
export async function DELETE(req: Request) {
  const wsId = await getCurrentWorkspaceId();
  if (!wsId) return NextResponse.json({ error: "unauthorized", authRequired: true }, { status: 401 });
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "id wajib" }, { status: 400 });
  db.prepare(
    `UPDATE tge_events SET status = 'dismissed'
     WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE workspace_id = ?)`,
  ).run(id, wsId);
  return NextResponse.json({ ok: true });
}

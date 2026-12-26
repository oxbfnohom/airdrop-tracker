import { NextResponse } from "next/server";
import db from "@/lib/db";
import { dismissRelatedOpportunities } from "@/lib/news";
import { sendMessage } from "@/lib/telegram";
import { ADMIN_WORKSPACE_ID, getCurrentWorkspaceId } from "@/lib/workspaceAuth";
import { notifyWorkspaceProjectStatus } from "@/lib/workspaceBot";

/** Escape HTML buat pesan TG. */
function escTg(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const ALLOWED = ["name", "url", "category", "chains", "status", "tge_date", "notes", "rss_url", "platform", "referral"];

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const wsId = await getCurrentWorkspaceId();
  if (!wsId) return NextResponse.json({ error: "unauthorized", authRequired: true }, { status: 401 });

  const { id } = await ctx.params;
  const pid = Number(id);
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "bad body" }, { status: 400 });

  const owned = db
    .prepare("SELECT id FROM projects WHERE id = ? AND workspace_id = ?")
    .get(pid, wsId);
  if (!owned) return NextResponse.json({ error: "not found" }, { status: 404 });

  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const k of ALLOWED) {
    if (k in body) {
      sets.push(`${k} = ?`);
      vals.push(k === "chains" && Array.isArray(body[k]) ? body[k].join(",") : body[k]);
    }
  }
  if (sets.length === 0) return NextResponse.json({ error: "tidak ada field valid" }, { status: 400 });

  vals.push(pid, wsId);
  db.prepare(`UPDATE projects SET ${sets.join(", ")} WHERE id = ? AND workspace_id = ?`).run(...vals);
  const project = db
    .prepare("SELECT * FROM projects WHERE id = ? AND workspace_id = ?")
    .get(pid, wsId) as { name: string; status: string; parent_id: number | null } | undefined;

  if (project && project.status !== "active" && wsId === ADMIN_WORKSPACE_ID) {
    dismissRelatedOpportunities(project.name, pid);
    if ("status" in body && project.parent_id !== null) {
      const parent = db.prepare("SELECT name FROM projects WHERE id = ?").get(Number(project.parent_id)) as { name: string } | undefined;
      const icon = project.status === "done" ? "✅" : "📦";
      void sendMessage(`${icon} <b>${escTg(project.name)}</b> <i>(ekosistem${parent ? ` dari ${escTg(parent.name)}` : ""})</i> ${project.status === "done" ? "selesai 🎉" : "diarsip"}`);
    }
  } else if (project && "status" in body && (project.status === "done" || project.status === "archived")) {
    void notifyWorkspaceProjectStatus(wsId, project.name, project.status);
  }
  return NextResponse.json({ project });
}

/** Bersihin semua data satu garapan (berita, TGE, task+log). */
function wipeProject(pid: number, wsId: number, name?: string) {
  db.prepare("DELETE FROM news_items WHERE project_id = ?").run(pid);
  db.prepare("DELETE FROM tge_events WHERE project_id = ?").run(pid);
  db.prepare("DELETE FROM tasks WHERE project_id = ?").run(pid);
  db.prepare("DELETE FROM projects WHERE id = ? AND workspace_id = ?").run(pid, wsId);
  if (name && wsId === ADMIN_WORKSPACE_ID) dismissRelatedOpportunities(name, pid);
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const wsId = await getCurrentWorkspaceId();
  if (!wsId) return NextResponse.json({ error: "unauthorized", authRequired: true }, { status: 401 });

  const { id } = await ctx.params;
  const pid = Number(id);
  const project = db
    .prepare("SELECT name, parent_id FROM projects WHERE id = ? AND workspace_id = ?")
    .get(pid, wsId) as { name: string; parent_id: number | null } | undefined;
  if (!project) return NextResponse.json({ error: "not found" }, { status: 404 });

  const kids = db
    .prepare("SELECT id, name FROM projects WHERE parent_id = ? AND workspace_id = ?")
    .all(pid, wsId) as Array<{ id: number; name: string }>;
  for (const k of kids) wipeProject(k.id, wsId, k.name);
  wipeProject(pid, wsId, project.name);
  db.prepare("DELETE FROM news_items WHERE project_id IS NULL").run();

  if (wsId === ADMIN_WORKSPACE_ID) {
    if (project.parent_id !== null) {
      void sendMessage(`🗑 <b>${escTg(project.name)}</b> <i>(ekosistem)</i> kehapus.`);
    } else if (kids.length > 0) {
      void sendMessage(`🗑 <b>${escTg(project.name)}</b> kehapus — ${kids.length} ekosistem ikut: <i>${escTg(kids.map((k) => k.name).join(", "))}</i>`);
    }
  } else {
    void notifyWorkspaceProjectStatus(wsId, project.name, "deleted");
  }
  return NextResponse.json({ ok: true });
}

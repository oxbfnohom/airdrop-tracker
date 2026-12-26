import { NextResponse } from "next/server";
import db from "@/lib/db";
import { getCurrentWorkspaceId, setSettingForWorkspace } from "@/lib/workspaceAuth";

/** Set (or clear with empty string) the Telegram channel watched for this project. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const wsId = await getCurrentWorkspaceId();
  if (!wsId) return NextResponse.json({ error: "unauthorized", authRequired: true }, { status: 401 });

  const { id } = await ctx.params;
  const pid = Number(id);
  const owned = db.prepare("SELECT id FROM projects WHERE id = ? AND workspace_id = ?").get(pid, wsId);
  if (!owned) return NextResponse.json({ error: "not found" }, { status: 404 });

  const body = await req.json().catch(() => null);
  const channel: string = (body?.channel ?? "").toString().trim().replace(/^https?:\/\/t\.me\/(s\/)?/, "").replace(/^@/, "");

  if (!channel) {
    setSettingForWorkspace(wsId, `tg_channel:${pid}`, null);
  } else {
    if (!/^[A-Za-z0-9_]{4,64}$/.test(channel)) {
      return NextResponse.json({ error: "nama channel tidak valid" }, { status: 400 });
    }
    setSettingForWorkspace(wsId, `tg_channel:${pid}`, channel);
  }
  return NextResponse.json({ ok: true, channel: channel || null });
}

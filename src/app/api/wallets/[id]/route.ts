import { NextResponse } from "next/server";
import db from "@/lib/db";
import { getCurrentWorkspaceId } from "@/lib/workspaceAuth";

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const wsId = await getCurrentWorkspaceId();
  if (!wsId) return NextResponse.json({ error: "unauthorized", authRequired: true }, { status: 401 });
  const { id } = await ctx.params;
  db.prepare("DELETE FROM wallets WHERE id = ? AND workspace_id = ?").run(Number(id), wsId);
  return NextResponse.json({ ok: true });
}

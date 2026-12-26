import { NextResponse } from "next/server";
import { getProjectView, getEcosystemKids } from "@/lib/tracker";
import { getCurrentWorkspaceId } from "@/lib/workspaceAuth";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const wsId = await getCurrentWorkspaceId();
  if (!wsId) return NextResponse.json({ error: "unauthorized", authRequired: true }, { status: 401 });
  const { id } = await ctx.params;
  const view = getProjectView(Number(id), wsId);
  if (!view) return NextResponse.json({ error: "not found" }, { status: 404 });
  const ecosystems = getEcosystemKids(Number(id), wsId);
  const parent = view.parent_id != null ? getProjectView(view.parent_id, wsId) : null;
  return NextResponse.json({ project: view, ecosystems, parent });
}

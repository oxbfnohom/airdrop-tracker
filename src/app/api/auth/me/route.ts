import { NextResponse } from "next/server";
import {
  countWorkspaceData,
  getCurrentSession,
  isLocalRequest,
  listWorkspaceSessions,
  toPublicWorkspace,
} from "@/lib/workspaceAuth";

export async function GET(req: Request) {
  const sess = await getCurrentSession();
  const localMode = process.env.ALLOW_LOCAL_DEMO_ADMIN === "1" && isLocalRequest(req);

  if (!sess) {
    return NextResponse.json({
      authenticated: false,
      workspace: null,
      stats: null,
      sessions: [],
      localMode,
    });
  }

  return NextResponse.json({
    authenticated: true,
    workspace: toPublicWorkspace(sess.workspace),
    stats: countWorkspaceData(sess.workspace.id),
    sessions: listWorkspaceSessions(sess.workspace.id, sess.tokenHash),
    localMode,
  });
}

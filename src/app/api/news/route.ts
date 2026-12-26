import { NextResponse } from "next/server";
import db from "@/lib/db";
import { isDuplicateNewsItem } from "@/lib/taskSync";
import { canonicalTgGroupLabel, isAllowedTgSource } from "@/lib/tgSources";
import { getCurrentWorkspaceId } from "@/lib/workspaceAuth";

interface NewsRow {
  id: number;
  project_id: number | null;
  project_name: string | null;
  source: string;
  title: string;
  url: string;
  body: string;
  category: string;
  important: number;
  day: string;
  created_at: string;
}

interface MergedNewsItem extends NewsRow {
  sources: Array<{ group: string; link: string }>;
}

/** News feed — scoped ke garapan aktif milik workspace user, sumber 3 grup Telegram terkunci, dedupe lintas grup, max 3 bulan. */
export async function GET(req: Request) {
  const wsId = await getCurrentWorkspaceId();
  if (!wsId) {
    return NextResponse.json({ items: [], guest: true });
  }
  const projectId = Number(new URL(req.url).searchParams.get("project_id") ?? 0);
  const raw = (
    projectId
      ? db
          .prepare(
            `SELECT n.*, p.name as project_name FROM news_items n
             JOIN projects p ON p.id = n.project_id AND p.workspace_id = ?
             WHERE n.project_id = ? AND n.day >= date('now', 'localtime', '-90 days')
             ORDER BY n.day DESC, n.id DESC LIMIT 200`,
          )
          .all(wsId, projectId)
      : db
          .prepare(
            `SELECT n.*, p.name as project_name FROM news_items n
             JOIN projects p ON p.id = n.project_id AND p.status = 'active' AND p.workspace_id = ?
             WHERE n.day >= date('now', 'localtime', '-90 days')
             ORDER BY n.day DESC, n.id DESC LIMIT 200`,
          )
          .all(wsId)
  ) as NewsRow[];

  const merged: MergedNewsItem[] = [];
  for (const n of raw) {
    if (!isAllowedTgSource(n.source)) continue;
    const group = canonicalTgGroupLabel(n.source);
    const existing = merged.find((m) => isDuplicateNewsItem(m, n, n.project_name));
    if (existing) {
      if (!existing.sources.some((s) => s.group.toLowerCase() === group.toLowerCase())) {
        existing.sources.push({ group, link: n.url });
      }
      if (n.important && !existing.important) existing.important = 1;
      if (existing.sources.length > 1) {
        existing.source = `tg:${existing.sources[0].group} (+${existing.sources.length - 1} grup)`;
      }
      continue;
    }
    merged.push({
      ...n,
      source: `tg:${group}`,
      sources: [{ group, link: n.url }],
    });
  }

  return NextResponse.json({ items: merged.slice(0, 100) });
}

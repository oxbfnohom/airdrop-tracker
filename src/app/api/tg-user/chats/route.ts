import { NextResponse } from "next/server";
import db from "@/lib/db";
import { ALLOWED_TG_GROUPS, ALLOWED_TG_SQL_IN, canonicalTgGroupLabel } from "@/lib/tgSources";
import { requireAdminOrNotFound } from "@/lib/workspaceAuth";

/**
 * Daftar 3 grup Telegram yang dikunci sebagai sumber resmi tracker
 * (Airdrop Finder, BANG PATENG | AIRDROP, AIRDROP ASC) + jumlah pesan terarsip.
 */
export async function GET() {
  const denied = await requireAdminOrNotFound();
  if (denied) return denied;
  const counts = new Map<string, number>();
  for (const r of db
    .prepare(
      `SELECT lower(chat) AS chat, COUNT(*) AS cnt FROM tg_messages
       WHERE lower(chat) IN (${ALLOWED_TG_SQL_IN})
       GROUP BY lower(chat)`,
    )
    .all() as Array<{ chat: string; cnt: number }>) {
    counts.set(r.chat, r.cnt);
  }
  return NextResponse.json({
    chats: ALLOWED_TG_GROUPS.map((g) => ({
      username: g.username,
      title: canonicalTgGroupLabel(g.username),
      messages: counts.get(g.username) ?? 0,
    })),
  });
}

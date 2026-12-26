import { NextResponse } from "next/server";
import db from "@/lib/db";
import {
  canonicalCampaignKey,
  cleanOpportunityName,
  isGenericHostName,
  isSharedHostUrl,
  isTgPostPermalink,
} from "@/lib/adoptOpp";
import { parseLink, ecoNameFromUrl } from "@/lib/parse";
import { enrichProject, llmConfigured } from "@/lib/enrich";
import { getDashboard, getProjectView, getWorkspaceCalendar, globalStreakAlive } from "@/lib/tracker";
import { deepBackfillProject } from "@/lib/news";
import { syncProjectFromArchive } from "@/lib/taskSync";
import { isAllowedTgSource } from "@/lib/tgSources";
import { findTrackedOppByUrl, invalidateTierIntelCache } from "@/lib/tierScore";
import { sendMessage } from "@/lib/telegram";
import { ADMIN_WORKSPACE_ID, getCurrentWorkspaceId } from "@/lib/workspaceAuth";
import { notifyWorkspaceProjectAdded, sendWorkspaceMessage } from "@/lib/workspaceBot";
import type { Enrichment } from "@/lib/types";

/** Escape HTML buat pesan TG biar nama/link berisi &<> gak merusak parse mode. */
function escTg(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const ALLOWED_STATUS = ["active", "archived", "done"];

export async function GET(req: Request) {
  const wsId = await getCurrentWorkspaceId();
  if (!wsId) {
    return NextResponse.json({
      projects: [],
      streak: 0,
      calendar: { days: {}, activeStreak: 0, bestActiveStreak: 0, totalActiveDays: 0 },
      guest: true,
    });
  }
  const status = new URL(req.url).searchParams.get("status") ?? "active";
  return NextResponse.json({
    projects: getDashboard(ALLOWED_STATUS.includes(status) ? status : "active", wsId),
    streak: globalStreakAlive(wsId),
    calendar: getWorkspaceCalendar(wsId),
    guest: false,
  });
}

export async function POST(req: Request) {
  const wsId = await getCurrentWorkspaceId();
  if (!wsId) {
    return NextResponse.json(
      { error: "Masukkan Bot Telegram dulu buat nyimpan garapan.", authRequired: true },
      { status: 401 },
    );
  }
  const body = await req.json().catch(() => null);
  const url: string = body?.url;
  if (!url || typeof url !== "string") {
    return NextResponse.json({ error: "url wajib diisi" }, { status: 400 });
  }

  const parsed = parseLink(url);
  const cat = body.category ?? parsed.category;

  // ekosistem: garapan di dalam garapan (khusus mainnet/testnet) — parent harus milik workspace ini
  let parentId: number | null = null;
  let parentRow: { id: number; name: string; category: string; parent_id: number | null; chains: string } | null = null;
  if (body?.parent_id) {
    parentRow = (db
      .prepare("SELECT id, name, category, parent_id, chains FROM projects WHERE id = ? AND workspace_id = ?")
      .get(Number(body.parent_id), wsId) ?? null) as { id: number; name: string; category: string; parent_id: number | null; chains: string } | null;
    if (!parentRow) return NextResponse.json({ error: "garapan induk gak ketemu" }, { status: 400 });
    if (parentRow.parent_id != null) return NextResponse.json({ error: "ekosistem cuma satu level — gak bisa di dalam ekosistem lain" }, { status: 400 });
    if (cat !== parentRow.category) return NextResponse.json({ error: `jenis ekosistem harus sama dengan induknya (${parentRow.category})` }, { status: 400 });
    parentId = parentRow.id;
  }

  // dedup per workspace: user A & user B sama-sama boleh garap project yang sama!
  // Pakai kunci kampanye kanonis bila ada (so genesis.dhorse.fun == dhorse.fun, tapi 2 Galxe quest berbeda tetap terpisah!)
  const normUrl = (u: string) => u.trim().replace(/\/+$/, "").toLowerCase();
  const parsedCampaignKey = canonicalCampaignKey(parsed.url);
  const dupe = (
    db.prepare("SELECT id, name, url FROM projects WHERE workspace_id = ?").all(wsId) as Array<{ id: number; name: string; url: string }>
  ).find((p) => {
    if (normUrl(p.url) === normUrl(parsed.url)) return true;
    if (parsedCampaignKey && canonicalCampaignKey(p.url) === parsedCampaignKey) return true;
    return false;
  });
  if (dupe) {
    return NextResponse.json({ error: `project ini udah ada: ${dupe.name}`, projectId: dupe.id }, { status: 409 });
  }

  // Guard ketat untuk pencocokan manual URL ke arsip 3 grup Telegram:
  // Pada host berbagi (galxe.com, guild.xyz, docs.google.com, web3.gate.com, t.me, superboard.xyz, github.com, dll.),
  // HANYA cocokkan jika canonicalCampaignKey PERSIS sama (mencegah project baru ketimpa nama project lain!).
  let matchedArchiveName = "";
  if (parentId === null && !body.name && !isTgPostPermalink(parsed.url)) {
    if (parsedCampaignKey) {
      const oppCandidates = db
        .prepare("SELECT name, title, url, source FROM opportunities WHERE url != '' ORDER BY created_at DESC LIMIT 400")
        .all() as Array<{ name: string; title: string; url: string; source: string }>;
      const exactOpp = oppCandidates.find(
        (o) => isAllowedTgSource(o.source) && canonicalCampaignKey(o.url) === parsedCampaignKey,
      );
      if (exactOpp) {
        const cleaned = cleanOpportunityName(exactOpp.name, exactOpp.title, exactOpp.url);
        if (cleaned && !isGenericHostName(cleaned)) matchedArchiveName = cleaned;
      }
    }
    if (!matchedArchiveName && !isSharedHostUrl(parsed.url)) {
      const matched = findTrackedOppByUrl(parsed.url);
      if (matched?.name) {
        const cleaned = cleanOpportunityName(matched.name, "", parsed.url);
        if (cleaned && !isGenericHostName(cleaned)) matchedArchiveName = cleaned;
      }
    }
  }

  const cleanedParsedName = cleanOpportunityName(parsed.name, "", parsed.url);
  const defaultName =
    parentId !== null && parentRow
      ? ecoNameFromUrl(parsed.url, parentRow.name)
      : matchedArchiveName || cleanedParsedName || parsed.name;
  const finalName = ((body.name as string)?.trim() || defaultName).trim();

  const info = db
    .prepare(
      "INSERT INTO projects (workspace_id, name, url, platform, category, chains, notes, parent_id) VALUES (?,?,?,?,?,?,?,?)",
    )
    .run(
      wsId,
      finalName,
      parsed.url,
      parsed.platform,
      cat,
      // anak warisi chain induknya biar konteksnya nyambung
      parentId !== null
        ? (db.prepare("SELECT chains FROM projects WHERE id = ? AND workspace_id = ?").get(Number(parentId), wsId) as { chains: string }).chains
        : Array.isArray(body.chains) ? body.chains.join(",") : parsed.chains.join(","),
      (body.notes as string) || "",
      parentId,
    );

  const projectId = Number(info.lastInsertRowid);

  // TG: ekosistem baru dikabarin ke bot pemilik workspace (jangan bocor ke bot global Boss!)
  if (parentId !== null && parentRow) {
    const ecoMsg = `🧩 <b>${escTg(finalName)}</b> masuk ekosistem <b>${escTg(parentRow.name)}</b>\n🔗 ${escTg(parsed.url)}`;
    if (wsId === ADMIN_WORKSPACE_ID) {
      void sendMessage(ecoMsg);
    } else {
      void sendWorkspaceMessage(wsId, ecoMsg);
    }
  }

  // Langsung tarik & gabungkan berita + task dari 3 grup Telegram terkunci (terverifikasi, dedupe lintas 3 grup); kalau belum ada, pasang placeholder daily task
  const synced =
    parentId === null
      ? syncProjectFromArchive(projectId, { pruneWrongNews: true, pruneWrongTasks: true, maxTasks: 8 })
      : { tasksAdded: [], newsAdded: 0, newsPruned: 0, tasksPruned: 0 };
  if (synced.tasksAdded.length === 0) {
    db.prepare("INSERT INTO tasks (project_id, title, freq, source) VALUES (?, 'Daily task', 'daily', '')").run(projectId);
  }
  invalidateTierIntelCache();

  // Kirim notif garapan baru + kartu progres ke bot Telegram pribadi milik workspace ini
  if (parentId === null) {
    void notifyWorkspaceProjectAdded(wsId, finalName, cat, parsed.url, synced.tasksAdded, "manual");
  }

  if (llmConfigured() && parentId === null) {
    // fire-and-forget: enrich in background, card shows "researching" meanwhile.
    // ekosistem ditaruh manual oleh user — gak perlu diriset ulang namanya
    void enrichProject(parsed.url, finalName)
      .then((e: Enrichment | null) => {
        if (e) {
          const safeEnrichedName = e.name && !isGenericHostName(e.name) ? e.name.trim() : finalName;
          db.prepare("UPDATE projects SET enrichment = ?, name = ? WHERE id = ? AND name = ?").run(
            JSON.stringify(e),
            safeEnrichedName,
            projectId,
            finalName,
          );
          invalidateTierIntelCache();
        }
      })
      .then(() => backfillDeep(projectId))
      .catch((e: unknown) => console.error("[enrich] route background error:", e));
  }

  const view = getProjectView(projectId, wsId);
  const project = view ?? db.prepare("SELECT * FROM projects WHERE id = ? AND workspace_id = ?").get(projectId, wsId);
  return NextResponse.json(
    {
      project,
      trackedGroups: view?.oppSources ?? [],
      tasksAdded: synced.tasksAdded,
    },
    { status: 201 },
  );
}
async function backfillDeep(projectId: number) {
  try {
    const r = await deepBackfillProject(projectId);
    console.log(`[deep-backfill] project ${projectId}: +${r.news} news, +${r.missions} missions`);
  } catch (e) {
    console.error("[deep-backfill] failed:", e);
  }
}

import { NextResponse } from "next/server";
import db from "@/lib/db";
import {
  brandNormKey,
  canonicalCampaignKey,
  cleanOpportunityName,
  isGenericHostName,
  isRecapOrDigestText,
  isTgPostPermalink,
  isWeakProjectUrl,
  resolveBestOpportunityUrl,
} from "@/lib/adoptOpp";
import { classifyOpportunity } from "@/lib/classify";
import { isClosedOrNoAirdrop } from "@/lib/taskSync";
import { canonicalTgGroupLabel, isAllowedTgSource } from "@/lib/tgSources";
import { computeCompositeTier, detectInstantMoney, scanTg3GroupIntel } from "@/lib/tierScore";
import { ADMIN_WORKSPACE_ID, getCurrentWorkspaceId } from "@/lib/workspaceAuth";

interface OppRow {
  id: number;
  source: string;
  title: string;
  name: string;
  url: string;
  body: string;
  tier: string;
  reasons: string;
  effort: string;
  link: string;
  created_at: string;
  funding: string;
  tokenomics: string;
  x_followers: string;
  quest_type: string;
  adopted_name: string | null;
}

const TIER_RANK: Record<string, number> = { S: 0, A: 1, B: 2, C: 3 };

interface MergedOppCard {
  ids: number[];
  name: string;
  title: string;
  body: string;
  url: string;
  tier: string;
  tierReason: string;
  tgReplies: number;
  effort: string;
  reasons: string;
  questType: string;
  funding: string;
  tokenomics: string;
  x_followers: string;
  sources: Array<{ group: string; link: string; date: string }>;
  firstShare: { group: string; link: string; date: string } | null;
  mentions: number;
  created_at: string;
  adopted_name: string | null;
  /** internal metadata for fast per-workspace filtering */
  _hasNew?: boolean;
  _hasActive?: boolean;
  _projectId?: number | null;
}

interface CachedOppResponse {
  sig: string;
  ts: number;
  data: { opportunities: MergedOppCard[]; perDay: Record<string, number> };
}
const OPP_CACHE_TTL_MS = 5 * 60_000;
const oppResponseCache = new Map<string, CachedOppResponse>();
let oppRebuildInFlight = false;

function getOppGlobalSignature(): string {
  const oStat = db
    .prepare(
      `SELECT COUNT(*) AS c, COALESCE(MAX(id),0) AS m,
              SUM(CASE WHEN status='new' THEN 1 ELSE 0 END) AS n,
              SUM(CASE WHEN status='dismissed' THEN 1 ELSE 0 END) AS d
       FROM opportunities`,
    )
    .get() as { c: number; m: number; n: number; d: number };
  return `${oStat.c}:${oStat.m}:${oStat.n}:${oStat.d}`;
}

function stripInternal(cards: MergedOppCard[], adoptedByProj?: Map<number, string>): unknown[] {
  return cards.map((c) => {
    const adopted_name =
      adoptedByProj && c._projectId ? (adoptedByProj.get(c._projectId) ?? null) : null;
    return {
      ids: c.ids,
      name: c.name,
      title: c.title,
      body: c.body,
      url: c.url,
      tier: c.tier,
      tierReason: c.tierReason,
      tgReplies: c.tgReplies,
      effort: c.effort,
      reasons: c.reasons,
      questType: c.questType,
      funding: c.funding,
      tokenomics: c.tokenomics,
      x_followers: c.x_followers,
      sources: c.sources,
      firstShare: c.firstShare,
      mentions: c.mentions,
      created_at: c.created_at,
      adopted_name,
    };
  });
}

function buildAllMergedSnapshot(sig: string): { opportunities: MergedOppCard[]; perDay: Record<string, number> } {
  const hit = oppResponseCache.get("master");
  if (hit && hit.sig === sig && Date.now() - hit.ts < OPP_CACHE_TTL_MS) {
    return hit.data;
  }
  // Stale-while-revalidate: jika sudah ada cache master lama dan belum terlalu basi (<20 mnt),
  // kembalikan langsung dalam ~15ms dan jadwalkan rebuild di background tanpa membekukan user!
  if (hit && Date.now() - hit.ts < 20 * 60_000) {
    if (!oppRebuildInFlight) {
      oppRebuildInFlight = true;
      setTimeout(() => {
        try {
          computeAndCacheMaster(getOppGlobalSignature());
        } finally {
          oppRebuildInFlight = false;
        }
      }, 20);
    }
    return hit.data;
  }
  return computeAndCacheMaster(sig);
}

function computeAndCacheMaster(sig: string): { opportunities: MergedOppCard[]; perDay: Record<string, number> } {

  const rawRows = db
    .prepare(
      `SELECT o.*, NULL AS adopted_name FROM opportunities o
       WHERE o.created_at >= datetime('now', '-120 days')
       ORDER BY o.created_at DESC, CASE o.tier WHEN 'S' THEN 0 WHEN 'A' THEN 1 WHEN 'B' THEN 2 ELSE 3 END
       LIMIT 1500`,
    )
    .all() as Array<OppRow & { status?: string; project_id?: number | null }>;

  // Kunci ketat: HANYA peluang dari 3 grup TG terkunci, BUKAN daily recap / multi-project digest / closed / mobile-only / nama grup mentah
  const mobileOnlyRe =
    /\b(play\.google\.com\/store|apps\.apple\.com|testflight\.apple\.com|\.apk\b|download\s+(?:the\s+)?app\b|download\s+(?:the\s+)?(?:app|apk)\s+(?:on|from)\s+(?:play\s*store|app\s*store|android|ios)|mobile[\s-]+only|android[\s-]+only|ios[\s-]+only|khusus\s+(?:hp|android|ios)|hp\s+doang)\b/i;
  const rows = rawRows.filter((o) => {
    if (!isAllowedTgSource(o.source)) return false;
    if (isRecapOrDigestText(o.title) || isRecapOrDigestText(o.body)) return false;
    if (isClosedOrNoAirdrop(o.title) || isClosedOrNoAirdrop(o.body)) return false;
    if (mobileOnlyRe.test(o.url || "") || mobileOnlyRe.test(o.title || "") || mobileOnlyRe.test(o.body || "")) return false;
    if (isGenericHostName(o.name) && (!o.url || isTgPostPermalink(o.url))) return false;
    return true;
  });

  // peluang masuk per hari (7 hari terakhir) — buat grafik aktivitas, gak ngaruh ke kartu
  const perDay: Record<string, number> = {};
  for (const r of db
    .prepare(
      `SELECT substr(datetime(created_at, 'localtime'), 1, 10) d, COUNT(*) c FROM opportunities
       WHERE created_at >= datetime('now', '-7 days') GROUP BY d`,
    )
    .all() as Array<{ d: string; c: number }>) {
    perDay[r.d] = r.c;
  }

  // Pass 1: resolusi URL terbaik & nama bersih per baris, lalu kelompokkan UTAMA berdasarkan canonicalCampaignKey(url)
  interface EnrichedRow {
    row: OppRow;
    cleanName: string;
    resolvedUrl: string;
    campaignKey: string;
    brandKey: string;
    domainStem: string;
  }

  const SHARED_PLATFORM_SUFFIXES = ["typeform.com", "lovable.app"];
  const isSharedPlatformCampaignUrl = (rawUrl: string): string | null => {
    const s = (rawUrl ?? "").trim();
    if (!s) return null;
    try {
      const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
      const h = u.hostname.toLowerCase().replace(/^www\./, "");
      if (!SHARED_PLATFORM_SUFFIXES.some((sfx) => h === sfx || h.endsWith(`.${sfx}`))) return null;
      const p = u.pathname.replace(/\/+$/, "").toLowerCase();
      return p && p !== "/" ? `host:${h}${p}` : h !== "typeform.com" && h !== "lovable.app" ? `host:${h}` : "";
    } catch {
      return null;
    }
  };

  const extractDomainStem = (campaignKey: string): string => {
    if (!campaignKey.startsWith("domain:")) return "";
    const host = campaignKey.slice("domain:".length);
    if (SHARED_PLATFORM_SUFFIXES.some((sfx) => host === sfx || host.endsWith(`.${sfx}`))) return "";
    const stem = host.split(".")[0] ?? "";
    return stem.length >= 4 ? stem : "";
  };

  const enriched: EnrichedRow[] = rows.map((o) => {
    const resolvedUrl = resolveBestOpportunityUrl({
      urls: [o.url],
      bodies: [o.title, o.body],
      name: o.name,
      followArchiveContext: isTgPostPermalink(o.url) || !o.url,
    });
    const cleanName = cleanOpportunityName(o.name, o.title, resolvedUrl || o.url);
    const sharedPlatformKey = isSharedPlatformCampaignUrl(resolvedUrl);
    const campaignKey = sharedPlatformKey !== null ? sharedPlatformKey : canonicalCampaignKey(resolvedUrl);
    return {
      row: o,
      cleanName,
      resolvedUrl,
      campaignKey,
      brandKey: brandNormKey(cleanName),
      domainStem: extractDomainStem(campaignKey),
    };
  });

  const groups = new Map<string, EnrichedRow[]>();
  const brandToGroupKey = new Map<string, string>();
  const stemToGroupKey = new Map<string, string>();

  // Urutkan yang punya canonicalCampaignKey dulu supaya baris tanpa URL / URL lemah bisa ikut gabung ke grup URL yang tepat
  const ordered = [...enriched].sort((a, b) => Number(Boolean(b.campaignKey)) - Number(Boolean(a.campaignKey)));
  for (const item of ordered) {
    let groupKey = "";
    if (item.campaignKey) {
      groupKey = `url:${item.campaignKey}`;
      // Cegah dua kartu untuk brand identik walau beda campaign sub-link di project yang sama
      // (contoh: app.foo.xyz vs galxe.com/quest/Foo/abc — tapi jangan gabung domain khusus yang jelas berbeda seperti titan.exchange vs titanx.cc!)
      if (!groups.has(groupKey) && item.brandKey) {
        const existingKey = brandToGroupKey.get(item.brandKey);
        if (existingKey && existingKey.startsWith("url:")) {
          const existingItems = groups.get(existingKey) ?? [];
          const existingCampaign = existingItems[0]?.campaignKey ?? "";
          const bothDedicatedDomains =
            (item.campaignKey.startsWith("domain:") || item.campaignKey.startsWith("host:")) &&
            (existingCampaign.startsWith("domain:") || existingCampaign.startsWith("host:"));
          if (!bothDedicatedDomains) {
            groupKey = existingKey;
          }
        }
      }
      if (item.brandKey && !brandToGroupKey.has(item.brandKey)) {
        brandToGroupKey.set(item.brandKey, groupKey);
      }
      if (item.domainStem && !stemToGroupKey.has(item.domainStem)) {
        stemToGroupKey.set(item.domainStem, groupKey);
      }
    } else if (item.brandKey) {
      const firstToken = item.brandKey.split(" ")[0] ?? "";
      groupKey =
        brandToGroupKey.get(item.brandKey) ??
        (firstToken.length >= 4 ? stemToGroupKey.get(firstToken) : undefined) ??
        `brand:${item.brandKey}`;
      if (!brandToGroupKey.has(item.brandKey)) {
        brandToGroupKey.set(item.brandKey, groupKey);
      }
    } else {
      groupKey = `row:${item.row.id}`;
    }
    const list = groups.get(groupKey) ?? [];
    list.push(item);
    groups.set(groupKey, list);
  }

  const merged = [...groups.values()].map((items) => {
    // perwakilan kartu = tier terbaik, punya URL asli, punya sinyal funding/alasan, terbaru
    const qualityScore = (i: EnrichedRow) =>
      (i.resolvedUrl && !isWeakProjectUrl(i.resolvedUrl) ? 4 : 0) +
      (i.row.funding && i.row.funding.trim() && i.row.funding.trim().toLowerCase() !== "unknown" ? 2 : 0) +
      (i.row.reasons && i.row.reasons.trim() ? 1 : 0);
    const sortedItems = [...items].sort(
      (a, b) =>
        (TIER_RANK[a.row.tier] ?? 9) - (TIER_RANK[b.row.tier] ?? 9) ||
        qualityScore(b) - qualityScore(a) ||
        b.row.created_at.localeCompare(a.row.created_at),
    );
    const bestItem = sortedItems[0];
    const best = bestItem.row;
    const list = sortedItems.map((i) => i.row);

    // Nama terbaik: utamakan nama bersih non-generik yang muncul di grup
    const displayName =
      sortedItems.find((i) => i.cleanName && !isGenericHostName(i.cleanName))?.cleanName ||
      bestItem.cleanName ||
      best.title.slice(0, 60);

    // URL terbaik dari seluruh sibling post (tolak TG post permalink!)
    const bestUrl = resolveBestOpportunityUrl({
      urls: sortedItems.map((i) => i.resolvedUrl || i.row.url),
      bodies: sortedItems.flatMap((i) => [i.row.title, i.row.body]),
      name: displayName,
      followArchiveContext: true,
    });

    // sumber unik per grup — utamakan link pesan asli dari tabel opportunities dulu!
    const directByChat = new Map<string, { group: string; link: string; date: string }>();
    for (const o of [...list].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
      const chat = o.source.replace(/^tg:/, "").toLowerCase();
      if (!directByChat.has(chat)) {
        directByChat.set(chat, { group: canonicalTgGroupLabel(chat), link: o.link, date: o.created_at });
      }
    }

    // Scan arsip 3 grup HANYA jika URL valid atau brand kuat (cegah false-positive funding/X/komentar!)
    const hasStrongIdentity = !isWeakProjectUrl(bestUrl) || (!isGenericHostName(displayName) && brandNormKey(displayName).length >= 4);
    const tgStats = hasStrongIdentity
      ? scanTg3GroupIntel({ name: displayName, url: bestUrl })
      : {
          groups: [],
          groupsCount: 0,
          totalMsgs: 0,
          totalReplies: 0,
          totalReactions: 0,
          detectedFunding: "",
          detectedX: "",
        };

    const byChat = new Map(directByChat);
    for (const g of tgStats.groups) {
      if (!byChat.has(g.username)) {
        byChat.set(g.username, { group: g.group, link: g.link, date: g.firstDate || best.created_at });
      }
    }
    const directSources = [...directByChat.values()].sort((a, b) => a.date.localeCompare(b.date));
    const extraSources = [...byChat.values()]
      .filter((s) => !directSources.some((d) => d.group === s.group))
      .sort((a, b) => a.date.localeCompare(b.date));
    // firstShare selalu menunjuk pesan asli dari kartu peluang ini (tidak pernah tertimpa pesan grup lain yang lebih lama tapi salah match!)
    const sources = [...directSources, ...extraSources];

    // funding/tokenomics/followers: ambil yang paling informatif dari grup yang sama + arsip terverifikasi
    const pick = (...vals: Array<string | null | undefined>) =>
      vals.find((v) => v && v.trim() && v.trim().toLowerCase() !== "unknown") || "";

    const rawFunding = pick(...list.map((o) => o.funding), hasStrongIdentity ? tgStats.detectedFunding : "");
    const rawTokenomics = pick(...list.map((o) => o.tokenomics));
    const rawX = pick(...list.map((o) => o.x_followers), hasStrongIdentity ? tgStats.detectedX : "");
    const bestReasons = pick(...list.map((o) => o.reasons));

    // jenis garapan: pakai unified classifier atas gabungan sinyal terbaik biar akurat 100%
    const combinedBody = list.map((o) => `${o.title}\n${o.body}`).join("\n");
    const combinedReasons = list.map((o) => o.reasons).filter(Boolean).join(" ");
    const storedType = list.find((o) => o.quest_type && o.quest_type !== "other")?.quest_type ?? null;
    const qType = classifyOpportunity({
      name: displayName,
      title: best.title,
      body: combinedBody,
      url: bestUrl,
      reasons: combinedReasons,
      llmType: storedType,
    });

    // Kejelasan airdrop: ada link garapan valid + info reward/task/eligibility/testnet/mint/waitlist
    const hasActionUrl = Boolean(bestUrl && !isTgPostPermalink(bestUrl) && /^https?:\/\//i.test(bestUrl));
    const hasAirdropInfo =
      /\b(reward|points?|token|eligib|claim|register|task|quest|mint|testnet|mainnet|waitlist|whitelist|faucet|badge|airdrop|submit|invite|referral|xp)\b/i.test(
        `${best.title}\n${combinedBody}`,
      );
    const hasClearAirdrop = hasActionUrl && (hasAirdropInfo || Boolean(rawFunding) || Boolean(rawTokenomics));
    const hasInstantMoney = detectInstantMoney(`${displayName}\n${best.title}\n${combinedBody}`);

    // Penilaian TIER komposit: Instant Money -> Tier S, plus Komentar 3 Grup + Kejelasan Airdrop + Funding + X
    const scored = computeCompositeTier({
      funding: rawFunding,
      tokenomics: rawTokenomics,
      xFollowers: rawX,
      hasClearAirdrop,
      hasInstantMoney,
      tgStats,
      category: qType,
      llmTier: best.tier,
    });

    const displayReasons =
      !bestReasons || /Saran otomatis dari keyword|Sinyal otomatis dari 3 grup/i.test(bestReasons)
        ? scored.reason
        : bestReasons;

    const listTyped = list as Array<OppRow & { status?: string; project_id?: number | null }>;
    const bestTyped = best as OppRow & { status?: string; project_id?: number | null };
    return {
      ids: list.map((o) => o.id),
      name: displayName,
      title: best.title,
      body: "",
      url: bestUrl,
      tier: scored.tier,
      tierReason: scored.reason,
      tgReplies: tgStats.totalReplies,
      effort: best.effort,
      reasons: displayReasons,
      questType: qType,
      funding: scored.signals.funding,
      tokenomics: rawTokenomics,
      x_followers: scored.signals.xFollowers,
      sources,
      // link pertama yang bahas project ini — share asli, bisa diteken langsung
      firstShare: sources[0] ?? null,
      mentions: Math.max(list.length, tgStats.totalMsgs),
      created_at: best.created_at,
      adopted_name: null,
      _hasNew: listTyped.some((o) => o.status === "new"),
      _hasActive: listTyped.some((o) => o.status === "new" || o.status === "adopted"),
      _projectId: bestTyped.project_id ?? null,
    };
  });

  merged.sort(
    (a, b) =>
      b.created_at.localeCompare(a.created_at) ||
      (TIER_RANK[a.tier] ?? 9) - (TIER_RANK[b.tier] ?? 9) ||
      (b.tgReplies ?? 0) - (a.tgReplies ?? 0),
  );

  const payload = { opportunities: merged, perDay };
  oppResponseCache.set("master", { sig, ts: Date.now(), data: payload });
  return payload;
}

/**
 * Peluang di-GABUNG per project dari 1 cache master bersama (semua user & guest berbagi hasil komputasi!).
 * Isolasi per-workspace tetap ketat: filter workspace_opps & adopted_name dihitung <1ms per request.
 */
export async function GET(req: Request) {
  const all = new URL(req.url).searchParams.get("all") === "1";
  const wsId = await getCurrentWorkspaceId();
  const sig = getOppGlobalSignature();
  const master = buildAllMergedSnapshot(sig);

  let dismissedSet: Set<number> | null = null;
  let adoptedByProj: Map<number, string> | undefined;

  if (wsId) {
    if (!all) {
      const wsOpps = db
        .prepare("SELECT opp_id FROM workspace_opps WHERE workspace_id = ?")
        .all(wsId) as Array<{ opp_id: number }>;
      if (wsOpps.length > 0) {
        dismissedSet = new Set(wsOpps.map((r) => r.opp_id));
      }
    }
    if (all || wsId === ADMIN_WORKSPACE_ID) {
      const wsProjs = db
        .prepare("SELECT id, name FROM projects WHERE workspace_id = ?")
        .all(wsId) as Array<{ id: number; name: string }>;
      if (wsProjs.length > 0) {
        adoptedByProj = new Map(wsProjs.map((p) => [p.id, p.name]));
      }
    }
  }

  let filtered = master.opportunities;
  if (!all) {
    if (!wsId) {
      filtered = filtered.filter((c) => c._hasActive);
    } else if (wsId === ADMIN_WORKSPACE_ID) {
      filtered = filtered.filter((c) => c._hasNew && (!dismissedSet || c.ids.some((id) => !dismissedSet.has(id))));
    } else if (dismissedSet) {
      filtered = filtered.filter((c) => c.ids.some((id) => !dismissedSet.has(id)));
    }
  }

  return NextResponse.json(
    {
      opportunities: stripInternal(filtered, adoptedByProj),
      perDay: master.perDay,
    },
    { headers: { "Cache-Control": "private, max-age=30, stale-while-revalidate=120" } },
  );
}

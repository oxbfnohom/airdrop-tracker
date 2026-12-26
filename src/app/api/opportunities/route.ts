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

interface CachedOppResponse {
  sig: string;
  ts: number;
  data: { opportunities: unknown[]; perDay: Record<string, number> };
}
const OPP_CACHE_TTL_MS = 60_000;
const oppResponseCache = new Map<string, CachedOppResponse>();

function getOppDbSignature(wsId: number | null): string {
  const oStat = db
    .prepare(
      `SELECT COUNT(*) AS c, COALESCE(MAX(id),0) AS m,
              SUM(CASE WHEN status='new' THEN 1 ELSE 0 END) AS n,
              SUM(CASE WHEN status='dismissed' THEN 1 ELSE 0 END) AS d
       FROM opportunities`,
    )
    .get() as { c: number; m: number; n: number; d: number };
  const tStat = db.prepare("SELECT COALESCE(MAX(id),0) AS m FROM tg_messages").get() as { m: number };
  const wStat = wsId
    ? (db
        .prepare("SELECT COUNT(*) AS c, COALESCE(MAX(opp_id),0) AS m FROM workspace_opps WHERE workspace_id = ?")
        .get(wsId) as { c: number; m: number })
    : { c: 0, m: 0 };
  return `${oStat.c}:${oStat.m}:${oStat.n}:${oStat.d}:${tStat.m}:${wStat.c}:${wStat.m}`;
}

/**
 * Peluang di-GABUNG per project: satu kartu = satu garapan, semua grup yang bahas
 * jadi daftar link telegram. Grouping UTAMA pakai kunci URL/kampanye kanonis agar
 * 2 project berbeda yang sama-sama diawali "New"/"Update"/"Claim" TIDAK pernah ketuker!
 */
export async function GET(req: Request) {
  const all = new URL(req.url).searchParams.get("all") === "1";
  const wsId = await getCurrentWorkspaceId();
  const cacheKey = `${all ? "all" : "std"}:${!wsId ? "guest" : wsId === ADMIN_WORKSPACE_ID ? "admin" : `ws${wsId}`}`;
  const sig = getOppDbSignature(wsId);
  const hit = oppResponseCache.get(cacheKey);
  if (hit && hit.sig === sig && Date.now() - hit.ts < OPP_CACHE_TTL_MS) {
    return NextResponse.json(hit.data);
  }
  // Guest & user biasa melihat SEMUA peluang publik yang masih aktif;
  // peluang yang sudah di-Garap/Skip oleh user lain tetap tampil untuk user baru!
  const rawRows = (
    all
      ? wsId
        ? db
            .prepare(
              `SELECT o.*, pr.name AS adopted_name FROM opportunities o
               LEFT JOIN projects pr ON pr.id = o.project_id AND pr.workspace_id = ?
               WHERE o.created_at >= datetime('now', '-120 days')
               ORDER BY o.created_at DESC, CASE o.tier WHEN 'S' THEN 0 WHEN 'A' THEN 1 WHEN 'B' THEN 2 ELSE 3 END
               LIMIT 1500`,
            )
            .all(wsId)
        : db
            .prepare(
              `SELECT o.*, NULL AS adopted_name FROM opportunities o
               WHERE o.created_at >= datetime('now', '-120 days')
               ORDER BY o.created_at DESC, CASE o.tier WHEN 'S' THEN 0 WHEN 'A' THEN 1 WHEN 'B' THEN 2 ELSE 3 END
               LIMIT 1500`,
            )
            .all()
      : !wsId
        ? db
            .prepare(
              `SELECT o.*, NULL AS adopted_name FROM opportunities o
               WHERE o.created_at >= datetime('now', '-120 days')
                 AND (o.status = 'new' OR o.status = 'adopted')
               ORDER BY o.created_at DESC, CASE o.tier WHEN 'S' THEN 0 WHEN 'A' THEN 1 WHEN 'B' THEN 2 ELSE 3 END
               LIMIT 1500`,
            )
            .all()
        : wsId === ADMIN_WORKSPACE_ID
          ? db
              .prepare(
                `SELECT o.*, pr.name AS adopted_name FROM opportunities o
                 LEFT JOIN projects pr ON pr.id = o.project_id AND pr.workspace_id = ?
                 WHERE o.created_at >= datetime('now', '-120 days')
                   AND o.status = 'new'
                   AND NOT EXISTS (SELECT 1 FROM workspace_opps wo WHERE wo.workspace_id = ? AND wo.opp_id = o.id)
                 ORDER BY o.created_at DESC, CASE o.tier WHEN 'S' THEN 0 WHEN 'A' THEN 1 WHEN 'B' THEN 2 ELSE 3 END
                 LIMIT 1500`,
              )
              .all(wsId, wsId)
        : db
            .prepare(
              `SELECT o.*, NULL AS adopted_name FROM opportunities o
               WHERE o.created_at >= datetime('now', '-120 days')
                 AND NOT EXISTS (SELECT 1 FROM workspace_opps wo WHERE wo.workspace_id = ? AND wo.opp_id = o.id)
               ORDER BY o.created_at DESC, CASE o.tier WHEN 'S' THEN 0 WHEN 'A' THEN 1 WHEN 'B' THEN 2 ELSE 3 END
               LIMIT 1500`,
            )
            .all(wsId)
  ) as OppRow[];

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
      adopted_name: best.adopted_name,
    };
  });

  merged.sort(
    (a, b) =>
      b.created_at.localeCompare(a.created_at) ||
      (TIER_RANK[a.tier] ?? 9) - (TIER_RANK[b.tier] ?? 9) ||
      (b.tgReplies ?? 0) - (a.tgReplies ?? 0),
  );

  const payload = { opportunities: merged, perDay };
  oppResponseCache.set(cacheKey, { sig, ts: Date.now(), data: payload });
  if (oppResponseCache.size > 40) {
    const oldest = oppResponseCache.keys().next().value;
    if (oldest) oppResponseCache.delete(oldest);
  }
  return NextResponse.json(payload);
}

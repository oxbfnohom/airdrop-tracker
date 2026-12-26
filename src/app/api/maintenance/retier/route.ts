import { NextResponse } from "next/server";
import db from "@/lib/db";
import { brandNormKey, isGenericHostName, isRecapOrDigestText, isWeakProjectUrl } from "@/lib/adoptOpp";
import { isClosedOrNoAirdrop } from "@/lib/taskSync";
import { isAllowedTgSource } from "@/lib/tgSources";
import { computeCompositeTier, detectInstantMoney, invalidateTierIntelCache, scanTg3GroupIntel } from "@/lib/tierScore";
import { requireAdminOrNotFound } from "@/lib/workspaceAuth";

/**
 * POST /api/maintenance/retier — hitung ulang tier semua peluang berdasarkan 3 pilar utama:
 * 1) Funding jelas, 2) X / Twitter rame, 3) Komentar & diskusi di 3 grup Telegram terkunci.
 */
export async function POST() {
  const denied = await requireAdminOrNotFound();
  if (denied) return denied;
  invalidateTierIntelCache();
  const rows = db
    .prepare(
      `SELECT id, name, title, body, url, tier, funding, tokenomics, x_followers, quest_type, source
       FROM opportunities WHERE status = 'new'`,
    )
    .all() as Array<{
    id: number;
    name: string;
    title: string;
    body: string;
    url: string;
    tier: string;
    funding: string;
    tokenomics: string;
    x_followers: string;
    quest_type: string;
    source: string;
  }>;

  const upd = db.prepare("UPDATE opportunities SET tier = ?, funding = ?, x_followers = ? WHERE id = ?");
  const changed: Array<{ name: string; from: string; to: string; reason: string }> = [];

  for (const r of rows) {
    if (!isAllowedTgSource(r.source)) continue;
    // Jangan pernah inject sinyal atau hitung ulang recap/digest multi-proyek
    if (isRecapOrDigestText(r.title) || isRecapOrDigestText(r.body)) continue;
    if (isClosedOrNoAirdrop(r.title) || isClosedOrNoAirdrop(r.body)) continue;

    const strongIdentity =
      !isWeakProjectUrl(r.url) || (!isGenericHostName(r.name) && brandNormKey(r.name).length >= 4);
    const tgStats = strongIdentity
      ? scanTg3GroupIntel({ name: r.name, url: r.url })
      : {
          groups: [],
          groupsCount: 0,
          totalMsgs: 0,
          totalReplies: 0,
          totalReactions: 0,
          detectedFunding: "",
          detectedX: "",
        };

    const hasClearAirdrop =
      Boolean(r.url && /^https?:\/\//i.test(r.url) && !/t\.me\//i.test(r.url)) &&
      /\b(reward|points?|token|eligib|claim|register|task|quest|mint|testnet|mainnet|waitlist|whitelist|faucet|badge|airdrop|submit|invite|referral|xp)\b/i.test(
        `${r.title}\n${r.body}`,
      );
    const hasInstantMoney = detectInstantMoney(`${r.name}\n${r.title}\n${r.body}`);

    const scored = computeCompositeTier({
      funding: r.funding,
      tokenomics: r.tokenomics,
      xFollowers: r.x_followers,
      hasClearAirdrop,
      hasInstantMoney,
      tgStats,
      category: r.quest_type,
      llmTier: r.tier,
    });
    const canBackfillSignals = strongIdentity && tgStats.groupsCount > 0;
    const nextFunding = r.funding?.trim() ? r.funding : (canBackfillSignals ? scored.signals.funding : "");
    const nextX = r.x_followers?.trim() ? r.x_followers : (canBackfillSignals ? scored.signals.xFollowers : "");
    if (scored.tier !== r.tier || nextFunding !== r.funding || nextX !== r.x_followers) {
      upd.run(scored.tier, nextFunding, nextX, r.id);
      if (scored.tier !== r.tier) {
        changed.push({ name: r.name, from: r.tier, to: scored.tier, reason: scored.reason });
      }
    }
  }

  invalidateTierIntelCache();
  return NextResponse.json({ ok: true, checked: rows.length, updated: changed.length, changed });
}

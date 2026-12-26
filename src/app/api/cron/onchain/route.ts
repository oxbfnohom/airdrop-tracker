import crypto from "crypto";
import { NextResponse } from "next/server";
import { runOnchainCheck } from "@/lib/tracker";
import { requireAdminOrNotFound } from "@/lib/workspaceAuth";

function hasValidCronToken(req: Request): boolean {
  const token = process.env.CRON_TOKEN;
  if (!token) return false;
  const auth = req.headers.get("authorization") ?? "";
  const expected = Buffer.from(`Bearer ${token}`);
  const actual = Buffer.from(auth);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export async function POST(req: Request) {
  if (!hasValidCronToken(req)) {
    const denied = await requireAdminOrNotFound();
    if (denied) return denied;
  }
  const lines = await runOnchainCheck();
  return NextResponse.json({ checked: true, lines });
}

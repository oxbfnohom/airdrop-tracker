import crypto from "crypto";
import { NextResponse } from "next/server";
import { pollNews } from "@/lib/news";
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
  const inserted = await pollNews();
  return NextResponse.json({ inserted });
}

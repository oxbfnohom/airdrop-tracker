import { NextResponse } from "next/server";
import db from "@/lib/db";
import { etherscanConfigured } from "@/lib/chain";
import { getCurrentWorkspaceId } from "@/lib/workspaceAuth";

const EVM_RE = /^0x[0-9a-fA-F]{40}$/;
const SOL_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/; // base58 Solana — case-sensitive, JANGAN di-lowercase

export async function GET() {
  const wsId = await getCurrentWorkspaceId();
  if (!wsId) return NextResponse.json({ wallets: [], etherscan: etherscanConfigured(), guest: true });
  const wallets = db.prepare("SELECT * FROM wallets WHERE workspace_id = ?").all(wsId);
  return NextResponse.json({ wallets, etherscan: etherscanConfigured() });
}

export async function POST(req: Request) {
  const wsId = await getCurrentWorkspaceId();
  if (!wsId) return NextResponse.json({ error: "Login dulu buat nyimpan wallet.", authRequired: true }, { status: 401 });
  const body = await req.json().catch(() => null);
  const address: string = body?.address;
  if (!address || !(EVM_RE.test(address) || SOL_RE.test(address))) {
    return NextResponse.json({ error: "alamat EVM (0x…) atau Solana tidak valid" }, { status: 400 });
  }
  db.prepare("INSERT INTO wallets (workspace_id, label, address) VALUES (?,?,?)").run(
    wsId,
    body?.label ?? "",
    EVM_RE.test(address) ? address.toLowerCase() : address,
  );
  const wallets = db.prepare("SELECT * FROM wallets WHERE workspace_id = ?").all(wsId);
  return NextResponse.json({ wallets }, { status: 201 });
}

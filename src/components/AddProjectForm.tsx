"use client";

import { useState } from "react";
import { CATEGORY_META, type Category } from "@/lib/types";
import { classifyUrlHint } from "@/lib/classify";
import { useToast } from "./ui/Toast";
import { useTheme } from "./ThemeAmbient";
import SpecularButton from "./reactbits/SpecularButton";
import FocusBeam from "./ui/FocusBeam";

export default function AddProjectForm({
  onAdded,
  onRequireAuth,
}: {
  onAdded: () => void;
  onRequireAuth?: () => void;
}) {
  const [url, setUrl] = useState("");
  const [category, setCategory] = useState<Category>("testnet");
  const [manualCat, setManualCat] = useState(false);
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const toast = useToast();
  const { theme } = useTheme();
  const isLight = theme === "light";

  function handleUrlChange(nextUrl: string) {
    setUrl(nextUrl);
    if (!manualCat && nextUrl.trim()) {
      const hint = classifyUrlHint(nextUrl);
      if (hint !== "other") setCategory(hint);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    setBusy(true);
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, category }),
    });
    const data = await res.json().catch(() => null);
    setBusy(false);
    if (res.ok) {
      setUrl("");
      setManualCat(false);
      onAdded();
      const groups: Array<{ group: string }> = Array.isArray(data?.trackedGroups) ? data.trackedGroups : [];
      if (groups.length > 0) {
        toast(
          `Project masuk · terpantau di ${groups.length} grup (${groups.map((g) => g.group).join(", ")}).`,
          "done",
        );
      } else {
        toast("Project masuk, riset & tracking domain nyala.", "done");
      }
    } else if (res.status === 401 && data?.authRequired) {
      onRequireAuth?.();
    } else {
      toast(data?.error || "Gagal, cek link-nya.", "danger");
    }
  }

  return (
    <div
      className="focus-beam-shell"
      data-focused={focused || Boolean(url.trim()) ? "true" : "false"}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <FocusBeam radius={19} />
      <div className="bezel-core p-2">
        <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex min-w-0 flex-1 items-center">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width={15}
              height={15}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.75}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className={`pointer-events-none absolute left-3.5 transition-colors ${
                focused ? "text-accent" : "text-faint"
              }`}
            >
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
            <input
              value={url}
              onChange={(e) => handleUrlChange(e.target.value)}
              placeholder="Tempel link airdrop (galxe.com/…, situs project, testnet, nft…)"
              className="input-well min-h-10 w-full py-2 pl-9 pr-3.5 text-[13.5px]"
            />
          </div>
          <div className="flex items-center gap-2">
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value as Category);
                setManualCat(true);
              }}
              className="input-well min-h-10 px-3 py-2 font-mono text-xs"
              aria-label="Kategori"
            >
              {CATEGORY_META.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </select>
            <SpecularButton
              type="submit"
              disabled={busy || !url.trim()}
              tint={isLight ? "#2563eb" : "#e84b27"}
              lineColor={isLight ? "#bfdbfe" : "#ffd2c4"}
              className="min-h-10 shrink-0 px-4 py-2 text-[13px]"
            >
              <span>{busy ? "Menambah…" : "+ Tambah"}</span>
            </SpecularButton>
          </div>
        </form>
      </div>
    </div>
  );
}

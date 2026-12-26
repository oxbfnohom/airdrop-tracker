"use client";

import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import HoldButton from "../reactbits/HoldButton";

export default function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Tahan untuk hapus",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={onCancel}
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }}
            className="bezel-shell w-full max-w-sm"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bezel-core p-6">
              <h3 className="font-display text-[15px] font-bold tracking-tight text-text">{title}</h3>
              {description && <p className="mt-1.5 text-xs leading-relaxed text-muted">{description}</p>}
              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onCancel}
                  className="btn-secondary min-h-9 px-3.5 text-xs text-muted hover:text-text"
                >
                  Batal
                </button>
                <HoldButton onComplete={onConfirm} doneLabel="Dihapus" duration={900}>
                  {confirmLabel}
                </HoldButton>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

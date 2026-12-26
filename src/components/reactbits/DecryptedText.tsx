"use client";

import { useEffect, useState } from "react";

export interface DecryptedTextProps {
  text: string;
  speed?: number;
  characters?: string;
  className?: string;
  encryptedClassName?: string;
  scrambleColor?: string;
}

const DEFAULT_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#/%*+";

/**
 * Crisp cryptographic sequential text decode inspired by React Bits DecryptedText.
 * Automatically honors prefers-reduced-motion and settles cleanly with zero layout jump.
 */
export default function DecryptedText({
  text,
  speed = 32,
  characters = DEFAULT_CHARS,
  className = "",
  encryptedClassName = "",
  scrambleColor = "var(--accent)",
}: DecryptedTextProps) {
  const [display, setDisplay] = useState<Array<{ char: string; done: boolean }>>(() =>
    Array.from(text).map((char) => ({ char, done: true })),
  );

  useEffect(() => {
    const chars = Array.from(text);
    const reduced =
      typeof window !== "undefined" && (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);

    if (reduced || chars.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- immediate settle when reduced motion is enabled
      setDisplay(chars.map((char) => ({ char, done: true })));
      return;
    }

    const pool = Array.from(characters);
    let step = 0;
    const totalSteps = chars.length + 3;

    const renderStep = () => {
      const revealedCount = Math.max(0, step - 2);
      setDisplay(
        chars.map((char, idx) => {
          if (/\s/.test(char) || idx < revealedCount) {
            return { char, done: true };
          }
          const glyph = pool[(idx * 7 + step * 13 + Math.floor(Math.random() * pool.length)) % pool.length];
          return { char: glyph, done: false };
        }),
      );
      step += 1;
      if (step > totalSteps) {
        clearInterval(timer);
        setDisplay(chars.map((char) => ({ char, done: true })));
      }
    };

    renderStep();
    const timer = setInterval(renderStep, Math.max(18, speed));
    return () => clearInterval(timer);
  }, [text, speed, characters]);

  return (
    <span className={`inline-block ${className}`.trim()}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {display.map((slot, i) => (
          <span
            key={i}
            className={slot.done ? undefined : encryptedClassName}
            style={
              slot.done
                ? undefined
                : {
                    color: scrambleColor,
                    opacity: 0.85,
                  }
            }
          >
            {slot.char}
          </span>
        ))}
      </span>
    </span>
  );
}

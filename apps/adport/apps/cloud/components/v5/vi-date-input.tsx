'use client';

import { useRef } from 'react';
import { viDate } from '@/lib/cloud/business-report';

/**
 * Explicit Vietnamese DD/MM/YYYY date display wrapping a native calendar picker,
 * eliminating browser-locale US MM/DD/YYYY rendering while retaining ISO YYYY-MM-DD in APIs.
 */
export function ViDateInput({
  value,
  onChange,
  ariaLabel,
}: {
  value: string;
  onChange: (iso: string) => void;
  ariaLabel: string;
}) {
  const nativeRef = useRef<HTMLInputElement>(null);

  const openPicker = () => {
    const el = nativeRef.current;
    if (!el) return;
    if (typeof (el as HTMLInputElement & { showPicker?: () => void }).showPicker === 'function') {
      try {
        (el as HTMLInputElement & { showPicker: () => void }).showPicker();
        return;
      } catch {
        // Fallback to focus/click below
      }
    }
    el.focus();
    el.click();
  };

  return (
    <span className="vi-date-wrap" onClick={openPicker}>
      <span className="vi-date-display" aria-hidden="true">{viDate(value)}</span>
      <span className="vi-date-icon" aria-hidden="true">📅</span>
      <input
        ref={nativeRef}
        type="date"
        className="vi-date-native"
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => {
          if (e.target.value) onChange(e.target.value);
        }}
      />
    </span>
  );
}

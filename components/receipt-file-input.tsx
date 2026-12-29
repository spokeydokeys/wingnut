"use client";

import { RECEIPT_CAMERA_MIME_TYPES, RECEIPT_MIME_TYPES } from "@/lib/storage";

/**
 * The two ways a receipt gets attached.
 *
 * Two controls rather than one, because `capture="environment"` is worth
 * keeping and cannot be made conditional. It opens a phone's camera straight
 * away, which is the entire receipt flow at a fuel dock -- SPEC.md 4.7 cares
 * about the difference between a receipt that is filed now and one that is
 * still in a pocket a month later. But that same attribute makes a PDF
 * unreachable on a phone: the camera opens instead of Files. So the emailed
 * invoice gets its own input without it.
 *
 * On a desktop `capture` is ignored and both are ordinary file pickers; the
 * first is filtered to images, which is the only thing that distinguishes them
 * there.
 */
export function ReceiptFileInput({
  label,
  disabled,
  onPick,
  children,
}: {
  /** The field heading: what this receipt needs, in the caller's words. */
  label: string;
  disabled?: boolean;
  onPick: (file: File | undefined) => void;
  /** The preview or placeholder, which differs between the two callers. */
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="field-label">{label}</span>

      {children}

      <label className="mt-1.5 flex flex-col gap-1">
        <span className="text-[13px] text-muted">Take a photo</span>
        <input
          type="file"
          accept={RECEIPT_CAMERA_MIME_TYPES.join(",")}
          capture="environment"
          disabled={disabled}
          onChange={(event) => onPick(event.target.files?.[0])}
          className="text-[15px]"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-[13px] text-muted">
          Or choose a file — a PDF invoice, or a photo you already have
        </span>
        <input
          type="file"
          accept={RECEIPT_MIME_TYPES.join(",")}
          disabled={disabled}
          onChange={(event) => onPick(event.target.files?.[0])}
          className="text-[15px]"
        />
      </label>
    </div>
  );
}

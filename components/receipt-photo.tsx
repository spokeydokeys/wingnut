"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { attachReceipt, plannedReceiptKey } from "@/app/receipts/actions";
import { ReceiptFileInput } from "@/components/receipt-file-input";
import { shrinkImage } from "@/lib/image";
import { receiptIsPdf, uploadReceipt } from "@/lib/storage";
import { createClient } from "@/lib/supabase/browser";

/**
 * The receipt itself, and the way to put one there.
 *
 * A client component for the same reason the capture form is one: the bytes go
 * from the browser to the bucket with the member's own JWT and never through a
 * Server Action. This is the second half of that flow, reached when the first
 * half failed -- a receipt saved at a fuel dock with no signal arrives here
 * with a row and no photo, and cannot be agreed to until it has one.
 *
 * `url` is a signed URL minted by the server while rendering, good for an
 * hour. On a successful upload this asks the server for a fresh render rather
 * than swapping in the local blob: the thing worth showing is the object that
 * is actually in the bucket under the key the row now points at.
 *
 * A PDF is shown as a link rather than inline. An <iframe> of a signed URL is
 * refused outright by iOS Safari often enough that the only dependable thing
 * to offer is a way to open it, and the viewer people actually want for an
 * invoice is their own.
 */
export function ReceiptPhoto({
  expenseId,
  url,
  receiptKey,
  canChange,
}: {
  expenseId: string;
  url: string | null;
  /**
   * The stored object key, which carries the extension. Passed in rather than
   * sniffed out of `url`, where the signature's query string makes "does it
   * end in .pdf" a question about the wrong part of the string.
   */
  receiptKey: string | null;
  /**
   * False once the receipt is agreed or its month is billed. The bucket's own
   * `receipt_replace_until_approved` policy is what enforces it; this only
   * decides whether to offer a control that would be refused.
   */
  canChange: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File | undefined) {
    if (!file || busy) return;
    setError(null);
    setBusy(true);

    try {
      const blob = await shrinkImage(file);

      const planned = await plannedReceiptKey(expenseId, blob.type);
      if ("error" in planned) {
        setError(planned.error);
        return;
      }

      const put = await uploadReceipt(createClient(), planned.objectKey, blob);
      if (put.error) {
        setError(put.error);
        return;
      }

      const attached = await attachReceipt(expenseId, blob.type);
      if (attached) {
        setError(attached.error);
        return;
      }

      router.refresh();
    } catch {
      setError("That did not upload. Try again when you have signal.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-none flex-col gap-1.5">
      {url && receiptIsPdf(receiptKey) ? (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="flex h-28 flex-col items-center justify-center gap-1 rounded-[14px] border border-line bg-surface px-3.5 text-center"
        >
          <span className="text-[15px] font-semibold text-accent">
            Open the PDF receipt
          </span>
          <span className="text-[13px] text-muted">
            Opens in a new tab. The link is good for an hour.
          </span>
        </a>
      ) : url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt="The receipt"
          className="max-h-80 w-full rounded-[14px] border border-line bg-surface object-contain"
        />
      ) : (
        <p className="flex h-28 items-center justify-center rounded-[14px] border border-dashed border-field px-3.5 text-center text-[15px] text-muted">
          {canChange
            ? "Nothing attached yet. It cannot be agreed to without one."
            : // Not "nothing attached yet": an agreed receipt had something, or
              // it could not have been agreed. Saying otherwise here would
              // accuse somebody of approving a reimbursement with nothing
              // behind it.
              "Nothing to show."}
        </p>
      )}

      {canChange && (
        <ReceiptFileInput
          label={url ? "Replace the receipt" : "Attach the receipt"}
          disabled={busy}
          onPick={upload}
        />
      )}

      {busy && <p className="text-[13px] text-muted">Uploading the receipt…</p>}

      {error && (
        <p
          role="alert"
          className="rounded-[10px] border border-snag-line bg-snag px-3 py-2.5 text-[13px] font-medium text-snag-text"
        >
          {error}
        </p>
      )}
    </div>
  );
}

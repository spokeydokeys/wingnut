-- ---------------------------------------------------------------------------
-- A receipt may be a PDF, not only a photograph.
--
-- 20261013235900_receipt_storage.sql allowed images only, reasoning that
-- "every receipt this app captures comes from a camera". That is true at a
-- fuel dock and false for everything that arrives by email: maintenance,
-- insurance, hangarage, the annual. Those are PDFs, and they are the largest
-- amounts the aeroplane spends. Until now the only way to file one was to
-- photograph a screen.
--
-- An UPDATE rather than an edit to that migration, because it has already run
-- and a bucket is a row, not a schema object.
--
-- Nothing else in that migration needs to change. Its policies key off
-- bucket_id and public.receipt_is_locked(name), and that function compares
-- whole object keys against public.expense.receipt_key -- it never looks at
-- the extension, so a .pdf key locks on approval exactly like a .jpg one.
--
-- file_size_limit stays at 10 MB and becomes meaningful rather than a
-- backstop: lib/image.ts shrinks a photo to ~300 KB before upload, but there
-- is nothing to shrink about a PDF and a scanned invoice can be a few MB.
-- ---------------------------------------------------------------------------

update storage.buckets
set allowed_mime_types = array[
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf'
]
where id = 'receipts';

-- The bucket is created by the earlier migration, so a miss here means the
-- migrations ran out of order or that row was removed by hand. Either way the
-- app would then accept a PDF in the browser and have it refused by storage,
-- which is the one failure this file exists to prevent.
do $$
begin
  if not exists (
    select 1
    from storage.buckets
    where id = 'receipts'
      and 'application/pdf' = any (allowed_mime_types)
  ) then
    raise exception 'the receipts bucket did not take application/pdf';
  end if;
end;
$$;

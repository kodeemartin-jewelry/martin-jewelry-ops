-- Martin Jewelry Ops: private file storage for job photos and appraisal PDFs.
-- The bucket is private: files are only reachable through short-lived signed URLs
-- that the app creates for signed-in staff. Storage policies use the same staff check
-- as the tables, so a non-staff account can't list, read or upload files.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ops-files', 'ops-files', false, 26214400,
  array['image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp', 'application/pdf']
)
on conflict (id) do update set public = false;

create policy ops_files_staff_read on storage.objects for select to authenticated
  using (bucket_id = 'ops-files' and app.is_staff());

-- Uploads must go to a path the app registered in public.attachments first.
create policy ops_files_staff_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'ops-files' and app.is_staff()
    and exists (select 1 from public.attachments a where a.storage_path = name and a.upload_status <> 'uploaded')
  );

create policy ops_files_staff_retry on storage.objects for update to authenticated
  using (bucket_id = 'ops-files' and app.is_staff()
         and exists (select 1 from public.attachments a where a.storage_path = name and a.upload_status <> 'uploaded'))
  with check (bucket_id = 'ops-files' and app.is_staff());

create policy ops_files_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'ops-files' and app.has_role('admin'));

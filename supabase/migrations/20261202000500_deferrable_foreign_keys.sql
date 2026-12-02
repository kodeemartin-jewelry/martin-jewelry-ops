-- Make every foreign key between our tables DEFERRABLE (still checked immediately by default).
-- Normal app behaviour is unchanged. During a backup restore, the loader runs
-- "set constraints all deferred" so tables can be loaded in any order inside one transaction,
-- and every reference is still verified before the restore commits.
do $$
declare r record;
begin
  for r in
    select c.conname, c.conrelid::regclass as tbl
    from pg_constraint c
    join pg_namespace n on n.oid = c.connamespace
    where c.contype = 'f' and n.nspname = 'public' and not c.condeferrable
  loop
    execute format('alter table %s alter constraint %I deferrable initially immediate', r.tbl, r.conname);
  end loop;
end $$;

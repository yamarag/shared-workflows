-- supabase/tests/notes.test.sql
begin;
select plan(2);
select has_table('public', 'notes', 'notes の表がある');
select is(
  (select relrowsecurity from pg_class where oid = 'public.notes'::regclass),
  true,
  'notes は行レベルセキュリティが有効'
);
select * from finish();
rollback;

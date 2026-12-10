alter table public.posts
  alter column created_at set default now();

update public.posts
set created_at = now()
where created_at is null;

alter table public.posts
  alter column created_at set not null;

create or replace function public.enforce_posts_retention()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.posts
  where created_at < now() - interval '24 hours';

  delete from public.posts
  where id in (
    select id
    from (
      select
        id,
        row_number() over (order by created_at desc, id desc) as row_num
      from public.posts
    ) ranked_posts
    where row_num > 200
  );
end;
$$;

revoke execute on function public.enforce_posts_retention() from public;
revoke execute on function public.enforce_posts_retention() from anon;
revoke execute on function public.enforce_posts_retention() from authenticated;

create or replace function public.enforce_posts_retention_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.enforce_posts_retention();
  return null;
end;
$$;

revoke execute on function public.enforce_posts_retention_trigger() from public;
revoke execute on function public.enforce_posts_retention_trigger() from anon;
revoke execute on function public.enforce_posts_retention_trigger() from authenticated;

drop trigger if exists enforce_posts_retention_after_insert on public.posts;

create trigger enforce_posts_retention_after_insert
after insert on public.posts
for each statement
execute function public.enforce_posts_retention_trigger();

create extension if not exists pg_cron with schema pg_catalog;

grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

select cron.schedule(
  'goodturn-post-retention',
  '*/15 * * * *',
  $$select public.enforce_posts_retention()$$
);

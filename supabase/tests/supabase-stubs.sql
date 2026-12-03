-- Minimal stand-ins for what a hosted Supabase database already has, so the
-- migrations can be tested on plain Postgres in CI (see server/test/db.test.ts).
-- NOT a migration: never applied to the real project.
do $$ begin
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
exception when duplicate_object then null; end $$;
grant usage on schema public to anon, authenticated, service_role;
-- Supabase grants public-schema access to the API roles by default; mimic
-- that so the test proves our migration's REVOKEs actually take effect.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists vault;
create table if not exists vault.secrets (
  id uuid primary key default gen_random_uuid(), name text unique, description text, secret text not null
);
create or replace view vault.decrypted_secrets as select id, name, description, secret as decrypted_secret from vault.secrets;
create or replace function vault.create_secret(new_secret text, new_name text, new_description text default '')
returns uuid language sql as $$
  insert into vault.secrets(name, description, secret) values (new_name, new_description, new_secret) returning id
$$;

create schema if not exists cron;
create table if not exists cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text);
create or replace function cron.schedule(job_name text, sched text, cmd text) returns bigint language sql as $$
  insert into cron.job(jobname, schedule, command) values (job_name, sched, cmd) returning jobid
$$;
create or replace function cron.unschedule(job_name text) returns boolean language sql as $$
  with d as (delete from cron.job where jobname = job_name returning 1) select exists(select 1 from d)
$$;

create schema if not exists net;
create or replace function net.http_get(url text, headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language sql as $$ select 1::bigint $$;
create table if not exists net._http_response (
  id bigserial primary key, status_code int, content text, error_msg text, created timestamptz not null default now()
);

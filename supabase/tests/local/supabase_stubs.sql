do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; end if; end $$;
create schema auth; create schema storage; create schema realtime;
grant usage on schema public,auth,storage,realtime to anon,authenticated,service_role;
alter default privileges in schema public grant all on functions to anon,authenticated,service_role;
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
create table auth.users(id uuid primary key, instance_id uuid, aud text, role text, email text, raw_app_meta_data jsonb, raw_user_meta_data jsonb, created_at timestamptz, updated_at timestamptz);
create table auth.identities(id uuid primary key, provider_id text, user_id uuid references auth.users on delete cascade, identity_data jsonb, provider text, created_at timestamptz, updated_at timestamptz, last_sign_in_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb,unique(bucket_id,name));
alter table storage.objects enable row level security; grant all on storage.objects to anon,authenticated,service_role;
create function storage.operation() returns text language sql stable as $$ select current_setting('storage.operation',true) $$;
create function storage.allow_any_operation(p text[]) returns boolean language sql stable as $$ select regexp_replace(coalesce(storage.operation(),''),'^storage\.','') = any(select regexp_replace(x,'^storage\.','') from unnest(p) x) $$;
create table realtime.messages(id bigserial,topic text,extension text,payload jsonb); alter table realtime.messages enable row level security; grant all on realtime.messages to authenticated;
create function realtime.topic() returns text language sql stable as $$ select current_setting('realtime.topic',true) $$;

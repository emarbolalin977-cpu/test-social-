-- EM AR SOCIAL database setup
-- Run this in Supabase SQL Editor for the SAME project used by EM AR CLOUD.
-- This is additive: it does not delete or modify your existing media_files table or emar-files bucket.

create extension if not exists pgcrypto;

-- Public member profiles (the ID is the Supabase Auth user ID).
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Member',
  bio text not null default '',
  avatar_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null default '',
  image_url text,
  created_at timestamptz not null default now(),
  constraint posts_content_or_image check (length(trim(content)) > 0 or image_url is not null)
);

create table if not exists public.likes (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint likes_one_per_user unique(post_id,user_id)
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (length(trim(content)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists posts_created_at_idx on public.posts(created_at desc);
create index if not exists posts_user_id_idx on public.posts(user_id);
create index if not exists likes_post_id_idx on public.likes(post_id);
create index if not exists comments_post_id_idx on public.comments(post_id,created_at);

-- Automatically create a profile when a new Auth user signs up.
create or replace function public.handle_new_social_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name',''), split_part(new.email,'@',1), 'Member')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_social on auth.users;
create trigger on_auth_user_created_social
after insert on auth.users
for each row execute procedure public.handle_new_social_user();

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.likes enable row level security;
alter table public.comments enable row level security;

-- Profiles are visible to signed-in members; members can only edit their own.
drop policy if exists "social profiles readable" on public.profiles;
create policy "social profiles readable" on public.profiles
for select to authenticated using (true);
drop policy if exists "social profile insert own" on public.profiles;
create policy "social profile insert own" on public.profiles
for insert to authenticated with check (auth.uid() = id);
drop policy if exists "social profile update own" on public.profiles;
create policy "social profile update own" on public.profiles
for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

-- Posts can be read by signed-in members; only the author can create/update/delete.
drop policy if exists "social posts readable" on public.posts;
create policy "social posts readable" on public.posts
for select to authenticated using (true);
drop policy if exists "social posts insert own" on public.posts;
create policy "social posts insert own" on public.posts
for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "social posts update own" on public.posts;
create policy "social posts update own" on public.posts
for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "social posts delete own" on public.posts;
create policy "social posts delete own" on public.posts
for delete to authenticated using (auth.uid() = user_id);

-- Likes are unique per user/post. A user can remove only their own like.
drop policy if exists "social likes readable" on public.likes;
create policy "social likes readable" on public.likes
for select to authenticated using (true);
drop policy if exists "social likes insert own" on public.likes;
create policy "social likes insert own" on public.likes
for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "social likes delete own" on public.likes;
create policy "social likes delete own" on public.likes
for delete to authenticated using (auth.uid() = user_id);

-- Comments are readable to signed-in members; a user can create/delete their own.
drop policy if exists "social comments readable" on public.comments;
create policy "social comments readable" on public.comments
for select to authenticated using (true);
drop policy if exists "social comments insert own" on public.comments;
create policy "social comments insert own" on public.comments
for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "social comments delete own" on public.comments;
create policy "social comments delete own" on public.comments
for delete to authenticated using (auth.uid() = user_id);

-- Public image bucket dedicated to social posts. Existing emar-files bucket is untouched.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('emar-social-media','emar-social-media',true,8388608,array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set
  public = true,
  file_size_limit = 8388608,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif'];

drop policy if exists "social images public read" on storage.objects;
create policy "social images public read" on storage.objects
for select to public using (bucket_id = 'emar-social-media');

drop policy if exists "social users upload own images" on storage.objects;
create policy "social users upload own images" on storage.objects
for insert to authenticated with check (
  bucket_id = 'emar-social-media'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "social users update own images" on storage.objects;
create policy "social users update own images" on storage.objects
for update to authenticated using (
  bucket_id = 'emar-social-media'
  and (storage.foldername(name))[1] = auth.uid()::text
) with check (
  bucket_id = 'emar-social-media'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "social users delete own images" on storage.objects;
create policy "social users delete own images" on storage.objects
for delete to authenticated using (
  bucket_id = 'emar-social-media'
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- Refresh PostgREST schema cache after creating tables.
notify pgrst, 'reload schema';


-- =========================================================
-- EM AR SOCIAL COMMUNITY FEATURES (additive migration)
-- Run after the original setup. Existing tables/data are preserved.
-- =========================================================
alter table public.profiles add column if not exists cover_url text;

create table if not exists public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now(),
  constraint friend_request_not_self check (sender_id <> receiver_id),
  constraint friend_request_pair_unique unique(sender_id,receiver_id)
);
create index if not exists friend_requests_receiver_idx on public.friend_requests(receiver_id,status);
create index if not exists friend_requests_sender_idx on public.friend_requests(sender_id,status);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (length(trim(content)) between 1 and 2000),
  created_at timestamptz not null default now(),
  constraint message_not_self check (sender_id <> receiver_id)
);
create index if not exists messages_pair_time_idx on public.messages(sender_id,receiver_id,created_at);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  type text not null,
  message text not null,
  related_id uuid,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_time_idx on public.notifications(user_id,created_at desc);

create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  image_url text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);
create index if not exists stories_expiry_idx on public.stories(expires_at);

alter table public.friend_requests enable row level security;
alter table public.messages enable row level security;
alter table public.notifications enable row level security;
alter table public.stories enable row level security;

drop policy if exists "friend requests view involved" on public.friend_requests;
create policy "friend requests view involved" on public.friend_requests
for select to authenticated using (auth.uid() = sender_id or auth.uid() = receiver_id);
drop policy if exists "friend requests send own" on public.friend_requests;
create policy "friend requests send own" on public.friend_requests
for insert to authenticated with check (auth.uid() = sender_id);
drop policy if exists "friend requests receiver responds" on public.friend_requests;
create policy "friend requests receiver responds" on public.friend_requests
for update to authenticated using (auth.uid() = receiver_id) with check (auth.uid() = receiver_id);

drop policy if exists "messages participants read" on public.messages;
create policy "messages participants read" on public.messages
for select to authenticated using (auth.uid() = sender_id or auth.uid() = receiver_id);
drop policy if exists "messages sender inserts" on public.messages;
create policy "messages sender inserts" on public.messages
for insert to authenticated with check (auth.uid() = sender_id);

drop policy if exists "notifications owner read" on public.notifications;
create policy "notifications owner read" on public.notifications
for select to authenticated using (auth.uid() = user_id);
drop policy if exists "notifications actor inserts" on public.notifications;
create policy "notifications actor inserts" on public.notifications
for insert to authenticated with check (auth.uid() = actor_id);
drop policy if exists "notifications owner marks read" on public.notifications;
create policy "notifications owner marks read" on public.notifications
for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "stories signed in read" on public.stories;
create policy "stories signed in read" on public.stories
for select to authenticated using (expires_at > now());
drop policy if exists "stories owner inserts" on public.stories;
create policy "stories owner inserts" on public.stories
for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "stories owner deletes" on public.stories;
create policy "stories owner deletes" on public.stories
for delete to authenticated using (auth.uid() = user_id);

-- The existing bucket's own-user folder policies also authorize avatars, covers and stories.
do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null; end $$;

notify pgrst, 'reload schema';

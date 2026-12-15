-- Keep Supabase Auth UUIDs aligned with the Prisma social graph.
-- Additive only: preserves existing users, posts, media and stories.
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT 'Meetly user',
  username varchar(30),
  phone_number varchar(30),
  avatar_url varchar(2048),
  cover_url varchar(2048),
  bio varchar(500) NOT NULL DEFAULT '',
  region varchar(120),
  is_public boolean NOT NULL DEFAULT true,
  is_verified boolean NOT NULL DEFAULT false,
  language varchar(10) NOT NULL DEFAULT 'fr',
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  updated_at timestamptz(6) NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS profiles_select_visible ON public.profiles;
CREATE POLICY profiles_select_visible ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid() OR is_public);
DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
CREATE POLICY profiles_insert_own ON public.profiles FOR INSERT TO authenticated WITH CHECK (id = auth.uid());
DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_auth_user_to_meetly_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_name text; v_avatar text;
BEGIN
  v_name := COALESCE(NULLIF(NEW.raw_user_meta_data->>'full_name',''), NULLIF(NEW.raw_user_meta_data->>'name',''), NULLIF(split_part(COALESCE(NEW.email,''),'@',1),''), 'Meetly user');
  v_avatar := COALESCE(NULLIF(NEW.raw_user_meta_data->>'avatar_url',''), NULLIF(NEW.raw_user_meta_data->>'picture',''));
  INSERT INTO public.users (id,email,password_hash,display_name,username,avatar_url,updated_at)
  VALUES (NEW.id,NEW.email,'oauth$'||COALESCE(NEW.raw_app_meta_data->>'provider','external'),v_name,NULLIF(NEW.raw_user_meta_data->>'username',''),v_avatar,now())
  ON CONFLICT (id) DO UPDATE SET email=EXCLUDED.email,display_name=EXCLUDED.display_name,avatar_url=COALESCE(EXCLUDED.avatar_url,public.users.avatar_url),updated_at=now();
  INSERT INTO public.profiles (id,name,username,avatar_url,updated_at)
  VALUES (NEW.id,v_name,NULLIF(NEW.raw_user_meta_data->>'username',''),v_avatar,now())
  ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,avatar_url=COALESCE(EXCLUDED.avatar_url,public.profiles.avatar_url),updated_at=now();
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS on_auth_user_sync_meetly ON auth.users;
CREATE TRIGGER on_auth_user_sync_meetly AFTER INSERT OR UPDATE OF email,raw_user_meta_data ON auth.users FOR EACH ROW EXECUTE FUNCTION public.sync_auth_user_to_meetly_user();

INSERT INTO public.users (id,email,password_hash,display_name,avatar_url,updated_at)
SELECT id,email,'oauth$'||COALESCE(raw_app_meta_data->>'provider','external'),
COALESCE(NULLIF(raw_user_meta_data->>'full_name',''),NULLIF(raw_user_meta_data->>'name',''),split_part(email,'@',1),'Meetly user'),
COALESCE(NULLIF(raw_user_meta_data->>'avatar_url',''),NULLIF(raw_user_meta_data->>'picture','')),now()
FROM auth.users ON CONFLICT (id) DO UPDATE SET email=EXCLUDED.email,display_name=EXCLUDED.display_name,avatar_url=COALESCE(EXCLUDED.avatar_url,public.users.avatar_url),updated_at=now();
INSERT INTO public.profiles (id,name,avatar_url,updated_at)
SELECT id,COALESCE(NULLIF(raw_user_meta_data->>'full_name',''),NULLIF(raw_user_meta_data->>'name',''),split_part(email,'@',1),'Meetly user'),
COALESCE(NULLIF(raw_user_meta_data->>'avatar_url',''),NULLIF(raw_user_meta_data->>'picture','')),now()
FROM auth.users ON CONFLICT (id) DO NOTHING;

REVOKE ALL ON public.users FROM anon,authenticated;
GRANT SELECT (id,display_name,username,avatar_url,cover_url,bio,region,is_public,is_verified,created_at) ON public.users TO authenticated;
DROP POLICY IF EXISTS users_select_visible ON public.users;
CREATE POLICY users_select_visible ON public.users FOR SELECT TO authenticated USING (id=auth.uid() OR is_public);

DROP POLICY IF EXISTS posts_select_visible ON public.posts;
CREATE POLICY posts_select_visible ON public.posts FOR SELECT TO authenticated USING (
 visibility='PUBLIC' OR author_id=auth.uid() OR EXISTS (
 SELECT 1 FROM public.follows f WHERE f.follower_id=auth.uid() AND f.following_id=posts.author_id AND f.status='ACCEPTED'
));
DROP POLICY IF EXISTS stories_select_visible ON public.stories;
CREATE POLICY stories_select_visible ON public.stories FOR SELECT TO authenticated USING (
 expires_at>now() AND (visibility='PUBLIC' OR author_id=auth.uid() OR EXISTS (
 SELECT 1 FROM public.follows f WHERE f.follower_id=auth.uid() AND f.following_id=stories.author_id AND f.status='ACCEPTED'
)));
DROP POLICY IF EXISTS post_media_select_visible ON public.post_media;
CREATE POLICY post_media_select_visible ON public.post_media FOR SELECT TO authenticated USING (
 EXISTS (SELECT 1 FROM public.posts p WHERE p.id=post_media.post_id)
);
GRANT SELECT ON public.posts,public.post_media,public.stories TO authenticated;

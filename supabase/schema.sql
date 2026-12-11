-- ============================================================================
-- SCHEMA INITIAL : PROFILES, CHANNELS, MESSAGES, RLS, REALTIME & STORAGE
-- ============================================================================

-- 1. Extension de chiffrement (schéma extensions sur Supabase)
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- 2. Configuration du serveur (mot de passe global chiffré)
CREATE TABLE IF NOT EXISTS public.server_config (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  server_name TEXT NOT NULL DEFAULT 'Mon Serveur',
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ⚠️ REMPLACE LE MOT DE PASSE CI-DESSOUS AVANT DE CLIQUER SUR RUN
INSERT INTO public.server_config (id, server_name, password_hash)
VALUES (
  1,
  'QG Gaming',
  extensions.crypt('CHANGE_MOI_PAR_TON_MOT_DE_PASSE', extensions.gen_salt('bf'))
)
ON CONFLICT (id) DO NOTHING;

-- 3. Profils utilisateurs (le 1er inscrit devient automatiquement admin)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT NOT NULL UNIQUE CHECK (char_length(trim(username)) BETWEEN 2 AND 32),
  avatar_url TEXT,
  banner_url TEXT,
  is_admin BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'online' CHECK (status IN ('online', 'idle', 'dnd', 'offline')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Salons (textuels et vocaux)
CREATE TABLE IF NOT EXISTS public.channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 50),
  type TEXT NOT NULL DEFAULT 'text' CHECK (type IN ('text', 'voice')),
  position INT NOT NULL DEFAULT 0,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Création des salons par défaut (#général et Général Vocal)
INSERT INTO public.channels (name, type, position)
SELECT 'général', 'text', 0
WHERE NOT EXISTS (SELECT 1 FROM public.channels WHERE name = 'général' AND type = 'text');

INSERT INTO public.channels (name, type, position)
SELECT 'Général Vocal', 'voice', 1
WHERE NOT EXISTS (SELECT 1 FROM public.channels WHERE name = 'Général Vocal' AND type = 'voice');

-- 5. Messages (avec client_nonce pour éviter les doublons lors des micro-coupures)
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES public.channels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT,
  media_url TEXT,
  media_type TEXT CHECK (media_type IN ('image', 'gif', 'file')),
  client_nonce TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ,
  CONSTRAINT message_not_empty CHECK (
    (content IS NOT NULL AND char_length(trim(content)) > 0) OR media_url IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_messages_channel_created
  ON public.messages (channel_id, created_at DESC);

-- ============================================================================
-- FONCTIONS DE SÉCURITÉ & CONNEXION PAR MOT DE PASSE SERVEUR (RPC)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_member()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_admin = true);
$$;

-- Vérifie le mot de passe du serveur et crée/met à jour le profil de l'utilisateur
CREATE OR REPLACE FUNCTION public.verify_and_join_server(
  p_username TEXT,
  p_password TEXT
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_hash TEXT;
  v_is_first_user BOOLEAN;
  v_profile public.profiles;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Session non initialisée';
  END IF;

  SELECT password_hash INTO v_hash FROM public.server_config WHERE id = 1;

  IF v_hash IS NULL OR extensions.crypt(p_password, v_hash) <> v_hash THEN
    RAISE EXCEPTION 'Mot de passe du serveur incorrect';
  END IF;

  -- Si aucun profil n'existe encore, ce premier compte devient administrateur
  SELECT NOT EXISTS (SELECT 1 FROM public.profiles) INTO v_is_first_user;

  INSERT INTO public.profiles (id, username, is_admin)
  VALUES (v_uid, trim(p_username), v_is_first_user)
  ON CONFLICT (id) DO UPDATE
    SET username = EXCLUDED.username,
        updated_at = now()
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;

-- Permet à l'admin de changer le mot de passe du serveur plus tard
CREATE OR REPLACE FUNCTION public.update_server_password(p_new_password TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Accès refusé : administrateur requis';
  END IF;

  UPDATE public.server_config
  SET password_hash = extensions.crypt(p_new_password, extensions.gen_salt('bf'))
  WHERE id = 1;
END;
$$;

-- ============================================================================
-- VERROUILLAGE ROW LEVEL SECURITY (RLS)
-- ============================================================================

ALTER TABLE public.server_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

-- server_config : aucune lecture directe autorisée (le hash reste 100 % invisible)
DROP POLICY IF EXISTS "server_config_admin_update" ON public.server_config;
CREATE POLICY "server_config_admin_update" ON public.server_config
  FOR UPDATE USING (public.is_admin());

-- profiles
DROP POLICY IF EXISTS "profiles_select_members" ON public.profiles;
CREATE POLICY "profiles_select_members" ON public.profiles
  FOR SELECT USING (public.is_member());

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE USING (auth.uid() = id)
  WITH CHECK (
    auth.uid() = id
    AND is_admin = (SELECT p.is_admin FROM public.profiles p WHERE p.id = auth.uid())
  );

-- channels
DROP POLICY IF EXISTS "channels_select_members" ON public.channels;
CREATE POLICY "channels_select_members" ON public.channels
  FOR SELECT USING (public.is_member());

DROP POLICY IF EXISTS "channels_insert_admin" ON public.channels;
CREATE POLICY "channels_insert_admin" ON public.channels
  FOR INSERT WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "channels_update_admin" ON public.channels;
CREATE POLICY "channels_update_admin" ON public.channels
  FOR UPDATE USING (public.is_admin());

DROP POLICY IF EXISTS "channels_delete_admin" ON public.channels;
CREATE POLICY "channels_delete_admin" ON public.channels
  FOR DELETE USING (public.is_admin());

-- messages
DROP POLICY IF EXISTS "messages_select_members" ON public.messages;
CREATE POLICY "messages_select_members" ON public.messages
  FOR SELECT USING (public.is_member());

DROP POLICY IF EXISTS "messages_insert_own" ON public.messages;
CREATE POLICY "messages_insert_own" ON public.messages
  FOR INSERT WITH CHECK (public.is_member() AND auth.uid() = user_id);

DROP POLICY IF EXISTS "messages_update_own" ON public.messages;
CREATE POLICY "messages_update_own" ON public.messages
  FOR UPDATE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "messages_delete_own_or_admin" ON public.messages;
CREATE POLICY "messages_delete_own_or_admin" ON public.messages
  FOR DELETE USING (auth.uid() = user_id OR public.is_admin());

-- ============================================================================
-- REALTIME (CHAT EN DIRECT & SYNCHRONISATION DES SALONS)
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'profiles'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'channels'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.channels;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;
END $$;

-- ============================================================================
-- STORAGE : BUCKET 'media' (AVATARS, BANNIÈRES & IMAGES DU CHAT)
-- ============================================================================

INSERT INTO storage.buckets (id, name, public)
VALUES ('media', 'media', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "media_public_read" ON storage.objects;
CREATE POLICY "media_public_read" ON storage.objects
  FOR SELECT USING (bucket_id = 'media');

DROP POLICY IF EXISTS "media_member_upload" ON storage.objects;
CREATE POLICY "media_member_upload" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'media' AND public.is_member());

DROP POLICY IF EXISTS "media_owner_delete" ON storage.objects;
CREATE POLICY "media_owner_delete" ON storage.objects
  FOR DELETE USING (bucket_id = 'media' AND auth.uid() = owner);
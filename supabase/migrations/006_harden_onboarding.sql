-- 006: endurece o onboarding de usuários.
--
-- 1. handle_new_user não aceita mais criar um "owner" a partir de user
--    metadata: o papel de owner só pode ser atribuído por outro owner
--    (policy profiles_update / trigger enforce_profile_changes). Um convite
--    com role = 'owner' vira 'admin'.
-- 2. Cadastro público fica desativado em supabase/config.toml
--    (enable_signup = false): usuários são criados somente pelo administrador.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org UUID := NULLIF(current_setting('request.jwt.claim.organization_id', true), '')::UUID;
  v_meta_org UUID := NULLIF((NEW.raw_user_meta_data->>'organization_id'), '')::UUID;
  v_role TEXT := COALESCE(NEW.raw_user_meta_data->>'role', 'operator');
BEGIN
  IF v_meta_org IS NULL THEN
    v_meta_org := v_org;
  END IF;
  IF v_meta_org IS NULL THEN
    RETURN NEW; -- sem org no convite: sem profile (acesso negado)
  END IF;
  IF v_role NOT IN ('owner', 'admin', 'operator', 'viewer') THEN
    v_role := 'operator';
  END IF;
  -- Nunca criar owner a partir de metadados: o máximo é admin.
  IF v_role = 'owner' THEN
    v_role := 'admin';
  END IF;
  INSERT INTO public.profiles (id, organization_id, name, email, role)
  VALUES (
    NEW.id,
    v_meta_org,
    COALESCE(NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    NEW.email,
    v_role
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

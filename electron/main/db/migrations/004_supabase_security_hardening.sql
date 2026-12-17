-- ============================================================================
-- 004_supabase_security_hardening.sql
-- Hardens live Supabase / PostgreSQL 17 public schema against Security Advisor
-- alerts and least-privilege violations:
--   1. Lock search_path = '' on public trigger functions
--   2. Enable + FORCE RLS on public.workspaces and public.arm_schema_migrations
--   3. Upgrade all workspace_silo_isolation policies to InitPlan + authenticated scope
--   4. Revoke excessive PUBLIC/anon/authenticated table, sequence, function,
--      and default grants (preserving postgres and service_role access)
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Lock search_path = '' on public trigger functions
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_arm_outbox()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    PERFORM pg_catalog.pg_notify('arm_outbox_channel', pg_catalog.row_to_json(NEW)::text);
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at = pg_catalog.now();
    RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Enable + FORCE RLS on exposed metadata & registry tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces FORCE ROW LEVEL SECURITY;

DO $$
DECLARE
    has_authenticated BOOLEAN;
BEGIN
    SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
      INTO has_authenticated;

    EXECUTE 'DROP POLICY IF EXISTS workspace_silo_isolation ON public.workspaces';
    IF has_authenticated THEN
        EXECUTE
            'CREATE POLICY workspace_silo_isolation ON public.workspaces '
            'TO authenticated '
            'USING (id = (SELECT NULLIF(pg_catalog.current_setting(''app.current_workspace'', true), '''')::public.workspace_code)) '
            'WITH CHECK (id = (SELECT NULLIF(pg_catalog.current_setting(''app.current_workspace'', true), '''')::public.workspace_code))';
    ELSE
        EXECUTE
            'CREATE POLICY workspace_silo_isolation ON public.workspaces '
            'USING (id = (SELECT NULLIF(pg_catalog.current_setting(''app.current_workspace'', true), '''')::public.workspace_code)) '
            'WITH CHECK (id = (SELECT NULLIF(pg_catalog.current_setting(''app.current_workspace'', true), '''')::public.workspace_code))';
    END IF;
END $$;

-- Internal migration ledger: fail-closed deny-all for API roles (no permissive policies).
-- Owner (postgres) and service_role bypass RLS when BYPASSRLS is active.
ALTER TABLE public.arm_schema_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arm_schema_migrations FORCE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 3. Upgrade all workspace-scoped tables to InitPlan + authenticated-scoped RLS
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    tbl RECORD;
    has_authenticated BOOLEAN;
BEGIN
    SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
      INTO has_authenticated;

    FOR tbl IN
        SELECT c.table_name
        FROM information_schema.columns c
        JOIN information_schema.tables t
          ON t.table_schema = c.table_schema
         AND t.table_name = c.table_name
        WHERE c.table_schema = 'public'
          AND c.column_name = 'workspace_id'
          AND t.table_type = 'BASE TABLE'
        ORDER BY c.table_name
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl.table_name);
        EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tbl.table_name);
        EXECUTE format('DROP POLICY IF EXISTS workspace_silo_isolation ON public.%I', tbl.table_name);

        IF has_authenticated THEN
            EXECUTE format(
                'CREATE POLICY workspace_silo_isolation ON public.%I '
                'TO authenticated '
                'USING (workspace_id = (SELECT NULLIF(pg_catalog.current_setting(''app.current_workspace'', true), '''')::public.workspace_code)) '
                'WITH CHECK (workspace_id = (SELECT NULLIF(pg_catalog.current_setting(''app.current_workspace'', true), '''')::public.workspace_code))',
                tbl.table_name
            );
        ELSE
            EXECUTE format(
                'CREATE POLICY workspace_silo_isolation ON public.%I '
                'USING (workspace_id = (SELECT NULLIF(pg_catalog.current_setting(''app.current_workspace'', true), '''')::public.workspace_code)) '
                'WITH CHECK (workspace_id = (SELECT NULLIF(pg_catalog.current_setting(''app.current_workspace'', true), '''')::public.workspace_code))',
                tbl.table_name
            );
        END IF;
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 4. Revoke excessive PUBLIC / anon / authenticated grants & default ACLs
-- ----------------------------------------------------------------------------
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
REVOKE ALL PRIVILEGES ON FUNCTION public.notify_arm_outbox() FROM PUBLIC;
REVOKE ALL PRIVILEGES ON FUNCTION public.set_updated_at() FROM PUBLIC;

DO $$
DECLARE
    role_name TEXT;
BEGIN
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated']
    LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
            EXECUTE format('REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM %I', role_name);
            EXECUTE format('REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM %I', role_name);
            EXECUTE format('REVOKE ALL PRIVILEGES ON FUNCTION public.notify_arm_outbox() FROM %I', role_name);
            EXECUTE format('REVOKE ALL PRIVILEGES ON FUNCTION public.set_updated_at() FROM %I', role_name);
            EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM %I', role_name);
            EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', role_name);
            EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', role_name);
        END IF;
    END LOOP;
END $$;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC;

COMMIT;

-- Stable per-install identity and idempotent Android enrollment retries.
-- Existing devices remain unchanged with installation_id NULL.
ALTER TABLE public.devices ADD COLUMN IF NOT EXISTS installation_id text;
CREATE UNIQUE INDEX IF NOT EXISTS devices_installation_id_unique ON public.devices (installation_id) WHERE installation_id IS NOT NULL;

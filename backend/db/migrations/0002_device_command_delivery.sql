-- Reliable delivery retry metadata for allowlisted device commands.
-- Additive only; apply to the isolated development branch before enabling command polling.
ALTER TABLE public.device_commands
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS delivery_attempts integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS device_commands_delivery_retry_idx
  ON public.device_commands (device_id, status, delivered_at)
  WHERE status IN ('queued','delivered');

-- Allow an invitation to remain active until explicitly revoked and to enroll multiple devices.
-- Apply to a development branch first; do not run against production without approval.
ALTER TABLE public.pairing_invites
  ALTER COLUMN expires_at DROP NOT NULL,
  ALTER COLUMN max_uses DROP NOT NULL;

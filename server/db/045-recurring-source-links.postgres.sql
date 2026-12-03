BEGIN;

-- Source invoices created before the reciprocal link existed should show as
-- recurring and participate in the same lifecycle as their schedule.
UPDATE invoices AS invoice
SET schedule_id = schedule.id
FROM recurring_schedules AS schedule
WHERE schedule.source_invoice_id = invoice.id
  AND invoice.schedule_id IS NULL;

-- PostgreSQL will not allow the referencing constraint to change while the
-- invoice update still has deferred trigger work pending. Commit the
-- idempotent backfill before changing that foreign key.
COMMIT;

BEGIN;

-- A schedule can retain issued history after its original draft is discarded.
-- In that case the source is optional and must not prevent draft deletion.
ALTER TABLE recurring_schedules
  DROP CONSTRAINT IF EXISTS recurring_schedules_source_invoice_id_fkey;
ALTER TABLE recurring_schedules
  ADD CONSTRAINT recurring_schedules_source_invoice_id_fkey
  FOREIGN KEY (source_invoice_id) REFERENCES invoices(id)
  ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;

INSERT INTO postgres_schema_migrations (version, description)
VALUES (13, 'Link source invoices to recurring schedules and allow source draft cleanup')
ON CONFLICT (version) DO NOTHING;

COMMIT;

-- 0002: at most one PENDING join request per (team_id, student_id).
-- Closes the concurrent-send race in POST /api/teams/:id/join-requests:
-- the Worker maps the resulting UNIQUE violation to 400 "Request already sent".
-- Declined rows intentionally remain multiple per (team, student) — re-applying
-- after a decline stays allowed, so the index is partial on status='pending'.
-- Precondition: existing duplicate pending rows must be deduped first,
-- otherwise index creation fails.
CREATE UNIQUE INDEX IF NOT EXISTS idx_join_requests_one_pending
  ON join_requests (team_id, student_id)
  WHERE status = 'pending';

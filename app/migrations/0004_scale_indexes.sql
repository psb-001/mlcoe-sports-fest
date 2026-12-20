-- 0004: Production scale indexes & concurrency guards for 500-600 concurrent students.
-- Eliminates full table scans on hot paths (auth, team feed, join requests, cron cleanup)
-- and enforces DB-level uniqueness on credentials and duplicate team creations.

-- Better Auth session & verification expiration cleanup (cron) + credential lookups
CREATE INDEX IF NOT EXISTS idx_session_expires_at
  ON session (expires_at);

CREATE INDEX IF NOT EXISTS idx_verification_expires_at
  ON verification (expires_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_account_provider_account
  ON account (provider_id, account_id);

CREATE INDEX IF NOT EXISTS idx_account_user_provider
  ON account (user_id, provider_id);

-- Students hot lookups (case-insensitive username, branch players, unprovisioned queue)
CREATE INDEX IF NOT EXISTS idx_students_username_lower
  ON students (LOWER(username));

CREATE INDEX IF NOT EXISTS idx_students_branch_role
  ON students (branch, role, auth_user_id);

CREATE INDEX IF NOT EXISTS idx_students_unprovisioned
  ON students (id)
  WHERE auth_user_id IS NULL;

-- Teams feed, admin filtering, status filtering, and double-click duplicate guard
CREATE INDEX IF NOT EXISTS idx_teams_branch_created
  ON teams (branch, created_at);

CREATE INDEX IF NOT EXISTS idx_teams_branch_sport_created
  ON teams (branch, sport, created_at);

CREATE INDEX IF NOT EXISTS idx_teams_created
  ON teams (created_at);

CREATE INDEX IF NOT EXISTS idx_teams_status
  ON teams (status);

CREATE UNIQUE INDEX IF NOT EXISTS idx_teams_captain_format_name
  ON teams (captain_id, format_code, LOWER(name));

-- Team members covering index for ordered roster & preview reads
CREATE INDEX IF NOT EXISTS idx_team_members_team_created
  ON team_members (team_id, created_at, user_id, is_captain);

-- Join requests pending counts (partial), team lists, and per-student lookups
CREATE INDEX IF NOT EXISTS idx_join_requests_pending_team
  ON join_requests (team_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_join_requests_team_created
  ON join_requests (team_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_join_requests_team_student_created
  ON join_requests (team_id, student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_join_requests_student_team_created
  ON join_requests (student_id, team_id, created_at DESC);

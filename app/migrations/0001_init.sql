-- MLCOE Sports Fest — Cloudflare D1 schema (students + teams; live scores stay in Convex)
-- IDs are 32-char alphanumeric strings (same shape the frontend URLs already expect).

CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  -- login identifier: PRN (students, normalised uppercase) or admin username (lowercase)
  username TEXT NOT NULL UNIQUE,
  prn TEXT,
  email TEXT,
  clerk_user_id TEXT UNIQUE,
  name TEXT NOT NULL,
  initials TEXT NOT NULL DEFAULT '',
  branch TEXT NOT NULL,
  year TEXT NOT NULL,
  roll TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'admin', 'scorer')),
  must_change_password INTEGER NOT NULL DEFAULT 1,
  claimed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_students_prn ON students (prn) WHERE prn IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_students_email ON students (email) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_students_branch ON students (branch);
CREATE INDEX IF NOT EXISTS idx_students_role ON students (role);

CREATE TABLE IF NOT EXISTS sport_formats (
  code TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  sport TEXT NOT NULL,
  squad_size INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('team', 'duo', 'single')),
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sport_formats_sport ON sport_formats (sport);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  format_code TEXT NOT NULL REFERENCES sport_formats(code),
  sport TEXT NOT NULL,
  branch TEXT NOT NULL,
  captain_id TEXT NOT NULL REFERENCES students(id),
  status TEXT NOT NULL DEFAULT 'forming' CHECK (status IN ('forming', 'full', 'closed')),
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_teams_branch ON teams (branch);
CREATE INDEX IF NOT EXISTS idx_teams_sport ON teams (sport);
CREATE INDEX IF NOT EXISTS idx_teams_captain ON teams (captain_id);
CREATE INDEX IF NOT EXISTS idx_teams_format ON teams (format_code);

CREATE TABLE IF NOT EXISTS team_members (
  team_id TEXT NOT NULL REFERENCES teams(id),
  user_id TEXT NOT NULL REFERENCES students(id),
  is_captain INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (team_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_team_members_user ON team_members (user_id);

-- Multiple rows per (team, student) are intentional: declined students re-apply.
CREATE TABLE IF NOT EXISTS join_requests (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL REFERENCES teams(id),
  student_id TEXT NOT NULL REFERENCES students(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_join_requests_team ON join_requests (team_id);
CREATE INDEX IF NOT EXISTS idx_join_requests_student ON join_requests (student_id);
CREATE INDEX IF NOT EXISTS idx_join_requests_team_student ON join_requests (team_id, student_id);

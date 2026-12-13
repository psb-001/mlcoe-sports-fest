// Frontend-only mock data (no backend yet). Shapes mirror the Supabase
// schema planned in PLAN.md: profiles / sports_formats / teams /
// team_members / join_requests.

export type Role = "student" | "admin";

export interface UserProfile {
  id: string;
  name: string;
  initials: string;
  email: string;
  branch: string;
  year: string;
  roll: string;
  phone: string;
  role: Role;
  mustChangePassword?: boolean;
}

export interface SportFormat {
  code: string;
  label: string;
  sport: string;
  squadSize: number;
  kind: "team" | "duo" | "single";
  tintVar: string; // CSS var name, e.g. --tint-sand
}

export const SPORT_FORMATS: SportFormat[] = [
  { code: "football", label: "Football · 11-a-side", sport: "Football", squadSize: 15, kind: "team", tintVar: "--tint-sky" },
  { code: "cricket", label: "Cricket · 11-a-side", sport: "Cricket", squadSize: 15, kind: "team", tintVar: "--tint-sand" },
  { code: "volleyball", label: "Volleyball · 6-a-side", sport: "Volleyball", squadSize: 12, kind: "team", tintVar: "--tint-clay" },
  { code: "kabaddi", label: "Kabaddi · 7 on court", sport: "Kabaddi", squadSize: 12, kind: "team", tintVar: "--tint-clay" },
  { code: "kho-kho", label: "Kho-Kho · 9 on court", sport: "Kho-Kho", squadSize: 12, kind: "team", tintVar: "--tint-pitch" },
  { code: "badminton-singles", label: "Badminton · Singles", sport: "Badminton", squadSize: 1, kind: "single", tintVar: "--tint-pitch" },
  { code: "badminton-doubles", label: "Badminton · Doubles (pair)", sport: "Badminton", squadSize: 2, kind: "duo", tintVar: "--tint-pitch" },
  { code: "badminton-mixed", label: "Badminton · Mixed Doubles (pair)", sport: "Badminton", squadSize: 2, kind: "duo", tintVar: "--tint-pitch" },
  { code: "tt-singles", label: "Table Tennis · Singles", sport: "Table Tennis", squadSize: 1, kind: "single", tintVar: "--tint-sky" },
  { code: "tt-doubles", label: "Table Tennis · Doubles (pair)", sport: "Table Tennis", squadSize: 2, kind: "duo", tintVar: "--tint-sky" },
  { code: "tt-mixed", label: "Table Tennis · Mixed Doubles (pair)", sport: "Table Tennis", squadSize: 2, kind: "duo", tintVar: "--tint-sky" },
  { code: "chess", label: "Chess · Single entry", sport: "Chess", squadSize: 1, kind: "single", tintVar: "--tint-sand" },
];

export const BRANCHES = ["CSE", "ECE", "MECH", "CIVIL", "EEE", "IT"];

export const CURRENT_USER: UserProfile = {
  id: "u-as",
  name: "Aarav Sharma",
  initials: "AS",
  email: "aarav@college.edu",
  branch: "CSE",
  year: "TY",
  roll: "42",
  phone: "+91 98200 11223",
  role: "student",
  mustChangePassword: true,
};

export interface Team {
  id: string;
  name: string;
  formatCode: string;
  branch: string;
  captainId: string;
  memberIds: string[];
  status: "forming" | "full" | "closed";
}

export const TEAMS: Team[] = [
  { id: "t1", name: "CSE Kings XI", formatCode: "cricket", branch: "CSE", captainId: "u-as", memberIds: ["u-as", "u-rk", "u-ps", "u-md", "u-tn", "u-vs", "u-ak"], status: "forming" },
  { id: "t2", name: "Bootleggers FC", formatCode: "football", branch: "CSE", captainId: "u-rm", memberIds: ["u-rm", "u-rk", "u-ps", "u-md", "u-tn", "u-vs", "u-ak", "u-rb", "u-dt"], status: "forming" },
  { id: "t3", name: "Raid Runnerz", formatCode: "kabaddi", branch: "CSE", captainId: "u-sp", memberIds: ["u-sp", "u-rk", "u-ps", "u-md", "u-tn", "u-vs", "u-ak", "u-rb", "u-dt", "u-as", "u-rm"], status: "forming" },
  { id: "t4", name: "Smash Cards", formatCode: "badminton-doubles", branch: "CSE", captainId: "u-kd", memberIds: ["u-kd"], status: "forming" },
  { id: "t5", name: "Net Ninjas", formatCode: "badminton-doubles", branch: "CSE", captainId: "u-mj", memberIds: ["u-mj", "u-as"], status: "full" },
  { id: "t6", name: "Goal Rush United", formatCode: "football", branch: "CSE", captainId: "u-dt", memberIds: ["u-dt", "u-rk", "u-ps", "u-md"], status: "forming" },
];

export const STUDENTS: UserProfile[] = [
  CURRENT_USER,
  { id: "u-sp", name: "Sneha Patil", initials: "SP", email: "sneha@college.edu", branch: "CSE", year: "SY", roll: "18", phone: "+91 99301 77890", role: "student" },
  { id: "u-rk", name: "Rohan Kulkarni", initials: "RK", email: "rohan@college.edu", branch: "MECH", year: "TY", roll: "07", phone: "+91 99871 20456", role: "student" },
  { id: "ft", name: "Fest Captain", initials: "FT", email: "organiser@college.edu", branch: "-", year: "-", roll: "-", phone: "+91 90000 00001", role: "admin" },
  { id: "u-mj", name: "Meera Joshi", initials: "MJ", email: "meera@college.edu", branch: "ECE", year: "SY", roll: "31", phone: "+91 76780 55210", role: "student" },
  { id: "u-rm", name: "Rohan Mehta", initials: "RM", email: "rohan.m@college.edu", branch: "CSE", year: "TY", roll: "12", phone: "+91 98220 66541", role: "student" },
  { id: "u-md", name: "Mohd. Danish", initials: "MD", email: "danish@college.edu", branch: "CSE", year: "SY", roll: "25", phone: "+91 90040 88731", role: "student" },
  { id: "u-tn", name: "Tanvi Nair", initials: "TN", email: "tanvi@college.edu", branch: "CSE", year: "FY", roll: "53", phone: "+91 98111 30987", role: "student" },
  { id: "u-vs", name: "Vihaan Singh", initials: "VS", email: "vihaan@college.edu", branch: "CSE", year: "SY", roll: "29", phone: "+91 98220 66541", role: "student" },
  { id: "u-ak", name: "Ananya Kapoor", initials: "AK", email: "ananya@college.edu", branch: "CSE", year: "TY", roll: "09", phone: "+91 99301 77890", role: "student" },
  { id: "u-rb", name: "Rudra Bhosale", initials: "RB", email: "rudra@college.edu", branch: "CSE", year: "FY", roll: "61", phone: "+91 90045 23108", role: "student" },
  { id: "u-kd", name: "Kabir Desai", initials: "KD", email: "kabir@college.edu", branch: "CSE", year: "TY", roll: "15", phone: "+91 77670 44129", role: "student" },
  { id: "u-dt", name: "Dev Thakur", initials: "DT", email: "dev@college.edu", branch: "CSE", year: "SY", roll: "22", phone: "+91 95520 66318", role: "student" },
  { id: "u-ps", name: "Parth Shah", initials: "PS", email: "parth@college.edu", branch: "CSE", year: "SY", roll: "17", phone: "+91 98220 00017", role: "student" },
];

export const byId = (id: string): UserProfile =>
  STUDENTS.find((s) => s.id === id) ?? STUDENTS[0];

export interface JoinRequest {
  id: string;
  teamId: string;
  studentId: string;
  status: "pending" | "approved" | "declined";
}

export const JOIN_REQUESTS: JoinRequest[] = [
  { id: "r1", teamId: "t1", studentId: "u-vs", status: "pending" },
  { id: "r2", teamId: "t1", studentId: "u-ak", status: "pending" },
  { id: "r3", teamId: "t1", studentId: "u-rb", status: "pending" },
  { id: "r4", teamId: "t6", studentId: "u-as", status: "pending" },
];

// Captain of Team t1 (CSE Kings XI) sees r1-r3 in the inbox.
export const PENDING_FOR_MY_TEAMS = JOIN_REQUESTS.filter(
  (r) => r.status === "pending" && TEAMS.some((t) => t.id === r.teamId && t.captainId === CURRENT_USER.id)
);

export const fmtOf = (team: Team): SportFormat =>
  SPORT_FORMATS.find((f) => f.code === team.formatCode) ?? SPORT_FORMATS[0];

/** CSS tint var for a format code (backend formats have no tint; UI-only). */
export const tintOf = (code: string): string =>
  SPORT_FORMATS.find((f) => f.code === code)?.tintVar ?? "--tint-sky";

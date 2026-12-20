/**
 * Canonical single source of truth for MLCOE Sports Fest sports, formats,
 * fixture stages/statuses, branch constants, and formatting helpers.
 */

export type SportSlug =
  | "football"
  | "cricket"
  | "volleyball"
  | "kabaddi"
  | "kho-kho"
  | "badminton"
  | "table-tennis"
  | "chess";

export type SportTint = "sky" | "sand" | "clay" | "pitch";
export type SportTintVar = "--tint-sky" | "--tint-sand" | "--tint-clay" | "--tint-pitch";

export interface SportFormatMeta {
  code: string;
  label: string;
  sport: string;
  squadSize: number;
  kind: "team" | "duo" | "single";
  tintVar: SportTintVar;
}

export interface SportMeta {
  slug: SportSlug;
  number: string;
  name: string;
  tagline: string;
  detail: string;
  squad: string;
  about: string;
  img: string;
  tint: SportTint;
  tintVar: SportTintVar;
  color: string;
  rot: number;
  rules: readonly string[];
  formats: readonly SportFormatMeta[];
}

export const SPORT_FORMATS: readonly SportFormatMeta[] = [
  { code: "football", label: "Football · 7-a-side", sport: "Football", squadSize: 12, kind: "team", tintVar: "--tint-sky" },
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

export function formatsForSport(sport: string): SportFormatMeta[] {
  return SPORT_FORMATS.filter((f) => f.sport === sport);
}

/** All 8 sports in public lineup order (matches LandingPage & SportPage numbering 01–08). */
export const SPORTS: readonly SportMeta[] = [
  {
    slug: "football",
    number: "01",
    name: "Football",
    tagline: "The beautiful game",
    detail: "7-a-side",
    squad: "Squad of 12",
    about:
      "Fast, short-format 7-a-side football - quick passing moves and finishes in front of goal. Branch squads of twelve battle through league rounds and knockouts to reach the final.",
    img: "/sports/football.webp",
    tint: "sky",
    tintVar: "--tint-sky",
    color: "#bfe0ff",
    rot: -3,
    rules: [
      "7 players per side on the field; squads carry 12 for the fest.",
      "Score by getting the ball into the opposition goal - most goals at full time wins.",
      "No deliberate handball. Fouls give free-kicks; serious fouls can mean a red card.",
      "Standard laws apply, including offside in the attacking half.",
      "Match duration, substitutions and tie-breakers are confirmed by the organisers before kickoff.",
    ],
    formats: formatsForSport("Football"),
  },
  {
    slug: "cricket",
    number: "02",
    name: "Cricket",
    tagline: "Bat. Ball. Glory.",
    detail: "11-a-side",
    squad: "Squad of 15",
    about:
      "Limited-overs cricket where one side piles up runs while the other hunts wickets. With batting and bowling squads of fifteen, every over swings the momentum in this game of patience and power.",
    img: "/sports/cricket.webp",
    tint: "sand",
    tintVar: "--tint-sand",
    color: "#ffe49a",
    rot: 2,
    rules: [
      "11 players per side; squads carry 15 for the fest.",
      "Batting team scores runs, bowling team defends its wickets - most runs wins.",
      "Limited-overs format. Overs per match are confirmed by the organisers.",
      "Standard laws apply, including no-balls, wides and LBW decisions by the umpire.",
      "Teams must report in full kit at the toss time shared in the fixtures.",
    ],
    formats: formatsForSport("Cricket"),
  },
  {
    slug: "volleyball",
    number: "03",
    name: "Volleyball",
    tagline: "Six up. All heart.",
    detail: "6-a-side",
    squad: "Squad of 12",
    about:
      "Six-a-side volleyball built on serve, set and spike. Every rally scores a point, rotations keep everyone involved, and matches are decided over the best of three sets.",
    img: "/sports/volleyball.webp",
    tint: "clay",
    tintVar: "--tint-clay",
    color: "#ffb59d",
    rot: -2,
    rules: [
      "6 players on court per team; squads carry 12 for the fest.",
      "Rally scoring - every rally earns a point. Sets are to 25 points (decider to 15).",
      "A team gets a maximum of three touches to send the ball over the net.",
      "Rotation is compulsory every time your team wins back the serve.",
      "Serve faults, net touches and centre-line faults follow standard volleyball rules.",
    ],
    formats: formatsForSport("Volleyball"),
  },
  {
    slug: "kabaddi",
    number: "04",
    name: "Kabaddi",
    tagline: "One breath. One raid.",
    detail: "7 on court",
    squad: "Squad of 12",
    about:
      "India's own contact sport - one raider crosses into enemy territory chanting kabaddi in a single breath while seven defenders chain together to stop him. One touch, one escape, one point at a time.",
    img: "/sports/kabaddi.webp",
    tint: "clay",
    tintVar: "--tint-clay",
    color: "#ffc9d9",
    rot: 3,
    rules: [
      "7 players on court per team; squads carry 12 for the fest.",
      'The raider must chant "kabaddi kabaddi" in a single breath while crossing into the opposition half.',
      "Touch a defender and return to your half safely to score. Get caught and the defence scores.",
      "Defenders must form a chain by holding hands while tackling the raider.",
      "One empty raid in a row earns nothing - play passive and the umpire calls it.",
    ],
    formats: formatsForSport("Kabaddi"),
  },
  {
    slug: "kho-kho",
    number: "05",
    name: "Kho-Kho",
    tagline: "Chase. Dodge. Repeat.",
    detail: "9 on court",
    squad: "Squad of 12",
    about:
      "Traditional Indian tag sport where nine chasers sit in a line relaying the call of 'kho' to set each other loose. Defenders dart in batches of three, dodging every tag until the turn ends.",
    img: "/sports/kho-kho.webp",
    tint: "pitch",
    tintVar: "--tint-pitch",
    color: "#b9efd2",
    rot: -3,
    rules: [
      "9 chasers on court per turn; squads carry 12 for the fest.",
      'Chasers sit in alternate directions and relay the next chaser with a "kho" and a tap.',
      "Defenders enter in batches of three and dodge to survive the turn.",
      "An active chaser may not cross the central lane except through a kho.",
      "Tagging all defenders ends the turn early - turns alternate between chasing and defending.",
    ],
    formats: formatsForSport("Kho-Kho"),
  },
  {
    slug: "badminton",
    number: "06",
    name: "Badminton",
    tagline: "Fast hands win it.",
    detail: "Single · Double · Mixed",
    squad: "Pairs for doubles",
    about:
      "The fastest racket sport on earth - explosive smashes, deceptive drops and lightning net play across singles, doubles and mixed doubles. Every rally scores, and every point is fought for.",
    img: "/sports/badminton.webp",
    tint: "pitch",
    tintVar: "--tint-pitch",
    color: "#d9ccff",
    rot: 2,
    rules: [
      "Formats: singles, doubles and mixed doubles - bring your partner for the doubles events.",
      "Rally scoring to 21 points; matches are best of 3 games.",
      "Serve diagonally into the correct service box, shuttle below waist height at contact.",
      "A fault if the shuttle lands out, hits the net and drops, or is struck twice.",
      "Players change ends between games; the decider switches at 11 points.",
    ],
    formats: formatsForSport("Badminton"),
  },
  {
    slug: "table-tennis",
    number: "07",
    name: "Table Tennis",
    tagline: "Blink and miss it.",
    detail: "Single · Double · Mixed",
    squad: "Pairs for doubles",
    about:
      "Blink-and-miss-it table tennis where spin, speed and reflexes decide rallies in seconds. Singles and doubles are played over quick-fire games to eleven points.",
    img: "/sports/table-tennis.webp",
    tint: "sky",
    tintVar: "--tint-sky",
    color: "#a8e6f5",
    rot: -2,
    rules: [
      "Formats: singles, doubles and mixed doubles - bring your partner for the doubles events.",
      "Games are to 11 points; matches are best of 5 games unless announced otherwise.",
      "Serve alternates every 2 points. In doubles, serve diagonally across the table.",
      "Let the ball bounce once on your side before hitting it - no volleying.",
      "White edges and corners are in. A ball touching the net cord on serve is a let and is re-served.",
    ],
    formats: formatsForSport("Table Tennis"),
  },
  {
    slug: "chess",
    number: "08",
    name: "Chess",
    tagline: "Every move matters.",
    detail: "Single entry",
    squad: "One board, one brain",
    about:
      "One board, one brain, sixty-four squares of pure strategy. Every move matters in this battle of wits, played under standard FIDE laws with a clock once the round begins.",
    img: "/sports/chess.webp",
    tint: "sand",
    tintVar: "--tint-sand",
    color: "#d8dbe8",
    rot: 3,
    rules: [
      "Single entry - one player, one board, one brain.",
      "Standard FIDE laws of chess apply, including touch-move.",
      "Clock format (rapid or classical) is confirmed by the organisers before round one.",
      "Win by checkmate or on time; draws follow standard stalemate and repetition rules.",
      "Arrive before your round starts - a late arrival can forfeit the game by organiser ruling.",
    ],
    formats: formatsForSport("Chess"),
  },
];

export const SPORT_SLUGS: readonly SportSlug[] = SPORTS.map((sport) => sport.slug);

export const SPORT_BY_SLUG: Record<string, SportMeta> = Object.fromEntries(
  SPORTS.map((sport) => [sport.slug, sport]),
);

/** Alias for SPORT_BY_SLUG matching SportPage lookups. */
export const SPORT_META = SPORT_BY_SLUG;

export const SPORT_BY_NAME: Record<string, SportMeta> = Object.fromEntries(
  SPORTS.map((sport) => [sport.name, sport]),
);

export const SPORT_ART_COLORS: Record<string, string> = Object.fromEntries(
  SPORTS.map((sport) => [sport.name, sport.color]),
);

/** Extracts up to 2 uppercase initials from a display name. */
export function getInitials(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
  return letters || "?";
}

/** Display order used in dashboard filter bars and fixture managers. */
export const SPORT_ORDER = [
  "Cricket",
  "Football",
  "Volleyball",
  "Kabaddi",
  "Kho-Kho",
  "Badminton",
  "Table Tennis",
  "Chess",
] as const;

export const SPORT_FILTERS = ["All sports", ...SPORT_ORDER] as const;

export const FIXTURE_STAGES = ["League", "Qualifier", "Semi-final", "Final"] as const;
export type FixtureStage = (typeof FIXTURE_STAGES)[number];

export const FIXTURE_STATUSES = ["scheduled", "live", "completed"] as const;
export type FixtureStatus = (typeof FIXTURE_STATUSES)[number];

export const BRANCHES = ["CSE", "ECE", "MECH", "CIVIL", "EEE", "IT"] as const;

/** Validates D1 team IDs (32-char alphanumeric, nanoid, or UUID) before hitting the API. */
export const TEAM_ID_RE = /^[A-Za-z0-9_-]{20,}$/;

/** FY = first-year batch, SY = second-year batch (stored codes → display label). */
export function yearLabel(year: string): string {
  if (year === "FY") return "First Year";
  if (year === "SY") return "Second Year";
  return year;
}

/** CSS tint variable name for a sport format code (UI-only decoration). */
export function tintOf(code: string): SportTintVar {
  return SPORT_FORMATS.find((f) => f.code === code)?.tintVar ?? "--tint-sky";
}

export function fixtureStatusLabel(status: FixtureStatus): string {
  return status === "live" ? "Live" : status === "completed" ? "Completed" : "Scheduled";
}

export function formatFixtureDate(iso: string): string {
  if (!iso) return "Date TBC";
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "Date TBC";
  return d.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

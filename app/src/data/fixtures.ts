// Slim compatibility re-exports from ./sports (prototype localStorage store removed;
// live fixtures are managed in Convex via convex/fixtures.ts).
export {
  FIXTURE_STAGES,
  FIXTURE_STATUSES,
  SPORT_ORDER,
  fixtureStatusLabel,
  formatFixtureDate,
  formatsForSport,
  type FixtureStage,
  type FixtureStatus,
} from "./sports";

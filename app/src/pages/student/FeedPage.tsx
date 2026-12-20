import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Info } from "lucide-react";
import { useSendJoinRequestMutation, useTeamFeedQuery } from "../../api/queries";
import { useMe } from "../../auth/session";
import { BtnP, TeamCard } from "../../components/ui";
import { SPORT_FILTERS } from "../../data/sports";
import { useDebouncedValue } from "../../lib/useDebouncedValue";

const VALID_SPORT_FILTERS: readonly string[] = SPORT_FILTERS;

export function FeedPage() {
  const me = useMe();
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 220);
  const [searchParams, setSearchParams] = useSearchParams();
  const [sport, setSport] = useState<string>(() => {
    const s = searchParams.get("sport");
    return s && VALID_SPORT_FILTERS.includes(s) ? s : "All sports";
  });

  const { data, isPending, isPlaceholderData, error } = useTeamFeedQuery({
    sport,
    search: debouncedQuery,
  });
  const sendJoin = useSendJoinRequestMutation();
  const joiningId = sendJoin.isPending ? (sendJoin.variables ?? null) : null;

  const handleJoin = (teamId: string) => {
    sendJoin.mutate(teamId);
  };

  const teams = data?.teams ?? [];

  return (
    <main className="maincol">
      <div className="pagehead">
        <div>
          <div className="eyebrow-txt">Student Dashboard</div>
          <h1>
            Teams forming in <em>{me?.branch ?? "your branch"}</em>
          </h1>
          <p className="sub">
            {data ? data.totalBranchTeams : "…"} teams · your branch · tap &ldquo;I want to
            join&rdquo; and the captain sees your phone
          </p>
        </div>
        <div
          className="pagehead-actions"
          style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}
        >
          <input
            className="search-pill"
            placeholder="Search teams…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search teams"
          />
          <BtnP to="/app/create">＋ Create team</BtnP>
        </div>
      </div>

      <div className="filters-row">
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {SPORT_FILTERS.map((s) => (
            <button
              key={s}
              type="button"
              className={sport === s ? "chip active" : "chip"}
              aria-pressed={sport === s}
              onClick={() => {
                setSport(s);
                setSearchParams(s === "All sports" ? {} : { sport: s }, { replace: true });
              }}
            >
              {s}
            </button>
          ))}
        </div>
        <span className="chip active" aria-label="Showing only your branch">
          ● {me?.branch ?? "…"} only
        </span>
      </div>

      {isPending && !data ? (
        <p role="status" style={{ color: "var(--muted)", fontWeight: 700 }}>
          Loading teams…
        </p>
      ) : error && !data ? (
        <p role="alert" style={{ color: "var(--danger)", fontWeight: 700 }}>
          {error.message}
        </p>
      ) : (
        <div
          className="team-grid"
          style={{
            opacity: isPlaceholderData ? 0.65 : 1,
            transition: "opacity 0.15s ease",
          }}
        >
          {teams.map((t) => (
            <TeamCard key={t._id} team={t} onJoin={handleJoin} joiningId={joiningId} />
          ))}
        </div>
      )}

      {data && teams.length === 0 ? (
        <p className="infostrip" style={{ color: "var(--muted)" }}>
          No teams match - try another sport, or start one yourself.
        </p>
      ) : null}

      <div className="infostrip">
        <Info size={18} color="var(--ink)" style={{ flex: "none" }} aria-hidden="true" />
        <div>
          Joining sends your <b>profile phone number</b> to that team&apos;s captain only. One
          pending request per team - captains approve from <b>My Teams</b>.
        </div>
      </div>
    </main>
  );
}

export default FeedPage;

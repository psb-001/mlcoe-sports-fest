import { useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Info } from "lucide-react";
import { apiErrorMessage } from "../../api/client";
import { useSendJoinRequestMutation, useTeamFeedQuery } from "../../api/queries";
import { useMe } from "../../auth/session";
import { BtnP, TeamCard } from "../../components/ui";
import { SPORT_FILTERS } from "../../data/sports";
import { useDebouncedValue } from "../../lib/useDebouncedValue";

const VALID_SPORT_FILTERS: readonly string[] = SPORT_FILTERS;
const FEED_PAGE_SIZE = 24;

function resolveSportParam(raw: string | null): string {
  return raw && VALID_SPORT_FILTERS.includes(raw) ? raw : "All sports";
}

export function FeedPage() {
  const me = useMe();
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 220);
  const [searchParams, setSearchParams] = useSearchParams();
  const sport = resolveSportParam(searchParams.get("sport"));
  const filterKey = `${sport}|${debouncedQuery}`;
  const [pageState, setPageState] = useState<{ key: string; count: number }>(() => ({
    key: filterKey,
    count: FEED_PAGE_SIZE,
  }));
  const visibleCount = pageState.key === filterKey ? pageState.count : FEED_PAGE_SIZE;

  // Single cached branch feed query; filter locally in useMemo for instant chip/search switches.
  const { data, isPending, isFetching, isError, error, refetch } = useTeamFeedQuery();
  const sendJoin = useSendJoinRequestMutation();

  const pendingRef = useRef<Set<string>>(new Set());
  const [pendingTeamIds, setPendingTeamIds] = useState<Set<string>>(() => new Set());

  const handleJoin = (teamId: string) => {
    if (pendingRef.current.has(teamId)) return;
    pendingRef.current.add(teamId);
    setPendingTeamIds(new Set(pendingRef.current));
    sendJoin.mutate(teamId, {
      onSettled: () => {
        pendingRef.current.delete(teamId);
        setPendingTeamIds(new Set(pendingRef.current));
      },
    });
  };

  const teams = useMemo(() => {
    const allTeams = data?.teams ?? [];
    const needle = debouncedQuery.trim().toLowerCase();
    return allTeams.filter((t) => {
      if (sport !== "All sports" && t.sport !== sport) return false;
      if (!needle) return true;
      return (
        t.name.toLowerCase().includes(needle) ||
        (t.captain?.name.toLowerCase().includes(needle) ?? false) ||
        t.sport.toLowerCase().includes(needle) ||
        t.formatLabel.toLowerCase().includes(needle) ||
        (t.note?.toLowerCase().includes(needle) ?? false)
      );
    });
  }, [data?.teams, sport, debouncedQuery]);

  const visibleTeams = useMemo(
    () => teams.slice(0, visibleCount),
    [teams, visibleCount],
  );
  const remainingTeams = Math.max(0, teams.length - visibleTeams.length);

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

      {isError ? (
        <div
          className="infostrip"
          role="alert"
          style={{
            borderColor: "var(--danger)",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <span style={{ color: "var(--danger)", fontWeight: 700 }}>
            {data
              ? `Couldn’t refresh teams (${apiErrorMessage(error)}). Showing cached teams.`
              : apiErrorMessage(error)}
          </span>
          <button
            type="button"
            className="btn-o"
            style={{ height: 38, padding: "0 16px" }}
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            {isFetching ? "Retrying…" : "Retry"}
          </button>
        </div>
      ) : null}

      {isPending && !data ? (
        <p role="status" style={{ color: "var(--muted)", fontWeight: 700 }}>
          Loading teams…
        </p>
      ) : data ? (
        <>
          <div className="team-grid">
            {visibleTeams.map((t) => (
              <TeamCard
                key={t._id}
                team={t}
                onJoin={handleJoin}
                joiningId={pendingTeamIds.has(t._id) ? t._id : null}
              />
            ))}
          </div>
          {remainingTeams > 0 ? (
            <div style={{ display: "flex", justifyContent: "center" }}>
              <button
                type="button"
                className="btn-o"
                onClick={() =>
                  setPageState({
                    key: filterKey,
                    count: visibleCount + FEED_PAGE_SIZE,
                  })
                }
              >
                Show {Math.min(FEED_PAGE_SIZE, remainingTeams)} more ({remainingTeams} remaining)
              </button>
            </div>
          ) : null}
        </>
      ) : null}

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

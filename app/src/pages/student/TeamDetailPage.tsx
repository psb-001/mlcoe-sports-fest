import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Check, Clock, Lock, Phone, Trash2, UserMinus, X } from "lucide-react";
import { apiErrorMessage } from "../../api/client";
import {
  useDecideJoinRequestMutation,
  useDeleteTeamMutation,
  useJoinRequestsQuery,
  useKickMemberMutation,
  useSendJoinRequestMutation,
  useTeamDetailQuery,
} from "../../api/queries";
import { Avatar, ProgressBar } from "../../components/ui";
import { TEAM_ID_RE, tintOf, yearLabel } from "../../data/sports";

export function TeamDetailPage() {
  const { id } = useParams();
  const validId = id && TEAM_ID_RE.test(id) ? id : undefined;
  return <TeamDetailContent key={validId ?? "none"} validId={validId} />;
}

function TeamDetailContent({ validId }: { validId: string | undefined }) {
  const navigate = useNavigate();

  const [deletedTeamId, setDeletedTeamId] = useState<string | null>(null);
  const isDeletedThisTeam = Boolean(validId && deletedTeamId === validId);

  const {
    data,
    isPending,
    isFetching,
    error,
    refetch,
  } = useTeamDetailQuery(isDeletedThisTeam ? undefined : validId);
  const team = data?.team;
  const isCaptain = team?.myRelation === "captain";
  const {
    data: requests,
    isPending: requestsPending,
    isFetching: requestsFetching,
    isError: requestsIsError,
    error: requestsError,
    refetch: refetchRequests,
  } = useJoinRequestsQuery(isDeletedThisTeam ? undefined : validId, isCaptain);

  const sendJoin = useSendJoinRequestMutation();
  const decideRequest = useDecideJoinRequestMutation(validId ?? "");
  const kickMember = useKickMemberMutation(validId ?? "");
  const deleteTeam = useDeleteTeamMutation();

  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);

  const decidingRef = useRef<Set<string>>(new Set());
  const [decidingIds, setDecidingIds] = useState<Set<string>>(() => new Set());
  const kickingRef = useRef<Set<string>>(new Set());

  if (!validId) {
    return (
      <main className="maincol">
        <p role="alert" style={{ color: "var(--danger)", fontWeight: 700 }}>
          Team not found.
        </p>
        <Link to="/app" style={{ fontWeight: 800, color: "var(--ink)" }}>
          ← Back to feed
        </Link>
      </main>
    );
  }

  if (isDeletedThisTeam) {
    return (
      <main className="maincol">
        <p role="status" style={{ color: "var(--muted)", fontWeight: 700 }}>
          Redirecting to feed…
        </p>
      </main>
    );
  }

  if (isPending && !data) {
    return (
      <main className="maincol">
        <p role="status" style={{ color: "var(--muted)", fontWeight: 700 }}>
          Loading team…
        </p>
      </main>
    );
  }

  if (error || !data || !team) {
    const isNotFoundOrForbidden = error && (error.status === 404 || error.status === 403);
    const message =
      error && !isNotFoundOrForbidden
        ? apiErrorMessage(error)
        : "This team doesn’t exist or isn’t in your branch.";
    return (
      <main className="maincol">
        <p role="alert" style={{ color: "var(--danger)", fontWeight: 700 }}>
          {message}
        </p>
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          {!isNotFoundOrForbidden ? (
            <button
              type="button"
              className="btn-p"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              {isFetching ? "Retrying…" : "Retry"}
            </button>
          ) : null}
          <Link to="/app" style={{ fontWeight: 800, color: "var(--ink)" }}>
            ← Back to feed
          </Link>
        </div>
      </main>
    );
  }

  const filled = team.memberCount;
  const slotsLeft = team.slotsLeft;
  const full = team.isFull;
  const tint = tintOf(team.formatCode);
  const captainRow = data.roster.find((m) => m.isCaptain);
  const pendingCount = (requests ?? []).filter((r) => r.status === "pending").length;

  const handleJoin = () => {
    if (sendJoin.isPending) return;
    sendJoin.mutate(team._id);
  };

  const handleDecide = (requestId: string, decision: "approved" | "declined") => {
    if (decidingRef.current.has(requestId)) return;
    decidingRef.current.add(requestId);
    setDecidingIds(new Set(decidingRef.current));
    decideRequest.mutate(
      { requestId, decision },
      {
        onSettled: () => {
          decidingRef.current.delete(requestId);
          setDecidingIds(new Set(decidingRef.current));
        },
      },
    );
  };

  const handleKick = (userId: string) => {
    if (kickingRef.current.has(userId)) return;
    kickingRef.current.add(userId);
    kickMember.mutate(userId, {
      onSettled: () => {
        kickingRef.current.delete(userId);
        setConfirmKickId(null);
      },
    });
  };

  const handleDeleteTeam = () => {
    if (deleteTeam.isPending) return;
    deleteTeam.mutate(team._id, {
      onSuccess: () => {
        setDeletedTeamId(team._id);
        navigate("/app", { replace: true });
      },
    });
  };

  return (
    <main className="maincol">
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <Link to="/app" style={{ fontWeight: 800, color: "var(--ink)", textDecoration: "none" }}>
          ← My Teams
        </Link>
        {full ? (
          <span className="pill pill-full">
            <Check size={13} strokeWidth={3} aria-hidden="true" /> FULL · {filled} / {team.squadSize}
          </span>
        ) : (
          <span className="pill pill-forming">
            FORMING · {slotsLeft} SLOT{slotsLeft === 1 ? "" : "S"} LEFT
          </span>
        )}
      </div>

      <section className="card" style={{ padding: 22, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span className="pill pill-sport" style={{ background: `var(${tint})` }}>
            {team.sport.toUpperCase()}
          </span>
          <span style={{ color: "var(--muted)", fontSize: 15 }}>
            {team.formatLabel.replace(`${team.sport} · `, "")} · {team.branch} branch
          </span>
        </div>
        <h1 className="team-detail-title">{team.name}</h1>
        {team.note ? (
          <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.55 }}>{team.note}</p>
        ) : null}
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Avatar ini={team.captain?.initials ?? "?"} bg={`var(${tint})`} s={38} />
          <span style={{ fontSize: 16 }}>
            <b>{team.captain?.name ?? "—"}</b> · Captain
            {isCaptain && captainRow?.phone ? ` · ${captainRow.phone}` : ""}
          </span>
        </div>
        <div>
          <div
            className="proglabels"
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 13,
              color: "var(--muted)",
              marginBottom: 5,
            }}
          >
            <span>Squad filled</span>
            <b style={{ color: "var(--ink)" }}>
              {filled} / {team.squadSize}
            </b>
          </div>
          <ProgressBar value={filled} max={team.squadSize} />
        </div>
        {!isCaptain ? (
          <div>
            {team.myRelation === "member" ? (
              <span className="sent-btn" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Check size={14} aria-hidden="true" /> You&rsquo;re on this team
              </span>
            ) : team.myRelation === "pending" ? (
              <span className="sent-btn" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Clock size={14} aria-hidden="true" /> Request sent - captain has your number
              </span>
            ) : full ? (
              <span className="full-btn">
                <Check size={14} strokeWidth={3} aria-hidden="true" /> Team full
              </span>
            ) : (
              <button
                type="button"
                className="join-btn"
                disabled={sendJoin.isPending}
                onClick={handleJoin}
              >
                {sendJoin.isPending ? "Sending…" : "I want to join"}
              </button>
            )}
          </div>
        ) : null}
      </section>

      <div style={{ display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
        <section className="card" style={{ flex: "1 1 380px", minWidth: 0, padding: 20 }}>
          <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 19, margin: "0 0 8px" }}>
            Members ({data.roster.length})
          </h2>
          {data.roster.map((m) => {
            const kickingThis = kickMember.isPending && kickMember.variables === m._id;
            return (
              <div className="member-row" key={m._id}>
                <Avatar ini={m.initials} bg="var(--tint-sky)" s={38} />
                <div className="who">
                  <span className="nm">
                    {m.name}{" "}
                    {m.isCaptain ? (
                      <span style={{ color: "#b3540a", fontWeight: 800 }}>★ Captain</span>
                    ) : null}
                  </span>
                  <span className="br">
                    {m.branch} · {yearLabel(m.year)} · Roll {m.roll}
                  </span>
                </div>
                <span className="ph">{m.phone ?? "••• •••"}</span>
                {isCaptain && !m.isCaptain ? (
                  confirmKickId === m._id ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <span style={{ fontSize: 13, fontWeight: 700 }}>
                        Remove {m.name.split(" ")[0]}?
                      </span>
                      <button
                        type="button"
                        className="reject-btn"
                        style={{ padding: "6px 12px", fontSize: 13 }}
                        disabled={kickingThis}
                        onClick={() => handleKick(m._id)}
                      >
                        {kickingThis ? "Removing…" : "Yes, remove"}
                      </button>
                      <button
                        type="button"
                        className="btn-o"
                        style={{ padding: "6px 12px", fontSize: 13 }}
                        disabled={kickingThis}
                        onClick={() => setConfirmKickId(null)}
                      >
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="reject-btn"
                      style={{ padding: "6px 12px", fontSize: 13 }}
                      onClick={() => setConfirmKickId(m._id)}
                      aria-label={`Kick ${m.name} from the team`}
                    >
                      <UserMinus
                        size={14}
                        style={{ verticalAlign: "-2px", marginRight: 4 }}
                        aria-hidden="true"
                      />{" "}
                      Kick
                    </button>
                  )
                ) : null}
              </div>
            );
          })}
          <p
            style={{
              margin: "8px 0 0",
              fontFamily: "var(--font-accent)",
              fontStyle: "italic",
              color: "var(--muted)",
              fontSize: 14,
            }}
          >
            {isCaptain ? "Phones are visible to you as captain." : "Phone numbers show to the captain only."}
          </p>
        </section>

        {isCaptain ? (
          <section
            className="card"
            style={{
              flex: "1 1 380px",
              minWidth: 0,
              padding: 20,
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 19, margin: 0 }}>
                Join requests
              </h2>
              <span className="nav-badge">{pendingCount}</span>
            </div>
            {requestsIsError ? (
              <div
                role="alert"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                  padding: "12px 14px",
                  border: "1.5px solid var(--danger)",
                  borderRadius: 12,
                  background: "#fdf0f0",
                }}
              >
                <span style={{ color: "var(--danger)", fontWeight: 700, fontSize: 14 }}>
                  {apiErrorMessage(requestsError)}
                </span>
                <button
                  type="button"
                  className="btn-o"
                  style={{ height: 34, padding: "0 14px", fontSize: 13 }}
                  disabled={requestsFetching}
                  onClick={() => void refetchRequests()}
                >
                  {requestsFetching ? "Retrying…" : "Retry"}
                </button>
              </div>
            ) : null}
            {requestsPending && !requests ? (
              <p role="status" style={{ margin: 0, color: "var(--muted)", fontWeight: 700 }}>
                Loading requests…
              </p>
            ) : !requestsIsError && (!requests || requests.length === 0) ? (
              <p style={{ margin: 0, color: "var(--muted)" }}>No join requests yet.</p>
            ) : (requests ?? []).length > 0 ? (
              (requests ?? []).map((r) => {
                const s = r.student;
                const decision = r.status;
                const decidingThis = decidingIds.has(r._id);
                return (
                  <div className="req-card" key={r._id}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <Avatar ini={s?.initials ?? "?"} bg="var(--tint-clay)" s={40} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 800 }}>{s?.name ?? "Unknown player"}</div>
                        <div style={{ fontSize: 13, color: "var(--muted)" }}>
                          {s ? `${s.branch} · ${yearLabel(s.year)} · Roll ${s.roll}` : ""}
                        </div>
                      </div>
                      <span style={{ fontWeight: 800, fontSize: 14, whiteSpace: "nowrap" }}>
                        <Phone
                          size={13}
                          style={{ verticalAlign: "-2px", marginRight: 4 }}
                          aria-hidden="true"
                        />
                        {r.phone ?? "No phone added"}
                      </span>
                    </div>
                    {decision === "pending" ? (
                      <div className="req-btns">
                        <button
                          type="button"
                          className="approve-btn"
                          disabled={slotsLeft <= 0 || decidingThis}
                          onClick={() => handleDecide(r._id, "approved")}
                        >
                          <Check
                            size={15}
                            style={{ verticalAlign: "-2px", marginRight: 4 }}
                            aria-hidden="true"
                          />{" "}
                          {decidingThis ? "Working…" : "Approve"}
                        </button>
                        <button
                          type="button"
                          className="reject-btn"
                          disabled={decidingThis}
                          onClick={() => handleDecide(r._id, "declined")}
                        >
                          <X
                            size={15}
                            style={{ verticalAlign: "-2px", marginRight: 4 }}
                            aria-hidden="true"
                          />{" "}
                          {decidingThis ? "Working…" : "Reject"}
                        </button>
                      </div>
                    ) : (
                      <span
                        className="pill"
                        style={{
                          alignSelf: "flex-start",
                          background:
                            decision === "approved" ? "var(--tint-pitch)" : "var(--danger)",
                          color: decision === "approved" ? "var(--ink)" : "#fff",
                        }}
                      >
                        {decision === "approved" ? (
                          <>
                            <Check size={13} strokeWidth={3} aria-hidden="true" /> Approved - on the
                            squad
                          </>
                        ) : (
                          <>
                            <X size={13} strokeWidth={3} aria-hidden="true" /> Declined
                          </>
                        )}
                      </span>
                    )}
                  </div>
                );
              })
            ) : null}
            <small className="note">
              Phone shows <b style={{ color: "var(--ink)" }}>only to this team&apos;s captain + admins</b>
              . Call them, confirm, approve - slot fills instantly everywhere.
            </small>
          </section>
        ) : null}
      </div>

      {isCaptain ? (
        <section className="card" style={{ padding: 20, border: "2px solid var(--danger)" }}>
          <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 19, margin: "0 0 6px" }}>
            Danger zone
          </h2>
          <p style={{ margin: "0 0 12px", color: "var(--muted)", lineHeight: 1.55 }}>
            Deleting <b style={{ color: "var(--ink)" }}>{team.name}</b> removes the team, every member
            and all join requests — permanently. This can&rsquo;t be undone.
          </p>
          {!deleteConfirm ? (
            <button
              type="button"
              className="reject-btn"
              style={{ padding: "10px 18px" }}
              onClick={() => setDeleteConfirm(true)}
            >
              <Trash2
                size={15}
                style={{ verticalAlign: "-2px", marginRight: 6 }}
                aria-hidden="true"
              />{" "}
              Delete team
            </button>
          ) : (
            <div role="alert" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <b>Delete this team for good?</b>
              <button
                type="button"
                className="btn-o"
                style={{ padding: "10px 18px" }}
                disabled={deleteTeam.isPending}
                onClick={() => setDeleteConfirm(false)}
              >
                Keep team
              </button>
              <button
                type="button"
                className="reject-btn"
                style={{ padding: "10px 18px" }}
                disabled={deleteTeam.isPending}
                onClick={handleDeleteTeam}
              >
                {deleteTeam.isPending ? "Deleting…" : "Yes, delete team"}
              </button>
            </div>
          )}
        </section>
      ) : null}

      <div className="infostrip">
        <Lock size={17} color="var(--ink)" style={{ flex: "none" }} aria-hidden="true" />
        <div>
          Approvals run as one transaction - capacity re-checked, member + status updated together.
          A squad can never overfill, even if clicks race.
        </div>
      </div>
    </main>
  );
}

export default TeamDetailPage;

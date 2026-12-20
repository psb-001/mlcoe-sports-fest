import { useId } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Users } from "lucide-react";
import { apiErrorMessage } from "../../api/client";
import { useCreateTeamMutation, useSportFormatsQuery } from "../../api/queries";
import { useMe } from "../../auth/session";
import { BtnO, LockedField, TeamCard, type TeamCardData } from "../../components/ui";
import { SPORT_FORMATS } from "../../data/sports";
import { createTeamSchema, type CreateTeamFormValues } from "../../lib/schemas";

export function CreateTeamPage() {
  const me = useMe();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nameId = useId();
  const formatId = useId();
  const noteId = useId();

  const { data: formatsQuery } = useSportFormatsQuery();
  const formats = formatsQuery && formatsQuery.length > 0 ? formatsQuery : SPORT_FORMATS;
  const createTeam = useCreateTeamMutation();

  const initialFormat = (() => {
    const s = searchParams.get("sport");
    return SPORT_FORMATS.find((f) => f.sport === s)?.code ?? "badminton-doubles";
  })();

  const {
    control,
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CreateTeamFormValues>({
    resolver: zodResolver(createTeamSchema),
    defaultValues: {
      name: "",
      formatCode: initialFormat,
      note: "",
    },
  });

  const [watchedName, watchedFormatCode] = useWatch({
    control,
    name: ["name", "formatCode"],
  });
  const fmt = formats.find((f) => f.code === watchedFormatCode) ?? formats[0] ?? SPORT_FORMATS[0];

  const preview: TeamCardData = {
    _id: "preview",
    name: (watchedName ?? "").trim() || "Your Team Name",
    branch: me?.branch ?? "",
    formatCode: fmt.code,
    sport: fmt.sport,
    formatLabel: fmt.label,
    squadSize: fmt.squadSize,
    kind: fmt.kind,
    status: fmt.squadSize === 1 ? "full" : "forming",
    captain: me ? { _id: me._id, name: me.name, initials: me.initials } : null,
    memberCount: 1,
    slotsLeft: Math.max(0, fmt.squadSize - 1),
    isFull: fmt.squadSize === 1,
    preview: me ? [{ _id: me._id, initials: me.initials }] : [],
    myRelation: "captain",
  };

  const onSubmit = async (values: CreateTeamFormValues) => {
    if (createTeam.isPending) return;
    try {
      const res = await createTeam.mutateAsync({
        name: values.name,
        formatCode: values.formatCode,
        note: values.note ? values.note : undefined,
      });
      navigate(`/app/team/${res.teamId}`);
    } catch {
      /* Error toast handled by useCreateTeamMutation; inline alert renders createTeam.error */
    }
  };

  return (
    <main className="maincol">
      <div className="pagehead" style={{ alignItems: "flex-start" }}>
        <div>
          <div className="eyebrow-txt">Create Team</div>
          <h1>
            Start a <em>new team</em>
          </h1>
          <p className="sub">
            You&apos;ll be captain. Players join by request - you approve from your inbox.
          </p>
        </div>
      </div>

      <div style={{ display: "flex", gap: 24, alignItems: "flex-start", flexWrap: "wrap" }}>
        <form
          className="card form-card"
          style={{ flex: "1 1 420px", minWidth: 0 }}
          onSubmit={handleSubmit(onSubmit)}
          noValidate
        >
          <label className="field" htmlFor={nameId}>
            <span className="lbl">TEAM NAME</span>
            <input
              id={nameId}
              className="input"
              placeholder="e.g. Smash Cards"
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? `${nameId}-error` : undefined}
              {...register("name")}
            />
            {errors.name?.message ? (
              <span
                id={`${nameId}-error`}
                role="alert"
                style={{ fontSize: 13.5, fontWeight: 700, color: "var(--danger)" }}
              >
                {errors.name.message}
              </span>
            ) : null}
          </label>

          <label className="field" htmlFor={formatId}>
            <span className="lbl">SPORT + FORMAT</span>
            <select
              id={formatId}
              className="select"
              aria-invalid={errors.formatCode ? true : undefined}
              aria-describedby={errors.formatCode ? `${formatId}-error` : undefined}
              {...register("formatCode")}
            >
              {formats.map((f) => (
                <option key={f.code} value={f.code}>
                  {f.label}
                </option>
              ))}
            </select>
            {errors.formatCode?.message ? (
              <span
                id={`${formatId}-error`}
                role="alert"
                style={{ fontSize: 13.5, fontWeight: 700, color: "var(--danger)" }}
              >
                {errors.formatCode.message}
              </span>
            ) : null}
          </label>

          <LockedField label="BRANCH (FROM PROFILE)" value={me?.branch ?? "…"} />

          <div className="squad-info">
            <Users size={18} style={{ flex: "none" }} aria-hidden="true" />
            <span>
              Squad size <b>{fmt.squadSize}</b> - you&apos;re member <b>1 of {fmt.squadSize}</b>
              {fmt.squadSize > 1
                ? `, ${fmt.squadSize - 1} slot${fmt.squadSize - 1 === 1 ? "" : "s"} open.`
                : ". Solo entry - you're done once created."}
            </span>
          </div>

          <label className="field" htmlFor={noteId}>
            <span className="lbl">NOTE FOR PLAYERS (OPTIONAL)</span>
            <input
              id={noteId}
              className="input"
              placeholder="Practice Tue/Thu evenings…"
              aria-invalid={errors.note ? true : undefined}
              aria-describedby={errors.note ? `${noteId}-error` : undefined}
              {...register("note")}
            />
            {errors.note?.message ? (
              <span
                id={`${noteId}-error`}
                role="alert"
                style={{ fontSize: 13.5, fontWeight: 700, color: "var(--danger)" }}
              >
                {errors.note.message}
              </span>
            ) : null}
          </label>

          {createTeam.error ? (
            <p role="alert" style={{ margin: 0, color: "var(--danger)", fontWeight: 700 }}>
              {apiErrorMessage(createTeam.error)}
            </p>
          ) : null}

          <div className="btnrow-end">
            <BtnO to="/app">Cancel</BtnO>
            <button className="btn-p" type="submit" disabled={createTeam.isPending}>
              {createTeam.isPending ? "Creating…" : "Create team →"}
            </button>
          </div>
        </form>

        <div
          className="create-preview-col"
          style={{ width: 360, maxWidth: "100%", display: "flex", flexDirection: "column", gap: 10 }}
        >
          <div className="eyebrow-txt">Feed preview - how it appears</div>
          <TeamCard team={preview} disableLink />
          <p style={{ margin: 0, color: "var(--muted)", fontSize: 14, lineHeight: 1.5 }}>
            Shown to {me?.branch ?? "your branch"} students in the branch feed instantly. When full,
            the Join button disables itself.
          </p>
        </div>
      </div>
    </main>
  );
}

export default CreateTeamPage;

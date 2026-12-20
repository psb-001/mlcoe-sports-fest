import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { apiErrorMessage } from "../../api/client";
import { useAdminTeamsQuery } from "../../api/queries";
import { FIXTURE_STAGES, SPORT_ORDER, formatsForSport } from "../../data/sports";
import { fixtureFormSchema, type FixtureFormValues } from "../../lib/schemas";

export type FixtureRow = FunctionReturnType<typeof api.fixtures.listAdmin>[number];

export interface FixtureFormProps {
  formRef?: RefObject<HTMLFormElement | null>;
  editingFixture: FixtureRow | null;
  onCancelEdit: () => void;
  onSaved?: () => void;
}

const DEFAULT_SPORT = SPORT_ORDER[0];
const DEFAULT_FORMAT = formatsForSport(DEFAULT_SPORT)[0]?.code ?? "cricket";

function makeBlankValues(sport: string, formatCode?: string): FixtureFormValues {
  const validFormats = formatsForSport(sport);
  const resolvedFormat =
    formatCode && validFormats.some((f) => f.code === formatCode)
      ? formatCode
      : (validFormats[0]?.code ?? "");
  return {
    sport,
    formatCode: resolvedFormat,
    teamAId: "",
    teamBId: "",
    stage: "League",
    date: "",
    venue: "",
    status: "scheduled",
    scoreA: "",
    scoreB: "",
  };
}

interface TeamOption {
  id: string;
  label: string;
  name: string;
}

/**
 * Create / edit fixture form for the Admin Portal.
 * Must be rendered inside `<FixturesProvider>` when Convex is configured.
 */
export function FixtureForm({
  formRef,
  editingFixture,
  onCancelEdit,
  onSaved,
}: FixtureFormProps) {
  const createFixture = useMutation(api.fixtures.createFixture);
  const updateFixture = useMutation(api.fixtures.updateFixture);
  const [serverErrorState, setServerErrorState] = useState<{
    key: string | null;
    message: string;
  } | null>(null);
  const editingKey = editingFixture?._id ?? null;
  const serverError =
    serverErrorState && serverErrorState.key === editingKey
      ? serverErrorState.message
      : null;
  const setServerError = (message: string | null) => {
    setServerErrorState(message ? { key: editingKey, message } : null);
  };
  const wasEditingRef = useRef(false);

  const {
    control,
    register,
    handleSubmit,
    reset,
    getValues,
    setValue,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<FixtureFormValues>({
    resolver: zodResolver(fixtureFormSchema),
    defaultValues: makeBlankValues(DEFAULT_SPORT, DEFAULT_FORMAT),
  });

  const watchedSport = useWatch({ control, name: "sport" }) ?? DEFAULT_SPORT;
  const watchedStatus = useWatch({ control, name: "status" }) ?? "scheduled";

  // Share the single cached `status: "all"` teams query with AdminPage (no duplicate D1 query).
  const {
    data: pickerData,
    isPending: teamsPending,
    isFetching: teamsFetching,
    isError: teamsIsError,
    error: teamsError,
    refetch: refetchTeams,
  } = useAdminTeamsQuery({ status: "all" });

  const sportTeams = useMemo(
    () => (pickerData?.teams ?? []).filter((t) => t.sport === watchedSport),
    [pickerData?.teams, watchedSport],
  );
  const teamsLoading = teamsPending && !pickerData;

  const formatOptions = useMemo(() => {
    const base = formatsForSport(watchedSport);
    if (
      editingFixture &&
      editingFixture.sport === watchedSport &&
      editingFixture.formatCode &&
      !base.some((f) => f.code === editingFixture.formatCode)
    ) {
      return [
        {
          code: editingFixture.formatCode,
          label: editingFixture.formatCode,
        },
        ...base,
      ];
    }
    return base;
  }, [watchedSport, editingFixture]);

  /* Include the currently edited fixture's team IDs immediately as fallback
     options so switching into edit mode never blanks out <select> values
     while the sport's teams list is still fetching (or if a team was removed). */
  const teamOptions = useMemo<TeamOption[]>(() => {
    const list: TeamOption[] = sportTeams.map((t) => ({
      id: t._id,
      name: t.name,
      label: `${t.name} (${t.branch})`,
    }));
    const seen = new Set(list.map((t) => t.id));
    if (editingFixture && editingFixture.sport === watchedSport) {
      if (editingFixture.teamAId && !seen.has(editingFixture.teamAId)) {
        list.unshift({
          id: editingFixture.teamAId,
          name: editingFixture.teamAName,
          label: editingFixture.teamAName,
        });
        seen.add(editingFixture.teamAId);
      }
      if (editingFixture.teamBId && !seen.has(editingFixture.teamBId)) {
        list.unshift({
          id: editingFixture.teamBId,
          name: editingFixture.teamBName,
          label: editingFixture.teamBName,
        });
      }
    }
    return list;
  }, [sportTeams, editingFixture, watchedSport]);

  /* Sync form values when entering, switching, or leaving edit mode without
     wiping selected teams during sport-team fetch transitions. */
  useEffect(() => {
    if (editingFixture) {
      wasEditingRef.current = true;
      reset({
        sport: editingFixture.sport,
        formatCode: editingFixture.formatCode,
        teamAId: editingFixture.teamAId,
        teamBId: editingFixture.teamBId,
        stage: editingFixture.stage,
        date: editingFixture.date,
        venue: editingFixture.venue,
        status: editingFixture.status,
        scoreA: editingFixture.scoreA,
        scoreB: editingFixture.scoreB,
      });
    } else if (wasEditingRef.current) {
      wasEditingRef.current = false;
      const currentSport = getValues("sport") || DEFAULT_SPORT;
      const currentFormat = getValues("formatCode");
      reset(makeBlankValues(currentSport, currentFormat));
    }
  }, [editingFixture, reset, getValues]);

  const onSubmit = async (values: FixtureFormValues) => {
    const teamAName =
      teamOptions.find((t) => t.id === values.teamAId)?.name ??
      (editingFixture?.teamAId === values.teamAId ? editingFixture.teamAName : "");
    const teamBName =
      teamOptions.find((t) => t.id === values.teamBId)?.name ??
      (editingFixture?.teamBId === values.teamBId ? editingFixture.teamBName : "");

    if (!teamAName || !teamBName) {
      setServerError("Pick both teams for this fixture.");
      return;
    }

    const isScheduled = values.status === "scheduled";
    const args = {
      sport: values.sport,
      formatCode: values.formatCode,
      teamAId: values.teamAId,
      teamBId: values.teamBId,
      teamAName,
      teamBName,
      stage: values.stage,
      date: values.date,
      venue: values.venue,
      status: values.status,
      scoreA: isScheduled ? "" : values.scoreA,
      scoreB: isScheduled ? "" : values.scoreB,
    };

    setServerError(null);
    try {
      if (editingFixture) {
        await updateFixture({
          fixtureId: editingFixture._id as Id<"fixtures">,
          ...args,
        });
        toast.success("Fixture updated!");
        onSaved?.();
      } else {
        await createFixture(args);
        toast.success("Fixture scheduled!");
        reset(makeBlankValues(values.sport, values.formatCode));
        onSaved?.();
      }
    } catch (err) {
      const msg = apiErrorMessage(err);
      setServerError(msg);
      toast.error(msg);
    }
  };

  const notEnoughTeams = !teamsLoading && !teamsIsError && Boolean(pickerData) && sportTeams.length < 2;
  const disableTeamPickers = !editingFixture && (notEnoughTeams || (teamsIsError && !pickerData));

  return (
    <form
      ref={formRef}
      className="card form-card admin-fx-form-card"
      onSubmit={handleSubmit(onSubmit)}
      noValidate
    >
      <h3>{editingFixture ? "Edit fixture" : "Create fixture"}</h3>
      <div className="admin-fx-grid">
        <label className="field">
          <span className="lbl">SPORT</span>
          <Controller
            control={control}
            name="sport"
            render={({ field }) => (
              <select
                className="select"
                aria-label="Fixture sport"
                aria-invalid={Boolean(errors.sport)}
                name={field.name}
                ref={field.ref}
                value={field.value}
                onBlur={field.onBlur}
                onChange={(e) => {
                  const nextSport = e.target.value;
                  field.onChange(nextSport);
                  const nextFormat = formatsForSport(nextSport)[0]?.code ?? "";
                  setValue("formatCode", nextFormat, { shouldValidate: false });
                  setValue("teamAId", "", { shouldValidate: false });
                  setValue("teamBId", "", { shouldValidate: false });
                  clearErrors(["formatCode", "teamAId", "teamBId"]);
                  setServerError(null);
                }}
              >
                {SPORT_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            )}
          />
          {errors.sport ? (
            <span className="admin-field-error" role="alert">
              {errors.sport.message}
            </span>
          ) : null}
        </label>

        <label className="field">
          <span className="lbl">FORMAT</span>
          <Controller
            control={control}
            name="formatCode"
            render={({ field }) => (
              <select
                className="select"
                aria-label="Fixture format"
                aria-invalid={Boolean(errors.formatCode)}
                name={field.name}
                ref={field.ref}
                value={field.value}
                onBlur={field.onBlur}
                onChange={field.onChange}
              >
                {formatOptions.map((f) => (
                  <option key={f.code} value={f.code}>
                    {f.label}
                  </option>
                ))}
              </select>
            )}
          />
          {errors.formatCode ? (
            <span className="admin-field-error" role="alert">
              {errors.formatCode.message}
            </span>
          ) : null}
        </label>

        <label className="field">
          <span className="lbl">TEAM A</span>
          <Controller
            control={control}
            name="teamAId"
            render={({ field }) => (
              <select
                className="select"
                aria-label="First team"
                aria-invalid={Boolean(errors.teamAId)}
                disabled={disableTeamPickers}
                name={field.name}
                ref={field.ref}
                value={field.value}
                onBlur={field.onBlur}
                onChange={field.onChange}
              >
                <option value="">
                  {teamsLoading && teamOptions.length === 0 ? "Loading teams…" : "Select team…"}
                </option>
                {teamOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            )}
          />
          {errors.teamAId ? (
            <span className="admin-field-error" role="alert">
              {errors.teamAId.message}
            </span>
          ) : null}
        </label>

        <label className="field">
          <span className="lbl">TEAM B</span>
          <Controller
            control={control}
            name="teamBId"
            render={({ field }) => (
              <select
                className="select"
                aria-label="Second team"
                aria-invalid={Boolean(errors.teamBId)}
                disabled={disableTeamPickers}
                name={field.name}
                ref={field.ref}
                value={field.value}
                onBlur={field.onBlur}
                onChange={field.onChange}
              >
                <option value="">
                  {teamsLoading && teamOptions.length === 0 ? "Loading teams…" : "Select team…"}
                </option>
                {teamOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            )}
          />
          {errors.teamBId ? (
            <span className="admin-field-error" role="alert">
              {errors.teamBId.message}
            </span>
          ) : null}
        </label>

        <label className="field">
          <span className="lbl">STAGE</span>
          <select
            className="select"
            aria-label="Fixture stage"
            aria-invalid={Boolean(errors.stage)}
            {...register("stage")}
          >
            {FIXTURE_STAGES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          {errors.stage ? (
            <span className="admin-field-error" role="alert">
              {errors.stage.message}
            </span>
          ) : null}
        </label>

        <label className="field">
          <span className="lbl">STATUS</span>
          <select
            className="select"
            aria-label="Fixture status"
            aria-invalid={Boolean(errors.status)}
            {...register("status")}
          >
            <option value="scheduled">Scheduled</option>
            <option value="live">Live</option>
            <option value="completed">Completed</option>
          </select>
          {errors.status ? (
            <span className="admin-field-error" role="alert">
              {errors.status.message}
            </span>
          ) : null}
        </label>

        <label className="field">
          <span className="lbl">DATE</span>
          <input
            className="input"
            type="date"
            aria-label="Fixture date"
            aria-invalid={Boolean(errors.date)}
            {...register("date")}
          />
          {errors.date ? (
            <span className="admin-field-error" role="alert">
              {errors.date.message}
            </span>
          ) : null}
        </label>

        <label className="field">
          <span className="lbl">VENUE</span>
          <input
            className="input"
            placeholder="e.g. Main Football Ground"
            aria-label="Fixture venue"
            aria-invalid={Boolean(errors.venue)}
            {...register("venue")}
          />
          {errors.venue ? (
            <span className="admin-field-error" role="alert">
              {errors.venue.message}
            </span>
          ) : null}
        </label>

        <label className="field">
          <span className="lbl">SCORE - TEAM A</span>
          <input
            className="input"
            placeholder="-"
            inputMode="numeric"
            disabled={watchedStatus === "scheduled"}
            aria-label="Score for team A"
            aria-invalid={Boolean(errors.scoreA)}
            {...register("scoreA")}
          />
          {errors.scoreA ? (
            <span className="admin-field-error" role="alert">
              {errors.scoreA.message}
            </span>
          ) : null}
        </label>

        <label className="field">
          <span className="lbl">SCORE - TEAM B</span>
          <input
            className="input"
            placeholder="-"
            inputMode="numeric"
            disabled={watchedStatus === "scheduled"}
            aria-label="Score for team B"
            aria-invalid={Boolean(errors.scoreB)}
            {...register("scoreB")}
          />
          {errors.scoreB ? (
            <span className="admin-field-error" role="alert">
              {errors.scoreB.message}
            </span>
          ) : null}
        </label>

        {teamsIsError ? (
          <div
            role="alert"
            style={{
              gridColumn: "1 / -1",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
              padding: "10px 14px",
              border: "1.5px solid var(--danger)",
              borderRadius: 12,
              background: "#fdf0f0",
            }}
          >
            <span style={{ color: "var(--danger)", fontWeight: 700, fontSize: 14 }}>
              Couldn&rsquo;t load registered teams ({apiErrorMessage(teamsError)}).
            </span>
            <button
              type="button"
              className="btn-o"
              style={{ height: 34, padding: "0 14px", fontSize: 13 }}
              disabled={teamsFetching}
              onClick={() => void refetchTeams()}
            >
              {teamsFetching ? "Retrying…" : "Retry"}
            </button>
          </div>
        ) : null}

        {notEnoughTeams ? (
          <p className="note" role="status" style={{ gridColumn: "1 / -1" }}>
            Needs 2 registered {watchedSport} teams before a fixture can be created - currently{" "}
            {sportTeams.length} registered.
          </p>
        ) : null}

        {serverError ? (
          <p
            role="alert"
            style={{ gridColumn: "1 / -1", margin: 0, color: "var(--danger)", fontWeight: 700 }}
          >
            {serverError}
          </p>
        ) : null}

        <div className="admin-fx-actions">
          {editingFixture ? (
            <button type="button" className="btn-o" onClick={onCancelEdit}>
              Cancel edit
            </button>
          ) : null}
          <button type="submit" className="btn-p" disabled={isSubmitting}>
            {isSubmitting ? "Saving…" : editingFixture ? "Save changes" : "Create fixture →"}
          </button>
        </div>
      </div>
    </form>
  );
}

export default FixtureForm;

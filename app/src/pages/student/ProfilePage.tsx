import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronRight, LogOut } from "lucide-react";
import { apiErrorMessage } from "../../api/client";
import {
  useChangePasswordMutation,
  useMeQuery,
  useMyTeamsQuery,
  useUpdateProfileMutation,
} from "../../api/queries";
import { useSignOut } from "../../auth/session";
import { PasswordField } from "../../components/PasswordField";
import { Avatar, LockedField } from "../../components/ui";
import { tintOf, yearLabel } from "../../data/sports";
import {
  changePasswordSchema,
  phoneProfileSchema,
  type ChangePasswordFormValues,
  type PhoneProfileFormValues,
} from "../../lib/schemas";

export function ProfilePage() {
  const meQuery = useMeQuery(true);
  const me = meQuery.data;
  const signOut = useSignOut();
  const phoneId = useId();
  const {
    data: myTeams,
    isPending: myTeamsPending,
    isFetching: myTeamsFetching,
    isError: myTeamsIsError,
    error: myTeamsError,
    refetch: refetchMyTeams,
  } = useMyTeamsQuery(Boolean(me));

  const updateProfile = useUpdateProfileMutation();
  const changePassword = useChangePasswordMutation();

  const [signingOut, setSigningOut] = useState(false);
  const [profileServerError, setProfileServerError] = useState<string | null>(null);
  const [pwdServerError, setPwdServerError] = useState<string | null>(null);

  const {
    register: registerPhone,
    handleSubmit: handlePhoneSubmit,
    reset: resetPhone,
    formState: { errors: phoneErrors, isDirty: phoneIsDirty },
  } = useForm<PhoneProfileFormValues>({
    resolver: zodResolver(phoneProfileSchema),
    defaultValues: {
      phone: me?.phone ?? "",
    },
  });

  const {
    register: registerPwd,
    handleSubmit: handlePwdSubmit,
    reset: resetPwd,
    formState: { errors: pwdErrors },
  } = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  const meId = me?._id;
  const mePhone = me?.phone ?? "";
  const prevMeIdRef = useRef<string | undefined>(meId);
  useEffect(() => {
    if (!meId) return;
    const userChanged = prevMeIdRef.current !== meId;
    prevMeIdRef.current = meId;
    if (userChanged || !phoneIsDirty) {
      resetPhone({ phone: mePhone });
    }
  }, [meId, mePhone, phoneIsDirty, resetPhone]);

  if (meQuery.isError && !me) {
    return (
      <main className="maincol">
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
            {apiErrorMessage(meQuery.error)}
          </span>
          <button
            type="button"
            className="btn-p"
            disabled={meQuery.isFetching}
            onClick={() => void meQuery.refetch()}
          >
            {meQuery.isFetching ? "Retrying…" : "Retry"}
          </button>
        </div>
      </main>
    );
  }

  if (meQuery.isPending && !me) {
    return (
      <main className="maincol">
        <p role="status" style={{ color: "var(--muted)", fontWeight: 700 }}>
          Loading profile…
        </p>
      </main>
    );
  }
  if (!me) return null;

  const handleSignOut = () => {
    if (signingOut) return;
    setSigningOut(true);
    void signOut("/login").finally(() => setSigningOut(false));
  };

  const onSaveProfile = async (values: PhoneProfileFormValues) => {
    setProfileServerError(null);
    try {
      const updated = await updateProfile.mutateAsync({ phone: values.phone });
      resetPhone({ phone: updated.phone ?? values.phone });
    } catch (err) {
      setProfileServerError(apiErrorMessage(err));
    }
  };

  const onSavePassword = async (values: ChangePasswordFormValues) => {
    setPwdServerError(null);
    try {
      await changePassword.mutateAsync({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      resetPwd();
    } catch (err) {
      setPwdServerError(apiErrorMessage(err));
    }
  };

  const phoneHintId = `${phoneId}-hint`;
  const phoneErrorId = `${phoneId}-error`;
  const phoneDescribedBy = [phoneHintId, phoneErrors.phone ? phoneErrorId : null]
    .filter(Boolean)
    .join(" ");

  return (
    <main className="maincol">
      <div className="pagehead">
        <div>
          <div className="eyebrow-txt">My Account</div>
          <h1>
            <em>Profile</em>
          </h1>
        </div>
        <button
          type="button"
          className="btn-o"
          disabled={signingOut}
          onClick={handleSignOut}
        >
          <LogOut
            size={15}
            style={{ verticalAlign: "-2px", marginRight: 6 }}
            aria-hidden="true"
          />{" "}
          {signingOut ? "Logging out…" : "Log out"}
        </button>
      </div>

      <section className="card profile-hero" aria-label="Profile summary">
        <Avatar ini={me.initials} s={64} />
        <div className="profile-hero-main">
          <h2 className="profile-name">{me.name || "Student"}</h2>
          <div className="profile-chips">
            <span className="profile-chip">{me.branch} branch</span>
            <span className="profile-chip">{yearLabel(me.year)}</span>
            <span className="profile-chip profile-chip--num">Roll {me.roll}</span>
            {me.prn ? (
              <span className="profile-chip profile-chip--num" translate="no">
                PRN {me.prn}
              </span>
            ) : null}
          </div>
        </div>
      </section>

      <div className="profile-grid">
        <form
          className="card form-card"
          style={{ minWidth: 0 }}
          onSubmit={handlePhoneSubmit(onSaveProfile)}
          noValidate
        >
          <h2>Your details</h2>
          <p style={{ margin: "0 0 18px", color: "var(--muted)", lineHeight: 1.55 }}>
            Add or update your phone number — captains use it when you request to join a team.
          </p>
          <label className="field" htmlFor={phoneId}>
            <span className="lbl">PHONE NUMBER</span>
            <input
              id={phoneId}
              className="input"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="+91 98765 43210…"
              aria-invalid={phoneErrors.phone ? true : undefined}
              aria-describedby={phoneDescribedBy}
              {...registerPhone("phone")}
            />
            <span id={phoneHintId} className="hint">
              Captains see this number when you request to join their team. Double-check it!
            </span>
            {phoneErrors.phone?.message ? (
              <span
                id={phoneErrorId}
                role="alert"
                style={{ fontSize: 13.5, fontWeight: 700, color: "var(--danger)" }}
              >
                {phoneErrors.phone.message}
              </span>
            ) : null}
          </label>

          <div className="profile-locked-grid" style={{ marginTop: 22 }}>
            <LockedField label="FULL NAME" value={me.name} />
            <LockedField label="PRN NO (LOGIN ID)" value={me.prn ?? "—"} />
            <LockedField label="BRANCH" value={me.branch} />
            <LockedField label="COLLEGE EMAIL" value={me.email ?? "—"} />
            <LockedField label="YEAR" value={yearLabel(me.year)} />
            <LockedField label="ROLL NO" value={me.roll} />
          </div>

          {profileServerError ? (
            <p role="alert" style={{ margin: 0, color: "var(--danger)", fontWeight: 700 }}>
              {profileServerError}
            </p>
          ) : null}

          <div className="btnrow-end">
            <button className="btn-p" type="submit" disabled={updateProfile.isPending}>
              {updateProfile.isPending ? "Saving…" : "Save profile"}
            </button>
          </div>
        </form>

        <div style={{ display: "flex", flexDirection: "column", gap: 20, minWidth: 0 }}>
          <form className="card form-card" onSubmit={handlePwdSubmit(onSavePassword)} noValidate>
            <h2>Set your own password</h2>
            <p style={{ margin: "0 0 18px", color: "var(--muted)", lineHeight: 1.55 }}>
              10+ characters. Changing it signs out your other sessions.
            </p>
            <input
              type="hidden"
              name="username"
              value={me.prn ?? me.email ?? ""}
              autoComplete="username"
              readOnly
            />
            <PasswordField
              variant="dashboard"
              label="CURRENT PASSWORD"
              placeholder="Your current password…"
              autoComplete="current-password"
              error={pwdErrors.currentPassword?.message}
              {...registerPwd("currentPassword")}
            />
            <PasswordField
              variant="dashboard"
              label="NEW PASSWORD"
              placeholder="Min. 10 characters…"
              autoComplete="new-password"
              error={pwdErrors.newPassword?.message}
              {...registerPwd("newPassword")}
            />
            <PasswordField
              variant="dashboard"
              label="CONFIRM PASSWORD"
              placeholder="Repeat it…"
              autoComplete="new-password"
              error={pwdErrors.confirmPassword?.message}
              {...registerPwd("confirmPassword")}
            />
            {pwdServerError ? (
              <p role="alert" style={{ margin: 0, color: "var(--danger)", fontWeight: 700 }}>
                {pwdServerError}
              </p>
            ) : null}
            <div className="btnrow-end">
              <button className="btn-p" type="submit" disabled={changePassword.isPending}>
                {changePassword.isPending ? "Updating…" : "Update password"}
              </button>
            </div>
          </form>

          <section className="card form-card" style={{ padding: 22 }} aria-label="My teams">
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <h2 style={{ margin: 0 }}>My teams</h2>
              {myTeams && myTeams.length > 0 ? (
                <span className="nav-badge" aria-label={`${myTeams.length} teams`}>
                  {myTeams.length}
                </span>
              ) : null}
            </div>
            {myTeamsIsError ? (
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
                  {apiErrorMessage(myTeamsError)}
                </span>
                <button
                  type="button"
                  className="btn-o"
                  style={{ height: 34, padding: "0 14px", fontSize: 13 }}
                  disabled={myTeamsFetching}
                  onClick={() => void refetchMyTeams()}
                >
                  {myTeamsFetching ? "Retrying…" : "Retry"}
                </button>
              </div>
            ) : null}
            {myTeamsPending && !myTeams ? (
              <p role="status" style={{ margin: 0, color: "var(--muted)", fontWeight: 700 }}>
                Loading your teams…
              </p>
            ) : !myTeamsIsError && (!myTeams || myTeams.length === 0) ? (
              <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.55 }}>
                No teams yet — join one from the feed or create your own.
              </p>
            ) : (myTeams ?? []).length > 0 ? (
              (myTeams ?? []).map((t) => (
                <Link key={t._id} to={`/app/team/${t._id}`} className="myteam-row">
                  <span
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      background: `var(${tintOf(t.formatCode)})`,
                      border: "1.5px solid var(--hair-strong)",
                      flex: "none",
                    }}
                  />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="myteam-name">{t.name}</span>
                    <span className="myteam-meta">
                      {t.sport} · {t.myRole === "captain" ? "★ Captain" : "Member"} ·{" "}
                      {t.memberCount} / {t.squadSize}
                    </span>
                  </span>
                  <span className="myteam-go">
                    {t.myRole === "captain" ? `Manage · ${t.pendingCount} req →` : "View →"}
                  </span>
                  <ChevronRight size={16} color="var(--muted)" aria-hidden="true" />
                </Link>
              ))
            ) : null}
          </section>
        </div>
      </div>
    </main>
  );
}

export default ProfilePage;

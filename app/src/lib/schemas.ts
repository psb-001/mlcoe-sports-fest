import { z } from "zod";
import { FIXTURE_STAGES, FIXTURE_STATUSES } from "../data/sports";

export const PHONE_RE = /^\+?[0-9][0-9\s-]{7,19}$/;

export const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Enter your PRN or username."),
  password: z.string().min(1, "Enter your password."),
  remember: z.boolean(),
});
export type LoginFormValues = z.infer<typeof loginSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: z
      .string()
      .min(10, "New password must be at least 10 characters.")
      .max(128, "Password must be at most 128 characters."),
    confirmPassword: z.string().min(1, "Confirm your new password."),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    message: "New password must be different from your current password.",
    path: ["newPassword"],
  });
export type ChangePasswordFormValues = z.infer<typeof changePasswordSchema>;

export const phoneProfileSchema = z.object({
  phone: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || PHONE_RE.test(v),
      "Enter a valid phone number (e.g. +91 98765 43210).",
    ),
});
export type PhoneProfileFormValues = z.infer<typeof phoneProfileSchema>;

export const createTeamSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Team name must be at least 2 characters.")
    .max(60, "Team name must be at most 60 characters."),
  formatCode: z.string().min(1, "Select a sport and format."),
  note: z.string().trim().max(500, "Note must be at most 500 characters.").optional(),
});
export type CreateTeamFormValues = z.infer<typeof createTeamSchema>;

export const fixtureFormSchema = z
  .object({
    sport: z.string().min(1, "Select a sport."),
    formatCode: z.string().min(1, "Select a format."),
    teamAId: z.string().min(1, "Pick both teams for this fixture."),
    teamBId: z.string().min(1, "Pick both teams for this fixture."),
    stage: z.enum(FIXTURE_STAGES, { error: "Pick a valid stage." }),
    date: z.string().trim().max(32, "Date is too long."),
    venue: z.string().trim().max(120, "Venue must be at most 120 characters."),
    status: z.enum(FIXTURE_STATUSES, { error: "Pick a valid status." }),
    scoreA: z.string().trim().max(32, "Score is too long."),
    scoreB: z.string().trim().max(32, "Score is too long."),
  })
  .refine((v) => !v.teamAId || !v.teamBId || v.teamAId !== v.teamBId, {
    message: "A team can't play itself — pick two different teams.",
    path: ["teamBId"],
  });
export type FixtureFormValues = z.infer<typeof fixtureFormSchema>;

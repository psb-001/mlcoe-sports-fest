import { useId, useState, type InputHTMLAttributes, type Ref } from "react";
import { Eye, EyeOff } from "lucide-react";

export interface PasswordFieldProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: string;
  error?: string;
  hint?: string;
  /** "dashboard" matches `.shell`/`.authgate` styles; "login" matches `.login-page` sticker styles. */
  variant?: "dashboard" | "login";
  ref?: Ref<HTMLInputElement>;
}

/**
 * Unified accessible password input with Show/Hide toggle.
 * Works seamlessly with React Hook Form (`{...register("password")}`) or
 * controlled `value`/`onChange` props.
 */
export function PasswordField({
  label,
  error,
  hint,
  variant = "dashboard",
  id,
  className,
  spellCheck = false,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  ref,
  ...rest
}: PasswordFieldProps) {
  const [show, setShow] = useState(false);
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = [ariaDescribedBy, hintId, errorId].filter(Boolean).join(" ") || undefined;

  const isLogin = variant === "login";

  return (
    <label className="field" htmlFor={inputId}>
      <span className="lbl">{label}</span>
      <span
        className={isLogin ? "login-pwd-wrap" : undefined}
        style={isLogin ? undefined : { position: "relative", display: "block" }}
      >
        <input
          {...rest}
          ref={ref}
          id={inputId}
          type={show ? "text" : "password"}
          spellCheck={spellCheck}
          className={[
            "input",
            isLogin ? "login-pwd-input" : "pwd-mini-input",
            className,
          ]
            .filter(Boolean)
            .join(" ")}
          aria-invalid={error ? true : ariaInvalid}
          aria-describedby={describedBy}
        />
        <button
          type="button"
          className={isLogin ? "login-pwd-toggle" : "pwd-toggle-mini"}
          onClick={() => setShow((prev) => !prev)}
          aria-label={show ? "Hide password" : "Show password"}
          aria-pressed={show}
        >
          {show ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}{" "}
          {show ? "Hide" : "Show"}
        </button>
      </span>
      {hint ? (
        <span id={hintId} className="hint">
          {hint}
        </span>
      ) : null}
      {error ? (
        <span
          id={errorId}
          role="alert"
          style={{ fontSize: 13.5, fontWeight: 700, color: "var(--danger)" }}
        >
          {error}
        </span>
      ) : null}
    </label>
  );
}

export default PasswordField;

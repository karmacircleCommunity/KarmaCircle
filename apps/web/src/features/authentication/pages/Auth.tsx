// Import statements
import { UserType } from "@/types/user";
import { Button } from "@components";
import {
  RequiredMark,
  inputClasses,
} from "@features/authentication/components/AuthFieldKit";
import AuthLayout from "@features/authentication/components/AuthLayout";
import { useAuth } from "@features/authentication/hooks/useAuth";
import type { AuthErrors, Credentials } from "@features/authentication/types";
import { AuthType } from "@features/authentication/types";
import {
  PASSWORD_STRENGTH_META,
  getPasswordStrength,
} from "@features/authentication/utils/passwordStrength";
import {
  rememberReturnPath,
  returnPathFromState,
} from "@features/authentication/utils/returnPath";
import { validateEmail } from "@features/authentication/utils/validateEmail";
import { CheckEmailExists, GoogleAuth } from "@services/KarmaCircleApi";
import { authTypeOptions, nameRegex, STATUSCODE } from "@statics/Constants";
import { showErrorToast } from "@utils/Toasts";
import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { FaEye } from "react-icons/fa";
import { FaEyeSlash } from "react-icons/fa6";
import { FcGoogle } from "react-icons/fc";
import { Link, useLocation } from "react-router-dom";

// One flow, three steps, no separate "Sign In"/"Sign Up" pages:
//   "email"  — pick individual/organization, enter email, Continue.
//   "signin" — CheckEmailExists found an account: email is locked in,
//              password only.
//   "signup" — CheckEmailExists found nothing: email is locked in,
//              name + password.
// Which of "signin"/"signup" the user lands on is decided by the live
// duplicate-email check below, not by which route (/auth/signin vs
// /auth/signup) they arrived on — both routes mount this same component
// and both start at "email". See docs/specs/authentication.md.
type FlowStep = "email" | "signin" | "signup";

const Auth = () => {
  const location = useLocation();

  // Carried over from ResetPassword.tsx's post-reset redirect — same
  // router-state convention the "signin" step below uses to carry *its*
  // own email forward to ForgotPassword. A string here only ever means a
  // real, existing account (the backend resolved it off a single-use
  // reset token), so skip straight to "signin" with it locked in rather
  // than re-running CheckEmailExists on an email we already know exists.
  const carriedEmail = (location.state as { email?: unknown } | null)?.email;
  const hasCarriedEmail =
    typeof carriedEmail === "string" && carriedEmail.length > 0;
  // Set when a page asked the visitor to sign in first, for example the Join
  // button on an event: signing in or up ends back on that page.
  const returnTo = returnPathFromState(location.state);

  const [step, setStep] = useState<FlowStep>(
    hasCarriedEmail ? "signin" : "email",
  );
  const [credentials, setCredentials] = useState<Credentials>({
    name: "",
    email: hasCarriedEmail ? carriedEmail : "",
    password: "",
    userType: authTypeOptions[0],
  });
  const [errors, setErrors] = useState<AuthErrors>({});
  const [showPassword, setShowPassword] = useState(false);

  // Loading state for the email step's own CheckEmailExists call — kept
  // separate from useAuth's `loading`, which only covers the final
  // sign-in/sign-up submit.
  const [checkingEmail, setCheckingEmail] = useState(false);

  // useAuth's branch (password-strength gate vs plain non-empty check, and
  // which endpoint to hit) follows whichever step we've landed on. Calling
  // the hook with a value that changes across renders is fine — it's still
  // called unconditionally, in the same position, on every render.
  const authType = step === "signup" ? AuthType.SignUp : AuthType.SignIn;
  const { authenticateUser, loading } = useAuth(authType, returnTo);

  const isIndividual = credentials.userType?.value === UserType.Individual;
  const isEmailFormatValid = validateEmail(credentials.email) === null;
  const passwordStrength = getPasswordStrength(credentials.password);

  // A duplicate the live check below missed (e.g. a race with another
  // signup for the same email) still surfaces as `errors.email` from the
  // signup step's final submit (useAuth.ts maps the backend's 409 onto
  // it) — the email field isn't on screen there, so step back to give it
  // somewhere to render.
  useEffect(() => {
    if (step === "signup" && errors.email) {
      setStep("email");
    }
  }, [step, errors.email]);

  const setUserType = (option: (typeof authTypeOptions)[number]) => {
    setCredentials((prev) => ({ ...prev, userType: option }));
  };

  const handleContinue = async () => {
    const emailError = validateEmail(credentials.email);
    if (emailError) {
      setErrors((prev) => ({ ...prev, email: emailError }));
      return;
    }

    setErrors({});
    setCheckingEmail(true);
    const response = await CheckEmailExists(credentials.email);
    setCheckingEmail(false);

    // Only a clean, well-formed answer gets to decide the step. A broken
    // or unreachable check (bad status, missing/non-boolean `exists`) used
    // to fail open into "signup" — which silently sent existing users
    // through account creation instead of surfacing the problem. Now it
    // stays put and lets the user retry.
    if (
      response?.status !== STATUSCODE.OK ||
      typeof response.data?.exists !== "boolean"
    ) {
      showErrorToast("Couldn't verify that email. Please try again.");
      return;
    }

    setStep(response.data.exists ? "signin" : "signup");
  };

  const handleBack = () => {
    setStep("email");
    setCredentials((prev) => ({ ...prev, password: "" }));
    setErrors({});
  };

  const handleGoogle = async () => {
    const response = await GoogleAuth(credentials.userType?.value);
    // `GoogleAuth` has already told the visitor when it has no address to give.
    if (!response) return;
    // Google returns to "/", so the way back is kept for the home page.
    rememberReturnPath(returnTo);
    window.location.href = response;
  };

  return (
    <>
      <Helmet>
        <title>KarmaCircle | Sign In</title>
        <meta
          name="description"
          content="Sign in or create your KarmaCircle account to support the causes you care about."
        />
        <link rel="canonical" href={location.pathname} />
      </Helmet>

      <AuthLayout
        accountType={
          step === "signin" ? undefined : credentials.userType?.value
        }
      >
        {step === "email" && (
          <>
            <h1 className="font-poppins text-[26px] leading-tight font-bold text-ink">
              Welcome to KarmaCircle
            </h1>
            <p className="mt-2 font-outfit text-body text-gray-600">
              Enter your email to sign in or create an account.
            </p>
          </>
        )}

        {step !== "email" && (
          <button
            type="button"
            onClick={handleBack}
            className="mb-5 inline-flex items-center gap-1.5 font-outfit text-body text-gray-500 transition-colors hover:text-ink"
          >
            <span aria-hidden>←</span> Back
          </button>
        )}

        {step === "signin" && (
          <>
            <h1 className="font-poppins text-[26px] leading-tight font-bold text-ink">
              Enter your password
            </h1>
            <p className="mt-2 font-outfit text-body text-gray-600">
              Good to see you again — welcome back.
            </p>
          </>
        )}

        {step === "signup" && (
          <>
            <h1 className="font-poppins text-[26px] leading-tight font-bold text-ink">
              {isIndividual
                ? "What's your name?"
                : "What's your organization called?"}
            </h1>
            <p className="mt-2 font-outfit text-body text-gray-600">
              This appears on your public profile.
            </p>
          </>
        )}

        {step === "email" && (
          <form
            className="mt-6 flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              handleContinue();
            }}
          >
            {/* Quiet underline tabs, not a boxed toggle — this is a
                quick choice on the way to the real ask (email), not a
                decision that should visually compete with it. */}
            <div
              role="tablist"
              aria-label="Account type"
              className="flex gap-6 border-b border-gray-200"
            >
              {authTypeOptions.map((option) => {
                const selected = credentials.userType?.value === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setUserType(option)}
                    className={`-mb-px cursor-pointer border-b-2 pb-2.5 font-outfit text-body transition-colors ${
                      selected
                        ? "border-[var(--auth-accent)] font-semibold text-ink"
                        : "border-transparent text-gray-500 hover:text-gray-700"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <div className="relative flex w-full flex-col">
              <label
                htmlFor="auth-email"
                className="mb-1.5 font-outfit text-body font-medium text-gray-800"
              >
                Email
                <RequiredMark />
              </label>
              <input
                id="auth-email"
                type="email"
                name="email"
                autoComplete="email"
                value={credentials.email}
                className={inputClasses}
                placeholder="john@gmail.com"
                autoFocus
                onChange={(e) => {
                  setCredentials((prev) => ({
                    ...prev,
                    email: e.target.value,
                  }));
                  if (errors.email) {
                    setErrors((prev) => ({ ...prev, email: undefined }));
                  }
                }}
              />
              {errors.email && (
                <p className="mt-1 font-outfit text-body text-error">
                  {errors.email}
                </p>
              )}
            </div>

            <div className="mt-1 flex flex-col gap-3">
              <Button
                type="submit"
                className="w-full rounded-lg bg-[var(--auth-accent)]! px-6 py-3 font-poppins text-[15px] font-semibold shadow-[0_8px_20px_-8px_rgba(168,98,62,0.5)] transition-all hover:-translate-y-0.5 hover:bg-[var(--auth-accent-hover)]! hover:shadow-[0_10px_26px_-6px_rgba(168,98,62,0.55)] disabled:bg-[var(--auth-accent)]!"
                isLoading={checkingEmail}
                disabled={
                  !credentials.email || !isEmailFormatValid || checkingEmail
                }
              >
                Continue
              </Button>

              <div className="flex items-center gap-3 py-1">
                <hr className="w-full border-gray-200" />
                <span className="font-outfit text-sm tracking-wide text-gray-500 uppercase">
                  or
                </span>
                <hr className="w-full border-gray-200" />
              </div>

              <button
                type="button"
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-6 py-3 text-center font-outfit text-[15px] font-medium text-ink transition-colors hover:border-gray-400 hover:bg-gray-50"
                onClick={handleGoogle}
              >
                <FcGoogle className="text-lg" />
                Continue with Google
              </button>
            </div>
          </form>
        )}

        {step === "signin" && (
          <form
            className="mt-6 flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              authenticateUser(credentials, setErrors);
            }}
          >
            <div className="relative flex w-full flex-col">
              <label
                htmlFor="auth-email"
                className="mb-1.5 font-outfit text-body font-medium text-gray-800"
              >
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                name="email"
                autoComplete="username"
                value={credentials.email}
                disabled
                className={inputClasses}
              />
            </div>

            <div className="relative flex w-full flex-col">
              <div className="mb-1.5 flex items-baseline justify-between">
                <label
                  htmlFor="auth-password"
                  className="font-outfit text-body font-medium text-gray-800"
                >
                  Password
                  <RequiredMark />
                </label>
                <Link
                  to="/auth/forgot-password"
                  state={{ email: credentials.email }}
                  className="font-outfit text-sm text-gray-500 transition-colors hover:text-ink"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  name="password"
                  autoComplete="current-password"
                  className={`${inputClasses} pr-11`}
                  placeholder="Enter your password"
                  value={credentials.password}
                  autoFocus
                  onChange={(e) => {
                    setCredentials((prev) => ({
                      ...prev,
                      password: e.target.value,
                    }));
                    if (errors.password) {
                      setErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                />
                {showPassword ? (
                  <FaEye
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute top-1/2 right-3.5 -translate-y-1/2 cursor-pointer text-gray-400 select-none hover:text-ink"
                  />
                ) : (
                  <FaEyeSlash
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute top-1/2 right-3.5 -translate-y-1/2 cursor-pointer text-gray-400 select-none hover:text-ink"
                  />
                )}
              </div>
              {errors.password && (
                <p className="mt-1 font-outfit text-body text-error">
                  {errors.password}
                </p>
              )}
            </div>

            <Button
              type="submit"
              className="w-full rounded-lg bg-[var(--auth-accent)]! px-6 py-3 font-poppins text-[15px] font-semibold shadow-[0_8px_20px_-8px_rgba(168,98,62,0.5)] transition-all hover:-translate-y-0.5 hover:bg-[var(--auth-accent-hover)]! hover:shadow-[0_10px_26px_-6px_rgba(168,98,62,0.55)] disabled:bg-[var(--auth-accent)]!"
              isLoading={loading}
              disabled={loading || !credentials.password}
            >
              Sign In
            </Button>
          </form>
        )}

        {step === "signup" && (
          <form
            className="mt-6 flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              const trimmedName = credentials.name.trim();
              if (!nameRegex.test(trimmedName)) {
                setErrors((prev) => ({
                  ...prev,
                  name: isIndividual
                    ? "Full name can only contain letters and spaces"
                    : "Organization name can only contain letters and spaces",
                }));
                return;
              }
              setErrors((prev) => ({ ...prev, name: undefined }));
              authenticateUser(
                { ...credentials, name: trimmedName },
                setErrors,
              );
            }}
          >
            <div className="relative flex w-full flex-col">
              <label
                htmlFor="auth-email"
                className="mb-1.5 font-outfit text-body font-medium text-gray-800"
              >
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                name="email"
                autoComplete="email"
                value={credentials.email}
                disabled
                className={inputClasses}
              />
            </div>

            <div className="flex flex-col gap-4">
              <div className="relative flex w-full flex-col">
                <label
                  htmlFor="auth-name"
                  className="mb-1.5 font-outfit text-body font-medium text-gray-800"
                >
                  {isIndividual ? "Full name" : "Organization name"}
                  <RequiredMark />
                </label>
                <input
                  id="auth-name"
                  type="text"
                  name="name"
                  // Explicit, field-specific autocomplete tokens (not "off",
                  // which Chromium-family browsers largely ignore on forms
                  // they've decided look like a login) — this is what stops
                  // the browser from treating a plain text field sitting
                  // right above a password field as a login username and
                  // popping up saved email/password suggestions on it.
                  autoComplete={isIndividual ? "name" : "organization"}
                  className={inputClasses}
                  placeholder={isIndividual ? "John Doe" : "Ex. Save Tigers"}
                  value={credentials.name}
                  autoFocus
                  onChange={(e) => {
                    // Strip anything that isn't a letter or a space as
                    // it's typed, rather than only rejecting it on
                    // submit — so digits/symbols never actually land
                    // in the field (this also sanitizes pasted text).
                    const sanitized = e.target.value.replace(/[^A-Za-z ]/g, "");
                    setCredentials((prev) => ({
                      ...prev,
                      name: sanitized,
                    }));
                    if (errors.name) {
                      setErrors((prev) => ({ ...prev, name: undefined }));
                    }
                  }}
                />
                {errors.name && (
                  <p className="mt-1 font-outfit text-body text-error">
                    {errors.name}
                  </p>
                )}
              </div>

              <div className="relative flex w-full flex-col">
                <label
                  htmlFor="auth-new-password"
                  className="mb-1.5 font-outfit text-body font-medium text-gray-800"
                >
                  Password
                  <RequiredMark />
                </label>
                <div className="relative">
                  <input
                    id="auth-new-password"
                    type={showPassword ? "text" : "password"}
                    name="new-password"
                    autoComplete="new-password"
                    className={`${inputClasses} pr-11`}
                    placeholder="Create a password"
                    value={credentials.password}
                    minLength={8}
                    onChange={(e) => {
                      setCredentials((prev) => ({
                        ...prev,
                        password: e.target.value,
                      }));
                      if (errors.password) {
                        setErrors((prev) => ({
                          ...prev,
                          password: undefined,
                        }));
                      }
                    }}
                  />
                  {showPassword ? (
                    <FaEye
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute top-1/2 right-3.5 -translate-y-1/2 cursor-pointer text-gray-400 select-none hover:text-ink"
                    />
                  ) : (
                    <FaEyeSlash
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute top-1/2 right-3.5 -translate-y-1/2 cursor-pointer text-gray-400 select-none hover:text-ink"
                    />
                  )}
                </div>
                {passwordStrength && (
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1 flex-1 overflow-hidden rounded-full bg-gray-200">
                      <div
                        className={`h-full rounded-full transition-all ${PASSWORD_STRENGTH_META[passwordStrength].barColor} ${PASSWORD_STRENGTH_META[passwordStrength].barWidth}`}
                      />
                    </div>
                    <span
                      className={`font-outfit text-xs font-medium ${PASSWORD_STRENGTH_META[passwordStrength].textColor}`}
                    >
                      {PASSWORD_STRENGTH_META[passwordStrength].label}
                    </span>
                  </div>
                )}
                {errors.password ? (
                  <p className="mt-1 font-outfit text-body text-error">
                    {errors.password}
                  </p>
                ) : (
                  passwordStrength === "weak" && (
                    <p className="mt-1 font-outfit text-body text-gray-500">
                      Use 8+ characters with an uppercase letter, a lowercase
                      letter, and a number.
                    </p>
                  )
                )}
              </div>
            </div>

            <Button
              type="submit"
              className="w-full rounded-lg bg-[var(--auth-accent)]! px-6 py-3 font-poppins text-[15px] font-semibold shadow-[0_8px_20px_-8px_rgba(168,98,62,0.5)] transition-all hover:-translate-y-0.5 hover:bg-[var(--auth-accent-hover)]! hover:shadow-[0_10px_26px_-6px_rgba(168,98,62,0.55)] disabled:bg-[var(--auth-accent)]!"
              isLoading={loading}
              disabled={loading || !credentials.password || !credentials.name}
            >
              Sign Up
            </Button>
          </form>
        )}
      </AuthLayout>
    </>
  );
};

export default Auth;

import { useState, type FormEvent } from "react";
import { useLocation } from "react-router-dom";
import type { AuthStatus } from "../../shared/types";
import { api, message } from "../lib/api";
import { ThreadlineLogo } from "../components/brand";
import { Button, ErrorNotice } from "../components/ui/primitives";
import { ThemePicker } from "../components/theme-picker";
export function AuthPage({
  status,
  reload,
}: {
  status: AuthStatus;
  reload: () => Promise<void>;
}) {
  const location = useLocation();
  // Only preserve explicitly supported destinations, never arbitrary query parameters.
  let returnTo = location.pathname === "/new" ? "/new" : "";
  if (location.pathname === "/cli/authorize") {
    const code = (new URLSearchParams(location.search).get("user_code") || "").toUpperCase().replace(/[\s-]/g, "");
    returnTo = "/cli/authorize" + (/^[A-HJ-NP-Z2-9]{8}$/.test(code) ? `?user_code=${code.slice(0, 4)}-${code.slice(4)}` : "");
  }
  const oidcHref = "/api/auth/oidc/login" + (returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData(e.currentTarget);
    try {
      await api(`/api/auth/${status.setupRequired ? "setup" : "login"}`, {
        method: "POST",
        body: JSON.stringify(Object.fromEntries(data)),
      });
      await reload();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const title = status.setupRequired ? "Make this workspace yours" : "Welcome back";
  return (
    <main className="auth-layout">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-brand">
          <ThreadlineLogo height={28} />
        </div>
        <h1 id="auth-title">{title}</h1>
        <p className="auth-lead">
          {status.setupRequired
            ? "Create the first administrator account to get started."
            : "Sign in to pick up where you left off."}
        </p>
        <form onSubmit={submit} className="form-stack">
          {status.setupRequired && (
            <label>
              Full name
              <input
                name="name"
                autoComplete="name"
                required
                maxLength={100}
              />
            </label>
          )}
          <label>
            Email address
            <input
              name="email"
              type="email"
              maxLength={254}
              autoComplete="username"
              required
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={
                status.setupRequired ? "new-password" : "current-password"
              }
              required
              minLength={status.setupRequired ? 12 : 1}
              maxLength={1024}
            />
          </label>
          {status.setupRequired && (
            <small className="muted">
              Use at least 12 characters. Keep this local administrator
              account as your recovery access if single sign-on is
              unavailable.
            </small>
          )}
          <ErrorNotice error={error} />
          <Button disabled={busy}>
            {busy
              ? "Please wait…"
              : status.setupRequired
                ? "Create workspace"
                : "Sign in"}
          </Button>
        </form>
        {!status.setupRequired && status.oidc.enabled && (
          <>
            <div className="divider">or continue with</div>
            <a
              className="btn btn-secondary full-width"
              href={oidcHref}
            >
              Sign in with {status.oidc.name || "single sign-on"}
            </a>
          </>
        )}
      </section>
      <footer className="auth-footer">
        <p className="auth-footnote">Your team’s work, all in one place.</p>
        <ThemePicker />
      </footer>
    </main>
  );
}

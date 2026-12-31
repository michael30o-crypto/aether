"use client";

import { useActionState } from "react";
import { signup, type SignupState } from "./actions";

const INITIAL: SignupState = { error: null };

export default function SignupForm({ invite }: { invite: boolean }) {
  const [state, formAction, pending] = useActionState(signup, INITIAL);

  return (
    <form action={formAction} className="auth-form">
      <label>
        <span>Brokerage name</span>
        <input
          name="orgName"
          defaultValue={state.entered?.orgName ?? ""}
          required
          maxLength={120}
          autoComplete="organization"
          placeholder="Your brokerage"
          className="auth-input"
        />
      </label>
      <label>
        <span>Your name</span>
        <input
          name="name"
          defaultValue={state.entered?.name ?? ""}
          required
          maxLength={120}
          autoComplete="name"
          placeholder="Full name"
          className="auth-input"
        />
      </label>
      <label>
        <span>Email address</span>
        <input
          type="email"
          name="email"
          defaultValue={state.entered?.email ?? ""}
          required
          maxLength={254}
          autoComplete="email"
          placeholder="you@brokerage.com"
          className="auth-input"
        />
      </label>
      <label>
        <span>
          Password <small>12 or more characters</small>
        </span>
        <input
          type="password"
          name="password"
          required
          minLength={12}
          maxLength={256}
          autoComplete="new-password"
          placeholder="Create a password"
          className="auth-input"
        />
      </label>
      {invite && (
        <label>
          <span>Invitation code</span>
          <input type="password" name="code" required autoComplete="off" className="auth-input" />
        </label>
      )}
      {state.error && (
        <div className="auth-error" role="alert">
          {state.error}
        </div>
      )}
      <button type="submit" disabled={pending} className="primary-button">
        <span>{pending ? "Creating workspace…" : "Create your workspace"}</span>
        <span aria-hidden="true">→</span>
      </button>
    </form>
  );
}

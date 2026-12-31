"use client";

import { useActionState, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { login, type LoginState } from "./actions";

const INITIAL: LoginState = { error: null };

export default function LoginForm() {
  const [state, formAction, pending] = useActionState(login, INITIAL);
  const [visible, setVisible] = useState(false);

  return (
    <form action={formAction} className="auth-form">
      <label>
        <span>Email address</span>
        <input
          type="email"
          name="email"
          defaultValue={state.email ?? ""}
          required
          maxLength={254}
          autoComplete="username"
          placeholder="you@brokerage.com"
          className="auth-input"
        />
      </label>
      <div>
        <label htmlFor="login-password">Password</label>
        <div className="password">
          <input
            id="login-password"
            type={visible ? "text" : "password"}
            name="password"
            required
            maxLength={256}
            autoComplete="current-password"
            placeholder="Enter your password"
            className="auth-input"
          />
          <button
            type="button"
            className="icon-button"
            onClick={() => setVisible(!visible)}
            aria-label={visible ? "Hide password" : "Show password"}
          >
            {visible ? <EyeOff /> : <Eye />}
          </button>
        </div>
      </div>
      {state.error && (
        <div className="auth-error" role="alert">
          {state.error}
        </div>
      )}
      <button type="submit" disabled={pending} className="primary-button">
        <span>{pending ? "Signing in…" : "Sign in"}</span>
        <span aria-hidden="true">→</span>
      </button>
    </form>
  );
}

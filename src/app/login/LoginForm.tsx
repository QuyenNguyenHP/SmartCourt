"use client";

import { useActionState } from "react";
import { useSearchParams } from "next/navigation";
import { loginAction, type LoginState } from "./actions";

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, {});
  const next = useSearchParams().get("next") ?? "";

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <label className="block">
        <span className="label">Email hoặc tên đăng nhập</span>
        <input
          name="email"
          type="text"
          autoCapitalize="none"
          spellCheck={false}
          autoComplete="username"
          required
          defaultValue={state.email}
          className="field"
        />
      </label>
      <label className="block">
        <span className="label">Mật khẩu</span>
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="field"
        />
      </label>
      {state.error && (
        <p role="alert" className="alert bad">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="btn primary lg w-full"
      >
        {pending ? "Đang đăng nhập…" : "Đăng nhập"}
      </button>
    </form>
  );
}

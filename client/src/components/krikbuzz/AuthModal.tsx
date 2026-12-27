import { useState } from "react";
import { ArrowUpRight, LoaderCircle, ShieldCheck, X } from "lucide-react";
import { KrikbuzzLogo } from "./Sidebar";
import { krikbuzzApi } from "@/services/krikbuzzApi";
import type { User } from "@/types/krikbuzz";

export function AuthModal({
  initialMode = "login",
  onClose,
  onSuccess,
}: {
  initialMode?: "login" | "signup";
  onClose: () => void;
  onSuccess: (token: string, user: User) => void;
}) {
  const [mode, setMode] = useState<"login" | "signup">(initialMode);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg("");
    setBusy(true);
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email") || "").trim();
    const password = String(form.get("password") || "");
    const name = String(form.get("name") || "").trim();
    try {
      const res =
        mode === "signup"
          ? await krikbuzzApi.signup(name, email, password)
          : await krikbuzzApi.login(email, password);
      onSuccess(res.token, res.user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="kb-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="kb-auth-modal" role="dialog" aria-modal="true" aria-labelledby="kb-auth-title">
        <button type="button" className="kb-modal-close" onClick={onClose} aria-label="Close sign in dialog">
          <X size={18} />
        </button>

        <div className="mb-5">
          <KrikbuzzLogo />
        </div>

        <h2 id="kb-auth-title" className="text-xl font-bold text-white tracking-tight">
          {mode === "login" ? "Welcome back." : "Join Krikbuzz Live."}
        </h2>
        <p className="text-xs text-[#8b9ab0] mt-1 mb-5">
          {mode === "login"
            ? "Sign in to lock predictions, chat live, and save favourites."
            : "Create your fan account to climb the leaderboard."}
        </p>

        {errorMsg && (
          <div className="mb-4 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "signup" && (
            <label className="block text-xs font-medium text-[#cbd5e1]">
              Full Name
              <input
                name="name"
                minLength={2}
                maxLength={80}
                required
                placeholder="e.g. Virat Fan"
                className="kb-input mt-1.5"
              />
            </label>
          )}
          <label className="block text-xs font-medium text-[#cbd5e1]">
            Email Address
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="you@example.com"
              className="kb-input mt-1.5"
            />
          </label>
          <label className="block text-xs font-medium text-[#cbd5e1]">
            Password
            <input
              name="password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              minLength={8}
              maxLength={128}
              required
              placeholder="At least 8 characters"
              className="kb-input mt-1.5"
            />
          </label>

          <button type="submit" disabled={busy} className="kb-btn-lime w-full justify-center py-2.5 mt-2">
            {busy ? <LoaderCircle size={16} className="animate-spin" /> : mode === "login" ? "Sign In" : "Create Account"}
            {!busy && <ArrowUpRight size={15} />}
          </button>
        </form>

        <div className="mt-4 text-center text-xs text-[#8b9ab0]">
          {mode === "login" ? "New to Krikbuzz Live?" : "Already have an account?"}{" "}
          <button
            type="button"
            className="text-[#8df02a] font-semibold hover:underline"
            onClick={() => {
              setMode(mode === "login" ? "signup" : "login");
              setErrorMsg("");
            }}
          >
            {mode === "login" ? "Create account" : "Sign in"}
          </button>
        </div>

        <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-[#64748b]">
          <ShieldCheck size={13} className="text-[#8df02a]" />
          <span>Protected by Better Auth + signed JWT sessions</span>
        </div>
      </section>
    </div>
  );
}

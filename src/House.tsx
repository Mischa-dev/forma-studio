import { useState, useEffect } from "react";
import { home, request } from "./home";
import type { S } from "./ui";
import { Plus, Cloud, ArrowRight, LogOut } from "lucide-react";
export function SignIn() {
  const [joining, join] = useState(false);
  const [message, set] = useState("");
  return (
    <>
      <form
        className="welcome-entry"
        onSubmit={async (e) => {
          e.preventDefault();
          if (home.oidcOnly) return;
          set("Connecting…");
          try {
            await request(
              joining ? "signup" : "login",
              Object.fromEntries(new FormData(e.currentTarget)),
            );
            location.replace("/" + location.hash);
          } catch (e) {
            set((e as Error).message);
          }
        }}
      >
        <h2>{joining ? "Create your account" : "Sign in to your studio"}</h2>
        {home.homeSignIn && !joining && (
          <button
            type="button"
            onClick={() => {
              // Keep private room and folder fragments in this tab during the round trip.
              try {
                sessionStorage.setItem("studio-return", location.hash);
              } catch {}
              location.assign("/auth/oidc/start");
            }}
          >
            Continue with {home.providerName} <ArrowRight size={16} />
          </button>
        )}
        {!home.oidcOnly && (
          <>
            <label>
              Account
              <input
                name="name"
                autoComplete="username"
                required
                maxLength={32}
                placeholder="Username"
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={joining ? "new-password" : "current-password"}
                placeholder={
                  joining ? "At least 10 characters" : "Your password"
                }
                minLength={joining ? 10 : 1}
                maxLength={256}
                required
              />
            </label>
            {home.gated && (
              <label>
                Studio code
                <input
                  type="password"
                  name="invite"
                  inputMode="numeric"
                  autoComplete="off"
                  required
                  pattern="[0-9]{5}"
                  maxLength={5}
                  placeholder="5 digits"
                />
              </label>
            )}
            {message && <p role="status">{message}</p>}
            <button className="primary">
              {joining ? "Create account" : "Sign in"} <ArrowRight size={16} />
            </button>
            {home.signup && (
              <button
                type="button"
                onClick={() => {
                  join(!joining);
                  set("");
                }}
              >
                {joining ? "Back to sign in" : "Create an account"}
              </button>
            )}
          </>
        )}
      </form>
    </>
  );
}
export function House({ s }: S) {
  const [songs, set] = useState<
    { id: string; name: string; updated: number }[]
  >([]);
  const [status, info] = useState("Loading songs…");
  useEffect(() => {
    request("projects")
      .then((list) => {
        set(list);
        info(
          list.length
            ? ""
            : "No songs yet. Create one or save your current draft.",
        );
      })
      .catch((e) => info(e.message));
  }, []);
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Cloud size={16} color="var(--lime)" />
        {home.user}
        <div className="grow" />
        <button
          type="button"
          className="inline"
          onClick={async () => {
            try {
              await request("logout", {});
              location.hash = "";
              location.reload();
            } catch (e) {
              info((e as Error).message);
            }
          }}
        >
          <LogOut size={14} /> Sign out
        </button>
      </div>
      <p>
        Only projects you own or can access appear here. Changes save
        automatically while Live.
      </p>
      <button
        type="button"
        className="primary"
        disabled={s.recording}
        onClick={() => s.show("new")}
      >
        <Plus size={16} />
        New project
      </button>
      {!s.room && (
        <button
          className="secondary"
          type="button"
          disabled={!s.ready || s.recording}
          onClick={() => {
            s.share();
            s.show("");
          }}
        >
          Save “{s.project.name.slice(0, 28)}” privately
        </button>
      )}
      {status && <p>{status}</p>}
      <div className="options" style={{ maxHeight: "35vh", overflow: "auto" }}>
        {songs.map((x) => (
          <button
            key={x.id}
            type="button"
            className="option"
            disabled={s.recording}
            onClick={() => {
              if (s.room !== x.id) s.join(x.id);
              s.show("");
            }}
          >
            <Cloud size={16} />
            <span>
              <b>{x.name.slice(0, 38)}</b>
              <small>{new Date(x.updated).toLocaleString()}</small>
            </span>
            {s.room === x.id ? "Open" : <ArrowRight size={16} />}
          </button>
        ))}
      </div>
    </>
  );
}

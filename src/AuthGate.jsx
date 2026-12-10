import { useEffect, useState } from "react";
import { supabase, cloudEnabled } from "./supabase.js";

const GOOGLE = import.meta.env.VITE_ENABLE_GOOGLE === "true";
const EMAIL = import.meta.env.VITE_ENABLE_EMAIL !== "false";

const css = `
.ag{min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;
  font-family:ui-rounded,"SF Pro Rounded","Nunito Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;
  background:#F6F3EA;color:#2A2924}
.ag *{box-sizing:border-box}
.ag-card{width:100%;max-width:380px;text-align:center}
.ag-sun{width:44px;height:44px;border-radius:50%;margin:0 auto 18px;background:linear-gradient(135deg,#FFB27A,#FF7A90 52%,#A98BFF)}
.ag h1{font-size:40px;font-weight:300;letter-spacing:-.03em;margin:0 0 6px}
.ag p{color:#76736A;margin:0 0 22px}
.ag input{width:100%;font:inherit;padding:12px 14px;border-radius:14px;border:1.5px solid transparent;background:#ECE8DB;color:inherit;margin-bottom:10px;text-align:center}
.ag input:focus{outline:none;border-color:#E2506F}
.ag button{width:100%;font:inherit;font-weight:600;padding:12px 16px;border-radius:999px;border:0;cursor:pointer;margin-bottom:10px;background:#ECE8DB;color:inherit}
.ag button.go{background:linear-gradient(135deg,#FFB27A,#FF7A90 52%,#A98BFF);color:#fff}
.ag button:disabled{opacity:.6;cursor:default}
.ag .link{background:none;width:auto;color:#E2506F;font-size:14px;padding:4px}
.ag .err{color:#D6402F;font-weight:600;font-size:14px;margin:4px 0 12px}
.ag .or{color:#A9A598;font-size:13px;margin:6px 0 14px}
@media (prefers-color-scheme:dark){
  .ag{background:#242427;color:#F0F0F3}.ag p{color:#A2A2AB}
  .ag input,.ag button{background:#2F2F33}.ag .link{background:none;color:#FF7A90}.ag .or{color:#6C6C75}
}
`;

function Gate({ children }) {
  const [session, setSession] = useState(undefined);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  if (session === undefined) return null;
  if (session) return children;

  const run = async (fn) => {
    setBusy(true); setError("");
    try { await fn(); } catch (e) { setError(e.message || "Something went wrong. Try again."); }
    setBusy(false);
  };
  const sendLink = () => run(async () => {
    const { error: err } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: window.location.origin + window.location.pathname } });
    if (err) throw err;
    setStep("code");
  });
  const verify = () => run(async () => {
    const { error: err } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" });
    if (err) throw err;
  });
  const google = () => run(async () => {
    const { error: err } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin + window.location.pathname } });
    if (err) throw err;
  });

  return (
    <div className="ag">
      <style>{css}</style>
      <div className="ag-card">
        <div className="ag-sun" />
        <h1>Trip Tracker</h1>
        <p>Sign in to see your trips on any device.</p>

        {GOOGLE && <button className={EMAIL ? "" : "go"} disabled={busy} onClick={google}>Continue with Google</button>}
        {GOOGLE && EMAIL && <div className="or">or use your email</div>}

        {EMAIL && step === "email" && (
          <>
            <input type="email" autoComplete="email" placeholder="you@school.edu" value={email}
              onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === "Enter" && email && sendLink()} />
            <button className="go" disabled={busy || !email.includes("@")} onClick={sendLink}>{busy ? "Sending…" : "Email me a sign-in link"}</button>
          </>
        )}
        {EMAIL && step === "code" && (
          <>
            <p style={{ marginBottom: 14 }}>We sent a link to {email}. Click it, or type the code from the email.</p>
            <input inputMode="numeric" autoComplete="one-time-code" placeholder="Code from the email" value={code}
              onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === "Enter" && code && verify()} />
            <button className="go" disabled={busy || !code.trim()} onClick={verify}>{busy ? "Checking…" : "Sign in"}</button>
            <button className="link" onClick={() => { setStep("email"); setCode(""); setError(""); }}>Use a different email</button>
          </>
        )}
        {error && <div className="err" role="alert">{error}</div>}
      </div>
    </div>
  );
}

export default function AuthGate({ children }) {
  if (!cloudEnabled) return children;
  return <Gate>{children}</Gate>;
}

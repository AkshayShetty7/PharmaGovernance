import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
  User,
  FileCheck2,
  Globe2,
  ClipboardCheck,
} from "lucide-react";
import BrandLogo from "../components/BrandLogo";
import { useNavigate } from "react-router-dom";
import { DEMO_PASSWORD, signIn, signInWithSso } from "../auth";
 
const features = [
  { icon: Globe2, title: "Global impact", text: "Every authority assessed per change" },
  { icon: FileCheck2, title: "AI-drafted dossiers", text: "Human review before submission" },
  { icon: ClipboardCheck, title: "Audit-ready", text: "Every decision fully traceable" },
];
 
export default function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
 
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const err = signIn(username, password);
    if (err) {
      setError(err);
      setPassword("");
    } else navigate("/", { replace: true });
  };
 
  // SSO goes straight to the landing page (dashboard).
  const sso = () => {
    const err = signInWithSso();
    if (err) setError(err);
    else navigate("/", { replace: true });
  };
 
  return (
    <div className="login">
      <aside className="login-hero">
        <div className="login-brand">
          <span className="login-logo">
            <BrandLogo size={34} />
          </span>
          <span>
            <strong>Regulatory Affairs</strong>
            <small>Change &amp; Compliance Intelligence</small>
          </span>
        </div>
 
        <div className="login-hero-body">
          <span className="login-pill">
            <Sparkles size={14} /> Built for medical devices
          </span>
          <h1>Regulatory change, assessed in minutes.</h1>
          <p>
            Turn product changes into country-by-country regulatory plans, submissions and responses — with the
            rigor your regulatory team expects.
          </p>
          <div className="login-features">
            {features.map(({ icon: Icon, title, text }) => (
              <div key={title} className="login-feature">
                <span className="login-feature-icon">
                  <Icon size={17} />
                </span>
                <strong>{title}</strong>
                <span>{text}</span>
              </div>
            ))}
          </div>
        </div>
 
        <div className="login-standards">
          {["EU MDR", "FDA 21 CFR 820", "ISO 13485"].map((s) => (
            <span key={s}>
              <ShieldCheck size={14} /> {s}
            </span>
          ))}
        </div>
      </aside>
 
      <main className="login-panel">
        <form className="login-form" onSubmit={submit} noValidate>
          <div className="login-eyebrow">Welcome back</div>
          <h2>Sign in to your workspace</h2>
          <p className="login-sub">Use your organization credentials to continue.</p>
 
          <label className="login-label" htmlFor="login-user">User name</label>
          <div className="login-input">
            <User size={16} />
            <input
              id="login-user"
              autoFocus
              autoComplete="username"
              placeholder="jane.doe"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setError(null);
              }}
            />
          </div>
 
          <label className="login-label" htmlFor="login-pass">Password</label>
          <div className="login-input">
            <Lock size={16} />
            <input
              id="login-pass"
              type={show ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
            />
            <button
              type="button"
              className="login-eye"
              onClick={() => setShow((s) => !s)}
              aria-label={show ? "Hide password" : "Show password"}
            >
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
 
          {error && (
            <div className="login-error" role="alert">
              {error}
            </div>
          )}
 
          <button type="submit" className="login-submit">
            Sign in securely <ArrowRight size={16} />
          </button>
 
          <div className="login-or">
            <span>or</span>
          </div>
 
          <button type="button" className="login-sso" onClick={sso}>
            <KeyRound size={16} /> Continue with SSO
          </button>
 
          <div className="login-demo">
            Demo sign-in: any user name with the password <strong>{DEMO_PASSWORD}</strong>. Not for production use.
            Real deployments need SSO and role-based access.
          </div>
        </form>
      </main>
    </div>
  );
}
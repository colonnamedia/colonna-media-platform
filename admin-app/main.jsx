import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "@supabase/supabase-js";
import { adminAuthOptions } from "./session.js";
import {
  Users,
  BriefcaseBusiness,
  LayoutDashboard,
  Search,
  Plus,
  LogOut,
  ArrowUpRight,
  ShieldCheck,
  SlidersHorizontal,
  Inbox,
  X,
  Download,
  ClipboardList,
  Settings2,
  Archive,
  RotateCcw,
} from "lucide-react";
import {
  SERVICES,
  money,
  nyDate,
  effectiveJobStatus,
  isActiveJob,
} from "../lib/crm/domain.js";
import "./style.css";
import AttributionReport, {
  InquirySource,
  InquiryStage,
} from "./Attribution.jsx";
import LinksEditor from "./LinksEditor.jsx";
import { attributionSource } from "../lib/lead/attribution.js";
import { FOLLOWUP_TEMPLATES } from "../lib/crm/followup-content.js";
let auth;
const empty = {
  contacts: [],
  jobs: [],
  agreements: [],
  inquiries: [],
  payments: [],
  billing_links: [],
  billing_events: [],
  followup_events: [],
};
const escapeCSV = (v) => '"' + String(v ?? "").replaceAll('"', '""') + '"';
async function request(action, data) {
  const session = await auth.auth.getSession();
  const r = await fetch(`/api/crm?action=${action}`, {
    method: data ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${session.data.session?.access_token || ""}`,
      ...(data ? { "Content-Type": "application/json" } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!r.ok) throw Error((await r.json()).error || "Request failed");
  return r.headers.get("content-type")?.includes("application/pdf")
    ? r.blob()
    : r.json();
}
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
const Label = ({ title, children }) => (
  <label className="field">
    <span>{title}</span>
    {children}
  </label>
);
function Input({ label, ...props }) {
  return (
    <Label title={label}>
      <input {...props} />
    </Label>
  );
}
function Select({ label, options, ...props }) {
  return (
    <Label title={label}>
      <select {...props}>
        {options.map((o) => (
          <option key={o.value ?? o} value={o.value ?? o}>
            {o.label ?? o}
          </option>
        ))}
      </select>
    </Label>
  );
}
function Modal({ title, children, close }) {
  return (
    <div
      className="overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="modal"
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button aria-label="Close" className="icon" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
function Services({ value, onChange }) {
  return (
    <div className="service-options">
      {Object.entries(SERVICES).map(([id, label]) => (
        <label key={id}>
          <input
            type="checkbox"
            checked={value.includes(id)}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? [...value, id]
                  : value.filter((s) => s !== id),
              )
            }
          />
          {label}
        </label>
      ))}
    </div>
  );
}
function Banner({ children }) {
  return children ? (
    <div className="notice" role="status">
      {children}
    </div>
  ) : null;
}
function Login({ config, onReady, initialNotice = "" }) {
  const [email, setEmail] = useState(config.email),
    [password, setPassword] = useState(""),
    [factor, setFactor] = useState(null),
    [code, setCode] = useState(""),
    [qr, setQr] = useState(""),
    [secret, setSecret] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(initialNotice),
    [busy, setBusy] = useState(false),
    [checkingSession, setCheckingSession] = useState(config.configured);
  async function resetPassword() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { error } = await auth.auth.resetPasswordForEmail(config.email, {
        redirectTo: window.location.origin + "/admin",
      });
      if (error) throw error;
      setNotice(
        "If this account exists, a password reset link has been sent. Open it on this device.",
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function inspect() {
    const {
      data: { session },
    } = await auth.auth.getSession();
    if (!session) return;
    if (session.user.email?.toLowerCase() !== config.email) {
      await auth.auth.signOut();
      throw Error("This account is restricted to " + config.email);
    }
    const { data: aal, error } =
      await auth.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) throw error;
    if (aal.currentLevel === "aal2") {
      await onReady();
      return;
    }
    const { data: fs, error: fe } = await auth.auth.mfa.listFactors();
    if (fe) throw fe;
    const existing = fs.totp.find((f) => f.status === "verified");
    if (existing) {
      setFactor(existing.id);
      return;
    }
    // Resume an interrupted setup by replacing only an unverified TOTP factor.
    for (const f of fs.totp.filter((f) => f.status === "unverified"))
      await auth.auth.mfa.unenroll({ factorId: f.id });
    const { data, error: ee } = await auth.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "Colonna Media admin",
      issuer: "Colonna Media",
    });
    if (ee) throw ee;
    setFactor(data.id);
    setQr(data.totp.qr_code);
    setSecret(data.totp.secret);
  }
  useEffect(() => {
    if (config.configured)
      inspect()
        .catch((e) => setError(e.message))
        .finally(() => setCheckingSession(false));
  }, []);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (factor) {
        const { error } = await auth.auth.mfa.challengeAndVerify({
          factorId: factor,
          code,
        });
        if (error) throw error;
        await onReady();
      } else {
        const { error } = await auth.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
        setPassword("");
        await inspect();
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  if (checkingSession)
    return (
      <main className="loading">
        <Brand />
        <p>Restoring your secure session…</p>
      </main>
    );
  return (
    <main className="login">
      <div className="login-story">
        <Brand />
        <div>
          <div className="eyebrow">YOUR BUSINESS, CONNECTED</div>
          <h1>
            A clear view.
            <br />A better next move.
          </h1>
          <p>
            Clients, projects, inquiries, and follow-ups.
            <br />
            All together in your private studio.
          </p>
        </div>
        <small>COLONNA MEDIA LLC · PITTSBURGH</small>
      </div>
      <div className="login-form">
        <ShieldCheck size={32} />
        <p className="eyebrow">PRIVATE WORKSPACE</p>
        <h2>
          {!config.configured
            ? "Your studio is being connected"
            : factor
              ? "Verify your sign-in"
              : "Welcome back, Anthony."}
        </h2>
        <p className="muted">
          {!config.configured
            ? "Database and owner account setup must be completed before client information can be saved."
            : factor
              ? "Use the six-digit code from Google Authenticator."
              : "Sign in to manage your clients and work."}
        </p>
        {config.configured ? (
          <form onSubmit={submit}>
            {!factor ? (
              <>
                <Input
                  label="Email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="username"
                />
                <Input
                  label="Password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                />
              </>
            ) : (
              <>
                {qr && (
                  <>
                    <img
                      className="qr"
                      src={
                        qr.startsWith("data:")
                          ? qr
                          : `data:image/svg+xml;utf8,${encodeURIComponent(qr)}`
                      }
                      alt="Scan this QR code in Google Authenticator"
                    />
                    <p className="muted">
                      On this phone? Enter this setup key manually in Google
                      Authenticator:
                    </p>
                    <code className="setup-key">{secret}</code>
                    <p className="muted">
                      Keep your authenticator account backed up. Recovery
                      requires owner verification through Supabase.
                    </p>
                  </>
                )}
                <Input
                  label="Authenticator code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  required
                />
              </>
            )}
            <Banner>{error}</Banner>
            <Banner>{notice}</Banner>
            <button className="primary wide" disabled={busy}>
              {busy
                ? "Verifying…"
                : factor
                  ? "Verify & enter studio"
                  : "Continue"}
            </button>
            {!factor && (
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={resetPassword}
              >
                Reset CRM password
              </button>
            )}
            {factor && (
              <button
                type="button"
                className="text-button"
                onClick={async () => {
                  await auth.auth.signOut();
                  setFactor(null);
                  setQr("");
                  setSecret("");
                }}
              >
                Use another sign-in
              </button>
            )}
          </form>
        ) : (
          <div className="setup-note">
            Owner account
            <br />
            <strong>colonnamedia@gmail.com</strong>
            <p>No client data is stored in this browser.</p>
          </div>
        )}
      </div>
    </main>
  );
}
function PasswordRecovery({ onComplete }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setError("");
    if (password.length < 12) return setError("Use at least 12 characters.");
    if (password !== confirm) return setError("Passwords do not match.");
    setBusy(true);
    try {
      const {
        data: { session },
        error: sessionError,
      } = await auth.auth.getSession();
      if (sessionError || !session)
        throw Error("This reset link has expired. Request a new link.");
      const { error } = await auth.auth.updateUser({ password });
      if (error) throw error;
      await auth.auth.signOut();
      history.replaceState(null, "", "/admin");
      onComplete();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <div className="login-story">
        <Brand />
        <div>
          <div className="eyebrow">PRIVATE WORKSPACE</div>
          <h1>
            Secure access.
            <br />
            Your next move.
          </h1>
          <p>Set a new password for your Colonna Media Client Studio.</p>
        </div>
        <small>COLONNA MEDIA LLC · PITTSBURGH</small>
      </div>
      <div className="login-form">
        <ShieldCheck size={32} />
        <p className="eyebrow">ACCOUNT RECOVERY</p>
        <h2>Choose a new password</h2>
        <form onSubmit={submit}>
          <Input
            label="New password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Input
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          <Banner>{error}</Banner>
          <button className="primary wide" disabled={busy}>
            {busy ? "Saving…" : "Set new password"}
          </button>
        </form>
      </div>
    </main>
  );
}
function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark">
        C<span />
      </span>
      <span>
        Colonna <b>Media</b>
        <small>CLIENT STUDIO</small>
      </span>
    </div>
  );
}
function ContactForm({ initial, onSave }) {
  const [v, set] = useState({
    name: "",
    email: "",
    business: "",
    phone: "",
    website: "",
    kind: "lead",
    stage: "new",
    services: [],
    source: "Manual entry",
    notes: "",
    follow_up: "",
    marketing_consent: false,
    ...initial,
  });
  const update = (k, x) => set({ ...v, [k]: x });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(v);
      }}
    >
      <div className="form-grid">
        {["name", "email", "business", "phone", "website"].map((k) => (
          <Input
            key={k}
            label={k[0].toUpperCase() + k.slice(1)}
            type={k === "email" ? "email" : "text"}
            required={["name", "email"].includes(k)}
            value={v[k]}
            onChange={(e) => update(k, e.target.value)}
          />
        ))}
        <Select
          label="Contact type"
          options={["lead", "client"]}
          value={v.kind}
          onChange={(e) => update("kind", e.target.value)}
        />
        <Select
          label="Lead stage"
          options={["new", "contacted", "qualified", "proposal", "won"]}
          value={v.stage}
          onChange={(e) => update("stage", e.target.value)}
        />
        <Input
          label="Source"
          value={v.source}
          onChange={(e) => update("source", e.target.value)}
        />
        <Input
          label="Follow-up date"
          type="date"
          value={v.follow_up}
          onChange={(e) => update("follow_up", e.target.value)}
        />
      </div>
      <h3>Services of interest</h3>
      <Services value={v.services} onChange={(s) => update("services", s)} />
      <Label title="Notes">
        <textarea
          rows={4}
          value={v.notes}
          onChange={(e) => update("notes", e.target.value)}
        />
      </Label>
      <label className="check">
        <input
          type="checkbox"
          checked={v.marketing_consent}
          onChange={(e) => update("marketing_consent", e.target.checked)}
        />
        Marketing email consent recorded
      </label>
      <div className="actions">
        <button className="primary">Save contact</button>
      </div>
    </form>
  );
}
function JobForm({ initial, contacts, onSave }) {
  const [ongoing, setOngoing] = useState(!initial?.end_date);
  const [v, set] = useState({
    contact_id: contacts[0]?.id || "",
    title: "",
    services: [],
    mode: "one-time",
    status: "planned",
    start_date: "",
    end_date: "",
    auto_close: false,
    scope: "",
    monthly_cents: 0,
    project_cents: 0,
    ...initial,
  });
  const update = (k, x) => set({ ...v, [k]: x });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(v.mode === "recurring" && ongoing
          ? { ...v, end_date: "", auto_close: false }
          : v);
      }}
    >
      <div className="form-grid">
        <Select
          label="Client"
          options={contacts.map((c) => ({
            value: c.id,
            label: c.business || c.name,
          }))}
          value={v.contact_id}
          onChange={(e) => update("contact_id", e.target.value)}
          required
        />
        <Input
          label="Job title"
          required
          value={v.title}
          onChange={(e) => update("title", e.target.value)}
        />
        <Select
          label="Service type"
          options={["one-time", "recurring"]}
          value={v.mode}
          onChange={(e) => {
            const mode = e.target.value;
            setOngoing(true);
            set({ ...v, mode, auto_close: false, end_date: "" });
          }}
        />
        <Select
          label="Status"
          options={["planned", "active", "paused", "completed", "cancelled"]}
          value={v.status}
          onChange={(e) => update("status", e.target.value)}
        />
        <Input
          label="Start date (when confirmed)"
          type="date"
          required={v.status === "active"}
          value={v.start_date}
          onChange={(e) => update("start_date", e.target.value)}
        />
        <div>
          {v.mode === "recurring" && (
            <label className="check">
              <input
                type="checkbox"
                checked={ongoing}
                onChange={(e) => {
                  setOngoing(e.target.checked);
                  if (e.target.checked) set({ ...v, end_date: "", auto_close: false });
                }}
              />
              Ongoing / No end date
            </label>
          )}
          {v.mode === "recurring" && ongoing ? (
            <p className="muted">Continues until paused, completed, or cancelled under the agreement.</p>
          ) : (
            <Input
              label="Completion / end date (optional)"
              type="date"
              min={v.start_date}
              value={v.end_date}
              onChange={(e) => update("end_date", e.target.value)}
            />
          )}
        </div>
        {v.mode === "recurring" && (
          <Input
            label="Monthly management fee ($)"
            type="number"
            min="0"
            step="0.01"
            value={v.monthly_cents / 100}
            onChange={(e) =>
              update("monthly_cents", Math.round(Number(e.target.value) * 100))
            }
          />
        )}
        <Input
          label={v.mode === "recurring" ? "One-time setup fee ($, optional)" : "One-time project price ($)"}
          type="number"
          min="0"
          step="0.01"
          value={(v.project_cents || 0) / 100}
          onChange={(e) => update("project_cents", Math.round(Number(e.target.value) * 100))}
        />
      </div>
      <h3>Services included</h3>
      <Services value={v.services} onChange={(s) => update("services", s)} />
      <Label title="Scope, deliverables, platforms / accounts, revisions">
        <textarea
          rows={6}
          required
          value={v.scope}
          onChange={(e) => update("scope", e.target.value)}
        />
      </Label>
      {v.mode === "one-time" && (
        <label className="check">
          <input
            type="checkbox"
            checked={v.auto_close}
            onChange={(e) => update("auto_close", e.target.checked)}
          />
          Mark completed after the end date (Eastern time)
        </label>
      )}
      <p className="muted">
        A client is active while at least one job is active. Recurring services
        stay active until you pause, complete, or cancel them.
      </p>
      <div className="actions">
        <button className="primary">Save job</button>
      </div>
    </form>
  );
}
function AgreementView({ snapshot: s }) {
  return (
    <>
      <p className="eyebrow">COLONNA MEDIA LLC</p>
      <h1>{s.title}</h1>
      <p>
        {s.agreement_date} · {s.client.name}
        {s.client.business ? " / " + s.client.business : ""}
        <br />
        {s.client.email}
      </p>
      <div className="summary-box">
        <strong>{s.services.join(" · ")}</strong>
        {(s.total_cents > 0 || s.job.mode !== "recurring") && <h2>
          {money(s.total_cents)} <small>{s.job.mode === "recurring" ? "one-time setup" : "one-time total"}</small>
        </h2>}
        {s.payments.map((p, i) => (
          <div className="payment-summary" key={i}>
            <span>
              {p.label}
              <small>{p.due}</small>
            </span>
            <strong>{money(p.amount_cents)}</strong>
          </div>
        ))}
        {s.job.mode === "recurring" && (
          <p>
            Recurring management:{" "}
            <strong>{money(s.job.monthly_cents)} / month</strong>
          </p>
        )}
      </div>
      <div className="terms">{s.terms}</div>
    </>
  );
}
function FollowupPicker({ contact, onReview }) {
  const [service, setService] = useState(contact.services?.find((key) => FOLLOWUP_TEMPLATES[key]) || "photography");
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setPreview(null);
    setError("");
    request("followup-preview", { contact_id: contact.id, service, kind: "client" })
      .then((result) => { if (active) setPreview(result.draft); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [contact.id, service]);
  return <div className="followup-picker">
    <p>Choose a service and check the designed email for {contact.name}. Sending a test is optional; it goes only to your inbox. The contact email requires its own final approval.</p>
    <Select label="Follow-up service" value={service} onChange={(e) => setService(e.target.value)} options={Object.entries(FOLLOWUP_TEMPLATES).map(([value, t]) => ({ value, label: t.label }))} />
    {error && <p className="error" role="alert">{error}</p>}
    {preview ? <>
      <p><strong>Subject:</strong> {preview.subject}</p>
      <iframe className="email-preview-frame" title={`${FOLLOWUP_TEMPLATES[service].label} email design preview`} sandbox="" srcDoc={preview.html} />
      <div className="actions">
        <button onClick={() => onReview(contact, service, "test")}>Review test email to myself</button>
        <button className="primary" onClick={() => onReview(contact, service, "client")}>Review email to {contact.name}</button>
      </div>
    </> : !error && <p role="status">Loading email preview…</p>}
  </div>;
}
function App() {
  const [config, setConfig] = useState(null),
    [recovery, setRecovery] = useState(
      new URLSearchParams(window.location.hash.slice(1)).get("type") ===
        "recovery",
    ),
    [recoveryDone, setRecoveryDone] = useState(false),
    [ready, setReady] = useState(false),
    [data, setData] = useState(empty),
    [tab, setTab] = useState("Overview"),
    [q, setQ] = useState(""),
    [service, setService] = useState(""),
    [stage, setStage] = useState(""),
    [kind, setKind] = useState(""),
    [activity, setActivity] = useState(""),
    [due, setDue] = useState(false),
    [showArchived, setShowArchived] = useState(false),
    [modal, setModal] = useState(null),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState(null);
  useEffect(() => {
    fetch("/api/crm?action=config")
      .then((r) => r.json())
      .then((c) => {
        setConfig(c);
        if (c.configured) {
          auth = createClient(c.url, c.key, {
            auth: adminAuthOptions(),
          });
          auth.auth.onAuthStateChange((event) => {
            if (event === "PASSWORD_RECOVERY") setRecovery(true);
            if (event === "SIGNED_OUT") {
              setReady(false);
              setData(empty);
            }
          });
        }
      })
      .catch(() => {
        if (import.meta.env.DEV)
          setConfig({ configured: false, email: "colonnamedia@gmail.com" });
        else setError("Unable to connect to the admin service.");
      });
  }, []);
  useEffect(() => {
    if (!ready) return;
    const updateOnReturn = () => { if (document.visibilityState === "visible") refresh().catch(() => {}); };
    window.addEventListener("focus", updateOnReturn);
    document.addEventListener("visibilitychange", updateOnReturn);
    return () => {
      window.removeEventListener("focus", updateOnReturn);
      document.removeEventListener("visibilitychange", updateOnReturn);
    };
  }, [ready]);
  const today = nyDate();
  const getContact = (id) => data.contacts.find((c) => c.id === id);
  const clientJobs = (id) => data.jobs.filter((j) => j.contact_id === id);
  const activeClient = (id) => clientJobs(id).some((j) => isActiveJob(j));
  async function refresh() {
    setData(await request("list"));
  }
  async function enter() {
    await refresh();
    setReady(true);
  }
  async function act(fn) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const reviewFollowup = (contact, service, kind) => act(async () => {
    const params = { contact_id: contact.id, service, kind };
    const preview = await request("followup-preview", params);
    setModal({ type: "followup-review", value: { contact, params, ...preview } });
  });
  const reviewBilling = (contact, link, kind) => act(async () => {
    const params = { billing_link_id: link.id, kind };
    const preview = await request("billing-preview", params);
    setSelected(null);
    setModal({ type: "billing-review", value: { contact, link, params, ...preview } });
  });
  const save = (action, v) =>
    act(async () => {
      await request(action, v);
      await refresh();
      setModal(null);
      setMessage("Saved successfully.");
    });
  const setArchive = (entity, id, archived) =>
    act(async () => {
      await request("archive", { entity, id, archived });
      await refresh();
      setMessage(
        archived
          ? "Archived. You can restore it from the archived view."
          : "Restored to your working view.",
      );
    });
  const visibleContacts = data.contacts.filter((c) => !c.archived_at);
  const visibleInquiries = data.inquiries.filter((i) => !i.archived_at);
  const activeJobs = data.jobs.filter((j) => isActiveJob(j));
  const recentSince = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const serviceMix = Object.entries(SERVICES)
    .map(([key, label]) => ({
      key,
      label,
      count: activeJobs.filter((j) => j.services.includes(key)).length,
    }))
    .filter((item) => item.count)
    .sort((a, b) => b.count - a.count);
  const contacts = data.contacts.filter(
    (c) =>
      Boolean(c.archived_at) === showArchived &&
      (!q ||
        [c.name, c.business, c.email, c.notes].some((v) =>
          v?.toLowerCase().includes(q.toLowerCase()),
        )) &&
      (!service ||
        c.services.includes(service) ||
        clientJobs(c.id).some((j) => j.services.includes(service))) &&
      (!stage || c.stage === stage) &&
      (!kind || c.kind === kind) &&
      (!activity ||
        (activity === "active" ? activeClient(c.id) : !activeClient(c.id))) &&
      (!due || (c.follow_up && c.follow_up <= today)),
  );
  const jobs = data.jobs.filter(
    (j) =>
      (!q ||
        [
          j.title,
          getContact(j.contact_id)?.name,
          getContact(j.contact_id)?.business,
          j.scope,
        ].some((v) => v?.toLowerCase().includes(q.toLowerCase()))) &&
      (!service || j.services.includes(service)) &&
      (!activity || (activity === "active" ? isActiveJob(j) : !isActiveJob(j))),
  );
  if (!config)
    return (
      <main className="loading">
        <Brand />
        <p>{error || "Opening your studio…"}</p>
      </main>
    );
  if (recovery && config.configured)
    return (
      <PasswordRecovery
        onComplete={() => {
          setRecovery(false);
          setRecoveryDone(true);
        }}
      />
    );
  if (!ready)
    return (
      <Login
        config={config}
        onReady={enter}
        initialNotice={
          recoveryDone
            ? "Password updated. Sign in with your new password to set up Google Authenticator."
            : ""
        }
      />
    );
  const nav = [
    ["Overview", LayoutDashboard],
    ["Contacts", Users],
    ["Jobs", BriefcaseBusiness],
    ["Inquiries", Inbox],
    ["Lead reporting", SlidersHorizontal],
    ["Social links", ArrowUpRight],
    ["Email follow-ups", ClipboardList],
    ["Settings", Settings2],
  ];
  const stats = [
    [
      "Active clients",
      visibleContacts.filter((c) => activeClient(c.id)).length,
      "Clients with work in progress",
    ],
    ["Active jobs", activeJobs.length, "Work happening now"],
    [
      "One-time jobs",
      activeJobs.filter((j) => j.mode === "one-time").length,
      "Currently active projects",
    ],
    [
      "Recurring jobs",
      activeJobs.filter((j) => j.mode === "recurring").length,
      "Ongoing client services",
    ],
    [
      "New leads",
      visibleContacts.filter((c) => c.kind === "lead" && c.stage === "new")
        .length,
      "Ready for first follow-up",
    ],
    [
      "Inquiries · 30 days",
      visibleInquiries.filter(
        (i) => new Date(i.created_at).getTime() >= recentSince,
      ).length,
      "Website form submissions",
    ],
    [
      "Follow-ups due",
      visibleContacts.filter((c) => c.follow_up && c.follow_up <= today).length,
      "Keep the conversation moving",
    ],
  ];
  function exportContacts() {
    const rows = [
      [
        "Name",
        "Business",
        "Email",
        "Phone",
        "Type",
        "Stage",
        "Activity",
        "Services",
        "Follow up",
        "Marketing consent",
      ],
      ...contacts.map((c) => [
        c.name,
        c.business,
        c.email,
        c.phone,
        c.kind,
        c.stage,
        activeClient(c.id) ? "active" : "inactive",
        c.services.map((s) => SERVICES[s]).join("; "),
        c.follow_up,
        c.marketing_consent ? "yes" : "no",
      ]),
    ];
    download(
      new Blob(
        [
          rows
            .map((r) =>
              r
                .map((v) =>
                  escapeCSV(/^[=+@\-\t\r]/.test(String(v)) ? "'" + v : v),
                )
                .join(","),
            )
            .join("\r\n"),
        ],
        { type: "text/csv" },
      ),
      "colonna-contacts.csv",
    );
  }
  function contactTable(items) {
    return (
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Client / lead</th>
              <th>Services</th>
              <th>Stage</th>
              <th>Source / campaign</th>
              <th>Activity</th>
              <th>Follow-up</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((c) => (
              <tr key={c.id}>
                <td>
                  <button
                    className="contact-name"
                    onClick={() => setSelected(c.id)}
                  >
                    {c.business || c.name}
                  </button>
                  <small>
                    {c.name} · {c.email}
                  </small>
                </td>
                <td>
                  <div className="tags">
                    {c.services.map((s) => (
                      <span key={s}>{SERVICES[s]}</span>
                    ))}
                  </div>
                </td>
                <td>
                  <span className="pill">
                    {c.kind} / {c.stage}
                  </span>
                </td>
                <td>
                  {(() => {
                    const inquiry = data.inquiries.find(
                      (i) =>
                        i.contact_id === c.id ||
                        (!i.contact_id &&
                          i.email.toLowerCase() === c.email.toLowerCase()),
                    );
                    return (
                      <>
                        {inquiry
                          ? attributionSource(inquiry)
                          : c.source || "Not recorded"}
                        <small>
                          {inquiry?.utm_campaign || "Campaign not recorded"}
                        </small>
                      </>
                    );
                  })()}
                </td>
                <td>
                  <span
                    className={"pill " + (activeClient(c.id) ? "green" : "")}
                  >
                    {activeClient(c.id) ? "Active" : "Inactive"}
                  </span>
                </td>
                <td>{c.follow_up || "—"}</td>
                <td>
                  <div className="actions">
                    <button
                      className="text-button"
                      onClick={() => setModal({ type: "contact", value: c })}
                    >
                      Edit
                    </button>
                    <button
                      className="text-button"
                      disabled={busy}
                      onClick={() =>
                        setArchive("contact", c.id, !c.archived_at)
                      }
                    >
                      {c.archived_at ? (
                        <RotateCcw size={15} />
                      ) : (
                        <Archive size={15} />
                      )}
                      {c.archived_at ? "Restore" : "Archive"}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!items.length && (
          <Empty
            title="Your next connection starts here."
            text="Add a lead or client, or adjust your filters."
          />
        )}
      </div>
    );
  }
  return (
    <div className="studio">
      <aside>
        <Brand />
        <div className="workspace-label">WORKSPACE</div>
        <nav>
          {nav.map(([name, Icon]) => (
            <button
              key={name}
              className={tab === name ? "selected" : ""}
              onClick={() => {
                setTab(name);
                setQ("");
                setShowArchived(false);
              }}
            >
              <Icon size={19} />
              {name}
              {name === "Inquiries" && visibleInquiries.length > 0 && (
                <span className="nav-count">{visibleInquiries.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="side-bottom">
          <div className="avatar">AC</div>
          <div>
            Anthony Colonna<small>Owner · Private access</small>
          </div>
          <button
            aria-label="Sign out"
            className="icon"
            onClick={async () => {
              await auth.auth.signOut();
              setReady(false);
              setData(empty);
            }}
          >
            <LogOut size={17} />
          </button>
        </div>
      </aside>
      <main className="workspace">
        <header className="topbar">
          <span>
            Colonna Media <span className="muted">/ {tab}</span>
          </span>
          <div className="actions">
            <button className="text-button" onClick={() => act(refresh)}>
              Refresh
            </button>
            <span className="secure">
              <ShieldCheck size={15} />
              Two-factor protected
            </span>
          </div>
        </header>
        <div className="content">
          <div className="page-heading">
            <div>
              <p className="eyebrow">CLIENT STUDIO</p>
              <h1>{tab === "Overview" ? "Your work, in focus." : tab}</h1>
              <p className="muted">
                {tab === "Overview"
                  ? "A little clarity for everything you have going on."
                  : tab === "Contacts"
                    ? "Every relationship. One clear view."
                  : tab === "Jobs"
                    ? "Track each service, project, and ongoing commitment."
                    : tab === "Email follow-ups"
                      ? "Review your service-specific messages and choose a contact."
                      : "Your private Colonna Media workspace."}
              </p>
            </div>
            <div className="actions">
              {tab === "Contacts" && (
                <button onClick={exportContacts}>
                  <Download size={16} />
                  Export filtered
                </button>
              )}
              {![
                "Settings",
                "Email follow-ups",
                "Lead reporting",
                "Social links",
              ].includes(tab) && (
                <button
                  className="primary"
                  onClick={() =>
                    setModal({
                      type: tab === "Jobs" ? "job" : "contact",
                    })
                  }
                >
                  <Plus size={18} />
                  {tab === "Jobs" ? "New job" : "Add contact"}
                </button>
              )}
            </div>
          </div>
          <Banner>{message}</Banner>
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          {busy && <p role="status">Saving…</p>}
          {tab === "Overview" && (
            <>
              <div className="stats">
                {stats.map(([label, value, desc], i) => (
                  <article key={label}>
                    <span className={"stat-icon s" + i}>
                      {i === 0 ? (
                        <Users />
                      ) : i <= 3 ? (
                        <BriefcaseBusiness />
                      ) : (
                        <ClipboardList />
                      )}
                    </span>
                    <p>{label}</p>
                    <strong>{value}</strong>
                    <small>{desc}</small>
                  </article>
                ))}
              </div>
              <section className="panel analytics-panel">
                <div className="panel-head">
                  <h2>Active work by service</h2>
                  <span className="muted">
                    One job can include multiple services
                  </span>
                </div>
                {serviceMix.length ? (
                  serviceMix.map(({ key, label, count }) => (
                    <div className="service-metric" key={key}>
                      <span>{label}</span>
                      <div className="metric-track">
                        <div
                          style={{
                            width: `${Math.round((count / activeJobs.length) * 100)}%`,
                          }}
                        />
                      </div>
                      <strong>{count}</strong>
                    </div>
                  ))
                ) : (
                  <p className="muted">
                    Services will appear here when jobs become active.
                  </p>
                )}
              </section>
              <div className="overview-grid">
                <section className="panel">
                  <div className="panel-head">
                    <h2>Work in progress</h2>
                    <button
                      className="text-button"
                      onClick={() => setTab("Jobs")}
                    >
                      View jobs <ArrowUpRight size={16} />
                    </button>
                  </div>
                  {data.jobs
                    .filter((j) => isActiveJob(j))
                    .slice(0, 6)
                    .map((j) => (
                      <div className="work-item" key={j.id}>
                        <div className="job-icon">
                          <BriefcaseBusiness size={19} />
                        </div>
                        <div>
                          <strong>{j.title}</strong>
                          <small>
                            {getContact(j.contact_id)?.business ||
                              getContact(j.contact_id)?.name}{" "}
                            · {j.services.map((s) => SERVICES[s]).join(", ")}
                          </small>
                        </div>
                        <span className="pill green">
                          {j.mode === "recurring" ? "Ongoing" : "Active"}
                        </span>
                      </div>
                    ))}
                  {!data.jobs.some((j) => isActiveJob(j)) && (
                    <Empty
                      title="Make room for good work."
                      text="Your active jobs will appear here."
                    />
                  )}
                </section>
                <section className="panel accent-panel">
                  <p className="eyebrow">STAY IN TOUCH</p>
                  <h2>Follow up personally.</h2>
                  <p>Choose a contact, review the complete service-specific email, and approve each send.</p>
                  <button onClick={() => setTab("Contacts")}>Find a contact <ArrowUpRight size={17} /></button>
                  <Inbox className="accent-art" size={90} />
                </section>
              </div>
              <section className="panel">
                <div className="panel-head">
                  <h2>Recent contacts</h2>
                  <button
                    className="text-button"
                    onClick={() => setTab("Contacts")}
                  >
                    View all <ArrowUpRight size={16} />
                  </button>
                </div>
                {contactTable(visibleContacts.slice(0, 5))}
              </section>
            </>
          )}
          {["Contacts", "Jobs"].includes(tab) && (
            <>
              <div className="filters">
                <div className="search">
                  <Search size={17} />
                  <input
                    aria-label="Search contacts or jobs"
                    placeholder="Search name, business, email, or project…"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                  />
                </div>
                <select
                  aria-label="Service filter"
                  value={service}
                  onChange={(e) => setService(e.target.value)}
                >
                  <option value="">All services</option>
                  {Object.entries(SERVICES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Activity filter"
                  value={activity}
                  onChange={(e) => setActivity(e.target.value)}
                >
                  <option value="">All activity</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
                {tab === "Contacts" && (
                  <>
                    <select
                      aria-label="Contact type filter"
                      value={kind}
                      onChange={(e) => setKind(e.target.value)}
                    >
                      <option value="">Leads & clients</option>
                      <option value="lead">Leads</option>
                      <option value="client">Clients</option>
                    </select>
                    <select
                      aria-label="Lead stage filter"
                      value={stage}
                      onChange={(e) => setStage(e.target.value)}
                    >
                      <option value="">All stages</option>
                      {["new", "contacted", "qualified", "proposal", "won"].map(
                        (s) => (
                          <option key={s}>{s}</option>
                        ),
                      )}
                    </select>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={due}
                        onChange={(e) => setDue(e.target.checked)}
                      />
                      Follow-ups due
                    </label>
                  </>
                )}
              </div>
              {tab === "Contacts" ? (
                <section className="panel">
                  <div className="archive-toolbar">
                    <span>
                      {showArchived ? "Archived contacts" : "Current contacts"}
                    </span>
                    <button
                      className="text-button"
                      onClick={() => setShowArchived(!showArchived)}
                    >
                      {showArchived
                        ? "Show current"
                        : `Show archived (${data.contacts.length - visibleContacts.length})`}
                    </button>
                  </div>
                  {contactTable(contacts)}
                </section>
              ) : (
                <div className="jobs-grid">
                  {jobs.map((j) => (
                    <article className="panel job-card" key={j.id}>
                      <div className="split-heading">
                        <span
                          className={"pill " + (isActiveJob(j) ? "green" : "")}
                        >
                          {effectiveJobStatus(j)}
                        </span>
                        <span className="muted">{j.mode}</span>
                      </div>
                      <h2>{j.title}</h2>
                      <p>
                        {getContact(j.contact_id)?.business ||
                          getContact(j.contact_id)?.name}
                      </p>
                      <div className="tags">
                        {j.services.map((s) => (
                          <span key={s}>{SERVICES[s]}</span>
                        ))}
                      </div>
                      <p className="muted">
                        {j.start_date} → {j.end_date || "Ongoing"}
                      </p>
                      {j.mode === "recurring" && (
                        <h3>
                          {money(j.monthly_cents)} <small>/ month</small>
                        </h3>
                      )}
                      <div className="actions">
                        <button
                          onClick={() => setModal({ type: "job", value: j })}
                        >
                          Edit job
                        </button>
                        <button
                          onClick={() =>
                            setModal({ type: "payment", value: j })
                          }
                        >
                          Record payment
                        </button>
                      </div>
                    </article>
                  ))}
                  {!jobs.length && (
                    <Empty
                      title="No jobs in this view."
                      text="Add your first project or change the filters."
                    />
                  )}
                </div>
              )}
            </>
          )}
          {tab === "Lead reporting" && (
            <AttributionReport
              inquiries={data.inquiries}
              busy={busy}
              onStage={(id, stage) =>
                act(async () => {
                  await request("inquiry-stage", { id, stage });
                  await refresh();
                })
              }
            />
          )}
          {tab === "Social links" && (
            <LinksEditor
              load={() => request("links")}
              save={(value) => request("links-save", value)}
            />
          )}
          {tab === "Inquiries" && (
            <section className="panel">
              <div className="panel-head">
                <h2>Website inquiries</h2>
                <button
                  className="text-button"
                  onClick={() => setShowArchived(!showArchived)}
                >
                  {showArchived
                    ? "Show current"
                    : `Show archived (${data.inquiries.length - visibleInquiries.length})`}
                </button>
              </div>
              <p className="archive-note">
                {showArchived
                  ? "Archived submissions can be restored at any time."
                  : "Original submissions are preserved. Archive test entries to clear this view."}
              </p>
              {data.inquiries
                .filter((i) => Boolean(i.archived_at) === showArchived)
                .map((i) => (
                  <div className="inquiry" key={i.id}>
                    <div>
                      <strong>
                        {i.name} {i.business && " / " + i.business}
                      </strong>
                      <small>
                        {i.email} ·{" "}
                        {new Date(i.created_at).toLocaleString("en-US", {
                          timeZone: "America/New_York",
                        })}
                      </small>
                      <p>{i.services}</p>
                      <InquirySource inquiry={i} />
                      <p className="terms">{i.message}</p>
                    </div>
                    <div className="inquiry-actions">
                      <InquiryStage
                        inquiry={i}
                        disabled={busy}
                        onChange={(id, stage) =>
                          act(async () => {
                            await request("inquiry-stage", { id, stage });
                            await refresh();
                          })
                        }
                      />
                      <button
                        onClick={() => {
                          const existing = data.contacts.find(
                            (c) =>
                              c.email.toLowerCase() === i.email.toLowerCase(),
                          );
                          if (existing) {
                            setSelected(existing.id);
                            return;
                          }
                          setModal({
                            type: "contact",
                            value: {
                              name: i.name,
                              email: i.email,
                              business: i.business,
                              phone: i.phone,
                              website: i.website_url,
                              source: "Website " + i.page,
                              notes: i.message,
                              services: Object.entries(SERVICES)
                                .filter(([, v]) => i.services.includes(v))
                                .map(([k]) => k),
                            },
                          });
                        }}
                      >
                        {data.contacts.some(
                          (c) =>
                            c.email.toLowerCase() === i.email.toLowerCase(),
                        )
                          ? "View contact"
                          : "Add to CRM"}
                      </button>
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() =>
                          setArchive("inquiry", i.id, !i.archived_at)
                        }
                      >
                        {i.archived_at ? (
                          <RotateCcw size={15} />
                        ) : (
                          <Archive size={15} />
                        )}
                        {i.archived_at ? "Restore" : "Archive"}
                      </button>
                    </div>
                  </div>
                ))}
              {!data.inquiries.some(
                (i) => Boolean(i.archived_at) === showArchived,
              ) && (
                <Empty
                  title="Ready for your next inquiry."
                  text="New website submissions will appear here after the database is connected. Existing Google Sheet leads can be imported separately."
                />
              )}
            </section>
          )}
          {tab === "Email follow-ups" && (
            <section className="panel template-list">
              <h2>Service follow-up emails</h2>
              <p className="muted">These messages are sent manually from a contact profile. Review the full design, text, recipients, and sending account before approving each email.</p>
              {Object.entries(FOLLOWUP_TEMPLATES).map(([key, template]) => (
                <div className="work-item" key={key}>
                  <ClipboardList size={20} />
                  <div><strong>{template.label}</strong><small>{template.subject}</small></div>
                  <button onClick={() => setTab("Contacts")}>Choose a contact</button>
                </div>
              ))}
            </section>
          )}
          {tab === "Settings" && (
            <section className="panel settings">
              <h2>Private workspace</h2>
              <dl>
                <dt>Owner</dt>
                <dd>colonnamedia@gmail.com</dd>
                <dt>Authentication</dt>
                <dd>
                  Password + Google Authenticator (TOTP), enforced on the server
                </dd>
                <dt>Database</dt>
                <dd>Dedicated Supabase PostgreSQL project</dd>
                <dt>Payments</dt>
                <dd>
                  Manual tracking. Recording a payment does not charge a card.
                </dd>
                <dt>Email</dt>
                <dd>Service follow-ups are manual. Every test and client send requires review of the full message, recipients, and sending account.</dd>
                <dt>Past agreement drafts</dt>
                <dd>Existing drafts remain in their contact profiles for reference. New agreements and signatures are handled outside this studio.</dd>
                <dt>Client activity</dt>
                <dd>
                  Active if any job is active and its start date has arrived.
                  One-time jobs with auto-completion become completed the day
                  after their end date (Eastern time). Recurring jobs require an
                  explicit status change.
                </dd>
              </dl>
            </section>
          )}
        </div>
      </main>
      {modal && (
        <Modal
          title={
            {
              contact: modal.value?.id ? "Edit contact" : "New contact",
              job: modal.value?.id ? "Edit job" : "New job",
              followup: "Follow-up email",
              "followup-review": "Approve this follow-up email",
              "billing-link": "Add a Stripe payment link",
              "billing-review": "Review payment-link email",
              view: "Saved agreement record",
              payment: "Record a received payment",
            }[modal.type]
          }
          close={() => setModal(null)}
        >
          <fieldset disabled={busy}>
            <Banner>{error}</Banner>
            {modal.type === "contact" && (
              <ContactForm
                initial={modal.value}
                onSave={(v) => save("contact", v)}
              />
            )}{" "}
            {modal.type === "job" &&
              (data.contacts.length ? (
                <JobForm
                  initial={modal.value}
                  contacts={data.contacts}
                  onSave={(v) => save("job", v)}
                />
              ) : (
                <p>Add a contact first.</p>
              ))}
            {modal.type === "view" && (
              <>
                <AgreementView snapshot={modal.value.snapshot} />
                <p className="muted">
                  Status: {modal.value.status}
                  {modal.value.signed_at
                    ? " · Signed " +
                      new Date(modal.value.signed_at).toLocaleString("en-US", {
                        timeZone: "America/New_York",
                      })
                    : ""}
                </p>
                <button
                  onClick={() =>
                    act(async () => {
                      const events = await request(
                        "events&id=" + modal.value.id,
                      );
                      setMessage(
                        events
                          .map(
                            (e) =>
                              `${e.event}: ${new Date(e.created_at).toLocaleString()}`,
                          )
                          .join(" · "),
                      );
                      setModal(null);
                    })
                  }
                >
                  View activity record
                </button>
              </>
            )}
            {modal.type === "followup" && <FollowupPicker contact={modal.value} onReview={reviewFollowup} />}
            {modal.type === "followup-review" && <div className="mail-review">
              <p>This action sends one specific email only. Check the complete message, sender, and recipients before approving it.</p>
              <dl>
                <dt>From</dt><dd>{modal.value.draft.from}</dd>
                <dt>To</dt><dd>{modal.value.draft.to.join(", ")}</dd>
                {modal.value.draft.bcc.length > 0 && <><dt>Bcc (owner copy)</dt><dd>{modal.value.draft.bcc.join(", ")}</dd></>}
                <dt>Reply to</dt><dd>{modal.value.draft.reply_to}</dd>
                <dt>Subject</dt><dd>{modal.value.draft.subject}</dd>
              </dl>
              <h3>Designed email</h3>
              <iframe className="email-preview-frame" title="Complete follow-up email design" sandbox="" srcDoc={modal.value.draft.html} />
              <h3>Complete email text</h3>
              <pre className="mail-body">{modal.value.draft.text}</pre>
              <button className="primary" disabled={busy} onClick={() => act(async () => {
                const kind = modal.value.params.kind;
                await request("followup-send", { ...modal.value.params, fingerprint: modal.value.fingerprint, approved: true });
                await refresh();
                setModal(null);
                setMessage(kind === "test" ? "Practice follow-up accepted for delivery to your inbox. The contact was not emailed." : "Follow-up accepted for delivery to the contact. An owner copy was included.");
              })}>{modal.value.params.kind === "test" ? "Approve and send test to me" : `Approve and send to ${modal.value.contact.name}`}</button>
            </div>}
            {modal.type === "billing-link" && <BillingLinkForm contact={modal.value.contact} jobs={clientJobs(modal.value.contact.id)} onSave={(v) => save("billing-link", v)} />}
            {modal.type === "billing-review" && <div className="mail-review">
              <p>Review every detail before sending. Stripe handles checkout and monthly billing after the client authorizes payment; the CRM does not charge cards or generate invoices.</p>
              <dl>
                <dt>From</dt><dd>{modal.value.draft.from}</dd>
                <dt>To</dt><dd>{modal.value.draft.to.join(", ")}</dd>
                {modal.value.draft.bcc.length > 0 && <><dt>Bcc (owner copy)</dt><dd>{modal.value.draft.bcc.join(", ")}</dd></>}
                <dt>Reply to</dt><dd>{modal.value.draft.reply_to}</dd>
                <dt>Subject</dt><dd>{modal.value.draft.subject}</dd>
                <dt>Stripe link</dt><dd><a href={modal.value.link.url} target="_blank" rel="noopener noreferrer">{modal.value.link.url}</a></dd>
                <dt>Amount</dt><dd>{money(modal.value.link.amount_cents)} {modal.value.link.interval === "monthly" ? "per month" : "one time"}</dd>
              </dl>
              <h3>Designed email</h3>
              <iframe className="email-preview-frame" title="Complete payment-link email design" sandbox="" srcDoc={modal.value.draft.html} />
              <h3>Complete email text</h3>
              <pre className="mail-body">{modal.value.draft.text}</pre>
              <button className="primary" disabled={busy} onClick={() => act(async () => {
                const kind = modal.value.params.kind;
                await request("billing-send", { ...modal.value.params, fingerprint: modal.value.fingerprint, approved: true });
                await refresh();
                setModal(null);
                setMessage(kind === "test" ? "Test accepted for delivery to your inbox. The client was not emailed." : "Payment-link email accepted for delivery to the client. An owner copy was included.");
              })}>{modal.value.params.kind === "test" ? "Approve and send test to me" : `Approve and send to ${modal.value.contact.name}`}</button>
            </div>}
            {modal.type === "payment" && (
              <PaymentForm
                job={modal.value}
                onSave={(v) => save("payment", v)}
              />
            )}{" "}
          </fieldset>
        </Modal>
      )}
      {selected && getContact(selected) && (
        <Modal title="Client profile" close={() => setSelected(null)}>
          <Profile
            contact={getContact(selected)}
            inquiries={data.inquiries.filter(
              (i) =>
                i.contact_id === selected ||
                (!i.contact_id &&
                  i.email.toLowerCase() ===
                    getContact(selected).email.toLowerCase()),
            )}
            jobs={clientJobs(selected)}
            agreements={data.agreements.filter(
              (a) => a.contact_id === selected,
            )}
            followupEvents={data.followup_events.filter((e) => e.entity_id === selected)}
            payments={data.payments.filter((p) => p.contact_id === selected)}
            billingLinks={data.billing_links.filter((p) => p.contact_id === selected)}
            billingEvents={data.billing_events.filter((e) => e.entity_id === selected)}
            addBillingLink={() => {
              setModal({ type: "billing-link", value: { contact: getContact(selected) } });
              setSelected(null);
            }}
            reviewBilling={(link, kind) => reviewBilling(getContact(selected), link, kind)}
            toggleBillingLink={(link) => act(async () => {
              await request("billing-link-status", { id: link.id, active: !link.active });
              await refresh();
              setMessage(link.active ? "Payment link hidden from sending." : "Payment link available for review again.");
            })}
            edit={() => {
              setModal({ type: "contact", value: getContact(selected) });
              setSelected(null);
            }}
            addJob={() => {
              setModal({ type: "job", value: { contact_id: selected } });
              setSelected(null);
            }}
            emailFollowup={() => {
              setModal({ type: "followup", value: getContact(selected) });
              setSelected(null);
            }}
            reviewAgreement={(agreement) => {
              setModal({ type: "view", value: agreement });
              setSelected(null);
            }}
            downloadAgreement={(agreement) =>
              act(async () =>
                download(
                  await request("pdf&id=" + agreement.id),
                  `signed-agreement-${agreement.id}.pdf`,
                ),
              )
            }
          />
        </Modal>
      )}
    </div>
  );
}
function Empty({ title, text }) {
  return (
    <div className="empty">
      <SlidersHorizontal size={27} />
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}
function Profile({
  contact: c,
  inquiries = [],
  jobs,
  agreements,
  followupEvents = [],
  payments,
  billingLinks = [],
  billingEvents = [],
  addBillingLink,
  reviewBilling,
  toggleBillingLink,
  edit,
  addJob,
  emailFollowup,
  reviewAgreement,
  downloadAgreement,
}) {
  return (
    <>
      <h2>{c.business || c.name}</h2>
      <p>
        {c.name} · {c.email}
        <br />
        {c.phone}
        <br />
        {c.website}
      </p>
      <div className="actions">
        <button onClick={edit}>Edit contact</button>
        <button onClick={emailFollowup}>Email follow-up</button>
        <button className="primary" onClick={addJob}>
          Add job
        </button>
      </div>
      {followupEvents.length > 0 && <section aria-label="Follow-up email activity"><h3>Follow-up emails</h3>{followupEvents.slice(0, 8).map((event, index) => <p className="muted" key={`${event.created_at}-${index}`}>{new Date(event.created_at).toLocaleString("en-US", { timeZone: "America/New_York" })} · {FOLLOWUP_TEMPLATES[event.details?.service]?.label || "Follow-up"} · {event.event === "followup_test_email_accepted" ? "Test accepted for delivery to owner" : "Accepted for delivery to contact"}</p>)}</section>}
      <h3>Notes</h3>
      <p className="terms">{c.notes || "No notes yet."}</p>
      <h3>Inquiry sources &amp; campaigns</h3>
      {!inquiries.length && (
        <p className="muted">
          No linked website inquiries. Profile source ·{" "}
          {c.source || "Not recorded"}
        </p>
      )}
      {inquiries.map((i) => (
        <section className="profile-inquiry" key={i.id}>
          <small>
            {nyDate(new Date(i.created_at))} · {i.services}
          </small>
          <InquirySource inquiry={i} />
          <p className="terms">{i.message}</p>
        </section>
      ))}
      <h3>Jobs & services</h3>
      {jobs.map((j) => (
        <div className="work-item" key={j.id}>
          <div>
            <strong>{j.title}</strong>
            <small>{j.services.map((s) => SERVICES[s]).join(", ")}</small>
          </div>
          <span className="pill">{effectiveJobStatus(j)}</span>
        </div>
      ))}
      {agreements.length > 0 && <h3>Past agreement records</h3>}
      {agreements.map((a) => (
        <div className="work-item" key={a.id}>
          <div>
            <strong>{a.title}</strong>
            <small>
              {a.status} · {money(a.snapshot.total_cents)}{a.snapshot.job.mode === "recurring" ? ` setup + ${money(a.snapshot.job.monthly_cents)} / month` : ""}
            </small>
          </div>
          <div className="actions">
            <button onClick={() => reviewAgreement(a)}>Review</button>
            {a.status === "signed" && a.pdf_path && (
              <button onClick={() => downloadAgreement(a)}>Signed PDF</button>
            )}
          </div>
        </div>
      ))}
      <section className="billing-profile" aria-label="Stripe payment links">
        <div className="actions"><h3>Stripe payment links</h3><button onClick={addBillingLink}>Add Stripe link</button></div>
        <p className="muted">Review and send a Stripe-hosted link from this profile. Stripe handles checkout and recurring invoices after authorization. Link activity here records email delivery, not payment status; verify payment in Stripe before recording it below.</p>
        {billingLinks.map((link) => <div className="billing-link-card" key={link.id}>
          <strong>{link.label}</strong>
          <p>{money(link.amount_cents)} {link.interval === "monthly" ? "/ month" : "one time"} · {link.active ? "Ready to review" : "Hidden"}</p>
          <a href={link.url} target="_blank" rel="noopener noreferrer">Open Stripe checkout <ArrowUpRight size={15} /></a>
          {link.stripe_customer_id && <p><a href={`https://dashboard.stripe.com/customers/${link.stripe_customer_id}`} target="_blank" rel="noopener noreferrer">View customer and invoices in Stripe <ArrowUpRight size={15} /></a></p>}
          <div className="actions">
            {link.active && <><button onClick={() => reviewBilling(link, "test")}>Review test email</button><button className="primary" onClick={() => reviewBilling(link, "client")}>Review email to {c.name}</button></>}
            <button onClick={() => toggleBillingLink(link)}>{link.active ? "Hide link" : "Show link"}</button>
          </div>
          {billingEvents.filter((e) => e.details?.billing_link_id === link.id).slice(0, 5).map((e, index) => <p className="muted" key={`${e.created_at}-${index}`}>{new Date(e.created_at).toLocaleString("en-US", { timeZone: "America/New_York" })} · {e.event === "billing_test_email_accepted" ? "Test accepted for owner delivery" : "Client email accepted for delivery"}</p>)}
        </div>)}
        {!billingLinks.length && <p className="muted">No Stripe link attached to this contact yet.</p>}
      </section>
      <h3>Payments recorded</h3>
      {payments.map((p) => (
        <p key={p.id}>
          {p.paid_date} · {p.label} · {money(p.amount_cents)} · {p.reference}
        </p>
      ))}
      {!payments.length && <p className="muted">No payments recorded.</p>}
    </>
  );
}
function BillingLinkForm({ contact, jobs, onSave }) {
  const [v, set] = useState({ contact_id: contact.id, job_id: null, stripe_link_id: "", stripe_customer_id: "", url: "", label: "", amount_cents: 0, interval: "monthly" });
  return <form onSubmit={(e) => { e.preventDefault(); onSave(v); }}>
    <p>Attach an existing Stripe payment link to {contact.name}. Match the amount and billing frequency to Stripe before saving. Adding a link does not email or charge anyone.</p>
    <Select label="Related job (optional)" value={v.job_id || ""} onChange={(e) => set({ ...v, job_id: e.target.value || null })} options={[{ value: "", label: "No job selected" }, ...jobs.map((j) => ({ value: j.id, label: j.title }))]} />
    <Input label="Stripe payment link URL" type="url" required placeholder="https://buy.stripe.com/…" value={v.url} onChange={(e) => set({ ...v, url: e.target.value })} />
    <Input label="Stripe link ID" required placeholder="plink_…" value={v.stripe_link_id} onChange={(e) => set({ ...v, stripe_link_id: e.target.value })} />
    <Input label="Stripe customer ID (optional)" placeholder="cus_…" value={v.stripe_customer_id} onChange={(e) => set({ ...v, stripe_customer_id: e.target.value })} />
    <Input label="Service label" required value={v.label} onChange={(e) => set({ ...v, label: e.target.value })} />
    <Input label="Amount shown in Stripe ($)" type="number" min="0.01" step="0.01" required onChange={(e) => set({ ...v, amount_cents: Math.round(Number(e.target.value) * 100) })} />
    <Select label="Billing frequency" value={v.interval} onChange={(e) => set({ ...v, interval: e.target.value })} options={[{ value: "monthly", label: "Monthly recurring" }, { value: "one-time", label: "One-time" }]} />
    <button className="primary">Save Stripe link</button>
  </form>;
}
function PaymentForm({ job, onSave }) {
  const [v, set] = useState({
    contact_id: job.contact_id,
    job_id: job.id,
    label: "Down payment",
    amount_cents: 0,
    paid_date: nyDate(),
    reference: "",
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(v);
      }}
    >
      <p>{job.title}. Record only a payment already received.</p>
      <Input
        label="Payment / phase"
        required
        value={v.label}
        onChange={(e) => set({ ...v, label: e.target.value })}
      />
      <Input
        label="Amount received ($)"
        required
        type="number"
        min="0.01"
        step="0.01"
        onChange={(e) =>
          set({ ...v, amount_cents: Math.round(Number(e.target.value) * 100) })
        }
      />
      <Input
        label="Date received"
        required
        type="date"
        value={v.paid_date}
        onChange={(e) => set({ ...v, paid_date: e.target.value })}
      />
      <Input
        label="Invoice / processor transaction reference"
        value={v.reference}
        onChange={(e) => set({ ...v, reference: e.target.value })}
      />
      <button className="primary">Record payment</button>
    </form>
  );
}
createRoot(document.getElementById("root")).render(<App />);

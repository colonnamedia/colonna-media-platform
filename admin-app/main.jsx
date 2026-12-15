import React, { useState, useEffect, useRef } from "react";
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
  paymentPlan,
  draftTerms,
  updateAgreementDate,
} from "../lib/crm/domain.js";
import "./style.css";
import AttributionReport, {
  InquirySource,
  InquiryStage,
} from "./Attribution.jsx";
import LinksEditor from "./LinksEditor.jsx";
import CancellationRequests from "./CancellationRequests.jsx";
import { attributionSource } from "../lib/lead/attribution.js";
import { FOLLOWUP_TEMPLATES } from "../lib/crm/followup-content.js";
import { jobAttention } from "../lib/crm/attention.js";
import { outgoingEmailEvents, activeDeliveryIssues, emailDelivery } from "../lib/crm/email-delivery.js";
let auth;
const empty = {
  contacts: [],
  jobs: [],
  agreements: [],
  inquiries: [],
  payments: [],
  billing_links: [],
  billing_events: [],
  agreement_events: [],
  templates: [],
  followup_events: [],
  delivery_events: [],
  cancellation_requests: [],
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
function AgreementForm({
  jobs,
  contacts,
  templates,
  billingLinks = [],
  onSave,
  onOpenContact,
  initialJobId = "",
  initial = null,
}) {
  const [jobId, setJob] = useState(initial?.job_id || initialJobId || jobs[0]?.id || ""),
    [title, setTitle] = useState(initial?.snapshot.title || "Service agreement"),
    [date, setDate] = useState(initial?.snapshot.agreement_date || nyDate()),
    [total, setTotal] = useState(initial?.snapshot.total_cents / 100 || 0),
    [percent, setPercent] = useState(100),
    [paymentChoice, setPaymentChoice] = useState(initial ? "custom" : "full"),
    [payments, setPayments] = useState(initial?.snapshot.payments || []),
    [terms, setTerms] = useState(initial?.snapshot.terms || ""),
    [billingLinkId, setBillingLinkId] = useState(initial?.billing_link_id || ""),
    [reviewed, setReviewed] = useState(false),
    [preview, setPreview] = useState(false);
  const firstJob = useRef(true);
  const job = jobs.find((j) => j.id === jobId);
  const contact = contacts.find((c) => c.id === job?.contact_id);
  const matchingLinks = billingLinks.filter((link) => link.active && link.job_id === jobId && link.contact_id === job?.contact_id &&
    (job?.mode === "recurring" ? link.interval === "monthly" && link.amount_cents === job.monthly_cents : link.interval === "one-time" && link.amount_cents === Math.round(total * 100)));
  function generate() {
    if (!job) return;
    const text = draftTerms(job, templates, date);
    setTerms(text);
    setReviewed(false);
  }
  useEffect(() => {
    if (!job) return;
    if (firstJob.current && initial) { firstJob.current = false; return; }
    firstJob.current = false;
    setTitle(`${job.title} — Service Agreement`);
    setTotal((job.project_cents || 0) / 100);
    setPaymentChoice("full");
    setPercent(100);
    setBillingLinkId("");
    generate();
  }, [jobId]);
  useEffect(() => {
    if (!total) {
      setPayments([]);
      setReviewed(false);
      return;
    }
    if (paymentChoice === "custom") return;
    setPayments(paymentPlan(Math.round(total * 100), paymentChoice === "half" ? 50 : 100));
    setReviewed(false);
  }, [total, paymentChoice]);
  useEffect(() => {
    setBillingLinkId((current) => matchingLinks.some((link) => link.id === current) ? current : matchingLinks.length === 1 ? matchingLinks[0].id : "");
  }, [jobId, total, billingLinks]);
  if (!jobs.length)
    return (
      <p>
        Add a client and job first so the agreement connects to the correct
        project.
      </p>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          contact_id: contact.id,
          job_id: jobId,
          title,
          agreement_date: date,
          total_cents: Math.round(total * 100),
          payments,
          terms,
          terms_reviewed: reviewed,
          billing_link_id: billingLinkId || null,
        });
      }}
    >
      <div className="form-grid">
        <Select
          label="Job / client"
          options={jobs.map((j) => ({
            value: j.id,
            label: `${contacts.find((c) => c.id === j.contact_id)?.name || "Client"} — ${j.title}`,
          }))}
          value={jobId}
          onChange={(e) => setJob(e.target.value)}
        />
        <Input
          label="Agreement title"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Input
          label="Agreement date"
          type="date"
          required
          value={date}
          onChange={(e) => {
            const nextDate = e.target.value;
            setTerms((current) => updateAgreementDate(current, date, nextDate));
            setDate(nextDate);
            setReviewed(false);
          }}
        />
        <Input
          label={job.mode === "recurring" ? "One-time setup fee ($, optional)" : "One-time project total ($)"}
          type="number"
          min="0"
          step="0.01"
          required
          value={total}
          onChange={(e) => setTotal(Number(e.target.value))}
        />
      </div>
      <Select
        label="Stripe payment link for this agreement *"
        required
        value={billingLinkId}
        onChange={(e) => { setBillingLinkId(e.target.value); setReviewed(false); }}
        options={[{ value: "", label: "Choose a matching Stripe link" }, ...matchingLinks.map((link) => ({ value: link.id, label: `${link.label} · ${money(link.amount_cents)} ${link.interval === "monthly" ? "/ month" : "one time"}` }))]}
      />
      {billingLinkId ? <p className="muted">This payment link is attached to the agreement. Your client receives one signing invitation; after signing, the same page presents secure Stripe checkout. Signing does not charge a card.</p> : <p className="muted">A matching Stripe link is required before saving and sending an agreement. Create one for this job in the client profile first. {contact && <button type="button" className="text-button" onClick={() => onOpenContact(contact.id)}>Open {contact.name}’s profile <ArrowUpRight size={14} /></button>}</p>}
      {job.mode === "recurring" && (
        <Banner>
          {money(job.monthly_cents)}/month, recurring until cancelled.
          Pricing, scope, and dates are filled from the saved job. Card authorization is collected separately at checkout.
        </Banner>
      )}
      {total > 0 && <>
      <Select
        label="How should the one-time amount be paid?"
        options={[
          { value: "full", label: "Full payment upfront" },
          { value: "half", label: "Half down / half on delivery" },
          { value: "custom", label: "Custom payment schedule" },
        ]}
        value={paymentChoice}
        onChange={(e) => setPaymentChoice(e.target.value)}
      />
      <div className="split-heading">
        <h3>Payment schedule</h3>
        {paymentChoice === "custom" &&
        <div className="inline">
          <label>
            Down payment %{" "}
            <input
              className="short"
              type="number"
              min="0"
              max="100"
              value={percent}
              onChange={(e) => setPercent(Number(e.target.value))}
            />
          </label>
          <button
            type="button"
            onClick={() =>
              setPayments(paymentPlan(Math.round(total * 100), percent))
            }
          >
            Apply split
          </button>
        </div>}
      </div>
      {payments.map((p, i) => (
        <div className="payment-row" key={i}>
          <Input
            label="Payment / phase"
            value={p.label}
            required
            onChange={(e) =>
              setPayments(
                payments.map((x, n) =>
                  n === i ? { ...x, label: e.target.value } : x,
                ),
              )
            }
          />
          <Input
            label="Amount ($)"
            type="number"
            min="0.01"
            step="0.01"
            required
            value={p.amount_cents / 100}
            onChange={(e) =>
              setPayments(
                payments.map((x, n) =>
                  n === i
                    ? {
                        ...x,
                        amount_cents: Math.round(Number(e.target.value) * 100),
                      }
                    : x,
                ),
              )
            }
          />
          <Input
            label="Due date, milestone, or service period"
            value={p.due}
            required
            onChange={(e) =>
              setPayments(
                payments.map((x, n) =>
                  n === i ? { ...x, due: e.target.value } : x,
                ),
              )
            }
          />
          <button
            aria-label="Remove installment"
            type="button"
            onClick={() => setPayments(payments.filter((_, n) => n !== i))}
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => {
          setPaymentChoice("custom");
          setPayments([
            ...payments,
            { label: "Milestone payment", amount_cents: 0, due: "" },
          ]);
        }}
      >
        + Add phase / installment
      </button>
      <p
        className={
          payments.reduce((s, p) => s + p.amount_cents, 0) !==
          Math.round(total * 100)
            ? "error-text"
            : "muted"
        }
      >
        Scheduled {money(payments.reduce((s, p) => s + p.amount_cents, 0))} of{" "}
        {money(Math.round(total * 100))}
      </p>
      </>}
      <div className="split-heading">
        <h3>Agreement wording</h3>
        <button type="button" onClick={generate}>
          Restore general agreement
        </button>
      </div>
      <textarea
        aria-label="Agreement terms"
        rows={15}
        value={terms}
        onChange={(e) => {
          setTerms(e.target.value);
          setReviewed(false);
        }}
        required
      />
      <label className="check">
        <input
          type="checkbox"
          checked={reviewed}
          onChange={(e) => setReviewed(e.target.checked)}
        />
        I reviewed the client, services, pricing, payment schedule, and agreement terms.
      </label>
      <div className="actions">
        <button type="button" onClick={() => setPreview(!preview)}>
          Preview complete agreement
        </button>
        <button className="primary">Save agreement draft</button>
      </div>
      {preview && (
        <div className="agreement-preview">
          <AgreementView
            snapshot={{
              title,
              agreement_date: date,
              client: contact,
              services: job.services.map((s) => SERVICES[s]),
              job,
              total_cents: Math.round(total * 100),
              payments,
              terms,
            }}
          />
        </div>
      )}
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
    [inquiryView, setInquiryView] = useState("current"),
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
    const timer = window.setInterval(updateOnReturn, 60000);
    window.addEventListener("focus", updateOnReturn);
    document.addEventListener("visibilitychange", updateOnReturn);
    return () => {
      window.clearInterval(timer);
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
  const reviewAgreementMail = (agreement, kind, token = "") => act(async () => {
    const params = { id: agreement.id, kind, ...(token ? { token } : {}) };
    const preview = await request("mail-preview", params);
    setSelected(null);
    setModal({ type: "agreement-mail", value: { agreement, params: { ...params, ...(preview.test_token ? { token: preview.test_token } : {}) }, ...preview } });
  });
  const reviewSignedNotice = (agreement) => act(async () => {
    const preview = await request("signed-notice-preview", { id: agreement.id });
    setModal({ type: "signed-notice", value: { agreement, ...preview } });
  });
  const prepareAgreementSend = (agreement) => act(async () => {
    const issued = await request("issue", { id: agreement.id });
    await refresh();
    const params = { id: agreement.id, kind: "client", token: issued.url.split("#")[1] };
    const preview = await request("mail-preview", params);
    setModal({ type: "agreement-mail", value: { agreement, params, ...preview } });
  });
  const saveAgreement = (value) => act(async () => {
    const saved = await request("agreement", value);
    await refresh();
    setModal(null);
    setTab("Agreements");
    setMessage("Draft saved. Preview the client page and practice signing before you review a client invitation.");
    return saved;
  });
  const save = (action, v) =>
    act(async () => {
      await request(action, v);
      await refresh();
      setModal(null);
      setMessage("Saved successfully.");
    });
  const setArchive = (entity, record) => {
    const archived = !record.archived_at;
    const label = record.name ? ` (${record.name})` : "";
    if (archived && !window.confirm(`Are you sure you want to archive this ${entity}${label}?`)) return;
    return act(async () => {
      await request("archive", { entity, id: record.id, archived });
      await refresh();
      setMessage(
        archived
          ? "Archived. You can restore it from the archived view."
          : "Restored to your working view.",
      );
    });
  };
  const setInquiryModeration = (id, status) => act(async () => {
    await request("inquiry-moderation", { id, status });
    await refresh();
    setMessage(status === "normal" ? "Inquiry returned to current leads." : `Inquiry moved to ${status}.`);
  });
  const inquiryInView = (inquiry) => inquiryView === "archived"
    ? Boolean(inquiry.archived_at)
    : !inquiry.archived_at && (inquiry.moderation_status || "normal") === (inquiryView === "current" ? "normal" : inquiryView);
  const visibleContacts = data.contacts.filter((c) => !c.archived_at);
  const visibleInquiries = data.inquiries.filter((i) => !i.archived_at && (!i.moderation_status || i.moderation_status === "normal"));
  const flaggedContactIds = new Set(data.contacts.filter((contact) => {
    const linked = data.inquiries.filter((i) => i.contact_id === contact.id);
    return linked.length && linked.every((i) => i.moderation_status && i.moderation_status !== "normal");
  }).map((c) => c.id));
  const activeJobs = data.jobs.filter((j) => isActiveJob(j));
  const attention = jobAttention(data, today);
  const outgoing = outgoingEmailEvents(data);
  const deliveryIssues = activeDeliveryIssues(outgoing);
  const openCancellations = data.cancellation_requests.filter((r) => r.status !== "resolved");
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
    ["Agreements", ClipboardList],
    ["Inquiries", Inbox],
    ["Cancellation requests", ClipboardList],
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
      visibleContacts.filter((c) => c.kind === "lead" && c.stage === "new" && !flaggedContactIds.has(c.id))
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
                        setArchive("contact", c)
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
              {name === "Overview" && attention.needsAction.length + deliveryIssues.length + openCancellations.length > 0 && <span className="nav-count" aria-label={`${attention.needsAction.length + deliveryIssues.length + openCancellations.length} items need attention`}>{attention.needsAction.length + deliveryIssues.length + openCancellations.length}</span>}
              {name === "Cancellation requests" && openCancellations.length > 0 && <span className="nav-count">{openCancellations.length}</span>}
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
                    : tab === "Agreements"
                      ? "Review, practice, and send client agreements."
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
                "Cancellation requests",
              ].includes(tab) && (
                <button
                  className="primary"
                  onClick={() =>
                    setModal({
                      type: tab === "Jobs" ? "job" : tab === "Agreements" ? "agreement" : "contact",
                    })
                  }
                >
                  <Plus size={18} />
                  {tab === "Jobs" ? "New job" : tab === "Agreements" ? "New agreement" : "Add contact"}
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
          {tab === "Cancellation requests" && <CancellationRequests records={data.cancellation_requests} contacts={data.contacts} billingLinks={data.billing_links} save={(id, status, owner_note) => act(async () => { await request("cancellation-review", { id, status, owner_note }); await refresh(); setMessage("Cancellation review saved. Check Stripe separately before confirming billing changes."); })} />}
          {tab === "Overview" && (
            <>
              {openCancellations.length > 0 && <section className="panel attention-panel" aria-labelledby="cancellation-alert-title"><div className="panel-head"><div><p className="eyebrow">BILLING REVIEW</p><h2 id="cancellation-alert-title">Cancellation requests <span className="attention-count">{openCancellations.length}</span></h2></div></div>{openCancellations.map((r) => <div className="attention-item" key={r.id}><div><strong>{r.business || r.name}</strong><span>{r.email} · {new Date(r.created_at).toLocaleString("en-US", { timeZone: "America/New_York" })}</span><p>{r.service || "Recurring service"}</p><small>Review the signed agreement and Stripe subscription before confirming the final renewal and end date.</small></div><button onClick={() => setTab("Cancellation requests")}>Review request <ArrowUpRight size={15} /></button></div>)}</section>}
              <section className="panel attention-panel" aria-labelledby="email-status-title" aria-live="polite">
                <div className="panel-head"><div><p className="eyebrow">OUTGOING EMAIL</p><h2 id="email-status-title">Delivery status {deliveryIssues.length > 0 && <span className="attention-count">{deliveryIssues.length} need attention</span>}</h2></div><button className="text-button" onClick={() => refresh().catch((e) => setError(e.message))}>Refresh delivery</button></div>
                {deliveryIssues.map((item, index) => <div className="attention-item" key={`${item.kind}-${item.entity_id}-${index}`} role="alert"><div><strong>{item.details?.subject || (item.kind === "agreement" ? data.agreements.find((a) => a.id === item.entity_id)?.title : data.contacts.find((c) => c.id === item.entity_id)?.business) || "Outgoing email"}</strong><span>To {item.details?.to?.join(", ") || "recipient"}</span><p>{item.delivery.label}</p><small>{item.delivery.reason || "Check the address and the provider's delivery details before retrying."}</small></div><button onClick={() => { setTab(item.kind === "agreement" ? "Agreements" : "Contacts"); if (item.kind !== "agreement") setSelected(item.entity_id); }}>Review record <ArrowUpRight size={15} /></button></div>)}
                <div className="email-delivery-history"><strong>Recent messages</strong>{outgoing.slice(0, 8).map((item, index) => <p key={`${item.kind}-${item.created_at}-${index}`}><span>{new Date(item.delivery.at).toLocaleString("en-US", { timeZone: "America/New_York" })}</span> · {item.details?.subject || item.kind} · {item.details?.to?.[0] || "recipient"} · <strong>{item.delivery.label}</strong></p>)}{!outgoing.length && <p>No CRM emails recorded yet.</p>}</div>
              </section>
              <section className="panel attention-panel" aria-labelledby="attention-title">
                <div className="panel-head"><div><p className="eyebrow">YOUR NEXT STEPS</p><h2 id="attention-title">Needs attention <span className="attention-count">{attention.needsAction.length}</span></h2></div><button className="text-button" onClick={() => refresh().catch((e) => setError(e.message))}>Refresh status</button></div>
                {attention.needsAction.length ? attention.needsAction.map((item) => <div className="attention-item" key={item.job.id}>
                  <div><strong>{item.contact.business || item.contact.name}</strong><span>{item.job.title}</span><p>{item.title}</p><small>{item.detail}</small></div>
                  <button onClick={() => {
                    if (item.kind === "verify-payment" || item.kind === "send-payment-link") { setTab("Contacts"); setSelected(item.contact.id); }
                    else if (item.kind === "send-invitation" || (item.kind === "review-agreement" && item.agreement.terms_reviewed)) prepareAgreementSend(item.agreement);
                    else { setTab("Agreements"); setModal({ type: item.kind === "attach-link" ? "agreement" : "view", value: item.agreement }); }
                  }}>{item.action} <ArrowUpRight size={15} /></button>
                </div>) : <p className="attention-empty">No saved job actions need attention right now.</p>}
                {attention.waiting.length > 0 && <div className="attention-waiting"><strong>Waiting on clients</strong>{attention.waiting.map((item) => <button key={item.job.id} onClick={() => { setTab("Agreements"); setModal({ type: "view", value: item.agreement }); }}>{item.contact.business || item.contact.name} · Awaiting signature <ArrowUpRight size={14} /></button>)}</div>}
              </section>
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
              {data.agreements.some((a) => a.status === "signed") && <section className="panel" aria-label="Recently signed agreements">
                <div className="panel-head"><h2>Recently signed agreements</h2><button className="text-button" onClick={() => setTab("Agreements")}>View agreements <ArrowUpRight size={16} /></button></div>
                {data.agreements.filter((a) => a.status === "signed").slice(0, 5).map((a) => <div className="work-item" key={a.id}><ShieldCheck size={20} /><div><strong>{a.snapshot.client.name} · {a.title}</strong><small>{new Date(a.signed_at).toLocaleString("en-US", { timeZone: "America/New_York" })}</small></div><span className="pill green">Signed</span></div>)}
              </section>}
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
          {tab === "Agreements" && <section className="panel">
            <div className="panel-head"><div><h2>Client agreements</h2><p className="muted">Every agreement sent from here includes a matching Stripe link. Send one invitation: the client signs first, then sees the payment button on the same page. Nothing is emailed until you review and approve the complete message.</p></div></div>
            <div className="agreement-list">{data.agreements.map((a) => <article className="agreement-card" key={a.id}>
              <div className="agreement-card-head"><div><strong>{a.title}</strong><small>{a.snapshot.client.name} · {a.snapshot.agreement_date} · {a.snapshot.job.mode === "recurring" ? `${money(a.snapshot.job.monthly_cents)} / month` : money(a.snapshot.total_cents)}</small></div><span className="pill">{a.status}</span></div>
              <p className="muted">{a.billing_link_id ? (() => { const link = data.billing_links.find((p) => p.id === a.billing_link_id); return link ? `Attached payment: ${link.label} · ${money(link.amount_cents)}${link.interval === "monthly" ? " / month" : " one time"} · Stripe button after signing` : "Stripe link needs review"; })() : "Older draft has no checkout — copy as a new draft to attach one"}{a.signed_at ? ` · Signed ${new Date(a.signed_at).toLocaleString("en-US", { timeZone: "America/New_York" })}` : ""}</p>
              {data.agreement_events.filter((e) => e.entity_id === a.id && ["client_email_accepted", "client_email_failed", "signed_email_accepted", "signed_email_failed"].includes(e.event)).slice(0, 4).map((event, index) => { const delivery = emailDelivery(event, data.delivery_events); return <p className="email-status-line" key={`${event.created_at}-${index}`}><strong>{event.event.startsWith("signed") ? "Owner notification" : "Client invitation"}:</strong> {delivery.label} · {new Date(delivery.at).toLocaleString("en-US", { timeZone: "America/New_York" })}{delivery.reason && ` · ${delivery.reason}`}</p>; })}
              <div className="actions agreement-card-actions">
                <button onClick={() => setModal({ type: "view", value: a })}>Review agreement</button>
                {a.status === "draft" && <><button onClick={() => setModal({ type: "agreement", value: a })}>Copy as new draft</button><button onClick={() => setModal({ type: "sign-preview", value: a })}>Preview signing page</button><button onClick={() => reviewAgreementMail(a, "test")}>Practice signing</button>{!a.terms_reviewed && a.billing_link_id && <button onClick={() => act(async () => { await request("agreement-review", { id: a.id }); await refresh(); setMessage("Agreement wording confirmed. Next: review the client invitation and approve the send."); })}>Confirm wording reviewed</button>}{a.terms_reviewed && a.billing_link_id && <button className="primary" onClick={() => prepareAgreementSend(a)}>Review and send agreement + payment link</button>}</>}
                {["draft", "issued"].includes(a.status) && (data.agreement_events.some((e) => e.entity_id === a.id && e.event === "signed_notice_approved") ? <span className="pill green">Signed email approved</span> : <button onClick={() => reviewSignedNotice(a)}>Review signed email notification</button>)}
                {a.status === "issued" && <button onClick={() => act(async () => { await request("revoke", { id: a.id }); await refresh(); setMessage("Signing link revoked."); })}>Revoke signing link</button>}
                {a.status === "issued" && !data.agreement_events.some((e) => e.entity_id === a.id && e.event === "client_email_accepted") && <button className="primary" onClick={() => prepareAgreementSend(a)}>Review and send invitation</button>}
                {a.status === "signed" && a.pdf_path && <button onClick={() => act(async () => download(await request("pdf&id=" + a.id), `signed-agreement-${a.id}.pdf`))}>Download signed PDF</button>}
                {a.status === "signed" && !data.agreement_events.some((e) => e.entity_id === a.id && e.event === "signed_email_accepted") && <button onClick={() => reviewAgreementMail(a, "signed")}>Review owner notification</button>}
              </div>
            </article>)}</div>
            {!data.agreements.length && <p className="muted">Create a draft for a saved job to begin.</p>}
            <h3>Reusable agreement wording</h3>
            <p className="muted">Templates fill new drafts. Review the complete draft before sending; changing a template does not rewrite an existing agreement.</p>
            {!data.templates.length && <p className="muted">No reusable templates are saved yet. The two existing agreement drafts keep their wording and can be copied into a new draft.</p>}
            {!data.templates.some((template) => template.key === "master") && <button onClick={() => setModal({ type: "agreement-template", value: { key: "master", label: "General terms", body: "General terms\nThe client agrees to provide the access, materials, information, and approvals reasonably needed for the agreed services. Changes outside the agreed scope and any additional charges require approval in writing. Refund eligibility, cancellation, rescheduling, delivery, and usage rights are governed by Colonna Media LLC’s Service and Payment Terms and any specific terms agreed in writing for this engagement. Specific terms in this signed agreement control if they conflict with the general terms." } })}>Create general wording template</button>}
            {data.templates.map((template) => <div className="work-item" key={template.key}><div><strong>{template.key === "master" ? "General terms" : SERVICES[template.key] || template.key}</strong><small>Updated {new Date(template.updated_at).toLocaleDateString("en-US", { timeZone: "America/New_York" })}</small></div><button onClick={() => setModal({ type: "agreement-template", value: { ...template, label: template.key === "master" ? "General terms" : SERVICES[template.key] || template.key } })}>Edit wording</button></div>)}
          </section>}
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
              </div>
              <div className="inquiry-view-tabs" role="group" aria-label="Inquiry classification">
                {[["current", "Current"], ["suspicious", "Suspicious"], ["spam", "Spam"], ["archived", "Archived"]].map(([value, label]) => (
                  <button key={value} type="button" className={inquiryView === value ? "active" : ""} aria-pressed={inquiryView === value} onClick={() => setInquiryView(value)}>
                    {label} ({data.inquiries.filter((i) => value === "archived" ? Boolean(i.archived_at) : !i.archived_at && (i.moderation_status || "normal") === (value === "current" ? "normal" : value)).length})
                  </button>
                ))}
              </div>
              <p className="archive-note">
                {inquiryView === "archived" ? "Archived submissions can be restored at any time." : inquiryView === "current" ? "Original submissions are preserved. Flag questionable entries or archive tests to clear this view." : "These submissions are saved for review and excluded from the default lead funnel. You can return them to current leads."}
              </p>
              {data.inquiries
                .filter(inquiryInView)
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
                        disabled={busy || (i.moderation_status && i.moderation_status !== "normal")}
                        onChange={(id, stage) =>
                          act(async () => {
                            await request("inquiry-stage", { id, stage });
                            await refresh();
                          })
                        }
                      />
                      {!i.archived_at && <label className="field">
                        <span>Classification</span>
                        <select aria-label={"Classification for " + i.name} value={i.moderation_status || "normal"} disabled={busy} onChange={(e) => setInquiryModeration(i.id, e.target.value)}>
                          <option value="normal">Current lead</option>
                          <option value="suspicious">Suspicious</option>
                          <option value="spam">Spam</option>
                        </select>
                      </label>}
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
                          setArchive("inquiry", i)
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
                inquiryInView,
              ) && (
                <Empty
                  title={inquiryView === "current" ? "Ready for your next inquiry." : `No ${inquiryView} inquiries.`}
                  text={inquiryView === "current" ? "New website submissions will appear here." : "You can change the classification of any inquiry from the current view."}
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
                <dt>Agreement workflow</dt>
                <dd>Drafts, owner practice signatures, private client signing links, and signed PDFs are managed here. The attached Stripe checkout appears to the client only after signing. Payment remains separate in Stripe.</dd>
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
              agreement: "New agreement draft",
              "sign-preview": "Client signing page preview",
              "agreement-mail": "Review agreement invitation",
              "signed-notice": "Approve signed email notification",
              "agreement-template": "Edit reusable agreement wording",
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
            {modal.type === "agreement" && <AgreementForm
              jobs={data.jobs}
              contacts={data.contacts}
              templates={data.templates}
              billingLinks={data.billing_links}
              onOpenContact={(id) => { setModal(null); setTab("Contacts"); setSelected(id); }}
              initial={modal.value || null}
              onSave={saveAgreement}
            />}
            {modal.type === "agreement-template" && <TemplateForm initial={modal.value} onSave={(value) => save("template", value)} />}
            {modal.type === "sign-preview" && <Signing previewRecord={{ snapshot: modal.value.snapshot }} />}
            {modal.type === "agreement-mail" && <div className="mail-review">
              <p>Review this complete message. The client receives a private signing link. The Stripe checkout appears only after the signature and PDF are saved.</p>
              {(() => { const link = data.billing_links.find((p) => p.id === modal.value.agreement.billing_link_id); return link && <p className="agreement-checkout-summary"><strong>Payment in this flow:</strong> {link.label} · {money(link.amount_cents)}{link.interval === "monthly" ? " / month" : " one time"}. One email carries the signing link; Stripe checkout appears after the client signs.</p>; })()}
              <dl>
                <dt>From</dt><dd>{modal.value.draft.from}</dd>
                <dt>To</dt><dd>{modal.value.draft.to.join(", ")}</dd>
                {modal.value.draft.bcc.length > 0 && <><dt>Bcc (owner copy)</dt><dd>{modal.value.draft.bcc.join(", ")}</dd></>}
                <dt>Reply to</dt><dd>{modal.value.draft.reply_to}</dd>
                <dt>Subject</dt><dd>{modal.value.draft.subject}</dd>
              </dl>
              {modal.value.params.kind === "test" && <p><a href={`https://www.colonnamedia.com/sign-test#${modal.value.params.token}`} target="_blank" rel="noopener noreferrer">Open practice signing page <ArrowUpRight size={16} /></a> · Practice signatures do not alter the client draft.</p>}
              <h3>Designed email</h3>
              <iframe className="email-preview-frame" title="Complete agreement email design" sandbox="" srcDoc={modal.value.draft.html} />
              <h3>Complete email text</h3>
              <pre className="mail-body">{modal.value.draft.text}</pre>
              {modal.value.params.kind === "client" && modal.value.signed_notice && <section className="mail-review" aria-label="Email to you after signing">
                <h3>Email to you after the client signs</h3>
                <p>Approving this invitation also approves this exact notification for this agreement. It sends only after the signed PDF is saved. Stripe payment is checked separately.</p>
                <dl><dt>From</dt><dd>{modal.value.signed_notice.from}</dd><dt>To</dt><dd>{modal.value.signed_notice.to.join(", ")}</dd><dt>Reply to</dt><dd>{modal.value.signed_notice.reply_to}</dd><dt>Subject</dt><dd>{modal.value.signed_notice.subject}</dd></dl>
                <h3>Designed notification</h3><iframe className="email-preview-frame" title="Signed notification email design" sandbox="" srcDoc={modal.value.signed_notice.html} />
                <h3>Complete notification text</h3><pre className="mail-body">{modal.value.signed_notice.text}</pre>
              </section>}
              <button className="primary" disabled={busy} onClick={() => act(async () => {
                const kind = modal.value.params.kind;
                await request("mail-send", { ...modal.value.params, fingerprint: modal.value.fingerprint, ...(kind === "client" ? { signed_notice_fingerprint: modal.value.signed_notice_fingerprint } : {}), approved: true });
                await refresh();
                setModal(null);
                setMessage(kind === "test" ? "Test accepted for delivery to your inbox. The client was not emailed." : "Agreement invitation accepted for delivery to the client. An owner copy was included. The reviewed signed notification will send after signing.");
              })}>{modal.value.params.kind === "test" ? "Approve and send test to me" : modal.value.params.kind === "client" ? "Approve both emails and send agreement" : "Approve and send owner notification"}</button>
            </div>}
            {modal.type === "signed-notice" && <div className="mail-review">
              <p>This exact email will be sent to you once this specific agreement is signed. Approval does not send an email now. If delivery fails, the signed PDF still stays in the CRM and you can review the notice there.</p>
              <dl><dt>From</dt><dd>{modal.value.draft.from}</dd><dt>To</dt><dd>{modal.value.draft.to.join(", ")}</dd><dt>Reply to</dt><dd>{modal.value.draft.reply_to}</dd><dt>Subject</dt><dd>{modal.value.draft.subject}</dd></dl>
              <h3>Designed email</h3><iframe className="email-preview-frame" title="Signed notification email design" sandbox="" srcDoc={modal.value.draft.html} />
              <h3>Complete email text</h3><pre className="mail-body">{modal.value.draft.text}</pre>
              <button className="primary" disabled={busy} onClick={() => act(async () => { await request("signed-notice-approve", { id: modal.value.agreement.id, fingerprint: modal.value.fingerprint, approved: true }); await refresh(); setModal(null); setMessage("Signed email notification approved for this agreement. It will be sent to your inbox after the client signs."); })}>Approve this email when signed</button>
            </div>}
            {modal.type === "view" && (
              <>
                <AgreementView snapshot={modal.value.snapshot} />
                {modal.value.billing_link_id && (() => { const link = data.billing_links.find((p) => p.id === modal.value.billing_link_id); return link && <div className="agreement-checkout-summary"><strong>Payment attached to this agreement</strong><p>{link.label} · {money(link.amount_cents)}{link.interval === "monthly" ? " / month" : " one time"}. The client sees this Stripe checkout after signing. The agreement invitation is the only email in this flow.</p><a href={link.url} target="_blank" rel="noopener noreferrer">Review saved Stripe link <ArrowUpRight size={14} /></a></div>; })()}
                <p className="muted">
                  Status: {modal.value.status}
                  {modal.value.signed_at
                    ? " · Signed " +
                      new Date(modal.value.signed_at).toLocaleString("en-US", {
                        timeZone: "America/New_York",
                      })
                    : ""}
                </p>
                {modal.value.status === "draft" && modal.value.billing_link_id && <div className="actions">
                  {!modal.value.terms_reviewed ? <button className="primary" disabled={busy} onClick={() => act(async () => { await request("agreement-review", { id: modal.value.id }); await refresh(); setModal(null); setTab("Agreements"); setMessage("Wording confirmed. Next, choose Review and send agreement + payment link."); })}>Confirm wording reviewed</button> : <button className="primary" disabled={busy} onClick={() => prepareAgreementSend(modal.value)}>Review and send agreement + payment link</button>}
                </div>}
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
            deliveryEvents={data.delivery_events}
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
            editAgreement={(agreement) => {
              setModal({ type: "agreement", value: agreement });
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
  deliveryEvents = [],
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
  editAgreement,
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
      {followupEvents.length > 0 && <section aria-label="Follow-up email activity"><h3>Follow-up emails</h3>{followupEvents.slice(0, 8).map((event, index) => { const delivery = emailDelivery(event, deliveryEvents); return <p className="muted" key={`${event.created_at}-${index}`}>{new Date(delivery.at).toLocaleString("en-US", { timeZone: "America/New_York" })} · {FOLLOWUP_TEMPLATES[event.details?.service]?.label || "Follow-up"} · {delivery.label}{delivery.reason && ` · ${delivery.reason}`}</p>; })}</section>}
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
      {agreements.length > 0 && <h3>Agreements</h3>}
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
            {a.status === "draft" && <button onClick={() => editAgreement(a)}>Copy as new draft</button>}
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
          {billingEvents.filter((e) => e.details?.billing_link_id === link.id).slice(0, 5).map((e, index) => { const delivery = emailDelivery(e, deliveryEvents); return <p className="muted" key={`${e.created_at}-${index}`}>{new Date(delivery.at).toLocaleString("en-US", { timeZone: "America/New_York" })} · {e.event.includes("test") ? "Owner test" : "Client email"} · {delivery.label}{delivery.reason && ` · ${delivery.reason}`}</p>; })}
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
function TemplateForm({ initial, onSave }) {
  const [text, set] = useState(initial.body);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ key: initial.key, body: text });
      }}
    >
      <p>
        {initial.label}. Master wording is combined with the job scope and
        selected service sections. Pricing, installments, client details, and
        recurring fee appear above the terms automatically.
      </p>
      <textarea
        aria-label="Reusable wording"
        rows={16}
        required
        value={text}
        onChange={(e) => set(e.target.value)}
      />
      <div className="actions">
        <button className="primary">Save template</button>
      </div>
    </form>
  );
}

function Signing({ previewRecord = null }) {
  const testMode = location.pathname.startsWith("/sign-test") && !previewRecord;
  const endpoint = testMode ? "/api/sign?test=1" : "/api/sign";
  const [record, setRecord] = useState(previewRecord),
    [error, setError] = useState(""),
    [name, setName] = useState(""),
    [consent, setConsent] = useState(false),
    [busy, setBusy] = useState(false),
    [done, setDone] = useState(false),
    [pdf, setPdf] = useState(null),
    [paymentUrl, setPaymentUrl] = useState("");
  const canvas = useRef(null),
    drawing = useRef(false),
    marked = useRef(false),
    token = useRef(location.hash.slice(1));
  useEffect(() => {
    if (previewRecord) return;
    document.title = testMode ? "Test signing page | Colonna Media" : "Review & sign | Colonna Media";
    history.replaceState(null, "", location.pathname);
    fetch(endpoint, { headers: { "X-Signing-Token": token.current } })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw Error(j.error);
        setRecord(j);
      })
      .catch((e) => setError(e.message));
  }, [previewRecord, endpoint, testMode]);
  function point(e) {
    const r = canvas.current.getBoundingClientRect();
    return [
      ((e.clientX - r.left) * canvas.current.width) / r.width,
      ((e.clientY - r.top) * canvas.current.height) / r.height,
    ];
  }
  function start(e) {
    e.preventDefault();
    drawing.current = true;
    canvas.current.setPointerCapture(e.pointerId);
    const ctx = canvas.current.getContext("2d");
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#171c38";
    ctx.beginPath();
    ctx.moveTo(...point(e));
  }
  function move(e) {
    if (!drawing.current) return;
    e.preventDefault();
    const ctx = canvas.current.getContext("2d");
    ctx.lineTo(...point(e));
    ctx.stroke();
    marked.current = true;
  }
  async function submit(e) {
    e.preventDefault();
    if (previewRecord) return;
    if (!marked.current) {
      setError("Please draw your signature.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Signing-Token": token.current,
        },
        body: JSON.stringify({
          name,
          consent,
          signature: canvas.current.toDataURL("image/png"),
        }),
      });
      if (!r.ok) throw Error((await r.json()).error);
      const checkoutURL = !testMode ? r.headers.get("X-Payment-URL") || "" : "";
      if (checkoutURL) setPaymentUrl(checkoutURL);
      const blob = await r.blob();
      setPdf(blob);
      setDone(true);
      download(blob, testMode ? "colonna-media-test-signature.pdf" : "colonna-media-signed-agreement.pdf");
      if (checkoutURL && /^https:\/\/buy\.stripe\.com\/[A-Za-z0-9]+$/.test(checkoutURL)) {
        window.setTimeout(() => window.location.assign(checkoutURL), 1500);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="signing">
      <header>
        <Brand />
        <span className="muted">{previewRecord ? "Owner preview · Signing disabled" : testMode ? "Test signing · no client changes" : "Private agreement"}</span>
      </header>
      <article>
        {done ? (
          <>
            <ShieldCheck size={42} />
            <h1>{testMode ? "Test signature complete." : `Thank you, ${name}.`}</h1>
            <p>{testMode ? "This practice signature was not stored in the client's file, and the client's agreement remains unsigned." : paymentUrl ? "Your signed agreement was saved. Opening secure Stripe checkout now. Your card will only be charged if you complete checkout there." : "Your agreement has been signed and saved."}</p>
            <button
              className="primary"
              onClick={() =>
                download(pdf, testMode ? "colonna-media-test-signature.pdf" : "colonna-media-signed-agreement.pdf")
              }
            >
              {testMode ? "Download test PDF" : "Download your signed agreement"}
            </button>
            {!testMode && paymentUrl && <p><a className="primary" href={paymentUrl} rel="noopener noreferrer" target="_blank">Continue to secure Stripe checkout <ArrowUpRight size={17} /></a></p>}
            {!testMode && !paymentUrl && <p>Your agreement was saved. Anthony will provide payment instructions separately.</p>}
            {!testMode && <p>Keep this PDF for your records. Contact colonnamedia@gmail.com if you need another copy.</p>}
          </>
        ) : record ? (
          <>
            {previewRecord && <p className="notice" role="status">This is exactly how the client signing page is laid out. This preview cannot sign or send the agreement.</p>}
            {testMode && <p className="notice" role="status"><strong>Practice signature.</strong> This test uses the client-style signing form. It produces a marked test PDF and does not sign, store, or change the client's agreement.</p>}
            <AgreementView snapshot={record.snapshot} />
            <form onSubmit={submit}>
              <h2>Your signature</h2>
              <Input
                label="Full legal name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
              />
              <Label title="Draw your signature with your finger or mouse">
                <canvas
                  ref={canvas}
                  width="900"
                  height="220"
                  onPointerDown={start}
                  onPointerMove={move}
                  onPointerUp={() => (drawing.current = false)}
                  onPointerCancel={() => (drawing.current = false)}
                />
              </Label>
              <button
                type="button"
                onClick={() => {
                  canvas.current.getContext("2d").clearRect(0, 0, 900, 220);
                  marked.current = false;
                }}
              >
                Clear signature
              </button>
              <label className="check">
                <input
                  type="checkbox"
                  required
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                I have read and agree to this complete agreement, consent to
                electronic records and signatures, and intend my drawn signature
                to sign it.
              </label>
              <Banner>{error}</Banner>
              <button className="primary wide" disabled={busy || Boolean(previewRecord)}>
                {busy
                  ? "Saving your signed agreement…"
                  : previewRecord ? "Signing disabled in preview" : testMode ? "Submit practice signature & download test PDF" : "Sign agreement & download copy"}
              </button>
              <p className="muted">{testMode ? "The practice signature is used only to generate the test PDF in this request. It is not retained in the client record." : "Signing does not charge your card. Your signature, acceptance time, IP address, and browser information will be retained with this agreement."}</p>
            </form>
          </>
        ) : (
          <p role="status">{error || "Opening your agreement…"}</p>
        )}
      </article>
      <footer>Colonna Media LLC · colonnamedia@gmail.com</footer>
    </main>
  );
}

createRoot(document.getElementById("root")).render(
  location.pathname.startsWith("/sign") ? <Signing /> : <App />,
);

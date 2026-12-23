import React, { useState } from "react";
import { leadAttribution, submissionKey } from "../assets/lead-attribution.js";
import masrathLogo from "../assets/img/masrath-logo.jpeg";
import brandLogo from "../assets/img/colonna-logo-full.png";
import {
  DEFAULT_LINKS,
  safePublicURL,
  videoURL,
} from "../lib/site/links-content.js";
import "./style.css";
function destination(url) {
  return url.startsWith("/")
    ? {}
    : { target: "_blank", rel: "noopener noreferrer" };
}
function Inquiry({ preview }) {
  const [state, setState] = useState("idle");
  async function submit(event) {
    event.preventDefault();
    if (preview || state === "sending") return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const service = fields.get("service");
    const services = service ? [service] : [];
    setState("sending");
    try {
      const response = await fetch("/api/send-email", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: fields.get("name").trim(), email: fields.get("email").trim(),
          message: fields.get("message").trim(), website: fields.get("website"), services,
          submission_key: submissionKey(form), attribution: leadAttribution("links-inquiry", services)
        })
      });
      if (!response.ok || !(await response.json()).success) throw Error();
      setState("sent");
    } catch { setState("error"); }
  }
  return <section className="bio-inquiry" id="project"><h2>Tell Anthony about your project</h2>
    {state === "sent" ? <p role="status">Thanks for reaching out. Anthony will follow up with you directly.</p> :
    <form onSubmit={submit}>
      <label>Your name<input required name="name" autoComplete="name" maxLength={120}/></label>
      <label>Email<input required name="email" type="email" autoComplete="email" maxLength={254}/></label>
      <label>Service<select name="service" defaultValue=""><option value="">Help me choose</option>{[["website","Website design"],["google-ads","Google Ads"],["meta-ads","Meta Ads"],["social-media","Social media management"],["photography","Photography"],["videography","Videography"]].map(([value,title])=><option key={value} value={value}>{title}</option>)}</select></label>
      <label>What do you have in mind?<textarea required name="message" rows="3" maxLength={5000}/></label>
      <input hidden name="website" tabIndex={-1} autoComplete="off"/>
      <button disabled={preview || state === "sending"}>{state === "sending" ? "Sending…" : "Send project inquiry →"}</button>
      {state === "error" && <p role="alert">Your inquiry couldn’t be sent. Try again or email <a href="mailto:colonnamedia@gmail.com">Anthony</a>.</p>}
    </form>}</section>;
}
export default function LinksPage({ config = DEFAULT_LINKS, preview = false }) {
  const items = config.items.filter(
    (item) =>
      item.enabled &&
      safePublicURL(videoURL(item)) &&
      safePublicURL(item.thumbnail),
  );
  const primary = ["website","google-ads","meta-ads"].map(id => items.find(item => item.id === id)).filter(Boolean);
  const creative = [...items.filter(item=>item.id==="social-media"), ...items.filter(item=>!primary.includes(item) && item.id!=="social-media")];
  const photo = items.find(item => item.id === "photography");
  function serviceButton(item) {
    const labels = {"Google Ads":"Google Ads setup & management","Meta Ads":"Meta Ads setup & management","Video":"Videography"};
    return <a className="bio-row" key={item.id} href={videoURL(item)} {...destination(videoURL(item))}>
      <span><strong>{labels[item.title] || item.title}</strong><small>{item.description}</small></span><b aria-hidden="true">↗</b>
    </a>;
  }
  return (
    <main className="links-page">
      {preview && (
        <div className="links-preview-label">
          Design preview · sample content
        </div>
      )}
      <header className="links-intro">
        <a href="/" aria-label="Colonna Media home">
          <img
            className="links-logo"
            src={brandLogo}
            alt="Colonna Media"
            width="300"
            height="144"
          />
        </a>
        <span className="links-kicker">
          Pittsburgh · Creative &amp; marketing support
        </span>
        <h1>{config.title}</h1>
        <p>{config.intro}</p>
        {safePublicURL(config.contact_url) && (
          <a
            className="links-contact"
            href={config.contact_url === "/contact" ? "#project" : config.contact_url}
            {...destination(config.contact_url)}
          >
            {config.contact_label} <span aria-hidden="true">→</span>
          </a>
        )}
      </header>
      <div className="bio-stack">
        {primary.length > 0 && <section><h2>Websites &amp; advertising</h2>{primary.map(serviceButton)}</section>}
        {photo && <a href={videoURL(photo)} {...destination(videoURL(photo))} className="bio-photo"><img src={photo.thumbnail} alt={photo.alt} width="800" height="400"/></a>}
        <section><h2>Content &amp; creative</h2>{creative.map(serviceButton)}
          <a className="bio-book" href="/photography#photography-inquiry">Schedule a photo shoot <span aria-hidden="true">→</span></a>
        </section>
        <section className="bio-clients"><h2>Clients we’ve worked with</h2><a href="/clients"><img src="https://www.cardello.com/wp-content/uploads/2020/08/Cardello-Lighting-Electric-Supply-Logo-1.png" alt="Cardello Lighting" width="83" height="42" style={{objectFit:"contain"}} loading="lazy"/><img src={masrathLogo} alt="Masrath Magazine" width="76" height="42" style={{objectFit:"contain"}} loading="lazy"/><span style={{display:"block",position:"relative",width:42,height:42,overflow:"hidden"}}><img src="https://media.base44.com/images/public/user_68e7dc262584ab859e1a0096/aa9b81bbd_IMG_3674.png" alt="Burgh Book Buddies" width="110" height="110" style={{position:"absolute",maxWidth:"none",left:-32,top:-39}} loading="lazy"/></span></a></section>
        <Inquiry preview={preview}/>
      </div>
      <footer className="links-footer">
        <h2>Follow the work</h2>
        <nav aria-label="Social profiles">
          {config.socials
            .filter((s) => safePublicURL(s.url))
            .map((s) => (
              <a
                key={s.label + s.url}
                href={s.url}
                {...destination(s.url)}
                aria-label={"Colonna Media on " + s.label}
              >
                {s.label} ↗
              </a>
            ))}
        </nav>
        <a href="/contact">Contact Anthony</a>
        <a href="/service-payment-terms">Service &amp; Payment Terms</a>
        <a href="/support">Client support</a> · <a href="/cancel-plan">Cancel a plan</a>
        <p>© {new Date().getFullYear()} Colonna Media LLC · Pittsburgh, PA</p>
      </footer>
    </main>
  );
}

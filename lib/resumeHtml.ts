// Renders a structured resume into a print-ready, one-column A4 page
// (centered name, blue ruled section headings, right-aligned dates, italic tech lines).

import type { ResumeDoc } from "./types";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Bold metrics like "83 contributors", "60%", "500+ deployments" so numbers stand out. */
const metrics = (s: string) =>
  esc(s).replace(
    /(^|[\s(])(\d[\d,.]*\+?%?(?:\s+(?:active PRs|open issues|contributors|forks|stars|deployments|users|students|issues|PRs|ms))?)(?=[\s,.;:)]|$)/g,
    '$1<b class="m">$2</b>'
  );

const safeUrl = (u: string) => (/^(https?:|mailto:)/i.test(u) ? u : /^[\w.-]+@[\w.-]+\.\w+$/.test(u) ? `mailto:${u}` : /^[\w-]+\.[\w.-]+\//.test(u) ? `https://${u}` : "");

const CSS = `
@page { size: A4; margin: 12mm 14mm; }
* { box-sizing: border-box; }
body { font-family: Calibri, Carlito, "Segoe UI", Arial, sans-serif; color: #222; font-size: 10pt; line-height: 1.28; margin: 0; }
.page { max-width: 780px; margin: 0 auto; padding: 18px 0; }
h1 { text-align: center; font-size: 19pt; letter-spacing: .5px; margin: 0 0 4px; color: #111; }
.contact { text-align: center; font-size: 9pt; color: #1a4fd6; margin-bottom: 8px; }
.contact a { color: #1a4fd6; }
.contact .sep { color: #888; margin: 0 6px; }
h2 { color: #1a4fd6; font-size: 10.5pt; text-transform: uppercase; margin: 9px 0 4px; padding-bottom: 2px; border-bottom: 1.2px solid #111; letter-spacing: .3px; }
h2.first { border-bottom: none; margin-top: 4px; }
p { margin: 0 0 4px; }
.entry { margin-bottom: 5px; break-inside: avoid; }
.row { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; }
.title { font-weight: 700; color: #111; }
.title.project { color: #1a4fd6; text-decoration: underline; font-size: 11pt; }
.right { color: #666; font-style: italic; font-weight: 600; white-space: nowrap; font-size: 9.5pt; }
.sub { font-weight: 600; color: #333; }
.tech { font-family: "Times New Roman", Times, serif; font-style: italic; color: #333; font-size: 10pt; }
ul { margin: 2px 0 0; padding-left: 16px; }
li { margin-bottom: 1px; color: #444; font-weight: 600; }
b.m { color: #1b2a7a; }
.skill { margin-bottom: 3px; }
.skill b { color: #111; }
.items div { margin-bottom: 2px; }
@media print { .page { padding: 0; max-width: none; } }
`;

export function renderResume(doc: ResumeDoc): string {
  const contact = doc.contact
    .map((c) => {
      const u = safeUrl(c.url || c.text);
      return u ? `<a href="${esc(u)}">${esc(c.text)}</a>` : esc(c.text);
    })
    .join('<span class="sep">|</span>');

  const sections = doc.sections
    .map((s, i) => {
      const isProjects = /project/i.test(s.title);
      let body = "";
      if (s.kind === "text") body = `<p>${metrics(s.text)}</p>`;
      if (s.kind === "entries") {
        body = s.entries
          .map((e) => `
<div class="entry">
  <div class="row"><span class="title ${isProjects ? "project" : ""}">${esc(e.title)}</span>${e.right ? `<span class="right">${esc(e.right)}</span>` : ""}</div>
  ${e.subtitle ? `<div class="sub">${esc(e.subtitle)}</div>` : ""}
  ${e.tech ? `<div class="tech">${esc(e.tech)}</div>` : ""}
  ${e.bullets.length ? `<ul>${e.bullets.map((b) => `<li>${metrics(b)}</li>`).join("")}</ul>` : ""}
</div>`)
          .join("");
      }
      if (s.kind === "skills") body = s.skills.map((k) => `<div class="skill">${k.label ? `<b>${esc(k.label)}:</b> ` : ""}${esc(k.items)}</div>`).join("");
      if (s.kind === "list") body = `<div class="items">${s.items.map((t) => `<div>${metrics(t)}</div>`).join("")}</div>`;
      return `<h2 class="${i === 0 && s.kind === "text" ? "first" : ""}">${esc(s.title)}</h2>${body}`;
    })
    .join("");

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(doc.name)} - Resume</title><style>${CSS}</style></head>
<body><div class="page"><h1>${esc(doc.name.toUpperCase())}</h1><div class="contact">${contact}</div>${sections}</div>
<script>window.onload = () => setTimeout(() => window.print(), 300);<\/script></body></html>`;
}

/** Fallback when structuring fails: still readable, same fonts. */
export function renderPlain(name: string, text: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(name)}</title><style>${CSS} pre{white-space:pre-wrap;font:inherit}</style></head>
<body><div class="page"><pre>${esc(text)}</pre></div><script>window.onload = () => setTimeout(() => window.print(), 300);<\/script></body></html>`;
}

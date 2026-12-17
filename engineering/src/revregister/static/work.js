"use strict";
const $ = (selector) => document.querySelector(selector);
const h = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const icon = (id) => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
const button = (act, label, i = "", style = "", disabled = false) =>
  `<button type="button" class="${style}" data-act="${act}" ${disabled ? "disabled" : ""}>${i ? icon(i) : ""}${h(label)}</button>`;
const tiny = (act, title, i, disabled = false) =>
  `<button class="plain" type="button" title="${title}" aria-label="${title}" data-act="${act}" ${disabled ? "disabled" : ""}>${icon(i)}</button>`;
const time = (ms) =>
  [
    Math.floor(ms / 3600000),
    Math.floor(ms / 60000) % 60,
    Math.floor(ms / 1000) % 60,
  ]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
const when = (ms) =>
  new Date(ms).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
const pos = { before: ["old", "old_box"], after: ["new", "new_box"] };
const names = {
  renamed: "Renamed",
  added: "Added",
  removed: "Removed",
  unchanged: "Unchanged",
  relocated: "Relocated",
  modified: "Modified",
  uncertain: "Unresolved",
  excluded: "Excluded",
};
const BLANK = { old: null, new: null, old_box: null, new_box: null };
let key = "",
  who,
  list = [],
  pkg,
  sheet,
  at = 1,
  tab = "review",
  focused = 0,
  rows = [],
  drafts = {},
  note = "",
  dirty = false,
  zoom = false,
  mark = "",
  timer,
  notice,
  showAll = true;
let urls = [],
  clockOffset = 0,
  actionLock = false;
const fullSize = new Map();
const path = () => "/api/packages/" + pkg.id;
const isReviewer = () => who.role === "reviewer";
const isApprover = () => who.role === "approver";
const editable = () =>
  isReviewer() && ["review", "processing", "failed"].includes(pkg.state);
const workAllowed = () =>
  editable() || (isApprover() && pkg.state === "submitted");
const running = () =>
  pkg.labor.find((x) => x.actor === who.name && x.stopped === null);
const discard = () =>
  !dirty || confirm("Discard unsaved decisions on this sheet?");
const option = (value, text, active = false) =>
  `<option value="${h(value)}" ${active ? "selected" : ""}>${h(text)}</option>`;
function tell(msg, error = false) {
  const el = $("#notice");
  clearTimeout(notice);
  el.hidden = false;
  el.textContent = msg;
  el.classList.toggle("problem", error);
  if ($("#dialog").open) $("#dialog").append(el);
  else document.body.append(el);
  notice = setTimeout(() => (el.hidden = true), error ? 8000 : 3500);
}
async function request(
  url,
  { body, method = "GET", blob = false, signal } = {},
) {
  const headers = key ? { Authorization: "Bearer " + key } : {};
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const r = await fetch(url, {
    method,
    headers,
    body,
    signal,
    cache: "no-store",
  });
  if (!r.ok) {
    const issue = await r.json().catch(() => ({}));
    throw Error(
      issue.detail || "Request failed (" + r.status + "). Try again.",
    );
  }
  return blob ? r.blob() : r.json();
}
async function run(fn) {
  if (actionLock) {
    tell("Saving your last action. Please wait.");
    return;
  }
  actionLock = true;
  document.body.setAttribute("aria-busy", "true");
  try {
    await fn();
  } catch (e) {
    tell(e.message, true);
  } finally {
    actionLock = false;
    document.body.removeAttribute("aria-busy");
  }
}
function popup(title, content, submit, fn) {
  const d = $("#dialog");
  document.body.append($("#notice"));
  d.innerHTML = `<form class="stack"><div class="line"><h2>${h(title)}</h2><div class="spacer"></div>${tiny("close", "Close", "close")}</div>${content}
 ${submit ? `<button class="solid">${h(submit)}</button>` : ""}</form>`;
  d.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    if (fn) run(() => fn(new FormData(e.target)));
  };
  if (!d.open) d.showModal();
}
$("#dialog").onclose = () => document.body.append($("#notice"));
async function openReader() {
  who = await request("/api/me");
  if (key) {
    $("#scope").textContent = who.workspace;
    $("#user").innerHTML =
      `<span>${h(who.name)}</span><small>${who.name.toLowerCase() === who.role ? "" : h(who.role)}</small>`;
    for (const el of document.querySelectorAll(
      "#scope,#user,[data-act=logout]",
    ))
      el.hidden = false;
  }
  await reader.refresh();
  if (isReviewer()) {
    list = await request("/api/packages");
    reader.home();
  } else await openPackage();
  $("#app").hidden = false;
  $("#starting").hidden = true;
  $("#login")?.remove();
}

async function start() {
  try {
    const settings = await request("/healthz");
    if (!settings.accounts) return await openReader();
    $("#starting").hidden = true;
    $("#app").before($("#accounts").content.cloneNode(true));
    $("#access").onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      run(async () => {
        key =
          f.key.value.trim() ||
          (f.keyfile.files[0] ? (await f.keyfile.files[0].text()).trim() : "");
        f.reset();
        if (!key) throw Error("Choose a key file or paste a key.");
        await openReader();
      });
    };
  } catch (e) {
    $("#starting").innerHTML =
      `<div><h1>Couldn’t open DocTiny</h1><p>${h(e.message)}</p>${button("reload", "Try again", "refresh")}</div>`;
  }
}
document.addEventListener("DOMContentLoaded", start);

function rail() {
  $("#rail").innerHTML =
    `${isReviewer() ? `<div class="file-actions">${button("open-pdf", "Open PDF", "upload", "solid wide")}${button("new", "Compare revisions", "compare", "wide")}</div>` : ""}
    <div class="line"><h2>Files</h2><div class="spacer"></div>${tiny("refresh", "Refresh files", "refresh")}</div>
    <div class="packages">${reader.sidebar()}${list.length ? '<small class="rail-label">Revisions</small>' : ""}
 ${list
   .map(
     (
       x,
       i,
     ) => `<button class="pack ${x.id === pkg?.id ? "selected" : ""}" data-act="package-${i}">${icon("file")}
 <span><b>${h(x.name)}</b><small>${h(x.manifest.before_revision)} → ${h(x.manifest.after_revision)} · ${x.done} / ${x.total} reviewed</small></span></button>`,
   )
   .join("")}</div>
 <div class="railFoot"><span class="dot"></span>${key ? "Private workspace" : "On this computer"}<small>CPU processing</small></div>`;
}
function newPackage() {
  popup(
    "Compare revisions",
    `<div class="pair"><label>Previous PDF<input name="before" type="file" required accept=".pdf"></label><label>Revised PDF<input name="after" type="file" required accept=".pdf"></label></div>
 <label>Package name<input name="name" maxlength="140" required placeholder="Water system"></label>
 <div class="pair"><label>Previous issue<input name="before_revision" maxlength="140" required placeholder="A"></label><label>Revised issue<input name="after_revision" required maxlength="140" placeholder="B"></label></div>
 <label>Sheet map <small>Optional JSON manifest</small><input name="mapping" type="file" accept=".json"></label>
 <small>Without a map, pages are paired in order. Check each match before confirming. A map can include tags, missing pages and a previous package ID.</small>`,
    "Compare revisions",
    async (data) => {
      const body = new FormData();
      for (const f of ["before", "after"]) body.set(f, data.get(f));
      let config = {};
      if (data.get("mapping").size)
        config = JSON.parse(await data.get("mapping").text());
      for (const field of ["name", "before_revision", "after_revision"])
        config[field] = data.get(field);
      body.set("config", JSON.stringify(config));
      const p = await request("/api/packages", { method: "POST", body });
      $("#dialog").close();
      tab = "review";
      await openPackage(p.id);
    },
  );
  const form = $("#dialog form");
  form.mapping.onchange = async () => {
    try {
      if (!form.mapping.files.length) return;
      const m = JSON.parse(await form.mapping.files[0].text());
      if (!Array.isArray(m.pairs))
        throw Error("Include a pairs array in the manifest.");
      for (const k of ["name", "before_revision", "after_revision"])
        if (m[k]) form.elements[k].value = m[k];
    } catch (e) {
      form.mapping.value = "";
      tell(e.message, true);
    }
  };
}
function cleanup() {
  clearTimeout(timer);
  pendingDraw++;
  for (const url of fullSize.values()) URL.revokeObjectURL(url);
  fullSize.clear();
  urls.forEach((x) => URL.revokeObjectURL(x));
  urls = [];
}
async function openPackage(id, number) {
  clearTimeout(timer);
  list = await request("/api/packages");
  id = id || list[0]?.id;
  $("#app").classList.remove("expanded");
  if (!id) return reader.home();
  if (pkg && pkg.id !== id && running()) await logTime("stop");
  const fresh = await request("/api/packages/" + id);
  const n = number || fresh.sheets.find((s) => !s.reviewed)?.n || 1;
  await display(fresh, n);
}
async function display(p, n) {
  const s = await request("/api/packages/" + p.id + "/sheets/" + n);
  reader.leave();
  cleanup();
  pkg = p;
  sheet = s;
  at = n;
  clockOffset = p.server_time - Date.now();
  dirty = false;
  focused = 0;
  mark = "";
  showAll = true;
  note = s.review?.note || "";
  rows = [...(s.findings || [])];
  drafts = Object.fromEntries(
    (s.review?.decisions || []).map((d) => [d.id, d]),
  );
  for (const d of Object.values(drafts))
    if (d.id.startsWith("manual-"))
      rows.push({
        id: d.id,
        label: "Manual entry",
        flags: [],
        kind: "modified",
        before: [],
        after: [],
      });
  rail();
  heading();
  await content();
  if (s.state === "pending" && isReviewer())
    await request(path() + "/sheets/" + at + "/priority", { method: "POST" });
  if (["queued", "processing"].includes(pkg.state))
    timer = setTimeout(() => poll(pkg.id), 1250);
}
async function poll(id) {
  if (pkg?.id !== id) return;
  if (actionLock) {
    timer = setTimeout(() => poll(id), 1250);
    return;
  }
  try {
    const p = await request("/api/packages/" + id);
    if (pkg?.id !== id || actionLock) {
      if (pkg?.id === id) timer = setTimeout(() => poll(id), 1250);
      return;
    }
    if (sheet.state === "pending" && p.sheets[at - 1].state !== "pending")
      return await display(p, at);
    pkg = p;
    heading();
    if (tab === "sheets") allSheets();
    if (["queued", "processing"].includes(p.state))
      timer = setTimeout(() => poll(id), 1250);
  } catch (e) {
    tell(e.message, true);
  }
}
function clock() {
  const entry = pkg && running();
  const el = $("#elapsed");
  if (entry && el)
    el.textContent = time(
      Math.max(0, Date.now() + clockOffset - entry.started),
    );
}
setInterval(clock, 1000);
function heading() {
  const m = pkg.manifest,
    state = pkg.state,
    total = pkg.sheets.length,
    done = pkg.sheets.filter((s) => s.reviewed).length;
  const ready = pkg.sheets.filter((s) => s.state === "ready").length;
  const active = running();
  const status = {
    review: "In review",
    submitted: "Awaiting approval",
    approved: "Approved",
    queued: "Queued",
    processing: `Processing ${ready} / ${total}`,
    failed: "Needs retry",
    cancelled: "Cancelled",
  }[state];
  $("#heading").innerHTML = `<div class="topline">
 <div class="titles"><h1>${h(pkg.name)}</h1><small>Issue ${h(m.before_revision)} → ${h(m.after_revision)} <span class="sep">/</span> ${done} of ${total} reviewed <span class="sep">/</span> ${status}</small></div>
 <div class="tools">${tiny("refresh", "Reload package", "refresh")}
 ${workAllowed() ? `<button data-act="clock">${icon("clock")}${active ? '<span id="elapsed"></span> Pause' : "Start clock"}</button>` : ""}
 ${isReviewer() && ["queued", "processing"].includes(state) ? button("cancel", "Cancel job") : ""}
 ${isReviewer() && ["cancelled", "failed"].includes(state) ? button("retry", "Retry") : ""}
 ${!key && state === "review" ? button("get-draft", "Export draft", "download", "solid") : ""}
 ${key && isReviewer() && state === "review" ? button("submit", "Submit for approval", "", "solid", done !== total) : ""}
 ${isApprover() && state === "submitted" ? button("return", "Return") + button("approve", "Approve", "", "solid") : ""}
 ${state === "approved" ? button("export", "Export", "download", "solid") : ""}
 </div></div>
 <nav>${Object.entries({
   review: "Review",
   sheets: "Sheets",
   history: "Activity",
   info: "Package details",
 })
   .map(
     ([k, v]) =>
       `<button aria-pressed="${k === tab}" data-act="tab-${k}">${v}</button>`,
   )
   .join("")}</nav>`;
  clock();
}
async function content() {
  if (tab === "review") review();
  if (tab === "sheets") allSheets();
  if (tab === "history") await historyPage();
  if (tab === "info") info();
  $("#page").scrollTop = 0;
}
function review() {
  $("#page").innerHTML = `<div class="review">
 <section class="queue">
 <div class="switcher">${tiny("back", "Previous sheet", "prev", at === 1)}<select id="sheet" aria-label="Select sheet">${pkg.sheets.map((s) => option(s.n, (s.reviewed ? "Reviewed · " : "") + s.sheet, s.n === at)).join("")}</select>${tiny("next", "Next sheet", "next", at === pkg.sheets.length)}</div>
 <div class="qtitle"><b>Findings <span id="count"></span></b>${editable() && sheet.state === "ready" ? button("manual", "Add", "plus", "plain") : ""}</div>
 <label class="search"><input type="search" id="filter" placeholder="Find a tag" aria-label="Find a tag"></label>
 <div id="matches"></div><div id="items"></div>
 </section>
 <section id="detail"></section></div>`;
  $("#sheet").onchange = () =>
    run(async () => {
      const n = Number($("#sheet").value);
      $("#sheet").value = at;
      if (discard()) await openPackage(pkg.id, n);
    });
  $("#filter").oninput = drawQueue;
  drawQueue();
  detail();
}
const resolved = (d) => d && d.outcome !== "uncertain";
const desc = (f) =>
  [...new Set([f.old, f.new].filter(Boolean))].join(" → ") || f.label;
function exactMatches() {
  if (
    !editable() ||
    sheet.state !== "ready" ||
    sheet.warnings.length ||
    !sheet.visual
  )
    return [];
  return rows.filter((f) => {
    if (f.kind !== "unchanged" || f.flags.length || drafts[f.id]) return false;
    const a = sheet.before.occurrences[f.before[0]],
      b = sheet.after.occurrences[f.after[0]];
    return (
      a.route === "text" &&
      b.route === "text" &&
      JSON.stringify(a.box) === JSON.stringify(b.box)
    );
  });
}
function drawQueue() {
  const same = exactMatches().length;
  $("#matches").innerHTML = same
    ? button(
        "matches",
        "Review " + same + " exact " + (same === 1 ? "match" : "matches"),
        "check",
        "wide",
      )
    : "";

  const search = $("#filter").value.trim().toLowerCase();
  $("#count").textContent =
    rows.filter((f) => resolved(drafts[f.id])).length + " / " + rows.length;
  $("#items").innerHTML =
    rows
      .map((f, i) => {
        const d = drafts[f.id],
          label =
            f.id.startsWith("manual-") && d ? desc(d) || f.label : desc(f);
        if (search && !label.toLowerCase().includes(search)) return "";
        return `<button data-act="focus-${i}" class="finding ${i === focused ? "selected" : ""}"><span><b>${h(label)}</b>
 <small class="${!d && f.kind !== "unchanged" ? "warn" : ""}">${h(names[d?.outcome || f.kind])}${f.flags.includes("multiple_locations") ? " · Multiple" : ""}</small></span>${resolved(d) ? icon("check") : ""}</button>`;
      })
      .join("") || `<p>${search ? "No matching tags." : "No listed tags."}</p>`;
}
function sourceBox(f, k) {
  const index = f[k][0];
  return index === undefined ? null : sheet[k].occurrences[index].box;
}
function proposed(f) {
  return {
    id: f.id,
    old: f.old || null,
    new: f.new || null,
    old_box: sourceBox(f, "before"),
    new_box: sourceBox(f, "after"),
    outcome: f.kind,
    note: "",
  };
}
let working = {},
  pendingDraw = 0,
  priorFocus = 0,
  visualIndex = -1;
function detail() {
  const view = $("#detail");
  if (sheet.state !== "ready") {
    view.innerHTML = `<div class="empty"><div><h2>${sheet.state === "error" ? "Page processing failed" : pkg.state === "cancelled" ? "Comparison cancelled" : "Waiting for this sheet"}</h2><p>${h(sheet.failure || pkg.failure || "Choose a ready sheet, or check the source PDFs in Package details.")}</p></div></div>`;
    return;
  }
  const f = rows[focused],
    d = f ? drafts[f.id] || proposed(f) : null;
  working = d ? structuredClone(d) : {};
  visualIndex = -1;
  mark = "";
  const locked = !editable();
  const warnings = [...(f?.flags || []), ...sheet.warnings];
  view.innerHTML = `<div class="inspect">
 <div class="line"><div class="id"><h2>${f ? h(desc(d) || f.label) : "Sheet inspection"}</h2><small>${f ? "Proposal · " + (f.id.startsWith("manual-") ? "Manual entry" : h(names[f.kind])) : "Inspect both issues"}</small></div><div class="spacer"></div>
 ${button("zoom", zoom ? "Full sheet" : "Focus tag", "zoom", "", !f || !["old_box", "new_box"].some((k) => d[k]))}</div>
 ${warnings.length ? `<div class="warning">${warnings.map((w) => h(w.replaceAll("_", " ").replace(".", " · "))).join(" &nbsp; / &nbsp; ")}</div>` : ""}
 ${sheet.visual?.boxes.length || sheet.visual?.issue_evidence ? `<label class="visual">Compare regions<select id="region">${option(-1, "Selected tag")}${sheet.visual?.issue_evidence ? option(-2, "Revision cell") : ""}${sheet.visual.boxes.map((b, i) => option(i, "Visual difference " + (i + 1) + " of " + sheet.visual.boxes.length)).join("")}</select></label>` : ""}
 <div class="drawings">${["before", "after"].map((k) => drawing(k, f)).join("")}</div>
 ${
   f
     ? `<div class="editor">
 <div class="values">${Object.entries(pos)
   .map(
     ([k, [value]]) =>
       `<label>${k === "before" ? "Previous" : "Revised"} tag<input autocomplete="off" maxlength="96" class="mono" name="${value}" value="${h(d[value])}" ${locked ? "readonly" : ""}></label>`,
   )
   .join("")}
 <label>Decision<select name="outcome" ${locked ? "disabled" : ""}>${Object.entries(
   names,
 )
   .map(([k, v]) => option(k, v, k === d.outcome))
   .join("")}</select></label></div>
 <label>Decision note<textarea name="reason" rows="2" maxlength="2000" placeholder="Explain an ambiguity, exclusion or correction" ${locked ? "readonly" : ""}>${h(d.note)}</textarea></label>
 ${
   locked
     ? ""
     : `<div class="line">${f.id.startsWith("manual-") ? button("remove", "Remove entry", "", "plain") : ""}
 <div class="spacer"></div>${button("record", d.outcome === "uncertain" ? "Keep unresolved" : "Record & next", "check", "solid")}</div>`
 }
 </div>`
     : ""
 }
 <div class="sheetnote"><label>Sheet note<textarea id="note" maxlength="2000" rows="2" ${locked ? "readonly" : ""} placeholder="Record checks of page pairing, missing tags and other changes">${h(note)}</textarea></label></div>
 </div>
 <div class="footer"><span>${sheet.reviewed ? "Reviewed by " + h(sheet.reviewer) : dirty ? "Unsaved decisions" : sheet.review ? "Draft saved" : "Sheet " + at + " of " + pkg.sheets.length}</span>
 <div class="spacer"></div>${locked ? "" : button("draft", "Save draft") + button("finish", "Confirm sheet", "check", "solid")}</div>`;
  if ($("#region"))
    $("#region").onchange = (e) => {
      visualIndex = Number(e.target.value);
      zoom = visualIndex !== -1;
      const btn = $("#detail [data-act=zoom]");
      btn.disabled = false;
      btn.innerHTML = icon("zoom") + (zoom ? "Full sheet" : "Focus tag");
      loadPairs();
    };
  if (!locked) {
    $("#note").oninput = (e) => {
      note = e.target.value;
      dirty = true;
    };
    if (f)
      for (const input of document.querySelectorAll(
        ".editor input,.editor textarea,.editor select",
      ))
        input.oninput = () => {
          working.old = $("[name=old]").value || null;
          working.new = $("[name=new]").value || null;
          working.note = $("[name=reason]").value;
          working.outcome = $("[name=outcome]").value;
          $("#detail [data-act=record]").innerHTML =
            icon("check") +
            (working.outcome === "uncertain"
              ? "Keep unresolved"
              : "Record & next");
          remember();
        };
  }
  loadPairs();
  view.scrollTop = 0;
}
function drawing(k, f) {
  const p = sheet[k];
  const n = k === "before" ? "Previous" : "Revised";
  if (!p) return `<div class="missing">No ${n.toLowerCase()} page</div>`;
  const [v, b] = pos[k],
    indices = f?.[k] || [];
  return `<div class="drawing"><div class="line"><b>${n} · ${h(pkg.manifest[k + "_revision"])}</b><small>p. ${p.page}</small>
 <span class="spacer"></span>${tiny("pdf-" + k, "Download " + n.toLowerCase() + " PDF", "download")}</div>
 <div class="canvas" id="canvas-${k}"><span>Loading drawing…</span></div>
 <div class="loc"><select id="loc-${k}" aria-label="${n} location">
 ${indices
   .map((i, j) => {
     const o = p.occurrences[i];
     return option(
       i,
       `${j + 1} of ${indices.length} · ${o.route}${o.confidence ? " " + Math.round(o.confidence * 100) + "%" : ""}`,
       JSON.stringify(o.box) === JSON.stringify(working[b]),
     );
   })
   .join("")}
 ${option("", working[b] ? "Marked region" : "No region", !indices.some((i) => JSON.stringify(p.occurrences[i].box) === JSON.stringify(working[b])))}
 </select>${f && editable() ? button("mark-" + k, "Mark region", "", "plain") : ""}</div></div>`;
}
function remember() {
  drafts[working.id] = structuredClone(working);
  dirty = true;
  drawQueue();
  $(".footer span").textContent = "Unsaved decisions";
}
function evidenceBox(k) {
  if (visualIndex === -2) return sheet.visual.issue_evidence[k].box;
  return sheet.visual?.boxes[visualIndex] || working[pos[k][1]];
}
function crop(k) {
  const b = evidenceBox(k) || working[k === "before" ? "new_box" : "old_box"];
  if (!zoom || !b) return [0, 0, 1, 1];
  const width = Math.min(
    1,
    Math.max(0.18, 2.65 * (b[2] - b[0]), 3 * (b[3] - b[1])),
  );
  const start = (l, r) => Math.min(1 - width, Math.max(0, (l + r - width) / 2));
  const x = start(b[0], b[2]),
    y = start(b[1], b[3]);
  return [x, y, x + width, y + width];
}
function paint(k, clip, b) {
  const el = $("#canvas-" + k + " .highlight");
  if (!el) return;
  el.hidden = !b;
  if (!b) return;
  const [x, y, r, d] = clip;
  Object.assign(el.style, {
    left: (100 * (b[0] - x)) / (r - x) + "%",
    top: (100 * (b[1] - y)) / (d - y) + "%",
    width: (100 * (b[2] - b[0])) / (r - x) + "%",
    height: (100 * (b[3] - b[1])) / (d - y) + "%",
  });
}
function loadPairs() {
  const turn = ++pendingDraw;
  mark = "";
  urls.forEach((x) => URL.revokeObjectURL(x));
  urls = [];
  for (const [k, [value, box]] of Object.entries(pos)) {
    if (!sheet[k]) continue;
    const p = sheet[k],
      loc = $("#loc-" + k);
    loc.onchange = () => {
      visualIndex = -1;
      if ($("#region")) $("#region").value = -1;
      const occurrence = p.occurrences[loc.value];
      working[box] = occurrence?.box || null;
      if (occurrence) {
        working[value] = occurrence.tag;
        const field = $("[name=" + value + "]");
        if (field) field.value = occurrence.tag;
      }
      if (editable() && working.id) remember();
      loadPairs();
    };
    const clip = crop(k);
    const host = $("#canvas-" + k);
    host.innerHTML = "<span>Loading drawing…</span>";
    const url =
      path() +
      "/sources/" +
      k +
      "/" +
      p.page +
      ".png?size=1480&clip=" +
      clip.join(",");
    const cached = fullSize.get(url);
    (cached ? Promise.resolve(null) : request(url, { blob: true }))
      .then(async (data) => {
        if (turn !== pendingDraw || !host.isConnected) return;
        const img = new Image();
        img.alt = k + " drawing, page " + p.page;
        img.draggable = false;
        img.src = cached || URL.createObjectURL(data);
        if (!zoom) fullSize.set(url, img.src);
        else if (!cached) urls.push(img.src);
        await img.decode();
        if (turn !== pendingDraw || !host.isConnected) return;
        const frame = document.createElement("div");
        frame.className = "paper";
        frame.innerHTML = '<span class="highlight" hidden></span>';
        frame.prepend(img);
        host.replaceChildren(frame);
        paint(k, clip, evidenceBox(k));
        let start;
        const coords = (e) => {
          const rect = frame.getBoundingClientRect(),
            unit = (x) => Math.min(1, Math.max(0, x));
          return [
            clip[0] +
              (clip[2] - clip[0]) * unit((e.clientX - rect.left) / rect.width),
            clip[1] +
              (clip[3] - clip[1]) * unit((e.clientY - rect.top) / rect.height),
          ];
        };
        const rect = (e) => {
          const [x, y] = coords(e);
          return [
            Math.min(x, start[0]),
            Math.min(y, start[1]),
            Math.max(x, start[0]),
            Math.max(y, start[1]),
          ];
        };
        frame.onpointerdown = (e) => {
          if (mark !== k) return;
          frame.setPointerCapture(e.pointerId);
          start = coords(e);
        };
        frame.onpointermove = (e) => {
          if (start) paint(k, clip, rect(e));
        };
        frame.onpointerup = (e) => {
          if (!start) return;
          const result = rect(e);
          start = null;
          if (result[2] - result[0] < 0.001 || result[3] - result[1] < 0.001) {
            paint(k, clip, working[box]);
            return;
          }
          visualIndex = -1;
          if ($("#region")) $("#region").value = -1;
          working[box] = result;
          loc.value = "";
          loc.options[loc.options.length - 1].text = "Marked region";
          mark = "";
          host.classList.remove("marking");
          remember();
        };
        frame.onpointercancel = () => {
          start = null;
          paint(k, clip, working[box]);
        };
      })
      .catch(() => {
        if (turn === pendingDraw) {
          host.innerHTML =
            "Drawing unavailable. " + button("reload-drawings", "Retry");
        }
      });
  }
}
function allSheets() {
  $("#page").innerHTML =
    `<div class="listing"><div class="line"><h2>Sheet register</h2><div class="spacer"></div><select id="status" aria-label="Filter sheets">${option("all", "All sheets", showAll)}${option("todo", "Needs review", !showAll)}</select></div>
 <div class="tablewrap"><table><thead><tr><th>Sheet</th><th>Issue pages</th><th>Proposals</th><th>Ambiguous</th><th>Status</th><th>Reviewer</th></tr></thead>
 <tbody>${pkg.sheets
   .filter((s) => showAll || !s.reviewed)
   .map(
     (
       s,
     ) => `<tr><td>${button("sheet-" + s.n, s.sheet, "", "plain")}</td><td>${s.before_page || "—"} → ${s.after_page || "—"}</td>
 <td>${s.state === "ready" ? s.possible : "—"}</td><td>${s.state === "ready" ? s.uncertain : "—"}</td>
 <td>${s.reviewed ? "Confirmed" : s.state === "ready" ? (s.reviewer ? "Draft" : "Needs review") : s.state}</td><td>${h(s.reviewer) || "—"}</td></tr>`,
   )
   .join("")}</tbody></table></div></div>`;
  $("#status").onchange = (e) => {
    showAll = e.target.value === "all";
    allSheets();
  };
}
async function historyPage() {
  const data = await request(path() + "/audit");
  $("#page").innerHTML =
    `<div class="listing"><div class="line"><h2>Labor log</h2><span class="spacer"></span>${workAllowed() ? button("time", "Log external work", "plus") : ""}</div>
 <div class="tablewrap"><table><thead><tr><th>Person</th><th>Started</th><th>Duration</th><th>Notes</th></tr></thead><tbody>${pkg.labor.map((x) => `<tr><td>${h(x.actor)} · ${h(x.role)}</td><td>${h(when(x.started))}</td><td>${time(x.elapsed_ms)}${x.stopped ? "" : " running"}</td><td>${h(x.reason) || "Clock"}</td></tr>`).join("")}</tbody></table></div>
 <h2>History</h2><section class="history">${data
   .reverse()
   .map(
     (e) =>
       `<details><summary>${h(e.action.replaceAll("_", " "))}${e.payload.n ? " · " + h(pkg.sheets[e.payload.n - 1].sheet) : ""} <small>${h(e.actor)} · ${h(when(e.at))}</small></summary><pre>${h(JSON.stringify(e, null, 2))}</pre></details>`,
   )
   .join("")}</section></div>`;
}
function info() {
  const m = pkg.manifest,
    p = pkg.metrics;
  $("#page").innerHTML = `<section class="listing"><h2>Source issues</h2>
 ${["before", "after"].map((k) => `<div class="source"><div class="line"><b>Issue ${h(m[k + "_revision"])} · ${m[k].pages} pages</b>${button("pdf-" + k, "Download PDF", "download", "plain")}</div><code>${h(m[k].sha256)}</code></div>`).join("")}
 <h2>Processing</h2>
 <p>${m.pairing === "position" ? "Pages paired by position" : "Explicit sheet map"} · ${p.inference_calls || 0} OCR calls · ${p.page_cache_hits || 0} pages reused · ${p.ocr_cache_hits || 0} scans reused</p>
 <p>${h(m.engine)}</p><p>Package ID</p><code>${h(pkg.id)}</code>
 ${m.previous ? button("previous", "Previous revision", "prev") : ""}
 ${pkg.approved_digest ? `<h2>Approval receipt</h2><p>${h(pkg.approved_by)} · ${h(when(pkg.approved_at))}</p><code>${h(pkg.approved_digest)}</code><p>Keep the receipt separately from the archive for verification.</p>` : `<h2>Unapproved working copy</h2><p>The draft contains proposals and saved review decisions. It carries no independent approval.</p>${button("get-draft", "Download draft", "download")}`}
 </section>`;
}
async function logTime(action, data = {}) {
  pkg.labor = await request(path() + "/clock", {
    method: "POST",
    body: { action, ...data },
  });
  const p = await request(path());
  pkg = p;
  clockOffset = p.server_time - Date.now();
  heading();
  if (tab === "history") await historyPage();
}
function requireClock() {
  if (!running())
    throw Error(
      "Start the clock before recording work. Log any earlier minutes in Activity.",
    );
}
async function save(finish) {
  requireClock();
  const body = {
    version: sheet.version,
    decisions: Object.values(drafts),
    note,
    finish,
  };
  await request(path() + "/sheets/" + at + "/review", { method: "PUT", body });
  dirty = false;
  const n = finish
    ? (
        pkg.sheets.find((s) => s.n > at && !s.reviewed) ||
        pkg.sheets.find((s) => s.n !== at && !s.reviewed)
      )?.n
    : null;
  await openPackage(pkg.id, n || at);
  tell(finish ? "Sheet confirmed." : "Draft saved.");
}
async function transition(action, note) {
  await request(path() + "/actions/" + action, {
    method: "POST",
    body: { note, version: pkg.version },
  });
  $("#dialog").close();
  await openPackage(pkg.id, at);
  if (action === "approve") {
    tab = "info";
    heading();
    info();
  }
}
async function download(kind) {
  const original = kind === "before" || kind === "after";
  const data = await request(
    path() + (original ? "/sources/" : "/export/") + kind,
    { blob: true },
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(data);
  a.download =
    pkg.id.slice(0, 10) +
    "-" +
    (original
      ? kind + ".pdf"
      : ["trial", "draft"].includes(kind)
        ? kind + ".json"
        : "register." + kind);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function focus(i) {
  focused = i;
  drawQueue();
  detail();
  $("#items .selected")?.scrollIntoView({
    block: "nearest",
    inline: "nearest",
  });
  if (innerWidth < 830) $("#detail").scrollIntoView({ block: "start" });
}
async function act(a) {
  if (a === "reload") return location.reload();
  if (a === "menu") return $("#app").classList.toggle("expanded");
  if (a === "close") return $("#dialog").close();
  if (a === "logout") {
    if (!discard()) return;
    if (pkg && running()) await logTime("stop");
    dirty = false;
    reader.leave();
    cleanup();
    key = "";
    who = null;
    location.reload();
    return;
  }
  if (a === "open-pdf") return $("#pdf-upload").click();
  if (a.startsWith("reader-")) return reader.action(a.slice(7));
  if (a === "new") {
    if (discard()) newPackage();
    return;
  }
  if (a === "refresh") {
    if (!discard()) return;
    await reader.refresh();
    if (pkg) await openPackage(pkg.id, at);
    else {
      list = await request("/api/packages");
      rail();
    }
    return;
  }
  if (a.startsWith("package-")) {
    if (discard()) {
      tab = "review";
      await openPackage(list[+a.slice(8)].id);
    }
    return;
  }
  if (a.startsWith("tab-")) {
    tab = a.slice(4);
    heading();
    await content();
    return;
  }
  if (a.startsWith("focus-")) {
    focus(+a.slice(6));
    return;
  }
  if (a.startsWith("sheet-") || ["back", "next"].includes(a)) {
    if (discard()) {
      tab = "review";
      await openPackage(
        pkg.id,
        a === "back" ? at - 1 : a === "next" ? at + 1 : +a.slice(6),
      );
    }
    return;
  }
  if (a === "previous") {
    if (discard()) {
      tab = "info";
      await openPackage(pkg.manifest.previous);
    }
    return;
  }
  if (a === "zoom" || a === "reload-drawings") {
    if (a === "zoom") {
      zoom = !zoom;
      $("#detail [data-act=zoom]").innerHTML =
        icon("zoom") + (zoom ? "Full sheet" : "Focus tag");
    }
    loadPairs();
    return;
  }
  if (a.startsWith("pdf-") || a.startsWith("get-")) return download(a.slice(4));
  if (a === "clock") return logTime(running() ? "stop" : "start");
  if (a === "time") {
    popup(
      "Log external work",
      '<label>Duration in seconds<input name="seconds" type="number" required min="1" max="604800"></label><label>Reason<textarea name="reason" required maxlength="2000"></textarea></label><small>Include only time outside the running clock.</small>',
      "Add time",
      async (f) => {
        await logTime("add", {
          seconds: Number(f.get("seconds")),
          reason: f.get("reason"),
        });
        $("#dialog").close();
      },
    );
    return;
  }
  if (a === "matches") {
    requireClock();
    const same = exactMatches();
    const items = same
      .map((f) => "<li><code>" + h(f.label) + "</code></li>")
      .join("");
    popup(
      "Confirm matching tags",
      '<p>These tags have identical native text and positions in both issues. Check the drawings before accepting them. Other findings still require a decision.</p><ul class="same">' +
        items +
        "</ul>",
      "Mark these unchanged",
      async () => {
        for (const f of same) drafts[f.id] = proposed(f);
        dirty = true;
        $("#dialog").close();
        drawQueue();
        detail();
      },
    );
    return;
  }
  if (a === "manual") {
    requireClock();
    priorFocus = focused;
    const id = "manual-" + crypto.randomUUID();
    rows.push({
      id,
      label: "Manual entry",
      kind: "modified",
      flags: [],
      before: [],
      after: [],
    });
    drafts[id] = { id, ...BLANK, outcome: "modified", note: "" };
    dirty = true;
    $("#filter").value = "";
    focus(rows.length - 1);
    return;
  }
  if (a === "remove") {
    delete drafts[working.id];
    rows.splice(focused, 1);
    dirty = true;
    focus(Math.min(priorFocus, Math.max(0, rows.length - 1)));
    return;
  }
  if (a.startsWith("mark-")) {
    requireClock();
    mark = a.slice(5);
    document
      .querySelectorAll(".canvas")
      .forEach((el) =>
        el.classList.toggle("marking", el.id === "canvas-" + mark),
      );
    tell(
      "Drag a rectangle around the tag on the " +
        (mark === "before" ? "previous" : "revised") +
        " drawing.",
    );
    return;
  }
  if (a === "record") {
    requireClock();
    if (working.outcome === "added") {
      working.old = working.old_box = null;
    }
    if (working.outcome === "removed") {
      working.new = working.new_box = null;
    }
    const f = rows[focused];
    if (
      working.outcome !== "uncertain" &&
      !working.note.trim() &&
      (f.flags.length ||
        working.outcome !== f.kind ||
        working.id.startsWith("manual-") ||
        working.old !== f.old ||
        working.new !== f.new)
    )
      throw Error("Add a decision note explaining the evidence.");
    if (!["uncertain", "excluded"].includes(working.outcome)) {
      if (working.outcome !== "added" && !(working.old && working.old_box))
        throw Error("Mark the previous region and enter its tag.");
      if (working.outcome !== "removed" && !(working.new && working.new_box))
        throw Error("Mark the revised region and enter its tag.");
    }
    remember();
    const next = rows.findIndex(
      (f, i) => i > focused && !resolved(drafts[f.id]),
    );
    const first = rows.findIndex(
      (f, i) => i !== focused && !resolved(drafts[f.id]),
    );
    if (next >= 0 || first >= 0) focus(next >= 0 ? next : first);
    else {
      detail();
      tell(
        "Check the complete sheet before confirming. Save a draft to keep partial work.",
      );
    }
    return;
  }
  if (a === "draft" || a === "finish") return save(a === "finish");
  if (a === "retry" || a === "cancel") {
    if (discard()) await transition(a, "");
    return;
  }
  if (["submit", "return", "approve"].includes(a)) {
    if (dirty) throw Error("Save your sheet decisions before handoff.");
    requireClock();
    const title = {
      submit: "Submit for approval",
      return: "Return for review",
      approve: "Approve register",
    }[a];
    const text = {
      submit: "Confirm the full package is ready for independent review.",
      return: "All sheets will reopen. Existing decisions stay in the history.",
      approve:
        "Confirm you independently checked both issues and every decision. The approved register will be locked.",
    }[a];
    popup(
      title,
      `<p>${text}</p><label>Handoff note<textarea name="note" rows="4" required maxlength="2000"></textarea></label>`,
      title,
      (f) => transition(a, f.get("note")),
    );
    return;
  }
  if (a === "export")
    popup(
      "Export approved register",
      `<small>Keep the approval receipt separately.</small><code>${h(pkg.approved_digest)}</code>${button("get-zip", "Evidence archive", "download", "solid")}${button("get-xlsx", "Register workbook", "download")}${button("get-csv", "Decisions CSV", "download")}${button("get-trial", "Trial package JSON", "download")}`,
    );
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.disabled) return;
  e.preventDefault();
  run(() => act(b.dataset.act));
});
window.addEventListener("beforeunload", (e) => {
  if (dirty || (who && pkg && running())) {
    e.preventDefault();
    e.returnValue = "";
  }
});

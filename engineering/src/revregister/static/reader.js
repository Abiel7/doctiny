"use strict";

const reader = (() => {
  let documents = [],
    doc,
    view;
  const base = () => "/api/documents/" + doc.id;
  const pages = (d) =>
    d.source.pages + (d.source.pages === 1 ? " page" : " pages");
  const working = () => ["queued", "processing"].includes(doc.state);
  const upload = $("#pdf-upload");

  async function refresh() {
    documents = await request("/api/documents");
  }

  function sidebar() {
    if (!documents.length)
      return list.length
        ? ""
        : '<small class="rail-label">No files yet</small>';
    return (
      '<small class="rail-label">Drawings</small>' +
      documents
        .map(
          (d) => `
      <button class="pack ${doc?.id === d.id ? "selected" : ""}" data-act="reader-doc-${d.id}">
        ${icon("file")}<span><b>${h(d.name)}</b><small>${pages(d)}</small></span>
      </button>`,
        )
        .join("")
    );
  }

  function releasePage() {
    if (view) {
      view.abort.abort();
      view.observer.disconnect();
      clearTimeout(view.poll);
      clearTimeout(view.search);
      if (view.url) URL.revokeObjectURL(view.url);
    }
    view = null;
  }
  function leave() {
    releasePage();
    doc = null;
  }

  function home() {
    leave();
    rail();
    $("#heading").replaceChildren();
    $("#page").innerHTML = isReviewer()
      ? `
      <section class="intake">
        <div class="drop-area">
          <div class="drawing-icon">${icon("file")}</div>
          <h1>Drop a PDF here</h1>
          <p>See the original drawing, extracted text and engineering tags.</p>
          ${button("open-pdf", "Choose PDF", "upload", "solid")}
          <small>Up to 512 MiB · 2,000 pages</small>
          <small>${key ? "Saved in this workspace" : "Saved on this computer"}</small>
        </div>
      </section>`
      : '<div class="empty"><h1>Open a drawing from the workspace files</h1></div>';
  }

  function receive(files) {
    if (!isReviewer()) return tell("A reviewer can open new PDFs.", true);
    if (files.length !== 1) return tell("Drop one PDF at a time.", true);
    const file = files[0];
    if (
      !file.size ||
      (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf")
    )
      return tell("Choose a non-empty PDF.", true);
    if (file.size > 512 * 1024 ** 2)
      return tell("Choose a PDF up to 512 MiB.", true);
    run(async () => {
      if (!discard()) return;
      const body = new FormData();
      body.set("file", file);
      tell("Opening " + file.name + "…");
      clearTimeout(notice);
      const result = await request("/api/documents", { method: "POST", body });
      $("#notice").hidden = true;
      documents.unshift(result);
      await open(result);
    });
  }

  upload.onchange = () => {
    const files = Array.from(upload.files);
    upload.value = "";
    if (files.length) receive(files);
  };
  const app = $("#app");
  window.addEventListener("dragover", (e) => {
    if (!e.dataTransfer.types.includes("Files") || $("#dialog").open) return;
    e.preventDefault();
    if (!app.hidden && who && isReviewer()) app.classList.add("dropping");
  });
  window.addEventListener("dragleave", (e) => {
    if (!e.relatedTarget) app.classList.remove("dropping");
  });
  window.addEventListener("drop", (e) => {
    app.classList.remove("dropping");
    if ($("#dialog").open || !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    if (app.hidden) return tell("Open your workspace first.", true);
    receive(e.dataTransfer.files);
  });

  async function open(d) {
    if (pkg && running()) await logTime("stop");
    cleanup();
    pkg = sheet = null;
    dirty = false;
    app.classList.remove("expanded");
    leave();
    doc = d;
    rail();
    $("#heading").innerHTML = `
      <div class="reader-header line">
        ${icon("file")}<div class="reader-title"><h1>${h(doc.name)}</h1>
        <small id="reader-progress" role="status"></small></div>
        <div class="spacer"></div>
        ${isReviewer() ? button("reader-retry", "Retry", "refresh") : ""}
        ${button("reader-export", "Export", "download", "solid", true)}
        ${tiny("reader-close", "Close drawing", "close")}
      </div>`;
    $("#page").innerHTML = `
      <div class="reader">
        <section class="drawing-panel" aria-label="Original drawing">
          <div class="reader-tools line">
            <h2>Drawing</h2><div class="spacer"></div>
            ${tiny("reader-prev", "Previous page", "prev")}
            <input id="drawing-number" aria-label="Page number" inputmode="numeric" value="1" maxlength="4">
            <small>/ ${doc.source.pages}</small>
            ${tiny("reader-next", "Next page", "next")}
            <div class="spacer"></div>
            ${button("reader-less", "−", "", "plain")}
            ${button("reader-fit", "Fit", "", "plain")}
            ${button("reader-more", "+", "", "plain")}
          </div>
          <small id="drawing-limit" hidden>Showing the first 400 locations. Select any tag to locate it.</small>
          <div id="drawing-stage" tabindex="0" aria-label="Drawing preview"></div>
        </section>
        <div class="reading-panel">
          <section class="tag-panel">
            <div class="reader-tools line"><h2>Tags</h2><small id="tag-count"></small>
              <div class="spacer"></div>
              <select id="tag-scope" aria-label="Tag search scope" ${doc.source.pages === 1 ? "hidden" : ""}>
                <option value="page">This page</option><option value="all">All pages</option>
              </select>
            </div>
            <input type="search" id="tag-query" maxlength="128" aria-label="Find a tag" placeholder="Find a tag">
            <div id="tag-results"></div>
            <div class="line" id="tag-pager" hidden>${tiny("reader-earlier", "Previous results", "prev")}<small></small>${tiny("reader-later", "Next results", "next")}</div>
          </section>
          <section class="text-panel">
            <div class="reader-tools line"><h2>Extracted text</h2><small id="text-source"></small><div class="spacer"></div>
              ${tiny("reader-copy", "Copy page text", "copy", true)}</div>
            <div id="page-text" tabindex="0"></div>
          </section>
        </div>
      </div>`;
    $("[data-act=reader-less]").ariaLabel = "Zoom out";
    $("[data-act=reader-more]").ariaLabel = "Zoom in";
    const number = $("#drawing-number");
    number.onkeydown = (e) => {
      if (e.key === "Enter") number.blur();
      if (e.key === "Escape") number.value = view.n;
    };
    number.onchange = () => {
      const n = Number(number.value);
      if (Number.isInteger(n) && n > 0 && n <= doc.source.pages) go(n);
      else {
        number.value = view.n;
        tell("Enter a page from 1 to " + doc.source.pages + ".", true);
      }
    };
    $("#tag-query").oninput = () => search(0, 150);
    $("#tag-scope").onchange = () => search(0);
    go(1);
    window.scrollTo(0, 0);
  }

  function progress() {
    const state =
      doc.state === "ready"
        ? doc.locations +
          (doc.locations === 1 ? " tag location" : " tag locations")
        : doc.state === "failed"
          ? doc.failure || "Extraction failed"
          : `${doc.state === "queued" ? "Queued" : "Reading"} · ${doc.ready} of ${doc.source.pages} pages ready`;
    $("#reader-progress").textContent = pages(doc) + " · " + state;
    $("[data-act=reader-export]").disabled = doc.state !== "ready";
    if (isReviewer())
      $("[data-act=reader-retry]").hidden = doc.state !== "failed";
  }

  function go(n, selected = -1) {
    if (n < 1 || n > doc.source.pages) return;
    const all = $("#tag-scope").value === "all";
    const offset = all ? view?.offset || 0 : 0;
    releasePage();
    view = {
      n,
      selected,
      offset,
      zoom: 1,
      abort: new AbortController(),
      observer: new ResizeObserver(() => fit()),
      version: 0,
    };
    $("#drawing-number").value = n;
    $("[data-act=reader-prev]").disabled = n === 1;
    $("[data-act=reader-next]").disabled = n === doc.source.pages;
    $("[data-act=reader-copy]").disabled = true;
    $("#text-source").textContent = "";
    $("#drawing-limit").hidden = true;
    $("#drawing-stage").innerHTML = "<p>Opening drawing…</p>";
    $("#tag-results").innerHTML = "<p>Looking for tags…</p>";
    $("#tag-count").textContent = "";
    $("#tag-pager").hidden = true;
    $("#page-text").innerHTML = "<p>Extracting text…</p>";
    view.observer.observe($("#drawing-stage"));
    progress();
    draw(view);
    if (all) search(offset);
    read(view);
  }

  async function read(v) {
    const signal = v.abort.signal;
    const endpoint = base() + "/pages/" + v.n;
    try {
      const result = await request(v.finished ? base() : endpoint, { signal });
      if (view !== v) return;
      const previous = doc;
      doc = result.document || result;
      progress();
      if (!v.finished) {
        if (result.state === "ready") {
          v.finished = true;
          v.page = result.page;
          showText();
          markers();
          if (v.selected >= 0) focusTag(v.selected);
          search(v.offset);
        } else if (result.state === "error") {
          v.finished = true;
          $("#page-text").textContent =
            result.failure || "Could not read this page.";
          $("#tag-results").innerHTML = "<p>Tag extraction failed.</p>";
        } else if (!v.prioritized && isReviewer()) {
          v.prioritized = true;
          await request(endpoint + "/priority", { method: "POST", signal });
          if (view !== v) return;
        }
      }
      if (
        $("#tag-scope").value === "all" &&
        (previous.ready !== doc.ready || previous.state !== doc.state)
      )
        search(v.offset);
      if (!v.finished || working())
        v.poll = setTimeout(() => read(v), v.finished ? 1600 : 550);
    } catch (e) {
      if (view !== v) return;
      $("#reader-progress").innerHTML =
        h(e.message) +
        " " +
        button("reader-reload", "Reload page", "refresh", "plain");
    }
  }

  async function draw(v) {
    try {
      const blob = await request(
        base() + "/drawing/" + v.n + ".png?size=2400",
        { blob: true, signal: v.abort.signal },
      );
      if (view !== v) return;
      const img = new Image();
      img.alt = doc.name + ", page " + v.n;
      v.url = URL.createObjectURL(blob);
      img.src = v.url;
      await img.decode();
      if (view !== v) return;
      $("#drawing-stage").innerHTML =
        '<div id="drawing-paper"><div id="tag-marks"></div></div>';
      $("#drawing-paper").prepend(img);
      markers();
      fit();
    } catch (e) {
      if (view === v)
        $("#drawing-stage").innerHTML =
          `<div>${h(e.message)} ${button("reader-reload", "Reload page", "refresh")}</div>`;
    }
  }

  function fit() {
    const img = $("#drawing-paper img");
    if (!img || !view) return;
    const stage = $("#drawing-stage");
    const ratio = Math.min(
      (stage.clientWidth - 36) / img.naturalWidth,
      (stage.clientHeight - 36) / img.naturalHeight,
    );
    $("#drawing-paper").style.width =
      Math.max(1, Math.round(img.naturalWidth * ratio * view.zoom)) + "px";
    const selected = $("#tag-marks .current");
    const target = selected || img;
    const rect = target.getBoundingClientRect(),
      outer = stage.getBoundingClientRect();
    stage.scrollLeft +=
      rect.x + rect.width / 2 - outer.x - stage.clientWidth / 2;
    stage.scrollTop +=
      rect.y + rect.height / 2 - outer.y - stage.clientHeight / 2;
    $("[data-act=reader-fit]").textContent =
      view.zoom === 1 ? "Fit" : Math.round(view.zoom * 100) + "%";
    $("[data-act=reader-less]").disabled = view.zoom <= 1;
    $("[data-act=reader-more]").disabled = view.zoom >= 8;
  }

  function markers() {
    const layer = $("#tag-marks");
    if (!layer || !view.page) return;
    const hits = view.page.occurrences;
    $("#drawing-limit").hidden = hits.length <= 400;
    const visible = hits.slice(0, 400).map((_, i) => i);
    if (view.selected >= visible.length) visible.push(view.selected);
    layer.innerHTML = visible
      .map((i) => {
        const hit = hits[i];
        const [x, y, r, b] = hit.box;
        if (!(r > x && b > y)) return "";
        return `<button tabindex="-1" class="tag-mark ${i === view.selected ? "current" : ""}" title="${h(hit.tag)}" aria-label="Locate ${h(hit.tag)}" data-act="reader-hit-${i}" style="left:${x * 100}%;top:${y * 100}%;width:${(r - x) * 100}%;height:${(b - y) * 100}%"></button>`;
      })
      .join("");
  }

  function focusTag(i) {
    const hit = view.page.occurrences[i];
    if (!hit) return;
    view.selected = i;
    const [x, y, r, b] = hit.box;
    if (r > x && b > y)
      view.zoom = Math.max(
        view.zoom,
        Math.min(5, 0.18 / Math.max(r - x, b - y)),
      );
    else tell("The source position is unclear. Check the extracted text.");
    markers();
    fit();
    showText();
    selectRow();
    if (innerWidth < 830)
      $("#drawing-stage").scrollIntoView({ block: "center" });
  }

  function selectRow() {
    for (const row of document.querySelectorAll("#tag-results button")) {
      const active =
        row.dataset.act === `reader-locate-${view.n}-${view.selected}`;
      row.setAttribute("aria-pressed", active);
      if (active) reveal(row);
    }
  }

  function reveal(node) {
    const scroller = node.closest("#tag-results, #page-text");
    const box = node.getBoundingClientRect(),
      bounds = scroller.getBoundingClientRect();
    if (box.top < bounds.top || box.bottom > bounds.bottom)
      scroller.scrollTop += box.top - bounds.top - scroller.clientHeight / 3;
  }

  function marked(text, chunks) {
    if (!chunks?.length) return h(text);
    // Offsets from PDFium refer to code points, including on pages with non-BMP text.
    const chars = Array.from(text);
    let result = "",
      end = 0;
    for (const part of [...chunks].sort((a, b) => a.start - b.start)) {
      result +=
        h(chars.slice(end, part.start).join("")) +
        "<mark>" +
        h(chars.slice(part.start, part.stop).join("")) +
        "</mark>";
      end = part.stop;
    }
    return result + h(chars.slice(end).join(""));
  }

  function showText() {
    const p = view.page,
      hit = p.occurrences[view.selected];
    const lines = p.ocr?.lines || [];
    const native = p.native_text.trim().length > 0;
    const scan = lines
      .map((line, i) => marked(line.text, hit?.line === i ? [hit] : []))
      .join("\n");
    const flags = p.flags.filter(
      (x) =>
        ![
          "no_text",
          "substantial_raster",
          "embedded_image",
          "no_recognized_text",
        ].includes(x),
    );
    $("#text-source").textContent = native
      ? lines.length
        ? "PDF + OCR"
        : "PDF"
      : p.ocr
        ? "OCR"
        : "";
    $("#page-text").innerHTML =
      (flags.length
        ? `<small class="warnings">Check ${h(flags.join(", ").replaceAll("_", " "))}</small>`
        : "") +
      (native ? `<pre>${marked(p.native_text, hit?.chunks)}</pre>` : "") +
      (scan ? `${native ? "<small>OCR</small>" : ""}<pre>${scan}</pre>` : "") +
      (!native && !scan ? "<p>No readable text found on this page.</p>" : "");
    $("#page-text").scrollTop = 0;
    const active = $("#page-text mark");
    if (active) reveal(active);
    $("[data-act=reader-copy]").disabled = !native && !scan;
  }

  function search(offset, delay = 0) {
    const v = view;
    v.offset = offset;
    const version = ++v.version;
    clearTimeout(v.search);
    v.search = setTimeout(async () => {
      const query = $("#tag-query").value.trim();
      const all = $("#tag-scope").value === "all";
      if (!all && !v.page) {
        $("#tag-results").innerHTML = v.finished
          ? "<p>Tag extraction failed.</p>"
          : "<p>Looking for tags…</p>";
        $("#tag-pager").hidden = true;
        $("#tag-count").textContent = "";
        return;
      }
      let hits, count;
      if (all) {
        try {
          const result = await request(
            base() +
              "/tags?q=" +
              encodeURIComponent(query) +
              "&offset=" +
              offset,
            { signal: v.abort.signal },
          );
          if (view !== v || v.version !== version) return;
          hits = result.locations;
          count = result.count;
        } catch (e) {
          if (view === v && v.version === version) tell(e.message, true);
          return;
        }
      } else {
        const local = v.page.occurrences
          .map(({ tag }, index) => ({ tag, index, page: v.n }))
          .filter((x) => x.tag.toLowerCase().includes(query.toLowerCase()));
        hits = local.slice(offset, offset + 100);
        count = local.length;
      }
      $("#tag-count").textContent =
        count + (all && doc.state !== "ready" ? " so far" : "");
      const scroll = $("#tag-results").scrollTop;
      $("#tag-results").innerHTML =
        hits
          .map(({ tag, page, index }) => {
            const hit =
              page === v.n && v.page ? v.page.occurrences[index] : null;
            const route =
              hit?.route === "ocr"
                ? "OCR · " + Math.round(hit.confidence * 100) + "%"
                : hit?.route === "geometry"
                  ? "Reconstructed"
                  : "PDF";
            const warnings =
              hit?.flags.filter(
                (f) => !["reconstructed", "ocr_candidate"].includes(f),
              ) || [];
            return `<button class="tag-row" data-act="reader-locate-${page}-${index}">
          <span><code>${h(tag)}</code>${warnings.length ? `<small class="warnings">${h(warnings.join(", ").replaceAll("_", " "))}</small>` : ""}</span>
          <small>${all ? "Page " + page : route}</small>${icon("next")}</button>`;
          })
          .join("") ||
        `<p>${query ? "No matching tags." : all ? (doc.state === "ready" ? "No tags detected in this PDF." : "No tags detected so far.") : "No tags detected on this page."}</p>`;
      $("#tag-pager").hidden = count <= 100;
      $("#tag-pager small").textContent =
        `${offset + 1}–${offset + hits.length} of ${count}`;
      $("[data-act=reader-earlier]").disabled = offset === 0;
      $("[data-act=reader-later]").disabled = offset + hits.length >= count;
      $("#tag-results").scrollTop =
        v.resultsKey === [query, all, offset].join("/") ? scroll : 0;
      v.resultsKey = [query, all, offset].join("/");
      selectRow();
    }, delay);
  }

  async function action(a) {
    if (a.startsWith("doc-")) {
      if (discard()) await open(documents.find((d) => d.id === a.slice(4)));
      return;
    }
    if (!view) return;
    if (a === "close") return home();
    if (a === "prev") return go(view.n - 1);
    if (a === "next") return go(view.n + 1);
    if (a === "reload") return go(view.n);
    if (a === "earlier") return search(view.offset - 100);
    if (a === "later") return search(view.offset + 100);
    if (a.startsWith("locate-")) {
      const [, page, index] = a.split("-").map(Number);
      return page === view.n && view.page ? focusTag(index) : go(page, index);
    }
    if (a.startsWith("hit-")) return focusTag(+a.slice(4));
    if (["fit", "more", "less"].includes(a)) {
      view.zoom =
        a === "fit"
          ? 1
          : Math.max(
              1,
              Math.min(8, view.zoom * (a === "more" ? 1.5 : 1 / 1.5)),
            );
      fit();
    }
    if (a === "retry") {
      doc = await request(base() + "/retry", { method: "POST" });
      go(view.n);
    }
    if (a === "copy") {
      const p = view.page;
      await navigator.clipboard.writeText(
        [p.native_text, (p.ocr?.lines || []).map((l) => l.text).join("\n")]
          .filter(Boolean)
          .join("\n\n"),
      );
      tell("Page text copied.");
    }
    if (a === "export")
      popup(
        "Export drawing data",
        `<small>${h(doc.name)} · ${pages(doc)}</small>
      ${button("reader-save-csv", "Tag locations (CSV)", "download")}
      ${button("reader-save-txt", "Extracted text (TXT)", "download")}
      ${button("reader-save-json", "Page evidence (JSON)", "download")}`,
      );
    if (a.startsWith("save-")) {
      const kind = a.slice(5);
      const blob = await request(base() + "/export/" + kind, { blob: true });
      const link = document.createElement("a");
      link.download = doc.name.replace(/\.pdf$/i, "") + "." + kind;
      link.href = URL.createObjectURL(blob);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      $("#dialog").close();
    }
  }

  return { refresh, sidebar, home, leave, action };
})();

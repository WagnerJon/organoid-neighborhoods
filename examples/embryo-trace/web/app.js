"use strict";

const data = window.EMBRYO_DATA;
const el = id => document.getElementById(id);

function option(value, label = value) {
  return new Option(label, value);
}

function button(text, className, action, pressed) {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = text;
  if (className) element.className = className;
  if (pressed !== undefined) element.setAttribute("aria-pressed", String(pressed));
  element.addEventListener("click", action);
  return element;
}

function lineagePath(cell) {
  const path = [cell];
  while (data.parents[path[0]]) path.unshift(data.parents[path[0]]);
  return path;
}

function findLocal(embryo, parent, target, minimum) {
  return embryo.frames.flatMap(frame => frame.contacts.flatMap(({a, b, area}) => {
    if (area < minimum) return [];
    return [[a, b], [b, a]].filter(([daughter, neighbor]) =>
      data.parents[daughter] === parent && lineagePath(neighbor).includes(target)
    ).map(([daughter, neighbor]) => ({daughter, neighbor, frame: frame.index, minutes: frame.minutes, area}));
  })).sort((a, b) => a.frame - b.frame || a.daughter.localeCompare(b.daughter) || a.neighbor.localeCompare(b.neighbor));
}

const state = {
  sample: data.embryos[0].id,
  frame: 0,
  selected: data.initialParent,
  backend: "demo",
  runs: new Map(),
  timer: null,
  request: 0,
};

function currentEmbryo() {
  return data.embryos.find(embryo => embryo.id === state.sample);
}

const viewer = new EmbryoViewer(el("embryo"), selectCell);
const parentNames = [...new Set(Object.values(data.parents))];
const names = [...new Set(data.embryos.flatMap(embryo => embryo.frames.flatMap(frame => frame.cells.map(cell => cell.id))))];
el("sample").replaceChildren(...data.embryos.map(embryo => option(embryo.id)));
el("parent").replaceChildren(...parentNames.sort().map(name => option(name)));
el("target").replaceChildren(...names.sort().map(name => option(name)));
el("parent").value = data.initialParent;
el("target").value = data.initialTarget;
el("cypher").textContent = data.cypher;

function selectCell(id) {
  state.selected = id;
  if (parentNames.includes(id)) el("parent").value = id;
  renderViewer();
}

function renderViewer() {
  const embryo = currentEmbryo();
  const frame = embryo.frames[state.frame];
  const hits = state.runs.get(state.sample) || [];
  const frameHits = hits.filter(hit => hit.frame === frame.index);
  const contact = frameHits.find(hit => hit.daughter === state.selected) || null;
  const selected = frame.cells.find(cell => cell.id === state.selected);
  el("sample").value = state.sample;
  el("frame-summary").textContent = `Frame ${state.frame + 1} of ${embryo.frames.length} · ${frame.cells.length} cells`;
  el("selection").textContent = selected ? lineagePath(selected.id).join(" → ") : "Select a cell";
  viewer.set(frame.cells, selected?.id, contact);
  el("frames").replaceChildren(...embryo.frames.map((entry, index) =>
    button(`${entry.minutes} min`, "frame", () => setFrame(index), state.frame === index)));
  el("cells").replaceChildren(...frame.cells.map(cell =>
    button(cell.id, "cell", () => selectCell(cell.id), state.selected === cell.id)));
}

function setFrame(index) {
  state.frame = index;
  renderViewer();
}

function stopPlayback() {
  window.clearInterval(state.timer);
  state.timer = null;
  el("play").textContent = "▶";
  el("play").setAttribute("aria-label", "Play timeline");
}

function jumpTo(sample, hit) {
  stopPlayback();
  state.sample = sample;
  if (hit) {
    state.frame = currentEmbryo().frames.findIndex(frame => frame.index === hit.frame);
    state.selected = hit.daughter;
  } else {
    state.frame = Math.min(state.frame, currentEmbryo().frames.length - 1);
  }
  renderViewer();
  renderResults();
}

function paragraph(text, className) {
  const p = document.createElement("p");
  p.textContent = text;
  if (className) p.className = className;
  return p;
}

function formatArea(value) {
  return `${Number(value).toFixed(2)} ${data.areaUnit}`;
}

function renderResults() {
  const hits = state.runs.get(state.sample) || [];
  const first = hits[0];
  const result = el("result");
  result.replaceChildren();
  if (first) {
    const title = document.createElement("h3");
    title.textContent = `${first.daughter} ↔ ${first.neighbor}`;
    const observations = hits.filter(hit => hit.daughter === first.daughter && hit.neighbor === first.neighbor);
    const frames = new Set(observations.map(hit => hit.frame));
    result.append(
      paragraph("First observed contact", "meta"),
      title,
      paragraph(`${lineagePath(first.daughter).join(" → ")} · ${first.minutes} min · ${formatArea(first.area)}`),
      paragraph(`Pair observed in ${frames.size} matching ${frames.size === 1 ? "frame" : "frames"}.`),
      button("Jump to contact ↗", "", () => jumpTo(state.sample, first)),
    );
  } else {
    result.append(paragraph("No matching contacts", "meta"), paragraph("Try lowering the minimum contact area or selecting another lineage."));
  }
  el("comparison").replaceChildren(...data.embryos.map(embryo => {
    const hit = state.runs.get(embryo.id)?.[0];
    const row = button("", "", () => jumpTo(embryo.id, hit), state.sample === embryo.id);
    const name = document.createElement("span");
    name.textContent = embryo.id;
    const summary = document.createElement("span");
    summary.textContent = hit ? `${hit.daughter} ↔ ${hit.neighbor} · ${hit.minutes} min` : "No contact";
    row.append(name, summary);
    return row;
  }));
}

async function runQuery() {
  const request = ++state.request;
  const parent = el("parent").value;
  const target = el("target").value;
  const minimum = Number(el("minimum").value);
  const read = async embryo => {
    if (state.backend === "demo") return [embryo.id, findLocal(embryo, parent, target, minimum)];
    const params = new URLSearchParams({embryo: embryo.id, parent, target, minimum});
    const response = await fetch(`/api/contacts?${params}`);
    if (!response.ok) throw new Error("The Relate query failed. See the server terminal.");
    const {hits} = await response.json();
    return [embryo.id, hits];
  };
  try {
    const runs = await Promise.all(data.embryos.map(read));
    if (state.request !== request) return;
    state.runs = new Map(runs);
    jumpTo(state.sample, state.runs.get(state.sample)?.[0]);
  } catch (error) {
    if (state.request !== request) return;
    state.runs.clear();
    renderViewer();
    el("result").replaceChildren(paragraph(error.message, "meta"));
    el("comparison").replaceChildren();
  }
}

el("sample").addEventListener("change", () => jumpTo(el("sample").value, null));
el("reset-view").addEventListener("click", () => viewer.reset());
el("minimum").addEventListener("input", () => { el("area-label").value = formatArea(el("minimum").value); });
el("area-label").value = formatArea(el("minimum").value);
el("play").addEventListener("click", () => {
  if (state.timer !== null) return stopPlayback();
  el("play").textContent = "❚❚";
  el("play").setAttribute("aria-label", "Pause timeline");
  state.timer = window.setInterval(() => setFrame((state.frame + 1) % currentEmbryo().frames.length), 850);
});
el("query").addEventListener("submit", event => {
  event.preventDefault();
  runQuery();
});

async function start() {
  renderViewer();
  el("result").replaceChildren(paragraph("Loading contact results…", "meta"));
  if (location.protocol !== "file:") {
    try {
      const response = await fetch("/api/status");
      if (response.ok && (await response.json()).backend === "relate") {
        state.backend = "relate";
        el("backend").textContent = "Relate connected";
      }
    } catch {
      // The static preview can run without a server.
    }
  }
  await runQuery();
}

start();

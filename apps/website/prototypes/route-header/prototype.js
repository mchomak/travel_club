// Three standalone header prototypes on the same eight-day public demo itinerary.
const trip = await fetch("/demo-trip.json").then(response => response.json());
const variants = ["A · Обложка", "B · План маршрута", "C · Текущий день"];
const params = new URLSearchParams(location.search);
let variant = Math.max(0, ["a", "b", "c"].indexOf(params.get("variant")));
let mode = params.get("mode") === "practical" ? "practical" : "overview";
let activeDay = 0;
let frame = 0;
const route = document.querySelector("#route");
const preview = document.querySelector("#preview");
const assets = "/website/assets";
const dateObject = value => new Date(value + "T00:00:00Z");
const dateText = (value, options) => new Intl.DateTimeFormat("ru-RU", { ...options, timeZone: "UTC" }).format(dateObject(value));
const shortDate = value => dateText(value, { day: "numeric", month: "short" }).replace(/\.$/, "");
const fullDate = value => dateText(value, { day: "numeric", month: "long" });
const tripDates = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
  .formatRange(dateObject(trip.start_date), dateObject(trip.end_date));
const plural = new Intl.PluralRules("ru-RU");
const count = (n, forms) => n + " " + forms[plural.select(n)];
const length = count(trip.days.length, { one: "день", few: "дня", many: "дней" });
const travellers = count(trip.participants, { one: "участник", few: "участника", many: "участников" });
const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

function logo(cream = false) {
  const file = cream ? "TC_Logo_Editorial_Signature_Cream.svg" : "travel-club-navy.svg";
  return `<img class="logo" src="${assets}/brand/${file}" alt="Travel Club">`;
}

function modes({ compactLabel = false } = {}) {
  const plan = compactLabel
    ? `<span class="plan-label" aria-hidden="true"><span class="plan-label-full">Практический план</span><span class="plan-label-short">План</span></span>`
    : "Практический план";
  return `<nav class="modes" aria-label="Режим просмотра">
    <button type="button" data-mode="overview" aria-controls="programme">Обзор</button>
    <button type="button" data-mode="practical" aria-controls="programme" aria-label="Практический план">${plan}</button>
  </nav>`;
}

function dayLinks(kind) {
  return `<nav class="day-links ${kind}" aria-label="Перейти к дню">${trip.days.map((day, index) =>
    `<a href="#day-${index + 1}" data-day="${index}" aria-label="День ${index + 1}, ${fullDate(day.date)}">
      <span class="day-number">${String(index + 1).padStart(2, "0")}</span>
      ${kind === "rail" ? `<span class="day-link-date">${shortDate(day.date)}</span>` : ""}
      ${kind === "rail" && day.city ? `<span class="day-link-city">${escape(day.city)}</span>` : ""}
    </a>`).join("")}</nav>`;
}

function stepper() {
  return `<nav class="stepper" aria-label="Перейти к дню">
    <button type="button" data-step="-1" aria-label="Предыдущий день">‹</button>
    <label class="day-picker"><span id="day-label" aria-hidden="true"></span>
      <span class="picker-chevron" aria-hidden="true">⌄</span>
      <select aria-label="День маршрута">${trip.days.map((day, index) =>
        `<option value="${index}">День ${index + 1} · ${fullDate(day.date)}${day.city ? ` · ${escape(day.city)}` : ""}</option>`).join("")}</select>
    </label>
    <button type="button" data-step="1" aria-label="Следующий день">›</button>
  </nav>`;
}

function layoutA() {
  return `<header id="route-top">
    <div class="brand-row">${logo()}<span>Маршрут путешествия</span></div>
    <div class="hero">
      <div class="hero-copy">
        <p class="hero-meta">${escape(tripDates)} <span>${length}</span></p>
        <h1>${escape(trip.client_title)}</h1>
        ${trip.intro ? `<p class="intro">${escape(trip.intro)}</p>` : ""}
      </div>
      <img class="hero-image" src="${assets}/photos/thailand-islands.jpg" alt="Тропические острова Таиланда">
    </div>
  </header>
  <div class="toolbar"><div class="toolbar-inner">
    <div class="toolbar-controls">
      <a class="toolbar-logo" href="#route-top" aria-label="Travel Club, к началу маршрута">${logo()}</a>
      ${modes({ compactLabel: true })}
    </div>
    ${dayLinks("strip")}
  </div></div>
  <main id="programme" tabindex="-1"></main>`;
}

function layoutB() {
  return `<header class="plan-header"><div class="plan-inner">
    ${logo(true)}
    <div><h1>${escape(trip.client_title)}</h1>
      <p class="hero-meta">${escape(tripDates)} <span>${length}</span></p>
    </div>
  </div></header>
  <div class="toolbar"><div class="toolbar-inner">${modes()}</div></div>
  <div class="plan-grid">
    <aside class="plan-rail"><h2>Дни маршрута</h2>${dayLinks("rail")}</aside>
    <main id="programme" tabindex="-1"></main>
  </div>`;
}

function layoutC() {
  return `<header>
    <div class="brand-row">${logo()}<span>Маршрут путешествия</span></div>
    <div class="brief">
      <h1>${escape(trip.client_title)}</h1>
      <dl><div><dt>Даты</dt><dd>${escape(tripDates)}</dd></div><div><dt>Поездка</dt><dd>${length} · ${travellers}</dd></div></dl>
    </div>
  </header>
  <div class="toolbar"><div class="toolbar-inner">${stepper()}${modes()}</div></div>
  <main id="programme" tabindex="-1"></main>`;
}

function clock(value, offset) {
  if (!value) return "";
  if (offset == null) return value.slice(0, 5);
  const minutes = Math.abs(offset);
  const fractional = minutes % 60 ? ":" + String(minutes % 60).padStart(2, "0") : "";
  return `${value.slice(0, 5)} <small>UTC${offset < 0 ? "−" : "+"}${Math.floor(minutes / 60)}${fractional}</small>`;
}

function scheduleFor(day) {
  const today = day.date;
  const events = [];
  for (const source of trip.days) {
    for (const item of source.items) {
      const departure = item.departure_utc_offset_minutes;
      const arrival = item.arrival_utc_offset_minutes;
      const different = departure != null && arrival != null && departure !== arrival;
      const start = clock(item.start_time, different ? departure : null);
      const end = clock(item.end_time, different ? arrival : null);
      const endsLater = item.end_date && item.end_date !== source.date;
      if (item.type === "hotel" && (item.check_in || item.check_out)) {
        if (item.check_in === today) events.push({ item, order: item.check_in_time, time: clock(item.check_in_time), label: "Заезд" });
        if (item.check_out === today) events.push({ item, order: item.check_out_time, time: clock(item.check_out_time), label: "Выезд" });
      } else if (source === day) {
        const range = [start, end].filter(Boolean).join(different || endsLater ? " — " : "–");
        const time = endsLater && end ? [start, fullDate(item.end_date) + " " + end].filter(Boolean).join(" — ") : range;
        const places = [item.departure_city, item.arrival_city].filter(Boolean).join(" → ");
        events.push({ item, order: item.start_time || (!endsLater && item.end_time), time, label: places });
      } else if (endsLater && item.end_date === today && ["flight", "train_bus", "transfer"].includes(item.type)) {
        events.push({ item, order: item.end_time, time: end, label: "Прибытие" });
      }
    }
  }
  return events.sort((a, b) => (a.order || "99").localeCompare(b.order || "99"));
}

function renderProgramme() {
  const programme = document.querySelector("#programme");
  const photos = ["bangkok-night.jpg", "task-bangkok-wat-arun.jpg", "test1-thailand-train-32259208.jpg"];
  programme.innerHTML = `<div class="programme-head"><h2>${mode === "overview" ? "Программа по дням" : "Практический план"}</h2>
    ${mode === "practical" ? "<p>Время местное для места события.</p>" : ""}</div>${trip.days.map((day, index) => {
    const photo = photos[index] || (index < 7 ? "thailand-islands.jpg" : "");
    const events = mode === "practical" ? scheduleFor(day) : [];
    return `<section class="day-section" id="day-${index + 1}" tabindex="-1" aria-labelledby="title-${index + 1}">
      <div class="day-heading"><p class="day-kicker"><strong>День ${index + 1}</strong>
        <time datetime="${day.date}">${fullDate(day.date)} · ${dateText(day.date, { weekday: "long" })}</time></p>
        <h3 id="title-${index + 1}">${escape(day.title || day.city || "Программа дня")}</h3>
        ${day.city && day.city !== day.title ? `<p class="city">${escape(day.city)}</p>` : ""}
        ${day.client_note?.trim() ? `<p class="day-note">${escape(day.client_note)}</p>` : ""}
      </div>
      ${mode === "overview" && photo ? `<img class="day-image" src="${assets}/photos/${photo}" alt="" loading="lazy">` : ""}
      ${events.length ? `<ol class="events">${events.map(({ item, time, label }) =>
        `<li data-timed="${Boolean(time)}">${time ? `<span class="event-time">${time}</span>` : ""}
          <div><strong>${escape(item.title)}</strong>${label ? `<p>${escape(label)}</p>` : ""}</div></li>`).join("")}</ol>` : ""}
    </section>`;
  }).join("")}`;
  route.dataset.mode = mode;
  route.querySelectorAll("[data-mode]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.mode === mode)));
}

function syncActive(index) {
  activeDay = index;
  route.querySelectorAll("[data-day]").forEach(link => {
    if (Number(link.dataset.day) === index) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  });
  const horizontal = route.querySelector('[aria-current="location"]');
  if (horizontal) {
    const container = horizontal.parentElement;
    if (container.scrollWidth > container.clientWidth) {
      const offset = horizontal.getBoundingClientRect().left - container.getBoundingClientRect().left;
      if (offset < 0 || offset + horizontal.offsetWidth > container.clientWidth) {
        container.scrollLeft += offset - (container.clientWidth - horizontal.offsetWidth) / 2;
      }
    }
  }
  const select = route.querySelector("select");
  if (select) {
    select.value = String(index);
    document.querySelector("#day-label").textContent = `День ${index + 1} из ${trip.days.length} · ${shortDate(trip.days[index].date)}`;
    route.querySelector('[data-step="-1"]').disabled = index === 0;
    route.querySelector('[data-step="1"]').disabled = index === trip.days.length - 1;
  }
}

function stickyHeight() {
  const toolbar = route.querySelector(".toolbar").offsetHeight;
  const rail = route.querySelector(".plan-rail");
  return toolbar + (rail && getComputedStyle(rail).zIndex === "3" ? rail.offsetHeight : 0);
}

function syncToolbar() {
  if (variant !== 0) return;
  const toolbar = route.querySelector(".toolbar");
  toolbar.toggleAttribute("data-compact", toolbar.getBoundingClientRect().top <= 1);
}

function dayAtScroll() {
  const edge = stickyHeight() + 18;
  const days = [...route.querySelectorAll(".day-section")];
  return days.findLastIndex(section => section.getBoundingClientRect().top <= edge);
}

function saveUrl({ day, push = false } = {}) {
  const url = new URL(location.href);
  url.searchParams.set("variant", ["a", "b", "c"][variant]);
  if (mode === "practical") url.searchParams.set("mode", mode);
  else url.searchParams.delete("mode");
  if (day != null) url.hash = `day-${day + 1}`;
  history[push ? "pushState" : "replaceState"](null, "", url);
}

function goDay(index, { focus = false, updateUrl = false } = {}) {
  const section = document.querySelector(`#day-${index + 1}`);
  if (!section) return;
  syncActive(index);
  if (focus) section.focus({ preventScroll: true });
  window.scrollBy(0, section.getBoundingClientRect().top - stickyHeight() - 12);
  if (updateUrl) saveUrl({ day: index, push: true });
}

function renderVariant() {
  route.dataset.variant = ["a", "b", "c"][variant];
  route.innerHTML = [layoutA, layoutB, layoutC][variant]();
  renderProgramme();
  syncActive(activeDay);
  syncToolbar();
  document.querySelector("#variant-label").textContent = variants[variant];
}

function changeVariant(delta) {
  const current = dayAtScroll();
  variant = (variant + delta + variants.length) % variants.length;
  renderVariant();
  if (current >= 0) goDay(current);
  else window.scrollTo(0, 0);
  saveUrl({ day: current >= 0 ? current : undefined });
}

route.addEventListener("click", event => {
  const button = event.target.closest("[data-day], [data-step], [data-mode]");
  if (!button) return;
  if (button.dataset.day !== undefined) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    goDay(Number(button.dataset.day), { focus: true, updateUrl: true });
  } else if (button.dataset.step) {
    goDay(activeDay + Number(button.dataset.step), { updateUrl: true });
    if (button.disabled) route.querySelector("select").focus({ preventScroll: true });
  } else if (button.dataset.mode !== mode) {
    const current = dayAtScroll();
    mode = button.dataset.mode;
    renderProgramme();
    if (current >= 0) goDay(current);
    else if (window.scrollY > 0) window.scrollTo(0, route.querySelector(".toolbar").offsetTop);
    saveUrl({ day: current >= 0 ? current : undefined, push: true });
  }
});
route.addEventListener("change", event => {
  if (event.target.matches("select")) goDay(Number(event.target.value), { updateUrl: true });
});
window.addEventListener("scroll", () => {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    syncToolbar();
    const current = Math.max(0, dayAtScroll());
    if (current !== activeDay) syncActive(current);
  });
}, { passive: true });
window.addEventListener("resize", syncToolbar);
document.querySelector("#prev-variant").onclick = () => changeVariant(-1);
document.querySelector("#next-variant").onclick = () => changeVariant(1);
document.addEventListener("keydown", event => {
  if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ||
      event.target.closest("button, a, input, textarea, select, [contenteditable]")) return;
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    changeVariant(event.key === "ArrowRight" ? 1 : -1);
  }
});

function setDevice(device) {
  preview.dataset.device = device;
  document.querySelectorAll("[data-device][aria-label]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.device === device));
  });
  if (route.firstElementChild) syncToolbar();
}
document.querySelector(".device-control").addEventListener("click", event => {
  const button = event.target.closest("[data-device]");
  if (!button) return;
  const current = dayAtScroll();
  setDevice(button.dataset.device);
  if (current >= 0) goDay(current);
});

function followHash() {
  const match = /^#day-(\d+)$/.exec(location.hash);
  if (match) requestAnimationFrame(() => goDay(Number(match[1]) - 1));
  else if (!location.hash) window.scrollTo(0, 0);
}
window.addEventListener("popstate", () => {
  const search = new URLSearchParams(location.search);
  const next = Math.max(0, ["a", "b", "c"].indexOf(search.get("variant")));
  mode = search.get("mode") === "practical" ? "practical" : "overview";
  if (next !== variant) {
    variant = next;
    renderVariant();
  } else renderProgramme();
  followHash();
});

setDevice("desktop");
renderVariant();
followHash();

// Экран «Контроль» DEMO-2 (К2.3б). Лента — SSE /dash/control/events: прогоны сюжетов с итогом контролёра К2.2. Вердикт
// владельца — кнопкой, POST /dash/control/verdict (только после срока ожидания; сервер фиксирует итог, при котором он
// поставлен). Данные выводятся только через textContent (инвариант 4): элементы — createElement, разметка из строк не
// собирается.
/* global document, EventSource, fetch */
"use strict";

(function () {
  const cfg = JSON.parse(document.getElementById("i18n").textContent);
  const lang = cfg.lang;
  const L = cfg.labels;
  const box = document.getElementById("runs");
  const empty = document.getElementById("empty");
  const status = document.getElementById("status");
  const statusIcon = document.getElementById("status-icon");
  const conn = document.getElementById("conn");

  const label = (key) => (Object.prototype.hasOwnProperty.call(L, key) ? L[key] : key);

  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined && text !== null) e.textContent = String(text);
    if (cls) e.className = cls;
    return e;
  };

  // Пара ru/en с сервера на языке экрана; не пара — пусто, а не «[object Object]».
  const txt = (t) => (t && typeof t === "object" && typeof t[lang] === "string" ? t[lang] : "");

  const time = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleTimeString(lang === "ru" ? "ru-RU" : "en-GB");
  };

  // Состояние — значок, класс и текст (как З7): цвет не единственный носитель смысла.
  const STATE_ICON = { accepted: "✓", waiting: "◌", rejected: "✕" };

  function stateBadge(state) {
    const s = el("span", undefined, "run-state run-" + state);
    s.appendChild(el("span", STATE_ICON[state] || "?", "conn-icon"));
    s.appendChild(el("span", " " + label("state." + state)));
    return s;
  }

  function verdictBlock(v) {
    const d = el("div", undefined, "verdict-box");
    d.appendChild(el("strong", label("verdict.title") + ": "));
    if (v.verdict) {
      const w = v.verdict;
      d.appendChild(el("span", label(w.decision === "accepted" ? "verdict.accepted" : "verdict.rejected"), "verdict-" + w.decision));
      d.appendChild(
        el("span", " · " + time(w.at) + " · " + label("verdict.at") + " " + label("q.open") + label("state." + w.state) + label("q.close") + ", " + w.accepted + " " + label("of") + " " + w.total),
      );
      if (w.early.next || w.early.prev) d.appendChild(el("div", [w.early.next && label("early.next"), w.early.prev && label("early.prev")].filter(Boolean).join("; "), "early"));
      return d;
    }
    // Кнопки — только когда срок ожидания вышел (ревью К2.3б № 1): «не принято» бывает и до срока.
    if (!v.result || !v.closed) {
      d.appendChild(el("span", label("verdict.wait"), "note"));
      return d;
    }
    for (const decision of ["accepted", "rejected"]) {
      const b = el("button", label(decision === "accepted" ? "verdict.accept" : "verdict.reject"), "verdict-btn");
      b.type = "button";
      b.dataset.key = String(v.key);
      b.dataset.decision = decision;
      b.addEventListener("click", () => send(v.key, decision, d));
      d.appendChild(b);
    }
    return d;
  }

  // Поколение ленты: с вердиктом уходит поколение, при котором страница его показала (ревью К2.3б № 7).
  let epoch = "";

  function send(key, decision, d) {
    fetch("/dash/control/verdict", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ epoch, key, decision }) })
      .then((r) => {
        if (!r.ok) d.appendChild(el("div", label("verdict.failed"), "early"));
      })
      .catch(() => d.appendChild(el("div", label("verdict.failed"), "early")));
  }

  // Рассказ зрителю о случае прогона (Г5.2): заголовок, ход событий словами ленты, существенный момент и названные
  // отсутствия. Все слова приходят с сервера готовыми парами ru/en — экран их только показывает (textContent, инвариант 4)
  // и своих не придумывает; если случая нет, блока нет вовсе.
  function storyBlock(v) {
    const st = v.story && typeof v.story === "object" ? v.story : null;
    if (!st) return null;
    const box2 = el("section", undefined, "story");
    box2.dataset.case = String(st.case || "");
    box2.appendChild(el("h3", txt(st.title), "story-title"));
    const part = (key, items, cls) => {
      if (!items || items.length === 0) return;
      box2.appendChild(el("div", label(key), "story-head"));
      const ul = el("ul", undefined, cls);
      for (const x of items) ul.appendChild(el("li", txt(x)));
      box2.appendChild(ul);
    };
    part("story.events", st.events, "story-events");
    // Существенный момент — выделенной строкой, а не пунктом перечня: зритель должен увидеть именно его.
    box2.appendChild(el("div", label("story.moment"), "story-head"));
    box2.appendChild(el("p", txt(st.moment), "story-moment"));
    part("story.absent", st.absent, "story-absent");
    return box2;
  }

  // Карточка прогона: тело по виду прогона, затем рассказ (одна точка вставки на все ветви — иначе ветвь без паспорта
  // теряла бы блок молча) и, если прогон судится паспортом, блок вердикта.
  function runCard(v) {
    const card = runBody(v);
    // Режим рассказа (Д15) идёт перед блоком особого случая: сначала весь ход прогона, потом — на что смотреть. Обратный
    // порядок заставлял бы зрителя читать вывод раньше событий, из которых он сделан.
    const run = runStoryBlock(v);
    if (run) card.appendChild(run);
    const story = storyBlock(v);
    if (story) card.appendChild(story);
    if (v.result) card.appendChild(verdictBlock(v));
    return card;
  }

  /**
   * Рассказ прогона (Д15): главы по стадиям, в каждой — шаги словами ленты, с участниками и кодом отказа. Все слова
   * приходят с сервера готовыми парами ru/en, экран своих не придумывает (textContent, инвариант 4).
   *
   * Прогон без ключевых шагов блок всё равно получает: пустое место читалось бы как «рассказа нет», тогда как прогон был
   * и в нём просто не случилось ничего ключевого.
   */
  function runStoryBlock(v) {
    const rs = v.runStory && typeof v.runStory === "object" ? v.runStory : null;
    if (!rs) return null;
    const box = el("section", undefined, "run-story");
    box.appendChild(el("h3", label("run_story.title"), "story-head"));
    if (rs.expected) box.appendChild(el("p", label("run_story.expected") + ": " + txt(rs.expected), "rs-expected"));
    else box.appendChild(el("p", label("run_story.unknown"), "rs-expected muted"));
    if (rs.clientAuto) box.appendChild(el("p", label("run_story.auto"), "rs-auto"));
    const steps = Array.isArray(rs.steps) ? rs.steps : [];
    let stage = null;
    let list = null;
    for (const s of steps) {
      // Новая глава — на смену стадии. Возврат в прежнюю стадию даёт вторую главу: так считает и сервер, переставлять
      // события здесь нельзя (`chaptersOf`, run-story.ts).
      if (s.stage !== stage) {
        stage = s.stage;
        box.appendChild(el("h4", label("stage." + s.stage), "rs-stage"));
        list = el("ol", undefined, "rs-steps");
        box.appendChild(list);
      }
      const li = el("li", undefined, "rs-step" + (s.kind && s.kind !== "norm" ? " rs-" + s.kind : ""));
      li.appendChild(el("span", time(s.at) + " ", "muted"));
      li.appendChild(el("span", txt(s.phrase)));
      if (s.code) li.appendChild(el("span", " · " + s.code, "rs-code"));
      if (Array.isArray(s.parties) && s.parties.length > 0) li.appendChild(el("span", " · " + s.parties.join(" → "), "rs-parties"));
      list.appendChild(li);
    }
    // Сколько записей прогона в рассказ не вошло — числом, а не умолчанием: зритель видит, что монитор знает больше.
    const hidden = (Number(rs.recordsTotal) || 0) - steps.length;
    if (hidden > 0) box.appendChild(el("p", label("run_story.hidden") + ": " + hidden, "note muted"));
    return box;
  }

  function runBody(v) {
    const card = el("section", undefined, "run");
    card.dataset.key = String(v.key);
    const head = el("h2", undefined, "run-head");
    // Прогон драйвера нарушителя «ПР» (П-4.1а): «Нарушитель (ПР) — Н-xx» вместо имени метки; код и исход — поля ленты.
    const fault = v.fault && typeof v.fault === "object" ? v.fault : null;
    head.appendChild(el("span", fault ? label("fault.title") + " — " + (fault.test || label("fault.test.missing")) : v.title ? v.title[lang] : v.name));
    card.appendChild(head);
    card.appendChild(el("div", label("started") + ": " + time(v.startedAt) + " · " + label("seq") + " " + v.key, "note"));
    if (!v.result && fault) {
      const out = el("div", label("fault.outcome." + (fault.outcome || "none")) + (fault.code ? " — " + fault.code : ""), "fault-outcome");
      out.dataset.outcome = fault.outcome || "none";
      card.appendChild(out);
      // Пометки раннего запуска — как у прогона с паспортом и в выгрузке ACC-1 (ревью П-4.1а № 5).
      if (v.early && v.early.next) card.appendChild(el("div", label("early.next"), "early"));
      if (v.early && v.early.prev) card.appendChild(el("div", label("early.prev"), "early"));
      return card;
    }
    if (!v.result) {
      card.appendChild(el("div", label("no.passport"), "no-passport"));
      return card;
    }
    const r = v.result;
    const sum = el("div", undefined, "run-sum");
    sum.appendChild(stateBadge(r.state));
    const n = r.state === "waiting" ? label("met") + " " + r.met : label("accepted") + " " + r.accepted;
    sum.appendChild(el("span", " · " + n + " " + label("of") + " " + r.total + " · " + label("deadline") + " " + time(r.deadline)));
    card.appendChild(sum);
    if (v.early.next) card.appendChild(el("div", label("early.next"), "early"));
    if (v.early.prev) card.appendChild(el("div", label("early.prev"), "early"));
    const list = el("ul", undefined, "checks");
    for (const it of r.items) {
      if (it.state === "accepted" || (it.state === "waiting" && it.met)) continue; // принятое и выполненное до срока — свёрнуто
      const li = el("li", undefined, "check check-" + it.state);
      li.appendChild(el("span", it.what[lang]));
      const why = it.reasons.map((x) => label("reason." + x)).join(", ");
      li.appendChild(el("span", " — " + label("state." + it.state) + (why ? " (" + why + ")" : ""), "note"));
      list.appendChild(li);
    }
    if (list.children.length > 0) card.appendChild(list);
    return card;
  }

  function render(runs) {
    while (box.firstChild) box.removeChild(box.firstChild);
    for (let i = runs.length - 1; i >= 0; i--) box.appendChild(runCard(runs[i])); // новые — сверху
    empty.hidden = runs.length > 0;
  }

  const CONN = { open: ["ok", "●"], connecting: ["wait", "◌"], lost: ["lost", "✕"] };
  function setStatus(s) {
    const c = CONN[s] || CONN.connecting;
    status.textContent = label("status." + s);
    statusIcon.textContent = c[1];
    conn.className = "conn conn-" + c[0];
  }

  setStatus("connecting");
  const es = new EventSource("/dash/control/events");
  es.onmessage = (m) => {
    let e;
    try {
      e = JSON.parse(m.data);
    } catch {
      return;
    }
    if (e.type === "runs") {
      epoch = String(e.epoch);
      setStatus("open");
      render(e.runs);
    }
  };
  es.onerror = () => setStatus("lost");
})();

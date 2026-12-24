// Пульт DEMO-2 (П-1.1, модель пульта 1.23): каркас — раскладка «сетка 2×2 / вкладки», разворот одной панели, состояние
// ленты. Панели наполняют следующие кирпичи (П-1.2 и дальше). Данные выводятся только через createElement и
// textContent (инвариант 4): разметка из строк не собирается. Выбор раскладки помнит браузер (localStorage) — только
// удобство зрителя: без хранилища пульт работает так же.
/* global document, window, Element, EventSource, CustomEvent, localStorage, setInterval, setTimeout, URLSearchParams */
"use strict";

(function () {
  const cfg = JSON.parse(document.getElementById("i18n").textContent);
  const L = cfg.labels;
  const PANES = cfg.panes;
  const label = (key) => (Object.prototype.hasOwnProperty.call(L, key) ? L[key] : key);

  const grid = document.getElementById("grid");
  const tabbar = document.getElementById("tabbar");
  const status = document.getElementById("status");
  const statusIcon = document.getElementById("status-icon");
  const statusBox = document.getElementById("conn");

  // ---- раскладка ----
  const STORE = "pult.layout.v1";
  // mode — вид панели «Ход»: board (доска) или graph («График», П-2.2).
  const MODES = ["board", "graph"];
  // ctlView — вид «Контроля» (П-4.2): «Приоритет» или «Все 89».
  const CTL_VIEWS = ["prio", "all"];
  const state = { layout: "grid", max: null, tab: PANES[0], mode: "board", ctlView: "prio" };

  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(STORE) || "null");
      if (v && (v.layout === "grid" || v.layout === "tabs")) state.layout = v.layout;
      if (v && MODES.indexOf(v.mode) >= 0) state.mode = v.mode;
      if (v && CTL_VIEWS.indexOf(v.ctlView) >= 0) state.ctlView = v.ctlView;
      if (v && PANES.indexOf(v.tab) >= 0) state.tab = v.tab;
      if (v && PANES.indexOf(v.max) >= 0) state.max = v.max;
    } catch {
      // Хранилище недоступно (приватное окно, запрет сайта) — раскладка по умолчанию.
    }
  }

  function save() {
    try {
      localStorage.setItem(STORE, JSON.stringify(state));
    } catch {
      // Не сохранилось — не страшно: раскладка — удобство, не данные.
    }
  }

  function render() {
    const tabs = state.layout === "tabs";
    grid.classList.toggle("tabs", tabs);
    grid.classList.toggle("max", !tabs && state.max !== null);
    tabbar.hidden = !tabs;
    for (const b of document.querySelectorAll("[data-layout]")) b.setAttribute("aria-pressed", String(b.dataset.layout === state.layout));
    for (const p of PANES) {
      const pane = document.getElementById("p-" + p);
      pane.classList.toggle("is-tab", tabs && state.tab === p);
      pane.classList.toggle("is-max", !tabs && state.max === p);
      // Кнопка разворота — смена подписи, без aria-pressed (ревью П-1.1 № 2); какая панель — по aria-describedby.
      const btn = pane.querySelector("[data-max]");
      const on = !tabs && state.max === p;
      btn.hidden = tabs;
      btn.textContent = label(on ? "pane.restore" : "pane.maximize");
    }
    for (const t of tabbar.querySelectorAll("[data-tab]")) t.setAttribute("aria-pressed", String(t.dataset.tab === state.tab));
    for (const m of document.querySelectorAll("[data-mode]")) m.setAttribute("aria-pressed", String(m.dataset.mode === state.mode));
    for (const v of document.querySelectorAll("[data-ctl-view]")) v.setAttribute("aria-pressed", String(v.dataset.ctlView === state.ctlView));
  }

  document.addEventListener("click", (ev) => {
    const t = ev.target instanceof Element ? ev.target.closest("button") : null;
    if (!t) return;
    if (t.dataset.layout) {
      state.layout = t.dataset.layout === "tabs" ? "tabs" : "grid";
      state.max = null;
    } else if (t.dataset.max) {
      state.max = state.max === t.dataset.max ? null : t.dataset.max;
    } else if (t.dataset.tab) {
      state.tab = t.dataset.tab;
    } else if (t.dataset.mode && MODES.indexOf(t.dataset.mode) >= 0) {
      state.mode = t.dataset.mode;
      save();
      render();
      renderProc();
      return;
    } else return;
    save();
    render();
  });

  // ---- состояние ленты: значок, цвет и текст (как З7 экрана К1.4) ----
  const CONN = { open: "ok", connecting: "wait", reset: "wait", closed: "lost", screen_offline: "lost", pult_closed: "lost" };
  const CONN_ICON = { ok: "●", wait: "◌", lost: "✕" };

  // Незнакомое состояние источника — нейтральной подписью «подключение», а не служебным ключом (ревью П-1.1 № 7).
  // То же состояние повторно не пишется: onerror при переподключении срабатывает раз в ≈ 3 с, а role="status" диктор
  // объявлял бы по кругу (повторное ревью П-1.1 № 2).
  let shown = null;
  function setStatus(s) {
    if (s === shown) return;
    shown = s;
    const known = Object.prototype.hasOwnProperty.call(CONN, s);
    const st = known ? CONN[s] : "wait";
    status.textContent = label("status." + (known ? s : "connecting"));
    statusIcon.textContent = CONN_ICON[st];
    statusBox.className = "conn conn-" + st;
  }

  // ---- фокус «система → транзакция» (П-1.4): состояние — focus.js, строка крошек — здесь, панели — по событию ----
  // Скрипт фокуса не загрузился — строка фокуса скрыта, остальной пульт работает (ревью П-1.4 № 5).
  const F = window.PultFocus;
  const focusBar = document.getElementById("focusbar");
  const crumbsBox = document.getElementById("crumbs");
  const focusUp = document.getElementById("focus-up");
  let focus = F ? F.initial() : null;

  function renderFocus() {
    if (!F) {
      focusBar.hidden = true;
      return;
    }
    while (crumbsBox.firstChild) crumbsBox.removeChild(crumbsBox.firstChild);
    for (const c of F.crumbs(focus, L)) {
      // Текущая крошка — текст с aria-current="location", переход — только кнопкой выше (ревью П-1.4 № 4).
      const b = document.createElement(c.current ? "span" : "button");
      if (!c.current) b.type = "button";
      b.className = "crumb" + (c.current ? " cur" : "");
      b.dataset.crumb = c.level;
      if (c.current) b.setAttribute("aria-current", "location");
      // Длинный номер обрезается стилем (многоточие), полный — в подсказке (ревью П-1.4 № 8).
      b.textContent = c.label;
      b.title = c.label;
      crumbsBox.appendChild(b);
    }
    focusUp.hidden = focus.level === "system";
    // Связанные панели: каждая получает фокус событием `pult:focus` и сама решает, что показать (П-2 и дальше).
    // Контракт для панели, подключённой позже первого события (ревью П-1.4 № 6): текущее состояние — атрибуты `#grid`
    // `data-focus` (system | tx) и `data-focus-tx` (номер транзакции).
    grid.dataset.focus = focus.level;
    if (focus.tx) grid.dataset.focusTx = focus.tx;
    else delete grid.dataset.focusTx;
    document.dispatchEvent(new CustomEvent("pult:focus", { detail: { level: focus.level, tx: focus.tx } }));
  }

  function setFocus(next) {
    if (next === focus) return;
    focus = next;
    renderFocus();
  }

  // Esc в поле ввода, при наборе через IME и уже обработанный — не фокус пульта (ревью П-1.4 № 1).
  const typing = (t) => t instanceof Element && (t.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])") !== null);

  // Уровень выше по действию человека: кнопка или крошка, на которой стоял фокус клавиатуры, исчезает — фокус клавиатуры
  // переходит на строку фокуса, а не теряется на body (ревью П-1.4 № 3).
  function goUp() {
    const before = focus;
    setFocus(F.up(focus));
    if (focus !== before) focusBar.focus();
  }

  if (F) {
    // Панели ставят фокус на транзакцию событием `pult:select` с номером транзакции (П-2: карточка доски).
    document.addEventListener("pult:select", (ev) => setFocus(F.focusTx(focus, ev.detail && ev.detail.tx)));
    crumbsBox.addEventListener("click", (ev) => {
      const b = ev.target instanceof Element ? ev.target.closest("[data-crumb]") : null;
      if (b && b.dataset.crumb === "system" && b.tagName === "BUTTON") goUp();
    });
    focusUp.addEventListener("click", goUp);
    document.addEventListener("keydown", (ev) => {
      if (ev.key !== "Escape" || ev.defaultPrevented || ev.isComposing || typing(ev.target)) return;
      goUp();
    });
  }

  // ---- доска «Ход по стадиям» (П-2.1, модель 1.23 v1.20) ----
  const lang = cfg.lang;
  // Д16: роли и участники колонок приходят данными из `src/dashboards/parties.ts` — одна таблица на пульт и монитор.
  const PARTIES_CFG = cfg.parties || { roles: [], columns: {} };
  const ROLE_BY_CODE = {};
  for (const r of PARTIES_CFG.roles) ROLE_BY_CODE[r.code] = r;
  const COLUMNS = ["mandate", "select", "cart", "confirmation", "pay", "result", "post", "done"];
  const DONE_SHOWN = 12;
  const procBox = document.getElementById("b-proc");
  let board = null;
  let boardAt = 0;
  // Х1 (Р-1523 В14 (а), П10, П12 — Р-1557): пауза пульта — событие `pult:pause` (`detail.paused`; источник — пробел,
  // `keys.js`). Правило: пауза — «смотреть, не действовать».
  //  - Доска не применяется: «Ход», «Контроль», «Причины» и «Журнал» стоят на последней показанной доске — это один снимок,
  //    иначе на экране были бы две доски разного времени; приходящая копится (только последняя) со временем прихода и после
  //    снятия паузы применяется с ним.
  //  - Часы экрана стоят (`clockNow`): счётчики, «График», порог «Идёт к нарушению» — на момент паузы, при любой перерисовке.
  //  - Кнопки, отправляющие запрос (реакции, «Поломки стенда», «Авто», «Собрать отчёт»), неактивны с пояснением.
  //  - Пометка «пульт на паузе» — у строки статуса. Связь и статус — как обычно.
  let paused = false;
  let pausedAt = 0;
  let pendingBoard = null;
  let pendingAt = 0;
  /** Номер прихода накопленной на паузе доски: по нему она сверяется с `hello` при показе (К1.2). */
  let pendingSeq = 0;
  const clockNow = () => (paused ? pausedAt : Date.now());

  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined && text !== null) e.textContent = String(text);
    if (cls) e.className = cls;
    return e;
  };
  const clock = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString(lang === "ru" ? "ru-RU" : "en-GB");
  };
  // «В стадии N с» — по часам шины на момент пересчёта плюс время, прошедшее у экрана с прихода доски.
  const secondsIn = (since) => {
    const base = Date.parse(board.now) - Date.parse(since);
    return Math.max(0, Math.round((base + (clockNow() - boardAt)) / 1000));
  };
  const stageText = (since) => label("card.in_stage") + " " + secondsIn(since) + " " + label("card.sec");
  const WORST = { norm: "", conflict: " warn", error: " bad", fraud: " bad" };

  function card(c) {
    const b = el("button", undefined, "bcard" + (WORST[c.worst] || "") + (focus && focus.tx === c.id ? " cur" : ""));
    b.type = "button";
    b.dataset.card = c.id;
    b.title = label("card.select_hint");
    const h = el("div", undefined, "bc-h");
    h.appendChild(el("b", c.id, "bc-id"));
    b.appendChild(h);
    if (c.kind === "mandate") b.appendChild(el("div", label("card.mandate"), "bc-k"));
    if (c.linkConflict) b.appendChild(el("div", label("card.conflict"), "bc-w"));
    else if (c.outcome) b.appendChild(el("div", label("outcome." + c.outcome) + (c.code ? " · " + c.code : ""), "bc-o"));
    else if (c.kind === "mandate" && c.column === "done") b.appendChild(el("div", label("outcome.mandate_revoked"), "bc-o"));
    else {
      const t = el("div", stageText(c.since), "bc-t");
      t.dataset.since = c.since;
      b.appendChild(t);
    }
    // Признаки итога (П-3.2а): «оплачено» после отзыва (В5), два списания (R46); операции — при повторе (В6).
    if (c.afterRevoke) b.appendChild(el("div", label("card.after_revoke"), "bc-w"));
    if (c.doubleDebit) b.appendChild(el("div", label("card.double_debit"), "bc-w"));
    // Истёкший запрос подтверждения — пометкой по событию Платформы, не итогом (Х4, ревью П-2.1 № 12).
    if (c.confirmationExpired) b.appendChild(el("div", label("card.confirmation_expired"), "bc-x muted"));
    if (Array.isArray(c.ops))
      b.appendChild(el("div", label("card.ops") + ": " + c.ops.map((o) => o.opRef + " — " + label(o.kind ? "op." + o.kind : "op.none")).join(" · "), "bc-ops"));
    if (c.unconfirmed) b.appendChild(el("div", label("card.unconfirmed"), "bc-w"));
    if (c.pending) b.appendChild(el("div", label("card.pending"), "bc-p"));
    if (c.last) b.appendChild(el("div", clock(c.last.at) + " " + (c.last.phrase[lang] || c.last.phrase.ru), "bc-e"));
    // Полоса участников шага (Д16 п. 2): действующий сейчас выделен классом `cur`. Карточки без маршрута полосы не несут —
    // поля `parties` у них нет, и пустая полоса не рисуется.
    if (c.parties) b.appendChild(partyBand(c.parties));
    return b;
  }

  /** Полоса участников: по участнику на элемент, цвет — классом роли, действующий — отдельным классом. Только
   *  textContent; названия ролей берутся из таблицы ролей страницы, выдумывать их здесь нечем. */
  function partyBand(p) {
    const box = el("div", undefined, "bc-parties");
    box.title = label("band.title");
    for (const code of p.parties) {
      const r = ROLE_BY_CODE[code];
      const one = el("span", code, "party" + (r && r.color ? " party-" + r.color : "") + (code === p.acting ? " cur" : ""));
      one.title = r ? code + " " + r.title : code;
      box.appendChild(one);
    }
    return box;
  }

  // Доска перестраивается только по событию (новая доска, смена фокуса); карточка, на которой стоял фокус клавиатуры,
  // получает его обратно (ревью П-2.1 № 4). Пустая доска — с подсказкой «запустите сюжет» (№ 14).
  function renderBoard() {
    if (!board) return;
    const active = document.activeElement;
    const keep = active && procBox.contains(active) && active.dataset ? active.dataset.card : undefined;
    const wrap = document.createDocumentFragment();
    if (board.cards.length === 0) wrap.appendChild(el("p", label("empty.proc"), "empty"));
    wrap.appendChild(el("p", label("board.note"), "note"));
    const jl = el("div", undefined, "bjumps");
    jl.appendChild(el("span", label("board.jumps") + ": ", "muted"));
    const recent = board.jumps.slice(-6).reverse();
    if (recent.length === 0) jl.appendChild(el("span", label("board.no_jumps"), "muted"));
    for (const j of recent) jl.appendChild(el("span", clock(j.at) + " " + j.id + ": " + label("col." + j.from) + " → " + label("col." + j.to), "bj"));
    wrap.appendChild(jl);
    const grid2 = el("div", undefined, "board");
    for (const k of COLUMNS) {
      let cs = board.cards.filter((c) => c.column === k && pass(c));
      const n = cs.length;
      const col = el("section", undefined, "bcol" + (k === "done" ? " fin" : ""));
      col.dataset.col = k;
      col.appendChild(el("h3", label("col." + k) + " · " + n, "bcol-h"));
      // Полоса участников колонки стадии (Д16 п. 2): все роли, которые на этой стадии участвуют. Действующего здесь нет —
      // колонка не шаг; у пустых колонок (`post`, `done` на стенде) полосы не будет, потому что список пуст.
      const colParties = PARTIES_CFG.columns[k];
      if (Array.isArray(colParties) && colParties.length > 0) col.appendChild(partyBand({ parties: colParties }));
      // «Завершены» — по времени итога, последние сначала (повторное ревью П-2.1 № 4); не больше DONE_SHOWN, остальное —
      // числом. У поручения без покупки итога нет — по первой записи.
      const doneKey = (c) => (typeof c.outcomeSeq === "number" ? c.outcomeSeq : c.order);
      if (k === "done") cs = cs.slice().sort((a, b) => doneKey(b) - doneKey(a)).slice(0, DONE_SHOWN);
      for (const c of cs) col.appendChild(card(c));
      if (n > cs.length) col.appendChild(el("p", label("board.more") + " " + (n - cs.length), "muted"));
      grid2.appendChild(col);
    }
    wrap.appendChild(grid2);
    while (procBox.firstChild) procBox.removeChild(procBox.firstChild);
    procBox.appendChild(wrap);
    if (keep !== undefined) {
      for (const b of procBox.querySelectorAll("[data-card]")) {
        if (b.dataset.card === keep) {
          b.focus();
          break;
        }
      }
    }
  }

  // Выбор карточки — фокус на транзакцию (событие `pult:select`, П-1.4). Мышь — по нажатию (`pointerdown`): доска могла
  // перестроиться до отпускания, и `click` ушёл бы общему предку (повторное ревью П-2.1 № 3); клавиатура — по `click`
  // (Enter, пробел). Повторный выбор той же карточки — то же состояние фокуса, без лишней перерисовки (П-1.4 № 2).
  const select = (ev) => {
    const b = ev.target instanceof Element ? ev.target.closest("[data-card]") : null;
    if (b) document.dispatchEvent(new CustomEvent("pult:select", { detail: { tx: b.dataset.card } }));
  };
  procBox.addEventListener("pointerdown", select);
  procBox.addEventListener("click", select);

  // ---- «График» (П-2.2, модель 1.23 `renderGraph`): строки — транзакции, отрезки стадий по времени, «сейчас» ----
  // Узлы строятся по событию (новая доска, смена фокуса, смена вида); раз в секунду — только положения (layoutGraph):
  // отрезок, идущий до «сейчас», растёт, узлы и фокус клавиатуры не пересоздаются.
  const nowMs = () => Date.parse(board.now) + (clockNow() - boardAt);

  function renderGraph() {
    if (!board) return;
    const byId = new Map(board.cards.map((c) => [c.id, c]));
    const rows = (board.graph && Array.isArray(board.graph.rows) ? board.graph.rows : []).filter((r) => pass(byId.get(r.id)));
    const active = document.activeElement;
    const keep = active && procBox.contains(active) && active.dataset ? active.dataset.card : undefined;
    const wrap = document.createDocumentFragment();
    if (rows.length === 0) wrap.appendChild(el("p", label("empty.proc"), "empty"));
    wrap.appendChild(el("p", label("graph.note"), "note"));
    const legend = el("div", undefined, "glegend");
    legend.appendChild(el("span", label("graph.legend") + ": ", "muted"));
    for (const k of COLUMNS) {
      const it = el("span", label("col." + k), "gl col-" + k);
      legend.appendChild(it);
    }
    wrap.appendChild(legend);
    const g = el("div", undefined, "graph");
    const axis = el("div", undefined, "gaxis");
    axis.appendChild(el("span", "", "gax-start"));
    axis.appendChild(el("span", label("graph.now"), "gax-now"));
    g.appendChild(axis);
    for (const r of rows) {
      const row = el("button", undefined, "grow" + (focus && focus.tx === r.id ? " cur" : ""));
      row.type = "button";
      row.dataset.card = r.id;
      const lastSeg = r.segs[r.segs.length - 1];
      if (lastSeg && lastSeg.col === "done") row.dataset.done = "1";
      const name = el("span", r.id, "gname");
      // Пометки строки (П-3.2а): «оплачено» после отзыва (В5), два списания (R46) — строкой под номером, в ячейке имени.
      if (r.afterRevoke) name.appendChild(el("span", label("card.after_revoke"), "gflag"));
      if (r.doubleDebit) name.appendChild(el("span", label("card.double_debit"), "gflag"));
      row.appendChild(name);
      const track = el("span", undefined, "gtrack");
      for (const sg of r.segs) {
        const s = el("span", undefined, "seg col-" + sg.col);
        s.dataset.from = sg.from;
        if (sg.to) s.dataset.to = sg.to;
        s.title = label("col." + sg.col);
        track.appendChild(s);
      }
      for (const mk of r.marks) {
        const m = el("span", undefined, "gmark k-" + mk.kind);
        m.dataset.at = mk.at;
        m.title = label("mark." + mk.kind);
        track.appendChild(m);
      }
      track.appendChild(el("span", undefined, "gnow"));
      row.appendChild(track);
      g.appendChild(row);
    }
    wrap.appendChild(g);
    while (procBox.firstChild) procBox.removeChild(procBox.firstChild);
    procBox.appendChild(wrap);
    layoutGraph();
    if (keep !== undefined) {
      for (const b of procBox.querySelectorAll("[data-card]")) {
        if (b.dataset.card === keep) {
          b.focus();
          break;
        }
      }
    }
  }

  /** Положения отрезков и меток в процентах ширины дорожки. Шкала — от начала самой ранней незавершённой строки (нет
   *  таких — самой ранней строки) до «сейчас», но не дальше GRAPH_WINDOW_MS назад: давние строки и открытые «Завершены»
   *  не сжимают идущие покупки; ранние отрезки обрезаются у левого края (ревью П-2.2 № 2). */
  const GRAPH_WINDOW_MS = 10 * 60 * 1000;
  function layoutGraph() {
    if (!board) return;
    const segs = procBox.querySelectorAll(".seg");
    const marksEls = procBox.querySelectorAll(".gmark");
    if (segs.length === 0 && marksEls.length === 0) return;
    const end = nowMs();
    const rowStart = (row) => {
      const first = row.querySelector(".seg");
      return first ? Date.parse(first.dataset.from) : end;
    };
    const rowsEls = procBox.querySelectorAll(".grow");
    const open = Array.prototype.filter.call(rowsEls, (r) => !r.dataset.done);
    const pool = open.length > 0 ? open : Array.prototype.slice.call(rowsEls);
    let start = end;
    for (const r of pool) start = Math.min(start, rowStart(r));
    start = Math.max(start, end - GRAPH_WINDOW_MS);
    const span = Math.max(1000, end - start);
    const pct = (t) => Math.max(0, Math.min(100, ((t - start) / span) * 100));
    for (const s of segs) {
      const a = pct(Date.parse(s.dataset.from));
      const b = s.dataset.to ? pct(Date.parse(s.dataset.to)) : 100;
      s.style.left = a + "%";
      // Отрезок целиком левее шкалы — нулевой ширины (обрезан), иначе не уже 0,5 % (см. «Открыто», П-9: № 4).
      s.style.width = (b <= 0 ? 0 : Math.max(0.5, b - a)) + "%";
    }
    for (const m of marksEls) m.style.left = pct(Date.parse(m.dataset.at)) + "%";
    const st = procBox.querySelector(".gax-start");
    if (st) st.textContent = clock(new Date(start).toISOString());
  }

  // ---- разрезы (П-2.3, модель 1.23 `buildFilters`): стадия, продавец, тип, поручения без покупки ----
  // Один фильтр на доску и «График»; строка «Графика» проверяется по карточке с тем же номером. Разрез — удобство
  // зрителя: данные не меняются, число скрытых показано.
  const cutStage = document.getElementById("cut-stage");
  const cutMerchant = document.getElementById("cut-merchant");
  const cutMandates = document.getElementById("cut-mandates");
  const cutHidden = document.getElementById("cut-hidden");
  const cut = { stage: "", merchant: "", kinds: { norm: true, conflict: true, error: true, fraud: true }, mandates: true };

  function pass(c) {
    if (!c) return true;
    if (cut.stage && c.column !== cut.stage) return false;
    // Продавцов у транзакции может быть несколько (конфликт звеньев) — видна в разрезе любого своего (ревью П-2.3 № 4).
    if (cut.merchant && !(Array.isArray(c.merchantIds) && c.merchantIds.indexOf(cut.merchant) >= 0)) return false;
    if (cut.kinds[c.worst] === false) return false;
    if (!cut.mandates && c.kind === "mandate") return false;
    return true;
  }

  /** Список продавцов — по карточкам доски; обновляется на месте, выбранный остаётся (даже если ушёл с доски). */
  function syncMerchants() {
    if (!cutMerchant || !board) return;
    const all = [];
    for (const c of board.cards) if (Array.isArray(c.merchantIds)) for (const m of c.merchantIds) if (typeof m === "string") all.push(m);
    const ids = Array.from(new Set(all)).sort();
    if (cut.merchant && ids.indexOf(cut.merchant) < 0) ids.push(cut.merchant);
    const have = Array.prototype.slice.call(cutMerchant.querySelectorAll("option")).map((o) => o.getAttribute("value"));
    for (const id of ids) {
      if (have.indexOf(id) >= 0) continue;
      const o = document.createElement("option");
      o.setAttribute("value", id);
      o.textContent = id;
      cutMerchant.appendChild(o);
    }
  }

  function renderProc() {
    const all = board ? board.cards : [];
    const shown = all.filter(pass);
    if (cutHidden) cutHidden.textContent = all.length > shown.length ? label("cut.hidden") + ": " + (all.length - shown.length) : "";
    if (state.mode === "graph") renderGraph();
    else renderBoard();
  }

  // Нет хотя бы одного поля разрезов — разрезы не подключаются, пульт работает без них (ревью П-2.3 № 5).
  const cutReset = document.getElementById("cut-reset");
  if (cutStage && cutMerchant && cutMandates && cutReset) {
    cutStage.addEventListener("change", () => {
      cut.stage = cutStage.value;
      renderProc();
    });
    cutMerchant.addEventListener("change", () => {
      cut.merchant = cutMerchant.value;
      renderProc();
    });
    cutMandates.addEventListener("change", () => {
      cut.mandates = cutMandates.checked;
      renderProc();
    });
    for (const b of document.querySelectorAll("[data-cut-kind]")) {
      b.addEventListener("click", () => {
        const k = b.dataset.cutKind;
        cut.kinds[k] = !cut.kinds[k];
        b.setAttribute("aria-pressed", String(cut.kinds[k]));
        renderProc();
      });
    }
    cutReset.addEventListener("click", () => {
      cut.stage = "";
      cut.merchant = "";
      cut.mandates = true;
      for (const k of Object.keys(cut.kinds)) cut.kinds[k] = true;
      cutStage.value = "";
      cutMerchant.value = "";
      cutMandates.checked = true;
      for (const b of document.querySelectorAll("[data-cut-kind]")) b.setAttribute("aria-pressed", "true");
      renderProc();
    });
  }

  // ---- «Контроль» (П-4.1): паспорта по правилу паспорта, «Идёт к нарушению», «В работе сейчас» ----
  // Порог «Идёт к нарушению» применяет экран по «сейчас» (часы шины + время у экрана): строка появляется и без новой
  // записи. «Операция без шага агента — возможно, чужая операция» — предположение, не паспорт (условие Р-1478).
  const ctlBox = document.getElementById("b-ctl");
  const txt = (t) => (t && typeof t === "object" ? t[lang === "en" ? "en" : "ru"] || t.ru || "" : "");
  const subj = (s) => label("subj." + s);
  let ctlDueKey = "";
  // Х2 (ревью П-4.2 № 3; ответ чата #issuecomment-6878753358): «Контроль» строится заново на каждой доске, но в документ
  // попадает, только если его разметка отличается от показанной. Доска, пришедшая между нажатием и отпусканием, не уносит
  // кнопку из-под курсора, если «Контроль» не изменился; изменился — кнопки новые, а прежняя (вне документа) запрос не шлёт.
  // Флага удержания нет — залипать нечему (отклонено: удержание `ctlHeld` — залипание давало действие по невидимой доске).
  let ctlShown = "";
  /** Бегущие значения «Контроля»: класс элемента → текст на «сейчас». Это **единственный** перечень: по нему таймер раз в
   *  секунду переписывает текст (`setInterval` ниже), и только эти элементы не входят в сравнение разметки (`markupKey`).
   *  Новый бегущий элемент — строка здесь; осмысленный элемент сюда не попадает (его изменение было бы пропущено, и кнопка
   *  ушла бы по устаревшей доске). Функции — по `since` элемента. */
  const CTL_TICKING = {
    "wait-s": (since) => waitSeconds(since) + " " + label("card.sec"),
    "active-t": (since) => stageText(since),
  };
  /** Переписать бегущие значения показанного «Контроля» на «сейчас» — таймером и при пропущенной перестройке. */
  function tickCtl() {
    if (!ctlBox) return;
    for (const [cls, text] of Object.entries(CTL_TICKING)) for (const s of ctlBox.querySelectorAll("." + cls)) s.textContent = text(s.dataset.since);
  }
  /** Разметка поддерева без бегущих значений: тег, атрибуты по имени, текст. Одна функция и для документа, и для
   *  подменённого DOM в тестах: у узлов браузера — `childNodes` с текстовыми узлами, у подменённого — свой текст и `children`. */
  function markupKey(n) {
    if (n.nodeType === 3) return JSON.stringify(n.nodeValue);
    const cls = typeof n.className === "string" ? n.className.split(/\s+/) : [];
    const attrs = [];
    for (const a of n.attributes || []) attrs.push(JSON.stringify(Array.isArray(a) ? a : [a.name, a.value]));
    attrs.sort();
    const head = "<" + (n.tagName || "") + " " + attrs.join(" ") + ">";
    if (cls.some((c) => Object.prototype.hasOwnProperty.call(CTL_TICKING, c))) return head + "~";
    if (n.childNodes) return head + Array.from(n.childNodes).map(markupKey).join("") + "</>";
    const kids = Array.from(n.children || []);
    const all = n.textContent || "";
    const own = all.slice(0, all.length - kids.map((k) => k.textContent || "").join("").length);
    return head + JSON.stringify(own) + kids.map(markupKey).join("") + "</>";
  }
  const dueWaits = () => {
    const c = board && board.control;
    if (!c || !Array.isArray(c.waits)) return [];
    const now = nowMs();
    return c.waits.filter((w) => now - Date.parse(w.since) >= c.waitMs);
  };
  // Ключ набора строк: два запроса подтверждения одной транзакции различаются номером (ревью П-4.1 № 9).
  const dueKey = (ws) => ws.map((w) => w.kind + ":" + w.obj + ":" + (w.confirmationId || "")).join("|");
  const waitSeconds = (since) => Math.max(0, Math.round((nowMs() - Date.parse(since)) / 1000));

  // ---- «Условия» (П-4.2, модель 1.23 `nodeTiles`, `sectLights`, `list89`): «Приоритет» и «Все 89» ----
  // Справочник 89 правил — данными страницы (`#rules89`), статусы — только из `board.conditions` (движок, инвариант 2): экран
  // статус не считает. «Внимание» у сектора — признак экрана по строкам «Идёт к нарушению» за порогом: значок, цвет сектора
  // от него не меняется (уточнение 3 к плану П-4.2). Панель инструментов «Все 89» (поиск, зоны, сектор) строится один раз —
  // перестройка по новой доске не трогает поле поиска; перестраивается только тело.
  let R89 = null;
  try {
    R89 = JSON.parse(document.getElementById("rules89").textContent);
  } catch {
    R89 = null; // справочника нет — «Контроль» без «Условий», как в П-4.1
  }
  const cv = { q: "", zone: "", sector: "", open: "", groups: {} };
  const ctlBar = el("div", undefined, "cv-bar");
  const allBar = el("div", undefined, "c89bar");
  const ctlBody = el("div", undefined, "ctl-body");
  const qInput = el("input");
  const secChip = el("button", undefined, "cv-sec");
  const countsEl = el("span", undefined, "muted c89-count");
  const has = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);
  const stName = (s) => (R89 && has(R89.statuses, s) ? R89.statuses[s] : String(s));
  if (ctlBox) {
    if (R89) {
      ctlBar.setAttribute("role", "group");
      ctlBar.setAttribute("aria-label", label("cv.label"));
      ctlBar.appendChild(el("span", label("cv.label") + ": ", "muted"));
      for (const v of CTL_VIEWS) {
        const b = el("button", label("cv." + v));
        b.type = "button";
        b.dataset.ctlView = v;
        ctlBar.appendChild(b);
      }
      qInput.type = "search";
      qInput.setAttribute("aria-label", label("cv.search"));
      qInput.setAttribute("placeholder", label("cv.search"));
      allBar.appendChild(qInput);
      const zones = el("span", label("cv.zone") + ": ", "cv-zones");
      for (const z of [{ id: "", name: label("cv.zone.all") }].concat(R89.zones)) {
        const b = el("button", z.name, "chip" + (z.id ? " z-" + z.id : ""));
        b.type = "button";
        b.dataset.zone = z.id;
        zones.appendChild(b);
      }
      allBar.appendChild(zones);
      secChip.type = "button";
      secChip.dataset.sectorClear = "1";
      secChip.title = label("cv.sector.clear");
      secChip.hidden = true;
      allBar.appendChild(secChip);
      allBar.appendChild(countsEl);
      allBar.hidden = true;
      qInput.addEventListener("input", () => {
        cv.q = qInput.value;
        cv.groups = {};
        renderCtl();
      });
    }
    while (ctlBox.firstChild) ctlBody.appendChild(ctlBox.firstChild);
    if (R89) ctlBox.appendChild(ctlBar);
    if (R89) ctlBox.appendChild(allBar);
    ctlBox.appendChild(ctlBody);
  }

  /** Плитки узлов У1–У5: статус узла, объекты с «нарушено» / «сработало», пометки, правила и условия, «к нарушению». */
  function renderNodes(wrap, C) {
    wrap.appendChild(el("h3", label("cv.nodes"), "ctl-h"));
    const box = el("div", undefined, "tiles");
    for (const n of R89.nodes) {
      const t = (Array.isArray(C.nodes) ? C.nodes : []).find((x) => x && x.id === n.id);
      // Узла нет в данных движка — статуса нет («—»), экран его не подставляет (ревью П-4.2 № 6).
      const st = t ? t.status : null;
      const hit = st === "bad" || st === "fired";
      const objs = t && Array.isArray(t.objs) ? t.objs : [];
      const where = objs.slice();
      // Часть записью системы (П-3.2г) — «система», одна или рядом с объектами (уточнение 1; ревью П-4.2 № 2).
      if (hit && (t.system || objs.length === 0)) where.push(label("cv.node.system"));
      const tile = el("div", undefined, "tile st-" + (st || "none"));
      tile.dataset.node = n.id;
      tile.appendChild(el("div", n.id + " " + n.name, "tl-h"));
      tile.appendChild(el("div", (st ? stName(st) : "—") + (hit ? " · " + label("cv.node.at") + ": " + where.join(" · ") : ""), "tl-s"));
      for (const nt of (t && Array.isArray(t.notes) ? t.notes : [])) tile.appendChild(el("div", has(R89.notes, nt) ? R89.notes[nt] : String(nt), "tl-n"));
      tile.appendChild(el("div", label("cv.node.rules") + " " + n.rules.join(", ") + " · " + label("cv.node.conds") + " " + n.conds.join(", "), "tl-r muted"));
      // Кнопка — только у «нарушено»: сработавшая защита — не нарушение, кнопки нет (ревью П-4.2 № 1, Р-1505).
      if (st === "bad") {
        const noTx = objs.length === 0;
        const b = el("button", label(noTx ? "cv.node.no_tx" : "cv.node.go"), "tl-go");
        b.type = "button";
        if (noTx) b.setAttribute("disabled", "");
        else b.dataset.go = String(objs[0]);
        tile.appendChild(b);
      }
      box.appendChild(tile);
    }
    wrap.appendChild(box);
  }

  /** Светофоры секторов: статус — из движка; «внимание» — значком по строкам «Идёт к нарушению» за порогом. */
  function renderSectors(wrap, C, due) {
    wrap.appendChild(el("h3", label("cv.sectors"), "ctl-h"));
    const box = el("div", undefined, "sects");
    for (const s of R89.sectors) {
      const l = (Array.isArray(C.sectors) ? C.sectors : []).find((x) => x && x.id === s.id);
      const st = l ? l.status : null;
      const b = el("button", undefined, "sect st-" + (st || "none"));
      b.type = "button";
      b.dataset.sector = s.id;
      b.title = label("cv.sector.hint");
      b.appendChild(el("i", undefined, "dot"));
      b.appendChild(el("span", s.name));
      b.appendChild(el("span", " · " + (st ? stName(st) : "—"), "muted"));
      const att = due.filter((w) => w.cond && s.conds.indexOf(w.cond) >= 0).length;
      if (att > 0) b.appendChild(el("span", " ⚑ " + label("cv.attention") + ": " + att, "sect-att"));
      box.appendChild(b);
    }
    wrap.appendChild(box);
  }

  const ruleMatch = (r, q) =>
    r.id.toLowerCase().indexOf(q) >= 0 ||
    r.conds.some((c) => c.toLowerCase().indexOf(q) >= 0) ||
    r.text.rule.toLowerCase().indexOf(q) >= 0 ||
    r.text.evidence.toLowerCase().indexOf(q) >= 0;

  function ruleCard(r) {
    const d = el("dl", undefined, "c89card");
    d.dataset.card89 = r.id;
    const add = (k, v) => {
      if (v === undefined || v === null || v === "") return;
      d.appendChild(el("dt", label("cv.card." + k)));
      d.appendChild(el("dd", String(v)));
    };
    const node = r.node ? R89.nodes.find((n) => n.id === r.node) : undefined;
    const sector = r.sector ? R89.sectors.find((s) => s.id === r.sector) : undefined;
    add("who", r.text.who);
    add("evidence", r.text.evidence);
    add("owner", r.owner);
    add("kind", r.kind);
    add("control", r.control);
    add("conds", r.conds.join(", "));
    add("node", node ? node.id + " " + node.name : undefined);
    add("sector", sector ? sector.name : undefined);
    // Точка контроля — с названием на языке экрана, не голым кодом (Х4, ревью П-4.2 № 7).
    add("point", r.point ? pointName(r.point) : undefined);
    add("coverage", r.coverage);
    add("score", r.v + " × " + r.c + " = " + r.score);
    add("why_vuln", r.text.whyVuln);
    add("why_crit", r.text.whyCrit);
    return d;
  }

  /** «Все 89»: поиск, зона, сектор; группы А–Р; строка — статус из движка, номер, зона с баллом, формулировка. */
  function renderAll(wrap, C) {
    const counts = C && C.counts ? C.counts : null;
    countsEl.textContent = counts
      ? label("cv.counts") + ": " + Object.keys(R89.statuses).filter((k) => counts[k] > 0).map((k) => stName(k) + " " + counts[k]).join(" · ")
      : label("cv.no_data");
    for (const b of allBar.querySelectorAll("[data-zone]")) b.setAttribute("aria-pressed", String(b.dataset.zone === cv.zone));
    const sec = cv.sector ? R89.sectors.find((s) => s.id === cv.sector) : undefined;
    secChip.hidden = !sec;
    secChip.textContent = sec ? label("cv.sector") + ": " + sec.name + " ×" : "";
    const q = cv.q.trim().toLowerCase();
    const rows = R89.rules.filter((r) => (!cv.zone || r.zone === cv.zone) && (!cv.sector || r.sector === cv.sector) && (!q || ruleMatch(r, q)));
    const stOf = (r) => (C && C.rules && has(C.rules, r.id) ? C.rules[r.id] : undefined);
    const zoneName = (z) => {
      const x = R89.zones.find((y) => y.id === z);
      return x ? x.name : z;
    };
    for (const g of R89.groups) {
      const gr = rows.filter((r) => r.group === g.id);
      if (gr.length === 0) continue;
      const nb = gr.filter((r) => stOf(r) === "bad").length;
      const auto = Boolean(q || cv.zone || cv.sector || nb > 0 || gr.some((r) => r.id === cv.open));
      const open = has(cv.groups, g.id) ? cv.groups[g.id] : auto;
      const box = el("section", undefined, "cgroup");
      const h = el("button", g.id + ". " + g.name + " · " + gr.length + (nb > 0 ? " · " + label("cv.group.bad") + " " + nb : ""), "cg-h");
      h.type = "button";
      h.dataset.group = g.id;
      h.setAttribute("aria-expanded", String(open));
      box.appendChild(h);
      if (open) {
        for (const r of gr) {
          const s = stOf(r);
          const row = el("button", undefined, "r89 z-" + r.zone + (s === "bad" ? " bad" : "") + (cv.open === r.id ? " open" : ""));
          row.type = "button";
          row.dataset.rule = r.id;
          row.setAttribute("aria-expanded", String(cv.open === r.id));
          row.appendChild(el("span", s ? stName(s) : "—", "s89 st-" + (s || "none")));
          row.appendChild(el("span", r.id, "cid"));
          row.appendChild(el("span", zoneName(r.zone) + " " + r.score, "zb z-" + r.zone));
          row.appendChild(el("span", r.text.rule + (r.enLater ? " (" + R89.enLater + ")" : ""), "cru"));
          box.appendChild(row);
          if (cv.open === r.id) box.appendChild(ruleCard(r));
        }
      }
      wrap.appendChild(box);
    }
    if (rows.length === 0) wrap.appendChild(el("p", label("cv.empty"), "muted"));
  }

  const FOCUS_KEYS = ["rule", "group", "go", "sector"];
  function renderCtl() {
    if (!ctlBox || !board || !board.control) return;
    const view = R89 ? state.ctlView : "prio";
    for (const b of ctlBar.querySelectorAll("[data-ctl-view]")) b.setAttribute("aria-pressed", String(b.dataset.ctlView === view));
    allBar.hidden = view !== "all";
    // Кнопка, на которой стоял фокус клавиатуры, получает его обратно после перестройки (как карточка доски).
    const active = document.activeElement;
    const keepKey = active && ctlBody.contains(active) && active.dataset ? FOCUS_KEYS.find((k) => active.dataset[k] !== undefined) : undefined;
    const keepVal = keepKey ? active.dataset[keepKey] : undefined;
    // Кнопка реакции с фокусом клавиатуры (Х4; повторное ревью Х2 № 3): после перестройки — на ту же кнопку, а при
    // начатом отзыве — на «Отмена», не на «Да, отозвать»: двойной Enter не отзывает мимо двух шагов (В4).
    const keepAct = active && ctlBody.contains(active) && active.dataset && active.dataset.actKey !== undefined ? active.dataset.actKey : undefined;
    // Строка (покупка), в которой стоял фокус: при одном поручении на двух покупках `actKey` у кнопок одинаков (Х4а № 8).
    const keepObj = keepAct !== undefined ? active.dataset.actObj : undefined;
    const wrap = document.createDocumentFragment();
    const due = dueWaits();
    ctlDueKey = dueKey(due);
    ctlStatus(wrap, due);
    if (view === "all") renderAll(wrap, board.conditions);
    else renderPrio(wrap, due);
    // Х2: разметка та же — показанное тело остаётся (узлы, кнопки, фокус), секунды ведёт таймер.
    const key = view + "|" + markupKey(wrap);
    if (key === ctlShown && ctlBody.firstChild) {
      tickCtl();
      return;
    }
    ctlShown = key;
    while (ctlBody.firstChild) ctlBody.removeChild(ctlBody.firstChild);
    ctlBody.appendChild(wrap);
    if (keepKey) {
      for (const b of ctlBody.querySelectorAll("[data-" + keepKey + "]")) {
        if (b.dataset[keepKey] === keepVal) {
          b.focus();
          break;
        }
      }
    }
    if (keepAct !== undefined) {
      const target = actFocusTarget(keepAct, keepObj);
      if (target) target.focus();
    }
  }

  if (ctlBox) {
    // Переходы «Условий». «К нарушению» — фокус на транзакцию (`pult:select`), и по нажатию мыши: «Контроль» с изменившейся
    // разметкой мог перестроиться до отпускания (как у карточки доски); повторный выбор той же транзакции — без перерисовки
    // (П-1.4 № 2).
    ctlBox.addEventListener("pointerdown", (ev) => {
      const b = ev.target instanceof Element ? ev.target.closest("[data-go]") : null;
      if (b) document.dispatchEvent(new CustomEvent("pult:select", { detail: { tx: b.dataset.go } }));
    });
    ctlBox.addEventListener("click", (ev) => {
      const b = ev.target instanceof Element ? ev.target.closest("button") : null;
      if (!b || !ctlBox.contains(b) || b.hasAttribute("disabled")) return;
      const d = b.dataset;
      // Кнопки реакции (П-8.1): отзыв — второй шаг только кнопкой «Да, отозвать» (В4); «Отмена» — без запроса.
      if (d.actCancel !== undefined) {
        actState.pending = "";
        renderCtl();
        return;
      }
      if (d.act !== undefined) {
        if (d.act === "revoke" && d.second === undefined) {
          actState.pending = d.actKey;
          renderCtl();
          return;
        }
        actState.pending = "";
        sendAct(d.act, d.params || "", d.actKey);
        return;
      }
      if (d.ctlView !== undefined) {
        if (CTL_VIEWS.indexOf(d.ctlView) < 0) return;
        state.ctlView = d.ctlView;
        save();
      } else if (d.zone !== undefined) {
        cv.zone = d.zone;
        cv.groups = {};
      } else if (d.sectorClear !== undefined) {
        cv.sector = "";
        cv.groups = {};
      } else if (d.sector !== undefined) {
        // Щелчок по сектору — «Все 89» с правилами этого сектора (поле справочника, а не поиск по тексту).
        cv.sector = d.sector;
        cv.zone = "";
        cv.q = "";
        qInput.value = "";
        cv.groups = {};
        state.ctlView = "all";
        save();
      } else if (d.group !== undefined) {
        cv.groups[d.group] = b.getAttribute("aria-expanded") !== "true";
      } else if (d.rule !== undefined) {
        cv.open = cv.open === d.rule ? "" : d.rule;
      } else if (d.go !== undefined) {
        document.dispatchEvent(new CustomEvent("pult:select", { detail: { tx: d.go } }));
        return;
      } else return;
      renderCtl();
    });
  }

  // ---- кнопки реакции (П-8.1; модель «Кнопки реакции» v1.0, Р-1526, Р-1527) ----
  // Только в режиме показа или сбоев (`cfg.actions`, В2): иначе экран прежний. Ответ стенда — как есть: «отказано» с кодом,
  // не «сделано» (инвариант 2). У R08 / R18 «Напомнить» — запись «напомнено» без стенда (В1 (а)). Отзыв — в два шага (В4):
  // первое нажатие запрос не шлёт. «Повторить уведомление» — неактивна, «на стенде нет» (В3).
  const ACTIONS = cfg.actions === true;
  const actState = { pending: "", results: {} };
  const VIOLATOR = { agent: "AGENT", merchant: "MERCHANT", bank: "BANK", platform: "PLATFORM", operator: "OPERATOR" };
  /** Кнопка того же действия, на которую возвращается клавиатурный фокус. Одно правило на оба случая возврата — после
   *  перестройки «Контроля» (Х4а № 8, К1.5) и после снятия паузы (Х4а № 9, К1.6): два места с одним правилом разошлись бы
   *  молча, и разошлась бы именно привязка фокуса к В4 (ревью К1.6 № 3).
   *  - Только своя строка (`data-act-obj`): кнопка соседней покупки выглядит так же, и действие ушло бы по другой покупке;
   *    своей строки на экране нет (покупка ушла, конфликт звеньев погасил кнопки — Р-1542) — цели нет, фокус не ставим.
   *  - У кнопок, где объект уже в ключе («Напомнить клиенту», «Передать на разбор»), признака строки нет: такая кнопка одна.
   *  - При начатом отзыве цель — «Отмена», иначе первый шаг: «Да, отозвать» под Enter не попадает (В4). Это же правило
   *    страхует возврат после паузы, если пауза когда-нибудь перестанет снимать начатый отзыв (Х1 № 7). */
  function actFocusTarget(key, obj) {
    const all = Array.from(ctlBody.querySelectorAll("button[data-act-key]")).filter((b) => b.dataset.actKey === key && !b.hasAttribute("disabled"));
    const same = obj !== undefined ? all.filter((b) => b.dataset.actObj === obj) : all;
    return actState.pending === key
      ? same.find((b) => b.dataset.actCancel !== undefined)
      : same.find((b) => b.dataset.second === undefined && b.dataset.actCancel === undefined);
  }
  function actButton(key, text, act, params, cls) {
    // П12: на паузе кнопка реакции неактивна с пояснением — запрос по замороженной доске не уходит.
    if (paused) return disabledButton(text, label("act.paused"));
    const b = el("button", text, "act-btn" + (cls ? " " + cls : ""));
    b.type = "button";
    b.dataset.act = act;
    b.dataset.actKey = key;
    b.dataset.params = new URLSearchParams(params).toString();
    return b;
  }
  function disabledButton(text, note) {
    const box = el("span", undefined, "act-off");
    const b = el("button", text, "act-btn");
    b.type = "button";
    b.setAttribute("disabled", "");
    box.appendChild(b);
    box.appendChild(el("span", " " + note, "muted"));
    return box;
  }
  function describeReaction(x) {
    if (!x || typeof x !== "object") return label("act.failed");
    // 500 маршрута — сбой, а не отказ стенда (ревью Б1 № 2).
    if (x.error === "ACTION_FAILED") return label("act.failed_internal") + " · " + x.error;
    if (typeof x.error === "string") return label("act.refused") + " · " + x.error;
    if (x.outcome === "noted") return label("act.noted");
    const r = x.result && typeof x.result === "object" ? x.result : {};
    // Напоминание без продления (стенд уже продлевал срок): не «сделано», а отдельный итог (ревью П-8.1 № 5).
    if (x.outcome === "done" && r.extended === false) return label("act.not_extended") + " " + (typeof r.expiresAt === "string" ? clock(r.expiresAt) : "—");
    // Сбой адаптера — «не удалось», а не «отказано» стендом (Б1, ревью П-8.1 № 4).
    const parts = [label(x.outcome === "done" ? "act.done" : r.failed === true ? "act.failed_internal" : "act.refused")];
    if (typeof r.status === "number") parts.push(String(r.status));
    if (typeof r.code === "string") parts.push(r.code);
    // Запись стенда по действию — номер и время (ревью П-8.1 № 6).
    if (typeof r.recordSeq === "number") parts.push(label("act.link.record") + " " + r.recordSeq + (typeof r.recordAt === "string" ? " (" + clock(r.recordAt) + ")" : ""));
    if (typeof r.expiresAt === "string" && r.extended) parts.push(label("act.extended") + " " + clock(r.expiresAt));
    if (Array.isArray(r.rejected) && r.rejected.length > 0) parts.push(label("act.closed") + ": " + r.rejected.join(", "));
    return parts.join(" · ");
  }
  /** Запись протокола стенда, связанная с реакцией (П-8.2): номер журнала стенда и что записано; журнала нет — так и сказано. */
  function linkText(link) {
    if (!link || typeof link !== "object") return "";
    // Код записи стенда — словами из словаря (ревью П-8.2 № 5); незнакомый код — сам код, без имени ключа словаря.
    if (link.state === "linked") {
      const k = "act.what." + link.what;
      return " · " + label("act.link.record") + " " + link.seq + " (" + (Object.prototype.hasOwnProperty.call(L, k) ? L[k] : link.what) + ")";
    }
    if (link.state === "unavailable" || link.state === "not_found" || link.state === "pending" || link.state === "unknown") return " · " + label("act.link." + link.state);
    return "";
  }
  /** Поле разбора по типу номера на пульте (ревью П-8.1 № 1; повторное № 1): `cart:` — поручение корзины (транзакция с
   *  конфликтом звеньев, первое звено — корзина), `order:` — номер заказа, `op:` — операция, `confirmation:` — запрос
   *  подтверждения, иначе — поручение; префикс пульта стенду не отправляется. Перечень — `NODE_TYPE` в `src/pult/tx.ts`. */
  const REVIEW_PREFIX = [
    ["cart:", "mandate_id"],
    ["order:", "order_id"],
    ["op:", "op_ref"],
    ["confirmation:", "confirmation_id"],
  ];
  function reviewIds(obj) {
    for (const [p, field] of REVIEW_PREFIX) if (obj.indexOf(p) === 0) return { [field]: obj.slice(p.length) };
    return { mandate_id: obj };
  }
  function sendAct(act, query, key) {
    // Подстраховка того же клиентского рубежа (не вторая линия: о паузе сервер не знает, П12).
    if (paused) return;
    actState.results[key] = label("act.sending");
    renderCtl();
    const f = window.fetch;
    if (typeof f !== "function") {
      actState.results[key] = label("act.failed");
      renderCtl();
      return;
    }
    // `by=operator` — провенанс нажатия (П26): у пульта нажимает человек, и он помечает себя сам; в режиме сбоев признак
    // обязателен (без него маршрут отвечает 400 `BY_REQUIRED`). Малая правка окна Б по Р-1493: **окну А — сверить**.
    f("/pult/act/" + act + "?" + (query ? query + "&" : "") + "by=operator", { method: "POST" })
      .then((r) => r.json())
      .then((body) => {
        actState.results[key] = describeReaction(body);
        renderCtl();
      })
      .catch(() => {
        actState.results[key] = label("act.failed");
        renderCtl();
      });
  }
  const resultOf = (key) => (actState.results[key] ? el("div", actState.results[key], "act-result") : null);
  const append = (box, node) => {
    if (node) box.appendChild(node);
  };
  /** Кнопки транзакции в «В работе сейчас»: остановить покупку, отозвать поручение (два шага), повторить уведомление. */
  function txButtons(row, id) {
    const card = board.cards.find((x) => x.id === id);
    const bar = el("div", undefined, "act-bar");
    // «Остановить покупку» — только при известном поручении корзины (ревью П-8.1 № 2): у `op:…`, `confirmation:…`,
    // `order:…` корзины нет — стенд заведомо отказал бы.
    // Р-1542 (решение владельца 13.11, вариант (а)): при конфликте звеньев «Остановить покупку» и «Отозвать поручение» —
    // неактивны с пояснением, до выбора покупки; действие по неоднозначному звену не уходит (при нескольких корзинах и одном
    // намерении «Отозвать» раньше показывалась). «Напомнить клиенту» — у строки ожидания при однозначном `confirmation_id`,
    // «Передать на разбор» — у паспорта, от конфликта не зависит.
    if (card && card.linkConflict === true) {
      const conflictIntent = typeof card.intentId === "string" ? card.intentId : "";
      // Начатый до конфликта первый шаг «Отозвать» снимается: иначе вопрос «Да, отозвать» всплыл бы у соседней транзакции с
      // тем же намерением (ревью Р-1542 № 2).
      if (conflictIntent && actState.pending === "revoke:" + conflictIntent) actState.pending = "";
      bar.appendChild(disabledButton(label("act.stop"), label("act.conflict")));
      bar.appendChild(disabledButton(label("act.revoke"), label("act.conflict")));
      bar.appendChild(disabledButton(label("act.notify"), label("act.notify.none")));
      row.appendChild(bar);
      // Ответы на нажатия до конфликта не пропадают (ревью Р-1542 № 1).
      append(row, resultOf("stop:" + id));
      if (conflictIntent) append(row, resultOf("revoke:" + conflictIntent));
      return;
    }
    const cart = card && card.kind === "tx" && typeof card.cartMandateId === "string" ? card.cartMandateId : "";
    if (cart) bar.appendChild(actButton("stop:" + id, label("act.stop"), "stop", { cart: cart }));
    const intent = card && typeof card.intentId === "string" ? card.intentId : "";
    if (intent) {
      const key = "revoke:" + intent;
      if (actState.pending === key) {
        bar.appendChild(el("span", label("act.revoke.ask") + " ", "act-ask"));
        const yes = actButton(key, label("act.revoke.yes"), "revoke", { mandate: intent }, "act-second");
        yes.dataset.second = "1";
        bar.appendChild(yes);
        const no = el("button", label("act.cancel"), "act-btn");
        no.type = "button";
        no.dataset.actCancel = "1";
        no.dataset.actKey = key; // для возврата фокуса после «Отмены» (Х4)
        bar.appendChild(no);
      } else bar.appendChild(actButton(key, label("act.revoke"), "revoke", { mandate: intent }));
    }
    bar.appendChild(disabledButton(label("act.notify"), label("act.notify.none")));
    // Х4а № 8 (К1.5): у «Отозвать поручение» ключ — поручение (`revoke:<намерение>`), и при одном намерении на двух покупках
    // кнопки разных строк несут один `actKey`. Сам ключ не меняется — к нему привязаны начатый отзыв и ответ стенда, общие
    // для поручения. Строка запоминается отдельным признаком: по нему фокус после перестройки возвращается в свою строку.
    for (const b of bar.querySelectorAll("button[data-act-key]")) b.dataset.actObj = id;
    row.appendChild(bar);
    append(row, resultOf("stop:" + id));
    if (intent) append(row, resultOf("revoke:" + intent));
  }

  /** Строка состояния «Контроля» — над обоими видами (Х4, ревью П-4.2 № 8): сколько транзакций, с паспортом, ждёт. */
  function ctlStatus(wrap, due) {
    const c = board.control;
    wrap.appendChild(
      el("p", label("ctl.status") + ": " + c.counts.txs + " · " + label("ctl.status.wrong") + ": " + c.counts.wrong + " · " + label("ctl.status.waits") + ": " + due.length, "ctl-status"),
    );
  }
  /** «Приоритет»: плитки узлов, сектора, затем блоки П-4.1 — паспорта, «Идёт к нарушению», «В работе» (строка состояния —
   *  `ctlStatus`, над обоими видами). */
  function renderPrio(wrap, due) {
    const c = board.control;
    if (R89 && board.conditions) {
      renderNodes(wrap, board.conditions);
      renderSectors(wrap, board.conditions, due);
    } else if (R89) wrap.appendChild(el("p", label("cv.no_data"), "muted"));
    wrap.appendChild(el("h3", label("ctl.passports"), "ctl-h"));
    if (c.passports.length === 0) wrap.appendChild(el("p", label("ctl.passports.none"), "muted"));
    for (const ps of c.passports) {
      const box = el("div", undefined, "passport");
      box.dataset.obj = ps.obj || "";
      box.appendChild(el("div", ps.obj || label("ctl.system"), "pp-h"));
      for (const f of ps.findings) {
        const parts = [];
        if (f.cond) parts.push(f.cond + (f.condText ? " " + txt(f.condText) : ""));
        if (f.node) parts.push(label("ctl.node") + " " + f.node + (f.nodeText ? " " + txt(f.nodeText) : ""));
        parts.push(label("ctl.violator") + ": " + subj(f.violator));
        if (f.protector) parts.push(label("ctl.protector") + ": " + subj(f.protector));
        if (f.note === "race_c28") parts.push(label("ctl.race_c28"));
        const line = el("div", parts.join(" · "), "pp-f");
        // «Передать на разбор» — условие и нарушитель из вердикта; нарушитель не определён — разбор владельцем.
        if (ACTIONS && f.cond && ps.obj) {
          const key = "review:" + ps.obj + ":" + f.cond;
          if (Object.prototype.hasOwnProperty.call(VIOLATOR, f.violator)) {
            const ids = reviewIds(ps.obj);
            ids.condition = f.cond;
            ids.violator = VIOLATOR[f.violator];
            line.appendChild(actButton(key, label("act.review"), "review", ids));
          }
          else line.appendChild(disabledButton(label("act.review"), label("act.review.undetermined")));
          append(line, resultOf(key));
        }
        box.appendChild(line);
      }
      wrap.appendChild(box);
    }
    wrap.appendChild(el("h3", label("ctl.waits"), "ctl-h"));
    if (due.length === 0) wrap.appendChild(el("p", label("ctl.waits.none"), "muted"));
    for (const w of due) {
      const row = el("div", undefined, "wait-row");
      row.dataset.wait = w.kind;
      row.appendChild(el("span", (w.cond ? w.cond + " · " : "") + label("ctl.wait." + w.kind) + " · " + w.obj + (w.confirmationId ? " · " + w.confirmationId : "") + " · "));
      const s = el("span", CTL_TICKING["wait-s"](w.since), "wait-s");
      s.dataset.since = w.since;
      row.appendChild(s);
      // «Возможно, чужая операция» — предположение, не нарушение: реакции нет (условие Р-1478). Реакция «Напомнить
      // клиенту» — только у подтверждения: стенд продлевает срок запроса подтверждения (ревью П-4.1 № 10).
      if (w.kind === "agent_step") row.appendChild(el("span", " — " + label("ctl.wait.agent_step.note")));
      else if (ACTIONS && w.kind === "confirmation" && w.confirmationId) {
        // У-03: стенд продлевает срок запроса подтверждения.
        const key = "remind:" + w.confirmationId;
        row.appendChild(actButton(key, label("act.remind"), "remind", { confirmation: w.confirmationId }));
        append(row, resultOf(key));
      } else if (ACTIONS && (w.cond === "R08" || w.cond === "R18")) {
        // У-01, У-02 (В1 (а)): только «напомнено» в журнале пульта — стенд не вызывается.
        const key = "note:" + w.obj + ":" + w.cond;
        row.appendChild(actButton(key, label("act.remind"), "remind_note", { obj: w.obj, cond: w.cond }));
        append(row, resultOf(key));
      } else if (w.kind === "confirmation") row.appendChild(el("div", label("ctl.wait.action"), "muted"));
      wrap.appendChild(row);
    }
    wrap.appendChild(el("h3", label("ctl.active"), "ctl-h"));
    if (!Array.isArray(c.active) || c.active.length === 0) wrap.appendChild(el("p", label("ctl.active.none"), "muted"));
    for (const a of c.active || []) {
      const row = el("div", a.id + " · " + label("col." + a.column) + " · ", "active-row");
      // Время в стадии тикает раз в секунду, как на карточках доски (ревью П-4.1 № 8).
      const t = el("span", CTL_TICKING["active-t"](a.since), "active-t");
      t.dataset.since = a.since;
      row.appendChild(t);
      if (ACTIONS) txButtons(row, a.id);
      wrap.appendChild(row);
    }
    // Журнал реакций (П-8.1): последние нажатия и ответ стенда; связь с записью протокола стенда и «упреждено реакцией» —
    // из ленты (П-8.2, Р-1531): экран их не выводит сам.
    if (ACTIONS && Array.isArray(board.reactions) && board.reactions.length > 0) {
      wrap.appendChild(el("h3", label("act.log"), "ctl-h"));
      for (const x of board.reactions.slice(-5).reverse()) {
        const row = el("div", clock(x.at) + " · " + label("act.kind." + x.action) + " · " + x.obj + " · " + describeReaction(x) + linkText(x.link), "react-row");
        if (x.preempted) row.appendChild(el("div", x.preempted + " · " + label("act.preempted"), "react-pre"));
        wrap.appendChild(row);
      }
    }
  }

  // ---- «Причины» (П-5.1, модель 1.23 `causesFor`, `deepCause`, `evidenceChain`) — панель «Интерпретатор» ----
  // Разбор — из `board.causes` (вердикты движка, инвариант 2): экран вид, нарушителя и защитника не выводит сам. В фокусе
  // «транзакция» — её паспорт полностью, разбор каждого вердикта, «Идёт к нарушению» и цепочка событий (последние 40 из N и
  // все доказательства, Р-1519); в фокусе «система» — блоки транзакций с вердиктом, щелчок — фокус. Место под переключатель
  // видов «Лента простыми словами» / «Лента шины» — `.int-modes` (П-5.2 окна Б, Р-1504).
  const intBox = document.getElementById("b-int");
  const intModes = el("div", undefined, "int-modes");
  const intBody = el("div", undefined, "int-body");
  if (intBox) {
    while (intBox.firstChild) intBody.appendChild(intBox.firstChild);
    intBox.appendChild(intModes);
    intBox.appendChild(intBody);
  }
  const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (_m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : ""));
  const recLine = (r, cls) => {
    const d = el("div", undefined, cls + " k-" + r.kind);
    d.appendChild(el("span", clock(r.at) + " ", "tm"));
    d.appendChild(el("span", label("role." + r.actor) + ": ", "ch-a"));
    d.appendChild(el("span", txt(r.phrase)));
    return d;
  };
  const dtdd = (dl, k, node) => {
    dl.appendChild(el("dt", label("int." + k)));
    const dd = el("dd");
    if (typeof node === "string") dd.textContent = node;
    else dd.appendChild(node);
    dl.appendChild(dd);
  };

  // Правила и точки — номером из `board.causes`, тексты — справочник страницы (`#rules89`; ревью П-5.1 № 6).
  const ruleById = (id) => (R89 ? R89.rules.find((r) => r.id === id) : undefined);
  const pointName = (id) => {
    const x = R89 && Array.isArray(R89.points) ? R89.points.find((pt) => pt.id === id) : undefined;
    return x ? id + " " + x.name : id;
  };
  const who = (s, none) => label(s === "none" ? none : "subj." + s);

  /** Разбор одного вердикта — восемь полей (план П-5.1): кратко — вид и субъекты, полностью — всё. */
  function causeItem(it, deep) {
    const box = el("div", undefined, "cause k-" + it.kind);
    const head = [label("int.kind." + it.kind)];
    if (it.cond) head.push(it.cond);
    head.push(txt(it.title));
    if (it.node) head.push(label("ctl.node") + " " + it.node);
    box.appendChild(el("div", head.join(" · "), "ca-h"));
    const dl = el("dl", undefined, "ca-d");
    dtdd(dl, "violator", who(it.violator, "int.violator.none"));
    dtdd(dl, "protector", who(it.protector, "int.protector.none"));
    if (it.note === "race_c28") dl.appendChild(el("dd", label("ctl.race_c28"), "note"));
    // Пометка привязки по правилу (П28, вариант (1), К3.1) — теми же словами, что в акте ACC-1: доказательство отнесено к
    // остановке правилом, а не идентификатором, и экран не вправе показывать такую привязку как точную (довод Р-1540).
    if (it.attachedByRule === true) dl.appendChild(el("dd", label("int.attached_by_rule"), "note"));
    if (deep) {
      const happened = el("div");
      for (const r of Array.isArray(it.happened) ? it.happened : []) happened.appendChild(recLine(r, "ha-r"));
      if (!happened.firstChild) happened.textContent = label("int.happened.none");
      dtdd(dl, "happened", happened);
      dtdd(dl, "where", (Array.isArray(it.where) ? it.where : []).map(pointName).join("; ") || "—");
      const rules = el("div");
      const why = el("div");
      for (const id of Array.isArray(it.rules) ? it.rules : []) {
        const r = ruleById(id);
        if (!r) {
          rules.appendChild(el("div", id));
          continue;
        }
        rules.appendChild(el("div", r.id + " " + r.text.rule + (r.enLater ? " (" + R89.enLater + ")" : "")));
        why.appendChild(el("div", r.id + ": " + label("int.why.crit") + " — " + r.text.whyCrit + "; " + label("int.why.vuln") + " — " + r.text.whyVuln));
      }
      dtdd(dl, "rule", rules);
      dtdd(dl, "why", why);
      dtdd(dl, "consequences", txt(it.consequences));
      dtdd(dl, "todo", txt(it.todo));
      dtdd(dl, "guarantees", (Array.isArray(it.guarantees) ? it.guarantees : []).map(txt).join("; "));
    }
    box.appendChild(dl);
    return box;
  }

  function txBlock(c, deep) {
    const box = el("section", undefined, "cblock");
    box.dataset.intTx = c.id;
    const h = el("button", c.id + " · " + (c.outcome ? label("outcome." + c.outcome) : label("int.outcome.none")), "cb-h");
    h.type = "button";
    h.dataset.intTx = c.id;
    box.appendChild(h);
    for (const it of Array.isArray(c.items) ? c.items : []) box.appendChild(causeItem(it, deep));
    if (deep && Array.isArray(c.waits) && c.waits.length > 0) {
      box.appendChild(el("h4", label("int.waits"), "ctl-h"));
      for (const w of c.waits) box.appendChild(el("div", (w.cond ? w.cond + " · " : "") + label("ctl.wait." + w.kind) + " · " + clock(w.since), "wait-row"));
    }
    if (deep && Array.isArray(c.chain)) {
      box.appendChild(el("h4", label("int.chain"), "ctl-h"));
      if (c.chainTotal > c.chainLimit) box.appendChild(el("p", fill(label("int.chain.cut"), { n: c.chainLimit, total: c.chainTotal }), "muted chain-cut"));
      const ch = el("div", undefined, "chain");
      for (const r of c.chain) ch.appendChild(recLine(r, "ch-r"));
      box.appendChild(ch);
    }
    return box;
  }

  function renderInt() {
    if (!intBox || !board) return;
    const list = Array.isArray(board.causes) ? board.causes : [];
    // Фокус клавиатуры на кнопке блока возвращается после перестройки, как у карточки доски (Х2, ревью П-5.1 № 14).
    const active = document.activeElement;
    const keep = active && intBody.contains(active) && active.dataset ? active.dataset.intTx : undefined;
    const wrap = document.createDocumentFragment();
    const tx = focus && focus.level === "tx" ? focus.tx : null;
    wrap.appendChild(el("p", label(tx ? "int.note.tx" : "int.note.system"), "note"));
    // Нейтрально: экран не объявляет транзакцию правильной — вердиктов нет или движок ещё не отработал (ревью П-5.1 № 4).
    if (!Array.isArray(board.causes)) wrap.appendChild(el("p", label("int.no_engine"), "muted"));
    else if (tx) {
      const c = list.find((x) => x && x.id === tx);
      wrap.appendChild(c ? txBlock(c, true) : el("p", label("int.tx.none"), "muted"));
    } else if (list.length === 0) wrap.appendChild(el("p", label("int.none"), "muted"));
    else for (const c of list) wrap.appendChild(txBlock(c, false));
    while (intBody.firstChild) intBody.removeChild(intBody.firstChild);
    intBody.appendChild(wrap);
    if (keep !== undefined) {
      for (const b of intBody.querySelectorAll("button[data-int-tx]")) {
        if (b.dataset.intTx === keep) {
          b.focus();
          break;
        }
      }
    }
  }
  if (intBox) {
    // Щелчок по заголовку блока — фокус на транзакцию (как карточка доски).
    const pick = (ev) => {
      const b = ev.target instanceof Element ? ev.target.closest("button[data-int-tx]") : null;
      if (b) document.dispatchEvent(new CustomEvent("pult:select", { detail: { tx: b.dataset.intTx } }));
    };
    intBox.addEventListener("pointerdown", pick);
    intBox.addEventListener("click", pick);
  }

  document.addEventListener("pult:focus", renderProc);
  document.addEventListener("pult:focus", renderInt);
  // Раз в секунду — только текст счётчиков доски и положения «Графика»: узлы не пересоздаются, фокус и щелчок не теряются
  // (ревью П-2.1 № 4).
  setInterval(() => {
    if (!board || paused) return;
    // «Контроль»: набор строк «Идёт к нарушению» сменился (порог пройден) — перестроить; иначе — только секунды.
    if (dueKey(dueWaits()) !== ctlDueKey) renderCtl();
    // Бегущие значения — только по перечню CTL_TICKING (он же исключён из сравнения разметки, Х2).
    else tickCtl();
    if (state.mode === "graph") {
      layoutGraph();
      return;
    }
    for (const t of procBox.querySelectorAll(".bc-t")) {
      if (t.dataset.since) t.textContent = stageText(t.dataset.since);
    }
  }, 1000);

  // ---- «Журнал» (П-6.1а): журнал действий и протокол П-NNN (модель 1.23, раздел 1.10) ----
  // Журнал действий — нажатия кнопок (журнал реакций, П-8.1) и решения клиента строками (В1 (а)); протокол — записи движка
  // протокола (`src/pult/protocol.ts`) с фильтром по статусу. Статусы и «упреждено» считает сервер — экран только показывает.
  const logBox = document.getElementById("b-log");
  const PROTO_ST = ["open", "reacted", "prevented", "cleared", "closed", "stopped"];
  let logFilter = "";
  function renderLog() {
    if (!logBox || !board) return;
    const wrap = document.createDocumentFragment();
    const p = board.protocol;
    wrap.appendChild(el("h3", label("log.actions"), "ctl-h"));
    const rows = [];
    for (const x of Array.isArray(board.reactions) ? board.reactions : [])
      // Провенанс нажатия (П26 п. 4) — в строке журнала: помеченное отступление от инварианта 3 видно человеку.
      // Малая правка окна Б по Р-1493: **окну А — сверить**.
      rows.push({ at: x.at, text: clock(x.at) + " · " + label("act.kind." + x.action) + " · " + x.obj + (x.cond ? " · " + x.cond : "") + " · " + describeReaction(x) + linkText(x.link) + (x.by === "test" || x.by === "operator" ? " · " + label("act.by." + x.by) : "") });
    for (const d of p && Array.isArray(p.decisions) ? p.decisions : [])
      rows.push({ at: d.at, text: (d.at ? clock(d.at) + " · " : "") + label("log.decision") + " · " + (d.obj || label("ctl.system")) + (d.cond ? " · " + d.cond : "") });
    rows.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    if (rows.length === 0) wrap.appendChild(el("p", label("log.actions.none"), "muted"));
    for (const r of rows) wrap.appendChild(el("div", r.text, "log-row"));
    wrap.appendChild(el("h3", label("log.protocol"), "ctl-h"));
    if (!p) {
      wrap.appendChild(el("p", label("int.no_engine"), "muted"));
    } else {
      const sum = PROTO_ST.map((s) => label("proto.st." + s) + ": " + (p.counts && typeof p.counts[s] === "number" ? p.counts[s] : 0));
      if (typeof p.avgReactSec === "number") sum.push(label("log.avg") + ": " + p.avgReactSec + " " + label("card.sec"));
      wrap.appendChild(el("p", sum.join(" · "), "ctl-status"));
      const bar = el("span", label("log.filter") + ": ", "proto-filter");
      for (const s of [""].concat(PROTO_ST)) {
        const b = el("button", s ? label("proto.st." + s) : label("log.filter.all"));
        b.type = "button";
        b.dataset.protoFilter = s;
        b.setAttribute("aria-pressed", logFilter === s ? "true" : "false");
        bar.appendChild(b);
      }
      wrap.appendChild(bar);
      const list = (Array.isArray(p.entries) ? p.entries : []).filter((e) => !logFilter || e.status === logFilter);
      if (list.length === 0) wrap.appendChild(el("p", label("log.protocol.none"), "muted"));
      for (const e of list.slice().reverse()) {
        const parts = [e.no, clock(e.at), label("proto.type." + e.type), e.cond || (e.guaranteeText ? txt(e.guaranteeText) : ""), e.obj || label("ctl.system"), label("proto.st." + e.status)];
        if (typeof e.reactSec === "number") parts.push(label("log.react") + " " + e.reactSec + " " + label("card.sec"));
        if (e.violator) parts.push(label("ctl.violator") + ": " + subj(e.violator));
        if (e.protector) parts.push(label("ctl.protector") + ": " + subj(e.protector));
        // Пометка привязки по правилу (П28, К3.1) — и здесь, теми же словами, что в акте и в «Причинах»: записи системы без
        // объекта в «Причины» не попадают (`causesView` строит только объекты с вердиктом), и без этой строки у остановок по
        // журналу стенда пометка была бы видна лишь в выгруженном акте (ревью К3.1 № 4).
        if (e.attachedByRule === true) parts.push(label("int.attached_by_rule"));
        const row = el("div", parts.filter((x) => x).join(" · "), "proto-row");
        row.dataset.status = e.status;
        wrap.appendChild(row);
      }
    }
    renderReport(wrap);
    while (logBox.firstChild) logBox.removeChild(logBox.firstChild);
    logBox.appendChild(wrap);
  }
  // ---- «Отчёт» (П-6.2, Р-1552): снимок по кнопке — таблица 25 тестов и акт ACC-1 окна Б; выгрузки — файлом с сервера ----
  // Считает сервер (`GET /pult/report`); экран только показывает, с временем сборки. Тексты акта и выгрузок — окна Б.
  const ACC1 = cfg.acc1 && typeof cfg.acc1 === "object" ? cfg.acc1 : { title: "", exports: [] };
  /** `stale` — показанный снимок уже не выгружается (сборка не удалась после него или сервер ответил 409; Б2). */
  const report = { pending: false, failed: "", data: null, stale: false };
  function renderReport(wrap) {
    wrap.appendChild(el("h3", ACC1.title, "ctl-h"));
    const build = el("button", label("report.build"), "report-build");
    build.type = "button";
    build.dataset.report = "1";
    // Пока сборка идёт — кнопка неактивна: каждое нажатие считает таблицу на сервере заново (ревью П-6.2 № 8). На паузе —
    // тоже (П12): сервер собрал бы акт своим «сейчас», а экран стоит на замороженной доске.
    if (report.pending || paused) build.setAttribute("disabled", "");
    wrap.appendChild(build);
    if (paused) wrap.appendChild(el("span", " " + label("act.paused"), "muted"));
    const d = report.data;
    if (report.pending) wrap.appendChild(el("p", label("report.building"), "muted"));
    else if (report.failed) wrap.appendChild(el("p", label("report.failed") + " · " + report.failed, "muted"));
    if (!d) {
      if (!report.pending && !report.failed) wrap.appendChild(el("p", label("report.none"), "muted"));
      return;
    }
    wrap.appendChild(el("p", label("report.built") + " " + clock(d.builtAt), "report-at"));
    const al = d.agreeLabels && typeof d.agreeLabels === "object" ? d.agreeLabels : {};
    const t = d.totals || {};
    const tot = [["yes", t.yes], ["no", t.no], ["no_case", t.noCase], ["unchecked", t.unchecked]].map(([k, n]) => txt(al[k]) + ": " + (typeof n === "number" ? n : 0));
    wrap.appendChild(el("p", tot.join(" · ") + " · " + label("report.tests") + ": " + (typeof t.tests === "number" ? t.tests : 0), "ctl-status"));
    for (const r of Array.isArray(d.rows) ? d.rows : []) {
      // `report.by_test` — провенанс строки оператора (П26 п. 4): на экране «Отчёт» пометка та же, что в выгрузке акта.
      // Малая правка окна Б по Р-1493: **окну А — сверить**.
      // `armedBy` — провенанс взвода сбоя стенда (П26, решение владельца 08.12.2026): слова собрал **сервер**
      // (`acc1Rows`), экран их только показывает и своих не придумывает. Пометка добавляется **без условия и минуя
      // фильтр** нарочно: условие или фильтр скрыли бы пропажу, а пропуск пометки читается как «взвёл человек». То, что
      // сервер пустых слов не отдаёт, держит не этот экран, а его проверка: `armedBy` не пуст ни у одной строки ни в
      // одном языке (`tests/pult/armed-provenance.test.ts`).
      const marks = [r.auto ? label("report.auto") : "", r.violatorDriver ? label("report.violator") : "", r.operatorByTest ? label("report.by_test") : ""].filter((x) => x);
      marks.push(txt(r.armedBy));
      const parts = [r.test, txt(r.kind), txt(r.expected), txt(r.fact), txt(r.agreeLabel), txt(r.note), marks.join(" "), r.run].filter((x) => typeof x === "string" && x);
      const row = el("div", parts.join(" · "), "report-row");
      row.dataset.agree = typeof r.agree === "string" ? r.agree : "";
      wrap.appendChild(row);
    }
    if (typeof d.unlinked === "number" && d.unlinked > 0) wrap.appendChild(el("p", label("report.unlinked") + ": " + d.unlinked, "muted"));
    // П13 (Р-1558): выгрузка — показанный снимок (`at` = его **номер**, К2.1; имя параметра историческое), сервер нового
    // не собирает. На паузе кнопки выгрузки неактивны (дополнение к П12: выгрузка тоже отправляет запрос) — подписями
    // без действия, с пояснением.
    // Б2: снимок устарел (сборка не удалась или сервер ответил 409 — собран новый) — кнопок нет, подсказка «соберите заново».
    const ex = el("p", label("report.export") + ": ", "report-export");
    // Опознаватель показанного снимка. Сейчас — время сборки; после слияния с К2.1 окна А — его номер (`d.no`), имя параметра
    // `at` остаётся историческим (его читает `server.ts`). Опознаватель — **только номер** снимка: шим окна Б с откатом
    // на время сборки сведён к номеру при слиянии PR #20 (перечень сверки, п. 1) — лента и провенанс опознают снимок
    // одним токеном `String(no)`, и откат на время дал бы сравнение «время против номера» с молчаливым 409 или чужим
    // провенансом. Номер проверяется на годность — целое число или непустая строка; негодного нет: выгрузка показывается
    // подписью без действия, как на паузе, а не адресом `at=` или `at=[object Object]` (ревью Б-К5 № 1; П12 — «смотреть,
    // не действовать»: сервер на негодный токен ответил бы 409, но просить его об этом незачем).
    // Годным считается **только** вид токена, который строит сервер (`String(PultReport.no)` — счётчик снимков): цифры
    // без знака и точки. Прежняя проверка пропускала любую непустую строку и любое конечное число (`"abc"`, `-3`, `1.5`),
    // и тогда негодный номер давал живой запрос с подсказкой «соберите заново» вместо отсутствия действия — то есть код
    // расходился с обещанием выше (ревью слияния PR #20, № 1).
    const okNo = (typeof d.no === "number" || typeof d.no === "string") && /^\d+$/.test(String(d.no));
    const snapId = okNo ? String(d.no) : undefined;
    for (const e of Array.isArray(ACC1.exports) ? ACC1.exports : []) {
      if (paused || report.stale || snapId === undefined) {
        const off = el("span", e.label, "muted");
        off.setAttribute("aria-disabled", "true");
        ex.appendChild(off);
      } else {
        // Б-К5 (вторая половина ревью Б2 № 7; малая правка окна Б по Р-1493: **окну А — сверить**): выгрузка — **кнопка**,
        // а не ссылка. У ссылки, пока у неё есть `href`, остаётся
        // браузерный путь «сохранить ссылку как»: он события не даёт, `downloadExport` минует, и при 409 владелец получает
        // файл с `{"error":"SNAPSHOT_GONE"}` вместо подсказки. Перехватить этот путь нечем — кнопка убирает причину:
        // адреса в разметке нет, «сохранить как» не предлагается, запрос всегда идёт через `downloadExport` (fetch + Blob).
        const b = el("button", e.label);
        b.type = "button";
        b.dataset.export = "1";
        // Опознаватель снимка в `at` — его **номер** (К2.1, Х4б № 4): по времени сборки два снимка совпали бы при двух
        // вкладках в одну миллисекунду или при замороженных часах стенда, и выгрузка отдала бы чужое содержимое. Имя
        // параметра `at` историческое — его читает `server.ts` (файл окна Б).
        b.dataset.exportUrl = "/pult/report?" + new URLSearchParams({ format: e.format, lang: lang, at: snapId }).toString();
        ex.appendChild(b);
      }
      ex.appendChild(el("span", " "));
    }
    if (paused) ex.appendChild(el("span", label("act.paused"), "muted"));
    else if (report.stale) ex.appendChild(el("span", label("report.rebuild"), "muted"));
    wrap.appendChild(ex);
  }
  /** Выгрузка через `fetch` (Б2; ответ чата #issuecomment-6881016969): отказ (409 — собран новый снимок, в том числе в другой
   *  вкладке) — подсказка на экране, а не ошибка загрузки браузера или файл с JSON вместо акта. Удалась — файл как есть. */
  function downloadExport(href) {
    const f = window.fetch;
    // На паузе — без запроса (П12 п. 5, ревью Б2 № 5); только свой адрес выгрузки (ревью Б2 № 6).
    if (typeof f !== "function" || paused || typeof href !== "string" || href.indexOf("/pult/report?") !== 0) return;
    // Снимок, к которому относится запрос: ответ по уже заменённому снимку подсказку не ставит (ревью Б2 № 2). Сличение —
    // по **номеру** снимка, а не по времени сборки (перечень сверки PR #20, п. 1): при замороженных часах стенда новый
    // снимок получает новый номер, но то же время, и ответ по прежнему снимку ставил бы подсказку о чужом.
    const shownNo = report.data ? report.data.no : undefined;
    f(href)
      .then((r) => {
        if (!r.ok) {
          return r
            .json()
            .catch(() => ({}))
            .then((body) => {
              if (!report.data || report.data.no !== shownNo) return;
              report.failed = body && typeof body.error === "string" ? body.error : "HTTP " + r.status;
              report.stale = true;
              renderLog();
            });
        }
        const save = window.URL && typeof window.URL.createObjectURL === "function" && typeof r.blob === "function";
        if (!save) return void (window.location.href = href);
        return r.blob().then((blob) => {
          const u = window.URL.createObjectURL(blob);
          const a = document.createElement("a");
          const cd = r.headers && typeof r.headers.get === "function" ? r.headers.get("content-disposition") : null;
          const m = cd ? /filename="([^"]+)"/.exec(cd) : null;
          a.setAttribute("href", u);
          a.setAttribute("download", m ? m[1] : "acc1");
          document.body.appendChild(a);
          a.click();
          if (a.parentNode) a.parentNode.removeChild(a);
          // Отзыв адреса — позже: браузер читает Blob после `click`, отзыв сразу — «файл не найден» в Firefox и Safari
          // (ревью Б2 № 1).
          setTimeout(() => window.URL.revokeObjectURL(u), 60_000);
        });
      })
      .catch(() => {
        if (!report.data || report.data.no !== shownNo) return;
        report.failed = label("report.no_answer");
        report.stale = true;
        renderLog();
      });
  }
  function buildReport() {
    const f = window.fetch;
    if (typeof f !== "function" || report.pending || paused) return;
    report.pending = true;
    report.failed = "";
    renderLog();
    f("/pult/report?" + new URLSearchParams({ format: "json", lang: lang }).toString())
      .then((r) => r.json().then((body) => ({ ok: r.ok, body })))
      .then(({ ok, body }) => {
        report.pending = false;
        if (ok && body && Array.isArray(body.rows)) {
          report.data = body;
          report.stale = false;
        } else {
          report.failed = body && typeof body.error === "string" ? body.error : "HTTP";
          // Сервер мог успеть собрать новый снимок — кнопки выгрузки прежнего снимка сняты (ответ чата, п. 2).
          report.stale = report.data !== null;
        }
        renderLog();
      })
      .catch(() => {
        report.pending = false;
        report.failed = label("report.no_answer");
        report.stale = report.data !== null;
        renderLog();
      });
  }
  if (logBox) {
    // Перехвата `auxclick` для выгрузки здесь больше нет (К1.3 снят при слиянии PR #20, п. 3 перечня сверки): он ловил
    // среднюю кнопку по **ссылке** выгрузки, у которой оставался браузерный путь мимо `downloadExport` — при 409 человек
    // получал ошибку загрузки или файл с `{"error":"SNAPSHOT_GONE"}` вместо подсказки «соберите заново» (ревью Б2 № 7).
    // Б-К5 убрало причину, а не след: выгрузка — кнопка, адреса в разметке нет, «открыть в новой вкладке» и «сохранить
    // ссылку как» не предлагаются, запрос всегда идёт через `downloadExport`. Обработчик без предмета остался бы ложной
    // защитой: `a[data-export]` в разметке не появляется, и проверка `button === 1` защищала бы несуществующий путь.
    logBox.addEventListener("click", (ev) => {
      const rb = ev.target instanceof Element ? ev.target.closest("button[data-report]") : null;
      if (rb) return buildReport();
      // Выгрузка — кнопка (Б-К5): отменять нечего, навигации у кнопки нет; адрес берётся из её данных, а не из `href`.
      // Три пункта сверки окна Б закрыты при слиянии PR #20: (1) обработчик `auxclick` убран — предмета нет;
      // (2) опознаватель снимка у кнопок — номер, шим `snapId` сведён к нему; (3) `shownNo` и признак устаревшего снимка
      // в `downloadExport` сличаются по номеру, а не по времени сборки (коллизия Х4б № 4 — ревью Б-К5 № 3).
      const ea = ev.target instanceof Element ? ev.target.closest("button[data-export]") : null;
      if (ea) return downloadExport(ea.dataset.exportUrl);
      const b = ev.target instanceof Element ? ev.target.closest("button[data-proto-filter]") : null;
      if (!b) return;
      logFilter = PROTO_ST.indexOf(b.dataset.protoFilter) >= 0 ? b.dataset.protoFilter : "";
      renderLog();
    });
  }

  // ---- «Поломки» и эмулятор клиента (видимая часть П-11.2 / П-11.4; Р-1482, Р-1514) ----
  // Блок есть в разметке только в режиме сбоев (`dash-pult.ts`); без него — ни обработчика, ни запросов. Ответ сервера — как
  // есть: «отказано» с кодом (SHOP_REQUIRED, HELD_BY_DRIVER …), не «сделано». Витрина Н-03…Н-05 — продавец транзакции в
  // фокусе (кнопка с `data-fault-shop`); фокуса нет — сервер берёт продавца карточки идущего сюжета (контракт П-11.2б).
  const faultsBox = cfg.faults === true ? document.getElementById("pult-faults") : null;
  const autoBox = faultsBox ? document.getElementById("client-auto") : null;
  /** POST без тела; ответ не JSON (403, 404 простым текстом) — `{ httpStatus }`, нет ответа — null (ревью № 6). */
  function post(url, done) {
    const f = window.fetch;
    if (typeof f !== "function") return done(null);
    f(url, { method: "POST" })
      .then((r) => r.json().catch(() => ({ httpStatus: typeof r.status === "number" ? r.status : 0 })))
      .then((body) => done(body))
      .catch(() => done(null));
  }
  /** Витрина транзакции в фокусе: фокуса нет — "" (выбирает сервер); карточки нет или продавцов не один — null (ревью № 3). */
  function focusMerchant() {
    if (!focus || focus.level !== "tx") return "";
    const c = board ? board.cards.find((x) => x.id === focus.tx) : undefined;
    const ms = c && Array.isArray(c.merchantIds) ? c.merchantIds.filter((x) => typeof x === "string") : [];
    return ms.length === 1 ? ms[0] : null;
  }
  // Режим «Авто» (П5 п. 3): с сервера при загрузке и в `hello` каждого подключения к ленте (источник — эмулятор; после
  // перезапуска стенда — новый эмулятор, ревью № 11), затем по шагам режима на доске и ответу переключателя; доска без шага
  // режима (шаг ушёл из окна записей) известный режим не сбрасывает (ревью № 4).
  let autoKnown = typeof cfg.clientAuto === "boolean" ? cfg.clientAuto : undefined;
  function showAuto(on) {
    if (typeof on === "boolean") autoKnown = on;
    if (autoBox) autoBox.textContent = label(autoKnown === true ? "auto.on" : autoKnown === false ? "auto.off" : "auto.unknown");
  }
  const lastPress = {};
  // Б2 (видимая часть № 12): у переключателя «Авто» — тот же счётчик нажатий, ответ — только на последнее; отказ — виден.
  let autoPress = 0;
  // Режим «Авто» приходит двумя путями: **от источника** — `hello` подключения и ответ переключателя (состояние эмулятора) —
  // и **доской**, которая пересказывает шаг режима на шине. Сервер считает доску с паузой пересчёта, поэтому посчитанной до
  // значения от источника может быть только одна доска — первая пришедшая после него (узкое ревью № 15); остальные посчитаны
  // позже и свой режим ставят. Правило — по номерам прихода сообщений ленты (`recvSeq`), `srcAutoSeq` — номер последнего
  // значения от источника, `firstBoardAfterSrc` — номер первой доски после него:
  //  - значения от источника ещё не было — режим ставит доска, как раньше;
  //  - доска пришла раньше него (накопилась на паузе до переподключения или до нажатия) — не ставит: значение от источника
  //    свежее (ревью Х1 № 9 — прежде такая доска возвращала старое значение; ревью К1.2 № 3 — то же у переключателя);
  //  - доска первая после него — могла быть посчитана до него, значение от источника главнее (узкое ревью № 15);
  //  - любая следующая — ставит свой режим, в том числе когда на паузе накопились две и показана последняя (ревью Б2 № 3:
  //    прежде одноразовый флаг снимался именно ею, и режим из `hello` держался до следующей доски).
  // Счётчик прихода растёт на каждое сообщение, поэтому ничьей нет и часы стенда (в том числе замороженные `setClock`) в
  // правиле не участвуют. Доски, вытесненные из буфера паузы, в счёте учтены: номер присваивается при приходе, не при показе.
  let recvSeq = 0;
  let srcAutoSeq = 0;
  let firstBoardAfterSrc = 0;
  if (faultsBox) {
    showAuto(undefined);
    faultsBox.addEventListener("click", (ev) => {
      const b = ev.target instanceof Element ? ev.target.closest("button") : null;
      if (!b || paused || b.hasAttribute("disabled")) return;
      if (b.dataset.auto === "on" || b.dataset.auto === "off") {
        const n = ++autoPress;
        post("/client/auto/" + b.dataset.auto, (body) => {
          if (n !== autoPress || !autoBox) return;
          // Ответ переключателя — значение от источника, как `hello`: доска, посчитанная до нажатия, его не откатывает
          // (ревью К1.2 № 3; та же природа, что у узкого ревью № 15). Номер — последнего пришедшего сообщения ленты.
          if (body && typeof body.auto === "boolean") {
            srcAutoSeq = recvSeq;
            firstBoardAfterSrc = 0;
            return showAuto(body.auto);
          }
          // Нет ответа (сеть) — не «отказано»: «стенд не ответил» (ревью Б2 № 4).
          if (body === null) {
            showAuto(undefined);
            autoBox.textContent += " · " + label("act.failed");
            return;
          }
          // Отказ (403, 404 простым текстом, ответ без режима) — словами, режим — прежний (не «нет данных» молча).
          const why = body && typeof body.httpStatus === "number" && body.httpStatus > 0 ? " · HTTP " + body.httpStatus : body && typeof body.code === "string" ? " · " + body.code : "";
          showAuto(undefined);
          autoBox.textContent += " · " + label("auto.refused") + why;
        });
        return;
      }
      const test = b.dataset.fault;
      const op = b.dataset.faultOp;
      if (!test || (op !== "arm" && op !== "disarm")) return;
      const out = faultsBox.querySelector("[data-fault-result='" + test + "']");
      const m = op === "arm" && b.dataset.faultShop === "1" ? focusMerchant() : "";
      // Ответ показывается только на последнее нажатие по тесту (ревью № 2) — и нажатие при неопределённой витрине
      // последнее: запоздалый ответ прежнего нажатия его не перекрывает (видимая часть № 14).
      const n = (lastPress[test] || 0) + 1;
      lastPress[test] = n;
      if (m === null) {
        if (out) out.textContent = label("faults.shop_ambiguous");
        return;
      }
      // Кто взвёл: со страницы пульта нажимает человек — `by=operator`, и признак обязателен (провенанс взвода, решение
      // владельца 08.12.2026). Прогон показа подаёт `by=test` своим путём, а не отсюда.
      const q = "?" + new URLSearchParams(m ? { merchant_id: m, by: "operator" } : { by: "operator" }).toString();
      if (out) out.textContent = label("act.sending");
      post("/stand-fault/" + encodeURIComponent(test) + "/" + op + q, (body) => {
        if (!out || lastPress[test] !== n) return;
        if (body && body.ok === true && body.test === test) {
          // Витрина — из ответа сервера (он мог выбрать продавца сам), а не из запроса (ревью № 3).
          const o = body.options && typeof body.options === "object" ? body.options : {};
          const where = [o.shop_id, o.merchant_id].filter((x) => typeof x === "string").join(" · ");
          out.textContent = label(op === "arm" ? "faults.armed" : "faults.disarmed") + (where ? " · " + where : "");
        } else if (body && body.ok === true) out.textContent = label("faults.other_test") + (typeof body.test === "string" ? " · " + body.test : "");
        else if (body && typeof body.code === "string") out.textContent = label("faults.refused") + " · " + body.code;
        else if (body && typeof body.httpStatus === "number" && body.httpStatus > 0) out.textContent = label("faults.refused") + " · HTTP " + body.httpStatus;
        else out.textContent = label("act.failed");
      });
    });
  }

  load();
  render();
  renderFocus();
  setStatus("connecting");

  /** Доска — с временем её прихода (накопленная на паузе — со своим, П12): часы экрана считают от него. */
  function applyBoard(b, at) {
    board = b;
    boardAt = at;
    syncMerchants();
    renderProc();
    renderCtl();
    renderInt();
    renderLog();
  }
  /** Режим «Авто» по доске (К1.2): правило порядка прихода — доска, пришедшая раньше последнего значения от источника
   *  (`hello` или ответ переключателя) либо первая после него, своего режима не ставит; следующие — ставят. Отдельной
   *  функцией рядом с `applyBoard`, а не её параметром: пропущенный номер прихода молча отключал бы правило (ревью К1.2 № 5).
   *  При `srcAutoSeq === 0` (значения от источника не было) условие истинно само: номера начинаются с 1 (ревью К1.2 № 4). */
  function autoFromBoard(b, seq) {
    if (seq > srcAutoSeq && seq !== firstBoardAfterSrc) showAuto(b.clientAuto);
  }
  // Пометка паузы — внутри строки статуса (`role="status"`): видна при любой вкладке и раскладке (П12).
  const pauseNote = el("span", " · " + label("status.paused"), "conn-paused");
  pauseNote.hidden = true;
  if (statusBox) statusBox.appendChild(pauseNote);
  /** «Поломки стенда» и «Авто» — статичная разметка без выключенных кнопок (`dash-pult.ts`): на паузе неактивны, с
   *  пояснением (повторное ревью Х1 № 1, № 5). */
  const faultsPaused = faultsBox ? el("p", label("act.paused"), "muted faults-paused") : null;
  if (faultsBox && faultsPaused) {
    faultsPaused.hidden = true;
    faultsBox.appendChild(faultsPaused);
  }
  function pauseFaults(off) {
    if (!faultsBox) return;
    for (const b of faultsBox.querySelectorAll("button")) {
      if (off) b.setAttribute("disabled", "");
      else b.removeAttribute("disabled");
    }
    if (faultsPaused) faultsPaused.hidden = !off;
  }
  // Х4а № 9, вторая половина («при паузе фокус уходит на `body` и после снятия не возвращается») — **не воспроизводится при
  // текущей раскладке** (решение владельца 16.11, вариант (б); К1.6б): единственный источник `pult:pause` — пробел, а на
  // нажимаемом элементе он паузу не ставит (`keys.js`), значит фокус не может стоять на кнопке реакции в момент паузы.
  // Кода возврата здесь нет намеренно: удобство под случай, которого у человека не бывает, — тот же долг, что перенос.
  // Инвариант держит тест `tests/demo/pult-focus-actions.test.ts` («пробел на кнопке реакции паузу не ставит») вместе с
  // `tests/demo/keys-client.test.ts`: появится второй источник паузы (кнопка) — тест покраснеет, и возврат нужно будет
  // сделать заново, по правилу `actFocusTarget`.
  document.addEventListener("pult:pause", (ev) => {
    const next = Boolean(ev && ev.detail && ev.detail.paused === true);
    if (next === paused) return;
    if (next) {
      pausedAt = Date.now();
      // Начатый отзыв («Да, отозвать») пауза снимает: после снятия один щелчок отозвал бы по другой доске (повторное ревью
      // Х1 № 7; П12 — «Отклонено (б)»).
      actState.pending = "";
    }
    paused = next;
    pauseNote.hidden = !paused;
    pauseFaults(paused);
    if (!paused && pendingBoard) {
      const b = pendingBoard;
      pendingBoard = null;
      applyBoard(b, pendingAt);
      autoFromBoard(b, pendingSeq);
      return;
    }
    // Кнопки «Контроля» и «Собрать отчёт» — неактивны / снова активны на той же доске.
    if (board) renderCtl();
    renderLog();
  });

  const es = new EventSource("/pult/events");
  es.onmessage = (m) => {
    let e;
    try {
      e = JSON.parse(m.data);
    } catch {
      return;
    }
    // Номер прихода — им сверяется порядок `hello` и досок (К1.2); часы для этого не нужны.
    const seq = ++recvSeq;
    if (e.type === "hello" || e.type === "status") setStatus(e.status);
    // Подключение (и переподключение EventSource после перезапуска стенда) — режим «Авто» заново у источника (ревью № 11).
    if (e.type === "hello" && faultsBox) {
      if (typeof e.clientAuto === "boolean") {
        showAuto(e.clientAuto);
        srcAutoSeq = seq;
        firstBoardAfterSrc = 0;
      } else {
        // `hello` без режима (узкое ревью № 16): прежний «авто» не остаётся — «нет данных»; режим снова ставят доски.
        autoKnown = undefined;
        showAuto(undefined);
        srcAutoSeq = 0;
        firstBoardAfterSrc = 0;
      }
    }
    else if (e.type === "board" && e.board && Array.isArray(e.board.cards)) {
      // Первая доска после `hello` запоминается при приходе: вытесненная из буфера паузы, она всё равно учтена (ревью Б2 № 3).
      if (srcAutoSeq !== 0 && firstBoardAfterSrc === 0) firstBoardAfterSrc = seq;
      if (paused) {
        pendingBoard = e.board;
        pendingAt = Date.now();
        pendingSeq = seq;
      } else {
        applyBoard(e.board, Date.now());
        autoFromBoard(e.board, seq);
      }
    }
  };
  // Обрыв связи пульта с сервером — не то же, что отключение шины у источника; EventSource переподключится сам. Если
  // браузер закрыл ленту окончательно (ответ не SSE: 404, 421), переподключения не будет — отключён пульт, а не шина
  // (ревью № 6, повторное ревью № 1).
  es.onerror = () => setStatus(es.readyState === EventSource.CLOSED ? "pult_closed" : "screen_offline");
})();

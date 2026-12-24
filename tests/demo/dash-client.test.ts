// К1.4а: скрипт экрана «Интерпретация» (`public/dash/interpret.js`) на фальшивом DOM — без браузера. Проверяется, что
// показывает скрипт: ситуация у нормы — нейтрально (З1), текст реестра — только в служебном виде (З2), значок и класс
// состояния ленты (З7), пометка учебной витрины (З10); шапка и переключатель языка — по разметке и CSS (З11, Р-1364).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Interpretation } from "../../src/dashboards/interpret.js";
import { CONTROL, LABELS, PHRASES, SCREEN, STORY } from "../../src/dashboards/phrases.js";
import { absentKeysOf } from "../../src/dashboards/story.js";
import { interpretPage } from "../../src/demo/dash.js";

const SCRIPT = readFileSync(new URL("../../src/demo/public/dash/interpret.js", import.meta.url), "utf8");
const CSS = readFileSync(new URL("../../src/demo/public/dash/dash.css", import.meta.url), "utf8");

/** Узел фальшивого DOM: только то, чем пользуется скрипт экрана. */
class Node {
  readonly children: Node[] = [];
  parent: Node | null = null;
  textContent = "";
  className = "";
  hidden = false;
  checked = false;
  readonly dataset: Record<string, string> = {};
  readonly listeners: Record<string, (() => void)[]> = {};
  constructor(readonly tag: string, readonly id = "") {}
  readonly classList = {
    add: (c: string) => {
      if (!this.classes().includes(c)) this.className = [...this.classes(), c].join(" ");
    },
    contains: (c: string) => this.classes().includes(c),
    toggle: (c: string, on: boolean) => {
      const rest = this.classes().filter((x) => x !== c);
      this.className = (on ? [...rest, c] : rest).join(" ");
    },
  };
  classes(): string[] {
    return this.className.split(/\s+/).filter(Boolean);
  }
  appendChild(n: Node): Node {
    n.parent = this;
    this.children.push(n);
    return n;
  }
  insertBefore(n: Node, ref: Node | null): Node {
    n.parent = this;
    const i = ref ? this.children.indexOf(ref) : this.children.length;
    this.children.splice(i < 0 ? this.children.length : i, 0, n);
    return n;
  }
  removeChild(n: Node): Node {
    this.children.splice(this.children.indexOf(n), 1);
    n.parent = null;
    return n;
  }
  get firstChild(): Node | null {
    return this.children[0] ?? null;
  }
  get lastElementChild(): Node | null {
    return this.children[this.children.length - 1] ?? null;
  }
  get nextSibling(): Node | null {
    const s = this.parent?.children;
    return s ? s[s.indexOf(this) + 1] ?? null : null;
  }
  get previousElementSibling(): Node | null {
    const s = this.parent?.children;
    return s ? s[s.indexOf(this) - 1] ?? null : null;
  }
  addEventListener(type: string, fn: () => void): void {
    (this.listeners[type] ??= []).push(fn);
  }
  /** Все потомки (в глубину). */
  all(): Node[] {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  text(): string {
    return this.textContent + this.children.map((c) => c.text()).join("");
  }
}

interface Screen {
  tbody: Node;
  status: Node;
  icon: Node;
  conn: Node;
  details: Node;
  send(m: unknown): void;
  error(): void;
}

function screen(lang: "ru" | "en", labels: Record<string, string>): Screen {
  const nodes: Record<string, Node> = {};
  for (const id of ["status", "diag", "details", "empty", "status-icon", "conn"]) nodes[id] = new Node("span", id);
  nodes["i18n"] = new Node("script", "i18n");
  nodes["i18n"]!.textContent = JSON.stringify({ lang, labels, situations: { "С-25": "Карточка корзины" } });
  const tbody = new Node("tbody");
  let es: { onmessage?: (m: { data: string }) => void; onerror?: () => void } = {};
  const document = {
    getElementById: (id: string) => nodes[id] ?? null,
    querySelector: (q: string) => (q === "#feed tbody" ? tbody : null),
    createElement: (tag: string) => new Node(tag),
  };
  class EventSource {
    constructor() {
      es = this as typeof es;
    }
  }
  new Function("document", "EventSource", SCRIPT)(document, EventSource);
  return {
    tbody,
    status: nodes["status"]!,
    icon: nodes["status-icon"]!,
    conn: nodes["conn"]!,
    details: nodes["details"]!,
    send: (m) => es.onmessage!({ data: JSON.stringify(m) }),
    error: () => es.onerror!(),
  };
}

/** Словарь экрана одного языка — как его отдаёт страница (`dash.ts`). */
function labels(lang: "ru" | "en"): Record<string, string> {
  const page = interpretPage(lang, { name: "Банк", colors: {} } as never, false, {});
  const json = /<script id="i18n" type="application\/json">(.*?)<\/script>/s.exec(page)![1]!;
  return (JSON.parse(json) as { labels: Record<string, string> }).labels;
}

const base = { at: "2026-11-09T10:54:03.200Z", stream: "scenario", ref: "cart.card", level: "key", stage: "cart", actor: "agent", emulated: false } as const;
const norm: Interpretation = { ...base, seq: 1, kind: "norm", phrase: { ru: "Клиенту показана карточка корзины", en: "The client sees the cart card" }, situation: "С-25" };
const conflict: Interpretation = {
  ...base,
  seq: 2,
  stream: "console",
  stage: "search",
  kind: "conflict",
  phrase: { ru: "Агент отметил предложение: цена в описании не совпадает с ценой витрины", en: "x" },
  who: { code: "A5_PRICE_MISMATCH", status: "found", side: ["merchant"], verdict: "expected", operator: { ru: "Правило A5: цена не та, что в price; found — null" } },
  situation: "С-25",
};
const training: Interpretation = {
  ...base,
  seq: 3,
  stream: "console",
  stage: "search",
  kind: "error",
  phrase: { ru: "Агент исключил предложения продавца MER-5501: в карточке продавца не заполнено обязательное поле", en: "x" },
  who: { code: "REQUIRED", status: "found", side: ["merchant"], verdict: "failure" },
  training: true,
};

const rowCells = (s: Screen, seq: number) => s.tbody.children.find((r) => r.dataset["seq"] === String(seq))!.children;

describe("скрипт экрана «Интерпретация» (К1.4а)", () => {
  for (const lang of ["ru", "en"] as const) {
    it(`${lang}: ситуация у нормы — нейтрально, без класса предупреждения; у конфликта — с ним (З1)`, () => {
      const s = screen(lang, labels(lang));
      s.send({ type: "snapshot", items: [norm, conflict], status: "open", diag: { state: "ready" } });
      const normSit = rowCells(s, 1)[6]!;
      expect(normSit.classList.contains("situation-neutral")).toBe(true);
      expect(normSit.classList.contains("situation-alert")).toBe(false);
      expect(normSit.all().some((n) => n.tag === "strong")).toBe(false);
      expect(normSit.text()).toContain(`${SCREEN["situation.label"][lang]} С-25`);
      const conflictSit = rowCells(s, 2)[6]!;
      expect(conflictSit.classList.contains("situation-alert")).toBe(true);
    });

    it(`${lang}: текст реестра для оператора — только в служебном виде; код — в «Кто ошибся» (З2)`, () => {
      const s = screen(lang, labels(lang));
      s.send({ type: "snapshot", items: [conflict], status: "open", diag: { state: "ready" } });
      const who = rowCells(s, 2)[5]!;
      expect(who.all().find((n) => n.tag === "code")!.textContent).toBe("A5_PRICE_MISMATCH");
      const op = who.all().find((n) => n.classList.contains("operator"))!;
      expect(op.classList.contains("service-only")).toBe(true);
      // CSS: служебное скрыто, пока не отмечено «Показать служебные обращения».
      expect(CSS).toMatch(/\.service-only\s*\{\s*display:\s*none;/);
      expect(CSS).toMatch(/tbody\.show-details \.service-only\s*\{\s*display:\s*block;/);
    });

    it(`${lang}: состояние ленты — значок, класс и текст на каждый статус; обрыв — «потеряна связь» (З7)`, () => {
      const L = labels(lang);
      const s = screen(lang, L);
      expect(s.conn.className).toBe("conn conn-wait");
      for (const [status, cls, icon] of [
        ["open", "conn-ok", "●"],
        ["connecting", "conn-wait", "◌"],
        ["reset", "conn-wait", "◌"],
        ["closed", "conn-lost", "✕"],
      ] as const) {
        s.send({ type: "status", status });
        expect(s.conn.className).toBe(`conn ${cls}`);
        expect(s.icon.textContent).toBe(icon);
        expect(s.status.textContent).toBe(L[`status.${status}`]);
      }
      s.error();
      expect(s.conn.className).toBe("conn conn-lost");
      expect(s.status.textContent).toBe(L["status.screen_offline"]);
    });

    it(`${lang}: учебная витрина — пометка «учебный сбой витрины» (З10); у нормы пометки нет`, () => {
      const s = screen(lang, labels(lang));
      s.send({ type: "snapshot", items: [norm, training], status: "open", diag: { state: "ready" } });
      expect(rowCells(s, 3)[3]!.text()).toContain(SCREEN.training[lang]);
      expect(rowCells(s, 1)[3]!.all().some((n) => n.classList.contains("training"))).toBe(false);
    });
  }

  it("шапка: переключатель языка — отдельным блоком, не сжимается и не переносится внутри; шапка переносится; узкий экран — своя строка (З11)", () => {
    for (const lang of ["ru", "en"] as const) {
      const page = interpretPage(lang, { name: "Банк", colors: {} } as never, false, {});
      const other = lang === "ru" ? "en" : "ru";
      expect(page).toMatch(new RegExp(`<span class="lang-switch">[^<]*<strong>${lang}</strong> · <a href="/dash/interpret\\?lang=${other}">${other}</a></span>`));
      expect(page).toContain('<span id="conn" class="conn conn-wait"><span id="status-icon" class="conn-icon" aria-hidden="true">◌</span>');
    }
    expect(CSS).toMatch(/header\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(CSS).toMatch(/header nav\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(CSS).toMatch(/header \.lang-switch\s*\{[^}]*flex-shrink:\s*0;[^}]*white-space:\s*nowrap/);
    expect(CSS).toMatch(/@media \(max-width: 400px\)\s*\{[^@]*header nav\s*\{[^}]*width:\s*100%/);
    // Ничего в шапке не прячется и не обрезается.
    const header = CSS.split("\n").filter((l) => l.startsWith("header"));
    expect(header.join("\n")).not.toMatch(/display:\s*none|overflow:\s*hidden|text-overflow/);
  });
});

// --- К2.3б: скрипт экрана «Контроль» (public/dash/control.js) на том же фальшивом DOM ---

const CONTROL_SCRIPT = readFileSync(new URL("../../src/demo/public/dash/control.js", import.meta.url), "utf8");

function controlScreen(lang: "ru" | "en") {
  const nodes: Record<string, Node> = {};
  for (const id of ["runs", "empty", "status", "status-icon", "conn"]) nodes[id] = new Node("div", id);
  nodes["i18n"] = new Node("script", "i18n");
  // Словарь собирается тем же составом, что кладёт страница (`dash-control.ts`): `CONTROL` плюс названия стадий
  // `stage.<стадия>` из общего словаря — их просит рассказ прогона (Д15) главами. Возьми здесь только `CONTROL`, и тест
  // показывал бы главы без названий, то есть проверял бы не то, что видит зритель.
  nodes["i18n"]!.textContent = JSON.stringify({
    lang,
    labels: {
      ...Object.fromEntries(Object.entries(CONTROL).map(([k, v]) => [k, v[lang]])),
      ...Object.fromEntries(Object.entries(LABELS.stage).map(([k, v]) => [`stage.${k}`, v[lang]])),
    },
  });
  let es: { onmessage?: (m: { data: string }) => void; onerror?: () => void } = {};
  const posts: unknown[] = [];
  const document = { getElementById: (id: string) => nodes[id] ?? null, createElement: (tag: string) => new Node(tag) };
  class EventSource {
    constructor() {
      es = this as typeof es;
    }
  }
  const fetch = (url: string, init: { body: string }) => (posts.push({ url, body: JSON.parse(init.body) }), Promise.resolve({ ok: true }));
  new Function("document", "EventSource", "fetch", CONTROL_SCRIPT)(document, EventSource, fetch);
  return { box: nodes["runs"]!, empty: nodes["empty"]!, conn: nodes["conn"]!, posts, send: (runs: unknown[]) => es.onmessage!({ data: JSON.stringify({ type: "runs", epoch: "e1", runs }) }), error: () => es.onerror!() };
}

const item = (id: string, state: string, met: boolean, reasons: string[] = []) => ({ id, what: { ru: `пункт ${id}`, en: `item ${id}` }, type: "expect", state, reasons, met, count: 0, seqs: [] });
const result = (state: string, items: unknown[]) => ({ no: 1, state, accepted: state === "accepted" ? 2 : 0, met: 2, total: 2, items, deadline: "2026-11-09T12:00:15.000Z" });
const view = (key: number, extra: Record<string, unknown>) => ({ key, name: "intent", no: 1, title: { ru: "1. Подпись поручения", en: "1. Mandate signature" }, startedAt: "2026-11-09T12:00:00.000Z", early: { next: false, prev: false }, ...extra });

describe("скрипт экрана «Контроль» (К2.3б)", () => {
  for (const lang of ["ru", "en"] as const) {
    it(`${lang}: до срока — «ждёт», «выполнено N из N», кнопок вердикта нет; «не принято» до срока — тоже без кнопок; после срока — кнопки; пункты — с причинами словами`, () => {
      const s = controlScreen(lang);
      s.send([view(10, { closed: false, result: result("waiting", [item("a", "waiting", true), item("b", "waiting", true)]) })]);
      const card = s.box.children[0]!;
      expect(card.text()).toContain(CONTROL["state.waiting"][lang]);
      expect(card.text()).toContain(`${CONTROL.met[lang]} 2 ${CONTROL.of[lang]} 2`);
      expect(card.text()).toContain(CONTROL["verdict.wait"][lang]);
      expect(card.all().some((n) => n.tag === "button")).toBe(false);
      expect(s.empty.hidden).toBe(true);

      // «Не принято» до срока (ревью К2.3б № 1, № 2): кнопок нет — вердикт только после срока.
      s.send([view(10, { closed: false, result: result("rejected", [item("b", "rejected", false, ["forbidden"])]) })]);
      expect(s.box.children[0]!.all().some((n) => n.tag === "button")).toBe(false);
      expect(s.box.children[0]!.text()).toContain(CONTROL["verdict.wait"][lang]);

      s.send([view(10, { closed: true, result: result("rejected", [item("a", "accepted", true), item("b", "rejected", false, ["missing"])]) })]);
      const c2 = s.box.children[0]!;
      expect(c2.text()).toContain(`${lang === "ru" ? "пункт b" : "item b"} — ${CONTROL["state.rejected"][lang]} (${CONTROL["reason.missing"][lang]})`);
      expect(c2.text()).not.toContain(lang === "ru" ? "пункт a" : "item a"); // принятое — свёрнуто
      const buttons = c2.all().filter((n) => n.tag === "button");
      expect(buttons.map((b) => b.dataset["decision"])).toEqual(["accepted", "rejected"]);
      buttons[1]!.listeners["click"]![0]!();
      expect(s.posts).toEqual([{ url: "/dash/control/verdict", body: { epoch: "e1", key: 10, decision: "rejected" } }]);
    });

    it(`${lang}: вердикт поставлен — решение, итог при вердикте и пометка раннего запуска; прогон без паспорта — «паспорта нет», без кнопок`, () => {
      const s = controlScreen(lang);
      const verdict = { decision: "accepted", at: "2026-11-09T12:00:20.000Z", state: "accepted", accepted: 2, total: 2, early: { next: true, prev: false } };
      s.send([view(10, { closed: true, result: result("accepted", []), verdict, early: { next: true, prev: false } }), { key: 30, name: "unknown", startedAt: "2026-11-09T12:01:00.000Z", closed: true, early: { next: false, prev: false } }]);
      const [unknown, run] = s.box.children; // новые — сверху
      expect(unknown!.text()).toContain(CONTROL["no.passport"][lang]);
      expect(unknown!.all().some((n) => n.tag === "button")).toBe(false);
      expect(run!.text()).toContain(CONTROL["verdict.accepted"][lang]);
      expect(run!.text()).toContain(`${CONTROL["verdict.at"][lang]} ${CONTROL["q.open"][lang]}${CONTROL["state.accepted"][lang]}${CONTROL["q.close"][lang]}, 2 ${CONTROL.of[lang]} 2`);
      if (lang === "en") expect(run!.text()).not.toMatch(/[«»]/);
      expect(run!.text()).toContain(CONTROL["early.next"][lang]);
      expect(run!.all().some((n) => n.tag === "button")).toBe(false);
      s.error();
      expect(s.conn.className).toBe("conn conn-lost");
    });

    it(`${lang}: П-4.1а — прогон «ПР»: «Нарушитель (ПР) — Н-xx» вместо «паспорта нет», исход с кодом, до исхода — «идёт»; без кнопок; данные — текстом`, () => {
      const s = controlScreen(lang);
      const base = { name: "fault", startedAt: "2026-11-09T12:00:00.000Z", closed: false, early: { next: false, prev: false } };
      s.send([{ ...base, key: 40, fault: { test: "Н-05" } }, { ...base, key: 50, early: { next: false, prev: true }, fault: { test: "<b>Н-08</b>", outcome: "refused", code: "MANDATE_SCOPE" } }]);
      const [refused, going] = s.box.children; // новые — сверху
      expect(going!.text()).toContain(`${CONTROL["fault.title"][lang]} — Н-05`);
      expect(going!.text()).toContain(CONTROL["fault.outcome.none"][lang]);
      expect(going!.text()).not.toContain(CONTROL["no.passport"][lang]);
      expect(refused!.text()).toContain(`${CONTROL["fault.title"][lang]} — <b>Н-08</b>`);
      expect(refused!.text()).toContain(`${CONTROL["fault.outcome.refused"][lang]} — MANDATE_SCOPE`);
      for (const c of [refused!, going!]) expect(c.all().some((n) => n.tag === "button" || n.tag === "b")).toBe(false);
      // Пометка раннего запуска — и у прогона «ПР» (ревью П-4.1а № 5); без кода теста — словами, не «?» (№ 6).
      expect(refused!.text()).toContain(CONTROL["early.prev"][lang]);
      expect(going!.text()).not.toContain(CONTROL["early.prev"][lang]);
      s.send([{ ...base, key: 60, fault: { outcome: "recorded" } }]);
      expect(s.box.children[0]!.text()).toContain(`${CONTROL["fault.title"][lang]} — ${CONTROL["fault.test.missing"][lang]}`);
      expect(s.box.children[0]!.text()).toContain(CONTROL["fault.outcome.recorded"][lang]);
    });

    it(`${lang}: Г5.2 — рассказ о случае: ход событий, существенный момент и отсутствия; у прогона любого вида; слова — с сервера, своих экран не придумывает`, () => {
      const s = controlScreen(lang);
      // Слова приходят готовыми парами ru/en — ровно так, как их собирает `storyOf`: экран берёт их у сервера.
      // Фразы хода событий — **из словаря шагов** (`PHRASES.scenario`), а не выдуманные здесь: сервер отдаёт экрану
      // ровно их (находка ревью подагента № 11).
      const story = {
        case: "reserve_hanging",
        title: STORY["reserve_hanging.title"],
        events: [PHRASES.scenario["order.placed"]!, PHRASES.scenario["payment.started"]!],
        moment: STORY["reserve_hanging.moment"],
        absent: absentKeysOf("reserve_hanging").map((k) => STORY[k]),
      };
      const base = { name: "fault", startedAt: "2026-11-09T12:00:00.000Z", closed: true, early: { next: false, prev: false } };
      s.send([
        { ...base, key: 70, fault: { test: "Н-12", outcome: "marked" }, story }, // прогон драйвера
        { ...base, key: 80, name: "unknown", story }, // прогон **без паспорта**: сервер рассказ ему отдаёт (лента «Контроля»)
        { ...base, key: 85, name: "unknown" }, // прогон без паспорта и **без** случая — блока быть не должно
        view(90, { closed: true, result: result("accepted", []), story }), // прогон по паспорту
      ]);
      // Карточки — по ключу прогона, а не по месту в списке: порядок здесь не проверяется, он проверен выше.
      const cards = new Map([...s.box.children].map((c) => [c.dataset["key"], c]));
      // Все три вида прогона: драйвер, **без паспорта** и по паспорту — блок у каждого (находка ревью подагента № 9).
      for (const key of ["70", "80", "90"]) {
        const card = cards.get(key)!;
        const text = card.text();
        expect(text, key).toContain(STORY["reserve_hanging.title"][lang]);
        // Заголовки трёх частей — из словаря экрана, а не выдуманы здесь.
        for (const head of ["story.events", "story.moment", "story.absent"] as const) expect(text, `${key} / ${head}`).toContain(CONTROL[head][lang]);
        for (const e of story.events) expect(text, key).toContain(e[lang]);
        expect(text, key).toContain(STORY["reserve_hanging.moment"][lang]);
        for (const a of story.absent) expect(text, key).toContain(a[lang]);
        // Существенный момент — отдельным выделенным узлом, а не пунктом перечня: его зритель и должен увидеть.
        const moment = card.all().find((n) => n.className === "story-moment")!;
        expect(moment.tag, key).toBe("p");
        expect(moment.text(), key).toBe(STORY["reserve_hanging.moment"][lang]);
        // Вид случая — в разметке, чтобы снимок экрана говорил, о каком случае речь.
        expect(card.all().find((n) => n.className === "story")!.dataset["case"], key).toBe("reserve_hanging");
      }
      // **Второй случай рисуется тоже**, и на обоих языках: словарь у него свой, и без показа он существовал бы только
      // в тестах признака (находка № 9 шестого ревью).
      const second = {
        case: "settlement_unknown",
        title: STORY["settlement_unknown.title"],
        events: [PHRASES.scenario["payment.started"]!],
        moment: STORY["settlement_unknown.moment"],
        absent: absentKeysOf("settlement_unknown").map((k) => STORY[k]),
      };
      s.send([{ ...base, key: 95, story: second }]);
      const card2 = [...s.box.children].find((c) => c.dataset["key"] === "95")!;
      expect(card2.text(), lang).toContain(STORY["settlement_unknown.title"][lang]);
      expect(card2.all().find((n) => n.className === "story-moment")!.text()).toBe(STORY["settlement_unknown.moment"][lang]);
      for (const a of second.absent) expect(card2.text(), lang).toContain(a[lang]);
      expect(card2.all().find((n) => n.className === "story")!.dataset["case"]).toBe("settlement_unknown");
      // И разметки в тексте для человека нет ни у одного случая: звёздочки зритель увидел бы как звёздочки.
      expect(card2.text()).not.toContain("**");

      // Случая нет — блока нет вовсе: пустой рамки с заголовками зритель не видит.
      s.send([
        { ...base, key: 70, fault: { test: "Н-12", outcome: "marked" }, story },
        { ...base, key: 85, name: "unknown" },
      ]);
      const cards2 = new Map([...s.box.children].map((c) => [c.dataset["key"], c]));
      const empty = cards2.get("85")!;
      expect(empty.all().some((n) => n.className === "story")).toBe(false);
      expect(empty.text()).not.toContain(CONTROL["story.moment"][lang]);
      expect(empty.text()).toContain(CONTROL["no.passport"][lang]);
    });

    // Д15, находка 2 ревью `8027215481`: «прогон показывается человеку» держится случаем, а не словом в коммите.
    it(`${lang}: режим рассказа — главы по стадиям словами ленты, участники, код отказа, счёт невошедших записей`, () => {
      const s = controlScreen(lang);
      const runStory = {
        name: "intent",
        title: { ru: "1. Подпись поручения", en: "1. Mandate signature" },
        known: true,
        expected: { ru: "поручение подписано", en: "mandate signed" },
        clientAuto: true,
        recordsTotal: 5,
        steps: [
          { seq: 1, at: "2026-11-09T12:00:01.000Z", phrase: { ru: "агент создал поручение", en: "agent created a mandate" }, stage: "mandate", kind: "norm", parties: ["АГ", "ПС", "РД"] },
          { seq: 2, at: "2026-11-09T12:00:02.000Z", phrase: { ru: "оплата у торговца", en: "payment at the merchant" }, stage: "payment", kind: "error", code: "MANDATE_EXHAUSTED", parties: ["АГ", "ТР", "ЭК"] },
        ],
      };
      s.send([view(11, { closed: false, runStory })]);
      const card = s.box.children[0]!;
      const box = card.all().find((n) => n.className === "run-story");
      expect(box, "блок рассказа на карточке есть").toBeDefined();
      const text = box!.text();
      // заголовок блока и заявленный итог — из словаря и из паспорта
      expect(text).toContain(CONTROL["run_story.title"][lang]);
      expect(text).toContain(lang === "ru" ? "поручение подписано" : "mandate signed");
      // главы названы стадиями — тем же словарём, что и прочие экраны
      expect(text).toContain(LABELS.stage.mandate[lang]);
      expect(text).toContain(LABELS.stage.payment[lang]);
      // слова шагов — те, что пришли лентой; своих экран не придумывает
      expect(text).toContain(lang === "ru" ? "агент создал поручение" : "agent created a mandate");
      expect(text).toContain(lang === "ru" ? "оплата у торговца" : "payment at the merchant");
      // код отказа и участники видны, «Авто» названо словом
      expect(text).toContain("MANDATE_EXHAUSTED");
      expect(text).toContain("АГ → ТР → ЭК");
      expect(text).toContain(CONTROL["run_story.auto"][lang]);
      // невошедшие записи — числом: 5 всего против 2 показанных
      expect(text).toContain(CONTROL["run_story.hidden"][lang] + ": 3");
      // шаг с отказом помечен классом, чтобы зритель видел, где история свернула
      expect(box!.all().some((n) => n.className === "rs-step rs-error")).toBe(true);
    });

    it(`${lang}: прогон без паспорта рассказывается, но заявленного итога не заявляет`, () => {
      const s = controlScreen(lang);
      s.send([
        view(12, {
          closed: false,
          runStory: { name: "неизвестный", title: { ru: "неизвестный", en: "неизвестный" }, known: false, clientAuto: false, recordsTotal: 1, steps: [{ seq: 1, at: "2026-11-09T12:00:01.000Z", phrase: { ru: "шаг", en: "step" }, stage: "cart", kind: "norm" }] },
        }),
      ]);
      const box = s.box.children[0]!.all().find((n) => n.className === "run-story")!;
      expect(box.text()).toContain(CONTROL["run_story.unknown"][lang]);
      expect(box.text()).not.toContain(CONTROL["run_story.expected"][lang]);
    });
  }
});

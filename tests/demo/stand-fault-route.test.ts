// П-11.2б: взвод и снятие сбоев стенда «П» — маршрут `POST /stand-fault/<Н-xx>/arm|disarm` (В10), витрина для Н-03,
// Н-04, Н-05 — явно или продавец карточки идущего прогона, иначе 409 SHOP_REQUIRED, «на все витрины» — никогда (В8, вопрос
// № 12 (б)); настройки — только перечень стенда для теста; без режима сбоев маршрута нет.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { StandDemo } from "agentic-ps-platform/stand";
import type { BusItem } from "../../src/demo/bus.js";
import { startDemo, type Demo } from "../../src/demo/run.js";
import type { ScenarioStep } from "../../src/demo/scenarios.js";
import { FaultyDriver } from "../../src/demo/faulty.js";
import { MASSA_MADRE as VIOLATOR_SHOP } from "../../src/demo/shops.js"; // витрина нарушителя драйвера (faulty.ts)
import { lastCardMerchant, OPTIONS_BY_TEST, parseOptions, STAND_FAULT_BY, STAND_FAULT_TESTS, StandFaults } from "../../src/demo/stand-faults.js";
import { REACTION_BY } from "../../src/demo/pult-act.js";
import { MESSAGES } from "../../src/demo/i18n.js";
import { BY_UNKNOWN, BY_WORDS, PHRASES } from "../../src/dashboards/phrases.js";
import { interpret, LOCAL_STAND_EMULATED, type InterpretEnv } from "../../src/dashboards/interpret.js";
import { parseWireItem } from "../../src/dashboards/wire.js";

const sc = (seq: number, step: string, params: Record<string, string> = {}): BusItem => ({ stream: "scenario", line: { seq, at: new Date(0).toISOString(), step, params } });

describe("П-11.2б: настройки и витрина по умолчанию", () => {
  it("настройки — только перечень теста, по форме; повтор ключа и иное — отказ; lang — не настройка", () => {
    expect(parseOptions("Н-03", new URLSearchParams("shop_id=SHOP-4401&lang=en"))).toEqual({ shop_id: "SHOP-4401" });
    expect(parseOptions("Н-12", new URLSearchParams("delay_ms=500&reorder=true"))).toEqual({ delay_ms: 500, reorder: true });
    for (const [t, q] of [
      ["Н-11", "shop_id=SHOP-1"],
      ["Н-03", "delay_ms=5"],
      ["Н-03", "shop_id=a b"],
      ["Н-03", "shop_id=A&shop_id=B"],
      ["Н-12", "delay_ms=-1"],
      ["Н-12", "reorder=yes"],
      ["Н-02", "x=1"],
    ] as const)
      expect(parseOptions(t, new URLSearchParams(q)), `${t} ${q}`).toBeUndefined();
  });

  it("продавец по умолчанию — карточка корзины после последней метки прогона; новый прогон без карточки — нет", () => {
    expect(lastCardMerchant([])).toBeUndefined();
    expect(lastCardMerchant([sc(1, "run.purchase"), sc(2, "cart.card", { merchant_id: "MRC-1" })])).toBe("MRC-1");
    expect(lastCardMerchant([sc(1, "run.purchase"), sc(2, "cart.card", { merchant_id: "MRC-1" }), sc(3, "run.intent")])).toBeUndefined();
    // Прогон драйвера «ПР» карточек не шлёт — продавца нет.
    expect(lastCardMerchant([sc(1, "run.purchase"), sc(2, "cart.card", { merchant_id: "MRC-1" }), sc(3, "run.fault", { test: "Н-09" })])).toBeUndefined();
  });

  it("интерпретатор: шаг stand_fault.* — Платформа (эмулятор), служебная стадия, норма, без «кто ошибся» (ревью № 5)", () => {
    const w = parseWireItem({
      stream: "scenario",
      line: { seq: 1, at: new Date(0).toISOString(), step: "stand_fault.armed", params: { test: "Н-03", by: "operator", merchant_id: "MRC-7" } },
    });
    const i = interpret(w!, { snapshot: {} as InterpretEnv["snapshot"], emulated: LOCAL_STAND_EMULATED });
    expect(i).toMatchObject({ actor: "platform", emulated: true, stage: "service", kind: "norm" });
    expect(i.who).toBeUndefined();
    // Слово признака — из словаря, а не литералом рядом с тем же словарём (Р-1730).
    expect(i.phrase.ru).toBe(`Сбой стенда (П) Н-03 взведён ${BY_WORDS.operator!.ru} — продавец MRC-7`);
  });

  it("провенанс взвода: перечень слов привязан к источнику — ключи `BY_WORDS` ровно равны `REACTION_BY` (`Reaction.by`), и у каждого есть слово в обоих словарях", () => {
    // `src/dashboards` не ввозит `src/demo` (граница линий), поэтому связь закрытого перечня с источником держится здесь:
    // добавят значение в поле `Reaction.by` — покраснеет этот тест, а не экран человека сырым кодом (Р-1511, Р-1723).
    expect(Object.keys(BY_WORDS).sort()).toEqual([...REACTION_BY].sort());
    expect(Object.keys(BY_WORDS).sort()).toEqual([...STAND_FAULT_BY].sort()); // перечень взвода — тот же, не свой
    for (const by of REACTION_BY)
      for (const lang of ["ru", "en"] as const) {
        expect(BY_WORDS[by]?.[lang], `${by} ${lang}`).toBeTruthy();
        expect(MESSAGES[lang][`by.${by}` as keyof (typeof MESSAGES)["ru"]], `${by} ${lang}`).toBe(BY_WORDS[by]![lang]);
      }
    // Слово «признак не пришёл» — тоже из словаря, а не пробел: пустое место читалось бы как недосказанное «человеком».
    for (const lang of ["ru", "en"] as const) expect(BY_UNKNOWN[lang], lang).toBeTruthy();
  });

  it("провенанс взвода: признак в тексте — словами, у каждого значения своё слово ru/en; код на экран не попадает", () => {
    const line = (by: unknown) => ({ stream: "scenario" as const, line: { seq: 2, at: new Date(0).toISOString(), step: "stand_fault.disarmed", params: { test: "Н-11", ...(by !== undefined && { by }) } } });
    const say = (by: unknown) => interpret(parseWireItem(line(by))!, { snapshot: {} as InterpretEnv["snapshot"], emulated: LOCAL_STAND_EMULATED }).phrase;
    // Слова — из словаря `BY_WORDS`, а не записаны здесь руками (Р-1730: обе стороны сверки не пишутся вручную).
    for (const by of Object.keys(BY_WORDS)) {
      for (const lang of ["ru", "en"] as const) {
        expect(say(by)[lang], `${by} ${lang}`).toContain(BY_WORDS[by]![lang]);
        expect(say(by)[lang], `${by} ${lang}`).not.toContain(by); // значение признака на экране человека не показывается
      }
    }
    expect(say("operator").ru).not.toBe(say("test").ru); // два значения — два разных текста, а не одно «человеком» на оба
    // Незнакомое значение и пропажа признака: текст остаётся, но «человеком» из него не возникает — иначе чужой взвод
    // читался бы как нажатие человека (то же ложное «да», что у провенанса реакций, П26).
    expect(STAND_FAULT_BY).not.toContain("robot"); // значение и правда не из перечня — иначе проверка ниже ничего не значит
    expect(say("robot").ru).toContain("robot");
    // Признака нет вовсе — названный пробел из словаря, а не пустое место: «снят » читалось бы как недосказанное «человеком».
    for (const lang of ["ru", "en"] as const) {
      expect(say(undefined)[lang], lang).toContain(BY_UNKNOWN[lang]);
      expect(say(undefined)[lang], lang).not.toContain(BY_WORDS.operator![lang]);
      expect(say(undefined)[lang], lang).not.toMatch(/\s{2,}|\s[.—]|\s$/); // ни двойного пробела, ни висящего знака
    }
  });

  it("Н-03 / Н-04 / Н-05 без витрины и без карточки — SHOP_REQUIRED, стенд не трогается; с карточкой — продавец карточки", () => {
    const calls: string[] = [];
    const emitted: ScenarioStep[] = [];
    const card: { merchant?: string } = {};
    const demo = { arm: (t: string, o?: object) => void calls.push(`arm ${t} ${JSON.stringify(o)}`), disarm: () => true } as unknown as Pick<StandDemo, "arm" | "disarm">;
    const f = new StandFaults({ demo, currentMerchant: () => card.merchant, emit: (s) => emitted.push(s) });
    for (const t of ["Н-03", "Н-04", "Н-05"] as const) expect(f.arm(t, new URLSearchParams(), "operator")).toEqual({ ok: false, code: "SHOP_REQUIRED" });
    expect(calls).toEqual([]);
    expect(emitted).toEqual([]);
    card.merchant = "MRC-7";
    expect(f.arm("Н-03", new URLSearchParams(), "operator")).toEqual({ ok: true, test: "Н-03", options: { merchant_id: "MRC-7" } });
    expect(calls).toEqual(['arm Н-03 {"merchant_id":"MRC-7"}']);
    // Признак «кто взвёл» — в шаге: сверка полная (`toEqual`), чтобы пропажа признака покраснела, а не прошла молча.
    expect(emitted).toEqual([{ step: "stand_fault.armed", params: { test: "Н-03", by: "operator", merchant_id: "MRC-7" } }]);
    // Сбои без выбора витрины (Н-02, Н-11, Н-12) — витрина не нужна.
    expect(f.arm("Н-11", new URLSearchParams(), "operator").ok).toBe(true);
  });

  it("у шагов stand_fault.* — тексты ru/en на мониторе и в интерпретаторе, и «кто» в них подстановкой, а не словом", () => {
    for (const s of ["stand_fault.armed", "stand_fault.disarmed"]) {
      for (const lang of ["ru", "en"] as const) {
        const monitor = MESSAGES[lang][`step.${s}` as keyof (typeof MESSAGES)["ru"]];
        expect(monitor, `${s} ${lang}`).toMatch(/\{by\}/);
        expect(PHRASES.scenario[s]?.[lang], `${s} ${lang}`).toMatch(/\{by\}/);
        // Безусловного «человеком» в шаблоне больше нет: взвести может и прогон показа (провенанс взвода).
        expect(monitor, `${s} ${lang}`).not.toContain(BY_WORDS.operator![lang]);
        expect(PHRASES.scenario[s]?.[lang], `${s} ${lang}`).not.toContain(BY_WORDS.operator![lang]);
      }
    }
    // Слова признака у монитора и у линии «Контроль» — одни и те же: две линии об одном взводе не говорят по-разному.
    for (const [by, phrase] of Object.entries(BY_WORDS))
      for (const lang of ["ru", "en"] as const) expect(MESSAGES[lang][`by.${by}` as keyof (typeof MESSAGES)["ru"]], `${by} ${lang}`).toBe(phrase[lang]);
  });
});

describe("П-11.2б: маршрут при режиме сбоев (живой стенд)", () => {
  let demo: Demo;
  beforeAll(async () => {
    demo = await startDemo({ faults: true });
  }, 30_000);
  afterAll(async () => {
    await demo?.close();
  });
  /** `origin: null` — запрос без заголовка Origin. Признак «кто взвёл» (`by`, провенанс взвода) помощник **дописывает
   *  сам** — `by=operator`, нажатие человека со страницы пульта: иначе каждый вызов файла нёс бы его копией. Что без
   *  признака взвода нет и что признак доходит до шага — свои проверки ниже (`raw`), и помощник их не прикрывает: он
   *  трогает только адрес, а не ответ. */
  const call = (path: string, origin: string | null = demo.monitor.url, method = "POST") =>
    raw(path.startsWith("/stand-fault/") ? `${path}${path.includes("?") ? "&" : "?"}by=operator` : path, origin, method);
  /** Вызов как есть — без дописывания признака. */
  const raw = (path: string, origin: string | null = demo.monitor.url, method = "POST") =>
    fetch(`${demo.monitor.url}${path}`, { method, headers: origin === null ? {} : { origin } });
  const log = () => demo.stand.stand.demo!.log();
  const steps = () => demo.bus.history().flatMap((i) => (i.stream === "scenario" && i.line.step.startsWith("stand_fault.") ? [i.line] : []));
  const shop = () => demo.stand.stand.shops[0]!;

  it("перечень настроек = перечень стенда: каждая настройка перечня принимается стендом, чужая — отвергается им же", () => {
    const d = demo.stand.stand.demo!;
    for (const t of STAND_FAULT_TESTS)
      for (const k of ["merchant_id", "shop_id", "delay_ms", "reorder"] as const) {
        const v = k === "merchant_id" ? shop().merchant_id : k === "shop_id" ? shop().id : k === "delay_ms" ? 10 : false;
        let ok = true;
        try {
          d.arm(t, { [k]: v });
        } catch {
          ok = false;
        } finally {
          d.disarm(t); // снять при любом исходе: взведённый сбой отравил бы следующие тесты файла (ревью № 6)
        }
        expect(ok, `${t} ${k}`).toBe(OPTIONS_BY_TEST[t].includes(k));
      }
  });

  it("взвод Н-03 на витрину и снятие: 200, записи ARMED / DISARMED стенда с витриной, шаги stand_fault.* на шине; повторное снятие — 409 NOT_ARMED", async () => {
    const from = log().length;
    const n = steps().length;
    const a = await call(`/stand-fault/${encodeURIComponent("Н-03")}/arm?shop_id=${shop().id}`);
    expect(a.status).toBe(200);
    expect(await a.json()).toEqual({ ok: true, test: "Н-03", options: { shop_id: shop().id } });
    const d = await call(`/stand-fault/${encodeURIComponent("Н-03")}/disarm`);
    expect(d.status).toBe(200);
    expect(log().slice(from).map((e) => `${e.what} ${e.test}`)).toEqual(["ARMED Н-03", "DISARMED Н-03"]);
    expect(steps().slice(n).map((s) => s.step)).toEqual(["stand_fault.armed", "stand_fault.disarmed"]);
    expect(steps().slice(n)[0]!.params).toMatchObject({ test: "Н-03", shop_id: shop().id });
    const again = await call(`/stand-fault/${encodeURIComponent("Н-03")}/disarm`);
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ ok: false, code: "NOT_ARMED" });
  });

  it("провенанс взвода: без признака «кто» и с двумя признаками — 400, на стенде ничего не взведено; признак доходит до шага", async () => {
    const from = log().length;
    // Умолчания у признака нет (П26): взвод без `by` — отказ, а не «наверное человек». Снятие — так же.
    for (const p of [`/stand-fault/${encodeURIComponent("Н-11")}/arm`, `/stand-fault/${encodeURIComponent("Н-11")}/disarm`]) {
      const r = await raw(p);
      expect(r.status, p).toBe(400);
      // Код — тот же, что у кнопок реакции в том же случае (`pult-act.ts`): «признака нет» и «значение не то» различимы.
      expect(await r.json()).toEqual({ ok: false, code: "BY_REQUIRED" });
    }
    // Повтор признака — отказ: какое из двух нажатий считать взводом, маршрут не решает (как у кнопок реакции).
    const two = await raw(`/stand-fault/${encodeURIComponent("Н-11")}/arm?by=operator&by=test`);
    expect(two.status).toBe(400);
    expect(await two.json()).toEqual({ ok: false, code: "BAD_PARAMS" });
    // Значение не из перечня — тоже отказ, и своим кодом, не «настройка не та».
    const robot = await raw(`/stand-fault/${encodeURIComponent("Н-11")}/arm?by=robot`);
    expect(robot.status).toBe(400);
    expect(await robot.json()).toEqual({ ok: false, code: "BAD_PARAMS" });
    // Настройка вне перечня стенда — третий, отличимый случай: признак в порядке, настройка нет.
    const opt = await raw(`/stand-fault/${encodeURIComponent("Н-11")}/arm?by=operator&shop_id=${shop().id}`);
    expect(opt.status).toBe(400);
    expect(await opt.json()).toEqual({ ok: false, code: "BAD_OPTION" });
    expect(log().slice(from)).toEqual([]); // стенд не тронут ни одним из отказов
    // Признак доходит до шага на шине **каждым** значением перечня — и взводом, и снятием. Перечень берётся у источника:
    // третье значение `Reaction.by` получит проверку само, а не останется без неё (Р-1730).
    for (const by of STAND_FAULT_BY) {
      const n = steps().length;
      expect((await raw(`/stand-fault/${encodeURIComponent("Н-11")}/arm?by=${by}`)).status, by).toBe(200);
      expect((await raw(`/stand-fault/${encodeURIComponent("Н-11")}/disarm?by=${by}`)).status, by).toBe(200);
      expect(steps().slice(n).map((s) => [s.step, s.params.by])).toEqual([
        ["stand_fault.armed", by],
        ["stand_fault.disarmed", by],
      ]);
    }
  });

  it("Н-03 без витрины вне прогона — 409 SHOP_REQUIRED, на стенде ничего не взведено (не «на все витрины»)", async () => {
    const from = log().length;
    const r = await call(`/stand-fault/${encodeURIComponent("Н-04")}/arm`);
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ ok: false, code: "SHOP_REQUIRED" });
    expect(log().slice(from)).toEqual([]);
  });

  it("настройка вне перечня — 400 BAD_OPTION; отказ стенда (срок вне 1…60 000, чужая витрина) — 409 ARM_REJECTED без текста стенда", async () => {
    const bad = await call(`/stand-fault/${encodeURIComponent("Н-11")}/arm?shop_id=${shop().id}`);
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ ok: false, code: "BAD_OPTION" });
    for (const q of ["delay_ms=99999999", "delay_ms=0"]) {
      const r = await call(`/stand-fault/${encodeURIComponent("Н-12")}/arm?${q}`);
      expect(r.status, q).toBe(409);
      expect(await r.json()).toEqual({ ok: false, code: "ARM_REJECTED" });
    }
    const foreign = await call(`/stand-fault/${encodeURIComponent("Н-05")}/arm?shop_id=SHOP-NOPE`);
    expect(await foreign.json()).toEqual({ ok: false, code: "ARM_REJECTED" });
  });

  it("чужой и пустой Origin — 403, ничего не взведено; тест не «П» (Н-01, Н-10), иной метод и путь — 404", async () => {
    const from = log().length;
    for (const o of ["http://evil.example", null]) expect((await call(`/stand-fault/${encodeURIComponent("Н-11")}/arm`, o)).status, String(o)).toBe(403);
    expect(log().slice(from)).toEqual([]);
    for (const [path, method] of [
      [`/stand-fault/${encodeURIComponent("Н-01")}/arm`, "POST"],
      [`/stand-fault/${encodeURIComponent("Н-10")}/arm`, "POST"],
      [`/stand-fault/${encodeURIComponent("Н-11")}/arm`, "GET"],
      [`/stand-fault/${encodeURIComponent("Н-11")}/toggle`, "POST"],
      ["/stand-fault/", "POST"],
      [`/stand-fault/${encodeURIComponent("Н-11")}%2Farm`, "POST"], // %2F — не разделитель (ревью № 3)
      ["/stand-fault/%E0/arm", "POST"], // битая кодировка — маршрута нет
    ] as const)
      expect((await call(path, demo.monitor.url, method)).status, `${method} ${path}`).toBe(404);
    expect(log().slice(from)).toEqual([]);
  });

  it("продавец по умолчанию — только пока сюжет идёт: на карточке — продавец карточки; после «прервать» — SHOP_REQUIRED (ревью № 1)", async () => {
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const until = async (pred: () => boolean) => {
      const end = Date.now() + 60_000;
      while (!pred()) {
        if (Date.now() > end) throw new Error("не дождались");
        await pause(50);
      }
    };
    const stepsAll = () => demo.bus.history().flatMap((i) => (i.stream === "scenario" ? [i.line] : []));
    // Поручение подписывает эмулятор клиента «Авто»; затем «Вручную» — сюжет 2 стоит на карточке корзины.
    demo.clientEmulator!.setAuto(true);
    const n0 = stepsAll().length;
    expect((await call("/scenario/intent")).status).toBe(202);
    await until(() => stepsAll().slice(n0).some((s) => s.step === "intent.signed"));
    await demo.scenarios.settled();
    demo.clientEmulator!.setAuto(false);
    const n1 = stepsAll().length;
    expect((await call("/scenario/purchase")).status).toBe(202);
    await until(() => stepsAll().slice(n1).some((s) => s.step === "cart.card"));
    const card = stepsAll().slice(n1).find((s) => s.step === "cart.card")!;
    try {
      const r = await call(`/stand-fault/${encodeURIComponent("Н-03")}/arm`);
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ ok: true, test: "Н-03", options: { merchant_id: card.params.merchant_id } });
    } finally {
      demo.stand.stand.demo!.disarm("Н-03");
      await call("/scenario/abort");
      await demo.scenarios.settled();
    }
    // Прогон окончен — продавца прошлого прогона не берём.
    const after = await call(`/stand-fault/${encodeURIComponent("Н-03")}/arm`);
    expect(await after.json()).toEqual({ ok: false, code: "SHOP_REQUIRED" });
  }, 90_000);
});

describe("П-11.2в: человек и драйвер «ПР» не мешают друг другу (П7 доп. 2; STATUS — один сбой «П» на тест)", { timeout: 60_000 }, () => {
  let demo: Demo;
  beforeAll(async () => {
    demo = await startDemo({ faults: true });
  }, 30_000);
  afterAll(async () => {
    await demo?.close();
  });

  it("пока ветка Н-05 держит свой взвод — взвод и снятие Н-05 человеком 409 HELD_BY_DRIVER, витрина нарушителя цела; после ветки — 200", async () => {
    let release!: () => void;
    const gate = new Promise<void>((ok) => (release = ok));
    const d = new FaultyDriver(demo.stand, (s) => demo.bus.scenario(s), {
      branches: { "Н-05": { run: async () => gate } },
      otherBusy: () => demo.scenarios.busy,
    });
    const human = new StandFaults({ demo: demo.stand.stand.demo!, currentMerchant: () => undefined, emit: (s) => demo.bus.scenario(s), held: (t) => d.holds(t) });
    const log = () => demo.stand.stand.demo!.log();
    const shop = demo.stand.stand.shops.find((s) => s.id !== VIOLATOR_SHOP.id)!;
    const from = log().length;
    expect(d.holds("Н-05")).toBe(false);
    expect(d.start("Н-05")).toEqual({ ok: true });
    // Удержание — сразу после start(), в том же такте: окна между взводом и удержанием нет (ревью П-11.2в № 3).
    expect(d.holds("Н-05")).toBe(true);
    expect(d.holds("Н-03")).toBe(false); // держит только свой тест
    expect(human.arm("Н-05", new URLSearchParams(`shop_id=${shop.id}`), "operator")).toEqual({ ok: false, code: "HELD_BY_DRIVER" });
    expect(human.disarm("Н-05", "operator")).toEqual({ ok: false, code: "HELD_BY_DRIVER" });
    // Стенд видел только взвод драйвера — на витрину нарушителя; ни перезаписи, ни снятия человеком.
    expect(log().slice(from).map((e) => `${e.what} ${e.test}`)).toEqual(["ARMED Н-05"]);
    release();
    await d.settled();
    expect(d.holds("Н-05")).toBe(false);
    expect(log().slice(from).map((e) => `${e.what} ${e.test}`)).toEqual(["ARMED Н-05", "DISARMED Н-05"]);
    // После ветки — человек снова может.
    expect(human.arm("Н-05", new URLSearchParams(`shop_id=${shop.id}`), "operator")).toMatchObject({ ok: true });
    expect(human.disarm("Н-05", "operator")).toMatchObject({ ok: true });
    await d.close();
  });

  it("сборка: взвод человеком через сборку видит ветку драйвера сборки — сразу после start() 409, после ветки 200 (ревью П-11.2в № 2)", async () => {
    const shop = demo.stand.stand.shops.find((s) => s.id !== VIOLATOR_SHOP.id)!;
    await demo.faulty!.settled();
    expect(demo.faulty!.start("Н-05")).toEqual({ ok: true });
    // В том же такте: настоящая ветка Н-05 ещё не дошла до первого запроса, взвод драйвера уже держится.
    expect(demo.standFaults!.arm("Н-05", new URLSearchParams(`shop_id=${shop.id}`), "operator")).toEqual({ ok: false, code: "HELD_BY_DRIVER" });
    expect(demo.standFaults!.disarm("Н-05", "operator")).toEqual({ ok: false, code: "HELD_BY_DRIVER" });
    await demo.faulty!.settled();
    expect(demo.standFaults!.arm("Н-05", new URLSearchParams(`shop_id=${shop.id}`), "operator")).toMatchObject({ ok: true });
    expect(demo.standFaults!.disarm("Н-05", "operator")).toMatchObject({ ok: true });
  });

  for (const how of ["abort", "close"] as const)
    it(`«${how === "abort" ? "прервать" : "закрытие драйвера"}» снимает удержание сразу: человек взводит, запоздалое снятие ветки его сбой не трогает (ревью № 3)`, async () => {
      const shop = demo.stand.stand.shops.find((s) => s.id !== VIOLATOR_SHOP.id)!;
      let release!: () => void;
      const gate = new Promise<void>((ok) => (release = ok));
      const d = new FaultyDriver(demo.stand, (s) => demo.bus.scenario(s), { branches: { "Н-05": { run: async () => gate } }, otherBusy: () => demo.scenarios.busy, closeWaitMs: 50 });
      const human = new StandFaults({ demo: demo.stand.stand.demo!, currentMerchant: () => undefined, emit: (s) => demo.bus.scenario(s), held: (t) => d.holds(t) });
      const log = () => demo.stand.stand.demo!.log();
      expect(d.start("Н-05")).toEqual({ ok: true });
      expect(d.holds("Н-05")).toBe(true);
      if (how === "abort") expect(d.abort()).toEqual({ ok: true });
      else await d.close();
      expect(d.holds("Н-05")).toBe(false);
      expect(human.arm("Н-05", new URLSearchParams(`shop_id=${shop.id}`), "operator")).toMatchObject({ ok: true });
      const from = log().length;
      release();
      await d.settled();
      expect(log().slice(from).filter((e) => e.test === "Н-05" && e.what === "DISARMED")).toEqual([]); // сбой человека цел
      expect(human.disarm("Н-05", "operator")).toMatchObject({ ok: true });
      if (how === "abort") await d.close();
    });

  it("П-11.2г (а): взвод человека на витрину нарушителя ветка держит всё время (человек — 409) и не снимает; после ветки человек снимает сам", async () => {
    let release!: () => void;
    const gate = new Promise<void>((ok) => (release = ok));
    const d = new FaultyDriver(demo.stand, (s) => demo.bus.scenario(s), { branches: { "Н-05": { run: async () => gate } }, otherBusy: () => demo.scenarios.busy });
    const human = new StandFaults({ demo: demo.stand.stand.demo!, currentMerchant: () => undefined, emit: (s) => demo.bus.scenario(s), held: (t) => d.holds(t) });
    const log = () => demo.stand.stand.demo!.log();
    expect(human.arm("Н-05", new URLSearchParams(`shop_id=${VIOLATOR_SHOP.id}`), "operator")).toMatchObject({ ok: true });
    expect(human.armedTarget("Н-05")).toEqual({ shop_id: VIOLATOR_SHOP.id });
    const from = log().length;
    expect(d.start("Н-05", { humanArm: human.armedTarget("Н-05")! })).toEqual({ ok: true });
    expect(d.holds("Н-05")).toBe(true); // сразу, в том же такте
    expect(human.disarm("Н-05", "operator")).toEqual({ ok: false, code: "HELD_BY_DRIVER" });
    expect(human.arm("Н-05", new URLSearchParams(`shop_id=${VIOLATOR_SHOP.id}`), "operator")).toEqual({ ok: false, code: "HELD_BY_DRIVER" });
    release();
    await d.settled();
    expect(d.holds("Н-05")).toBe(false);
    expect(log().slice(from).filter((e) => e.test === "Н-05" && (e.what === "ARMED" || e.what === "DISARMED"))).toEqual([]); // драйвер не взводил и не снимал
    expect(human.disarm("Н-05", "operator")).toMatchObject({ ok: true }); // сбой человека цел — снимает сам
    expect(human.armedTarget("Н-05")).toBeUndefined();
    await d.close();
  });

  it("П-11.2г через сборку: человек взвёл Н-05 на чужую витрину — /fault/Н-05 «не разыграно» ARMED_ELSEWHERE; на витрину нарушителя — ветка идёт по нему, итог «записи стенда сделаны»", async () => {
    const other = demo.stand.stand.shops.find((s) => s.id !== VIOLATOR_SHOP.id)!;
    // Признак «кто взвёл» обязателен и здесь (провенанс взвода): нажимает человек — `by=operator`. Дописывается только
    // взводу и снятию: маршрут драйвера «ПР» (`/fault/…`) этого параметра не знает, и подавать его туда незачем.
    const post = (p: string) =>
      fetch(`${demo.monitor.url}${p}${p.startsWith("/stand-fault/") ? `${p.includes("?") ? "&" : "?"}by=operator` : ""}`, {
        method: "POST",
        headers: { origin: demo.monitor.url },
      });
    const faultSteps = () => demo.bus.history().flatMap((i) => (i.stream === "scenario" && i.line.step.startsWith("fault.") ? [i.line] : []));
    const runFault = async () => {
      await demo.faulty!.settled();
      const n = faultSteps().length;
      expect((await post(`/fault/${encodeURIComponent("Н-05")}`)).status).toBe(202);
      await demo.faulty!.settled();
      return faultSteps().slice(n).at(-1)!;
    };
    expect((await post(`/stand-fault/${encodeURIComponent("Н-05")}/arm?shop_id=${other.id}`)).status).toBe(200);
    try {
      expect(await runFault()).toMatchObject({ step: "fault.failed", params: { test: "Н-05", code: "ARMED_ELSEWHERE" } });
    } finally {
      expect((await post(`/stand-fault/${encodeURIComponent("Н-05")}/disarm`)).status).toBe(200);
    }
    expect((await post(`/stand-fault/${encodeURIComponent("Н-05")}/arm?shop_id=${VIOLATOR_SHOP.id}`)).status).toBe(200);
    try {
      expect(await runFault()).toMatchObject({ step: "fault.recorded", params: { test: "Н-05" } });
    } finally {
      // Взвод человека драйвер не снял — снимает человек.
      expect((await post(`/stand-fault/${encodeURIComponent("Н-05")}/disarm`)).status).toBe(200);
    }
  });
});

describe("П-11.2б: без режима сбоев маршрута нет", () => {
  let demo: Demo;
  beforeAll(async () => {
    demo = await startDemo();
  }, 30_000);
  afterAll(async () => {
    await demo?.close();
  });

  it("/stand-fault/* — 404 на любой метод и путь, и со своим Origin, и с битой кодировкой", async () => {
    for (const method of ["POST", "GET"])
      for (const p of [`${encodeURIComponent("Н-11")}/arm`, `${encodeURIComponent("Н-11")}/disarm`, "%E0/arm"]) {
        const r = await fetch(`${demo.monitor.url}/stand-fault/${p}`, { method, headers: { origin: demo.monitor.url } });
        expect(r.status, `${method} ${p}`).toBe(404);
      }
  });
});

/** Провенанс прогона липкий (`ActProvenance`: поднялся — не опускается до перезапуска стенда), поэтому проверять его
 *  надо на **своём** стенде: в блоке выше взвод с `by=test` уже поднял признак, и «до взвода признака нет» там было бы
 *  проверкой порядка тестов, а не поведения (нашлось красным в прогоне каталога). */
describe("П26: провенанс прогона поднимается взводом сбоя (свой стенд)", () => {
  let demo: Demo;
  beforeAll(async () => {
    demo = await startDemo({ faults: true, passMs: 0 });
  }, 30_000);
  afterAll(async () => {
    await demo?.close();
  });
  const arm = (q: string, op = "arm") =>
    fetch(`${demo.monitor.url}/stand-fault/${encodeURIComponent("Н-11")}/${op}${q}`, { method: "POST", headers: { origin: demo.monitor.url } });

  // Одним тестом, а не тремя: признак липкий, и раздельные тесты зависели бы от порядка — это проверяло бы порядок,
  // а не поведение.
  it("by=test поднимает признак прогона и он липкий; взвод человеком и отказ по признаку его не поднимают", async () => {
    // Стенд только поднялся: роль оператора играл человек.
    expect(demo.monitor.provenance.byTest()).toBe(false);
    // Отказ **по самому признаку** его не поднимает: нажатия с разобранным `by` не было. Так же у кнопок реакции
    // (`pult-act.ts`: `press` зовётся после разбора) — форма взята у источника, а не придумана здесь.
    for (const q of ["", "?by=robot", "?by=operator&by=test"]) expect((await arm(q)).status, q).toBe(400);
    expect(demo.monitor.provenance.byTest()).toBe(false);
    // Взвод и снятие человеком — тоже не поднимают: признак про прогон, а не про всякое нажатие.
    expect((await arm("?by=operator")).status).toBe(200);
    expect((await arm("?by=operator", "disarm")).status).toBe(200);
    expect(demo.monitor.provenance.byTest()).toBe(false);
    expect((await arm("?by=test")).status).toBe(200);
    expect(demo.monitor.provenance.byTest()).toBe(true); // акт ACC-1 выйдет с пометкой «роль оператора играл прогон»
    // Липкий: нажатие человека после прогона его не опускает — иначе прогон спрятался бы за последним нажатием человека.
    expect((await arm("?by=operator", "disarm")).status).toBe(200);
    expect(demo.monitor.provenance.byTest()).toBe(true);
  });
});

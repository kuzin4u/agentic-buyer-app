// Г5.2 (решение владельца 08.12.2026, 15:27): **рассказ зрителю** о случае «повисший резерв» — ход событий и
// существенный момент. Проверяется на настоящих звеньях: линия шины (`parseWireItem`) → интерпретация (`interpret`) →
// случай (`storyOf`) → слова словаря. Ход событий берётся словами самих шагов ленты, поэтому тест и сверяет его **с
// фразами интерпретаций**, а не с переписанным в тест текстом: разойдись рассказ с лентой — здесь покраснеет.
//
// Главное, что защищает этот тест, — отрицание. Случай объявляется только когда удержание есть, итога нет и бюджет не
// возвращён; появись любое событие итога или возврата (или идёт срок прогона) — рассказа нет. Иначе зритель прочитал бы
// «деньги повисли» над оплаченной покупкой, то есть приложение решило бы за ядро (инвариант 2) и за Платформу
// (инвариант 6).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { interpret, LOCAL_STAND_EMULATED, STAGES, type Interpretation, type InterpretEnv } from "../../src/dashboards/interpret.js";
import { STORY } from "../../src/dashboards/phrases.js";
import { ABORT_STEPS, ABSENT_KEYS, HOLD_STEP, OUTCOME_STAGE, STORY_CASES, storyOf } from "../../src/dashboards/story.js";
import { parseWireItem } from "../../src/dashboards/wire.js";
import { buildDiagSnapshot } from "../../src/demo/diag.js";
import { STOP_STEPS } from "../../src/dashboards/interpret.js";
import { OUTCOME_STEPS } from "../../src/pult/tx.js";

const ENV: InterpretEnv = { snapshot: buildDiagSnapshot(), emulated: LOCAL_STAND_EMULATED };
const T0 = Date.UTC(2026, 11, 8, 12, 0, 0);
const at = (sec: number) => new Date(T0 + sec * 1000).toISOString();

/** Шаг сюжета — настоящим разбором линии шины: ключ, отброшенный разбором, покраснеет здесь. */
function step(seq: number, sec: number, name: string, params: Record<string, string> = {}): Interpretation {
  const w = parseWireItem({ stream: "scenario", line: { seq, at: at(sec), step: name, params } });
  if (w === undefined) throw new Error(`шаг ${name} не прошёл разбор линии`);
  return interpret(w, ENV);
}

/** Событие Платформы — тоже настоящим разбором линии; `source: "pao_event"`, иначе это не событие, а обращение. */
function event(seq: number, sec: number, what: string, cls: string, ids: Record<string, string> = {}): Interpretation {
  const w = parseWireItem({ stream: "monitor", event: { seq, at: at(sec), source: "pao_event", cls, what, ids } });
  if (w === undefined) throw new Error(`событие ${what} не прошло разбор линии`);
  return interpret(w, ENV);
}

/** Служебное обращение агента — запись уровня `detail`: в рассказ такие не идут, их место в мониторе. */
function call(seq: number, sec: number): Interpretation {
  const w = parseWireItem({
    stream: "monitor",
    event: { seq, at: at(sec), source: "agent_platform", cls: "mandate", what: "GET /pao/v1/mandates/{mandate_id}", ids: { mandate_id: "mnd_g52" } },
  });
  if (w === undefined) throw new Error("обращение не прошло разбор линии");
  return interpret(w, ENV);
}

/** Имя шага оплаты — **у источника шагов сюжета**, а не той же константой, что в коде: иначе переименование спрятало бы
 *  случай и ни один тест не покраснел бы (находка ревью подагента № 6). */
const SCENARIOS = readFileSync("src/demo/scenarios.ts", "utf8");
const emits = (name: string) => SCENARIOS.includes(`this.#step("${name}"`);

/** Прогон покупки, доведённый до оплаты и остановившийся без итога: ровно случай «повисший резерв». Шаг оплаты берётся
 *  **из источника**, найденный по эмитенту, а не повторён константой кода. */
const PAY_STEP = [...SCENARIOS.matchAll(/this\.#step\("(payment\.[a-z_]+)"/g)].map((m) => m[1]!)[0]!;
const hanging = (): Interpretation[] => [
  step(1, 0, "run.purchase"),
  step(2, 1, "order.placed", { order_id: "ord_g52", merchant_id: "mer_g52", total: "1 200,00 ₽" }),
  step(3, 2, PAY_STEP, { order_id: "ord_g52" }),
  // Служебное обращение уровня `detail` — в рассказ оно попасть не должно (находка ревью подагента № 10).
  call(4, 3),
];

const CLOSED = { closed: true };

describe("Г5.2: рассказ зрителю о повисшем резерве", () => {
  it("перечень случаев закрыт, и у каждого есть все слова в словаре — без слов случай показать нечем", () => {
    expect(STORY_CASES.length).toBeGreaterThan(0);
    for (const c of STORY_CASES) {
      for (const suffix of ["title", "moment"]) {
        const key = `${c}.${suffix}` as keyof typeof STORY;
        expect(Object.hasOwn(STORY, key), key).toBe(true);
        for (const lang of ["ru", "en"] as const) expect(STORY[key][lang], `${key} / ${lang}`).not.toBe("");
      }
    }
    // Названные отсутствия — все из того же словаря и на двух языках; перечень собран **из словаря**, обеими сторонами:
    // новое отсутствие в словаре попадает в рассказ само, а лишнего в перечне нет (находка ревью подагента № 8).
    expect(ABSENT_KEYS.length).toBeGreaterThan(0);
    for (const key of ABSENT_KEYS) for (const lang of ["ru", "en"] as const) expect(STORY[key][lang], `${key} / ${lang}`).not.toBe("");
    const fromDictionary = Object.keys(STORY).filter((k) => k.startsWith("reserve_hanging.no_"));
    expect([...ABSENT_KEYS].sort()).toEqual(fromDictionary.sort());
  });

  it("имена шагов — у источника шагов сюжета, а не рукописные копии (Р-1723, Р-1730)", () => {
    // Шаг оплаты и шаги прерывания ставит сюжет демо-стенда. Если он их переименует, случай перестанет опознаваться
    // молча — здесь и покраснеет (находка ревью подагента № 6).
    expect(emits(HOLD_STEP), HOLD_STEP).toBe(true);
    expect(HOLD_STEP).toBe(PAY_STEP); // имя взято у источника, а не повторено константой кода
    for (const s of ABORT_STEPS) expect(emits(s), s).toBe(true);
    // И обратная сторона: шага прерывания, который сюжет ставит, а перечень не знает, быть не должно.
    const inSource = [...SCENARIOS.matchAll(/this\.#step\("([a-z_.]*aborted)"/g)].map((m) => m[1]!);
    expect(new Set(inSource)).toEqual(new Set(ABORT_STEPS));
    // Стадия «Итог» — из перечня стадий источника, а не выдуманное слово.
    expect(STAGES).toContain(OUTCOME_STAGE);
  });

  it("стадия «Итог» накрывает **все** шаги остановки источников и события итога — рукописных перечней не нужно", () => {
    // Условие «итога нет» держится на стадии, которую считает `interpret`. Это проверяется на источниках остановки, а не
    // на выдуманном списке: `OUTCOME_STEPS` пульта и `STOP_STEPS` дашбордов. Разойдись стадия с ними — рассказ встанет
    // над завершённым прогоном, то есть вернётся блокер № 1 ревью подагента.
    const stepsOf = [...OUTCOME_STEPS, ...STOP_STEPS];
    expect(stepsOf.length).toBeGreaterThan(5);
    for (const name of stepsOf) {
      const r = step(9, 8, name, { code: "X", state: "STOPPED", order_id: "ord_g52", mandate_id: "mnd_g52", merchant_id: "mer_g52", op_ref: "op_g52", status: "AUTHORIZED" });
      expect(r.stage, `шаг ${name}`).toBe(OUTCOME_STAGE);
      expect(storyOf([...hanging(), r], CLOSED), `шаг ${name}`).toBeUndefined();
    }
  });

  it("случай опознан: ход событий — словами самих шагов ленты, момент и отсутствия — из словаря", () => {
    const items = hanging();
    const s = storyOf(items, CLOSED)!;
    expect(s.case).toBe("reserve_hanging");
    expect(s.title).toEqual(STORY["reserve_hanging.title"]);
    expect(s.moment).toEqual(STORY["reserve_hanging.moment"]);
    expect(s.absent).toEqual(ABSENT_KEYS.map((k) => STORY[k]));
    // Ход событий — ровно фразы шагов сделки этой ленты, в её порядке: рассказ не пишется заново.
    expect(s.events).toEqual(items.filter((x) => x.level === "key").map((x) => x.phrase));
    // И служебной записи в нём нет: в ленте она есть, в рассказе её быть не должно (находка ревью подагента № 10).
    const service = items.filter((x) => x.level === "detail");
    expect(service.length).toBeGreaterThan(0);
    expect(s.events.length).toBe(items.length - service.length);
    for (const x of service) expect(s.events).not.toContainEqual(x.phrase);
    for (const e of s.events) for (const lang of ["ru", "en"] as const) expect(e[lang], lang).not.toBe("");
    // И он говорит о заказе и об оплате — то есть зритель читает, до чего дело дошло, а не одно заглавие.
    expect(s.events.some((e) => e.ru.includes("ord_g52"))).toBe(true);
  });

  it("слова не утверждают больше измеренного: ни «не оплачено», ни «оплачено»", () => {
    const s = storyOf(hanging(), CLOSED)!;
    // Правило, а не вкус: слово «оплачено» в рассказе допустимо **только** в парном отрицании («ни оплаченной, ни
    // неоплаченной» — это и есть отказ судить), и никогда само по себе. Поэтому проверяется каждое вхождение, а не
    // наличие слова: «не оплачено» и «оплачено» — оба утверждения о мире, которого рассказ не читал (инвариант 6).
    const paired = (text: string, word: RegExp, near: RegExp) => {
      for (const m of text.matchAll(word)) {
        const before = text.slice(Math.max(0, m.index - 48), m.index);
        expect(near.test(before), `«${m[0]}» вне парного отрицания: …${before}${m[0]}`).toBe(true);
      }
    };
    for (const t of [s.title, s.moment, ...s.absent]) {
      // Границу слова по-русски `\b` не ставит (она про латиницу) — отсюда явная рамка из «не-букв».
      paired(t.ru, /оплачен\p{L}*/giu, /(^|[^\p{L}])ни[^\p{L}]/u);
      paired(t.en, /\bunpaid\b|\bpaid\b/gi, /\bneither\b|\bnor\b/i);
    }
    // Существенный момент называет то, ради чего случай и показывается — и ни словом об удержании, которого приложение
    // не читало (блокер № 3 ревью подагента).
    expect(s.moment.ru).toContain("оплата начата");
    expect(s.moment.ru).toContain("не догадывается");
    expect(s.moment.ru).toContain("бюджет");
    expect(s.moment.en).toContain("does not guess");
    for (const t of [s.title, s.moment, ...s.absent]) {
      expect(t.ru, "утверждение об удержании денег").not.toMatch(/деньги удержан|удержание есть/i);
      expect(t.en, "a claim that money is held").not.toMatch(/money is held/i);
    }
  });

  it("итог пришёл — рассказа нет: ни по событию операции, ни по исчерпанию поручения", () => {
    for (const [what, cls] of [
      ["operation.authorized", "outcome"],
      ["operation.declined", "decline"],
      ["operation.settled", "outcome"],
      ["operation.refunded", "outcome"],
      ["mandate.exhausted", "mandate"],
    ] as const) {
      const ev = event(9, 8, what, cls, { op_ref: "op_g52", mandate_id: "mnd_g52" });
      // Каждое из них — стадия «Итог» по разбору, а не по моему списку: условие держится стадией.
      expect(ev.stage, what).toBe(OUTCOME_STAGE);
      expect(storyOf([...hanging(), ev], CLOSED), what).toBeUndefined();
    }
  });

  it("прогон прерван человеком — рассказа нет: оплаты не будет, и повисшим это называть не за что", () => {
    for (const s of ABORT_STEPS) {
      expect(storyOf([...hanging(), step(9, 8, s, { code: "CONFIRMATION_ABORTED", order_id: "ord_g52" })], CLOSED), s).toBeUndefined();
    }
  });

  it("сюжет 7 (клиент не подтвердил покупку) — **принятый** прогон, и рассказа над ним нет", () => {
    // Ровно блокер № 1 ревью подагента: шаг оплаты у этого сюжета есть, а итога по операции нет — и рассказ «деньги
    // повисли» встал бы над прогоном, который паспорт принимает. Лента собрана как у сюжета: оплата, затем остановка
    // ядра по решению клиента.
    const run7 = [...hanging(), step(9, 8, "upk.declined", { code: "CONFIRMATION_REJECTED", order_id: "ord_g52", mandate_id: "mnd_g52", state: "STOPPED" })];
    expect(run7.some((x) => x.ref === "upk.declined")).toBe(true);
    expect(storyOf(run7, CLOSED)).toBeUndefined();
  });

  it("оплата не начиналась — рассказа нет: повисать нечему", () => {
    expect(storyOf([step(1, 0, "run.purchase"), step(2, 1, "cart.created", { mandate_id: "mnd_g52" })], CLOSED)).toBeUndefined();
  });

  it("срок прогона ещё идёт — рассказа нет: итог может прийти, и объявлять резерв повисшим рано", () => {
    expect(storyOf(hanging(), { closed: false })).toBeUndefined();
    expect(storyOf(hanging(), { closed: true })).toBeDefined();
  });
});

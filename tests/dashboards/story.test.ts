// Г5.2 (решение владельца 08.12.2026, 15:27): **рассказ зрителю** о случае «повисший резерв» — ход событий и
// существенный момент. Проверяется на настоящих звеньях: линия шины (`parseWireItem`) → интерпретация (`interpret`) →
// случай (`storyOf`) → слова словаря. Ход событий берётся словами самих шагов ленты, поэтому тест и сверяет его **с
// фразами интерпретаций**, а не с переписанным в тест текстом: разойдись рассказ с лентой — здесь покраснеет.
//
// Что этот тест защищает. Случай опознаётся **словом ядра**: записью остановки покупки с кодом «итог оплаты не
// подтверждён», относящейся к поручению-намерению этого прогона, и только если ядро не прочитало одобрение операции.
// Ни стадия ленты, ни уровень записи, ни отсутствие событий в условии не участвуют — и каждая из этих мер стоила по
// блокеру ревью:
//   стадия и имена `operation.*` из словаря — рассказ **появлялся там, где не должен** (сюжет 7, сюжет 3);
//   «нет записи стадии „Итог“» — рассказ **исчезал там, где должен быть**: стадию несут и обращения за итогом;
//   «стадия и уровень `key`» — уровень пересчитывается в `key` у любой записи с кодом, в том числе у самого слова;
//   `purchase.unfinished` + `PAYMENT_OUTCOME` — такой пары ядро не пишет **никогда**;
//   `payment.unconfirmed` — её нет, когда ядро останавливается своим кодом, то есть в учебниковом повисшем резерве;
//   сверка по `mandate_id` шагов — у шагов `cart.*` его нет, и рассказ исчезал в сюжетах 2, 3, 6 и 9.
// Общее у всех шести: признак был выведен из источника правильно **по форме** и не работал **по сути**. Отсюда живой
// тест достижимости (`tests/demo/story-reachable-live.test.ts`) — он здесь не для полноты, а потому что без него такую
// ошибку не видно.
// Про удержание и возврат бюджета тест ничего не утверждает и утверждать не должен: приложение их не читало — отсюда
// проверка, запрещающая обоим языкам слова «деньги удержаны».
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { interpret, LOCAL_STAND_EMULATED, STAGES, type Interpretation, type InterpretEnv } from "../../src/dashboards/interpret.js";
import { STORY } from "../../src/dashboards/phrases.js";
import { afterPayment, stopNext } from "agentic-buyer-ref/src/agent/declines/table.js";
import { PURCHASE_STATES } from "agentic-buyer-ref/src/agent/pipeline/machine.js";
import { DIAG } from "agentic-buyer-ref/src/agent/compose.js";
import { absentKeysOf, HOLD_STEP, isCoreWord, OUTCOME_STAGE, runIdsOf, SETTLING_STATE, STOP_RECORD, STOPPED_STATE, STORY_CASES, storyOf, UNCONFIRMED_CODE, type StoryCase } from "../../src/dashboards/story.js";
import { parseWireItem } from "../../src/dashboards/wire.js";
import { buildDiagSnapshot } from "../../src/demo/diag.js";
import { moneyView, type MoneyView } from "../../src/demo/money.js";
import { STOP_STEPS } from "../../src/dashboards/interpret.js";
import { OUTCOME_STEPS } from "../../src/pult/tx.js";

const ENV: InterpretEnv = { snapshot: buildDiagSnapshot(), emulated: LOCAL_STAND_EMULATED };
const T0 = Date.UTC(2026, 11, 8, 12, 0, 0);
const at = (sec: number) => new Date(T0 + sec * 1000).toISOString();

/** Шаг сюжета — настоящим разбором линии шины: ключ, отброшенный разбором, покраснеет здесь. Сумма — в той форме, в
 *  которой её ставит шина (`MoneyView`: минимальные единицы, валюта и текст по языку), а не строкой со знаком валюты:
 *  строку разбор пропускает, и фикстура держала бы форму, которой стенд не пишет (замечание № 1 седьмого ревью
 *  подагента; правило 2 планов рынков — формат суммы по валюте и языку, не литералом «₽»). */
function step(seq: number, sec: number, name: string, params: Record<string, string | MoneyView> = {}): Interpretation {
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

/** Своё обращение агента **без идентификаторов** — маршрут без параметров пути (реквизит, решение ADP, лимит банка). */
function callNoIds(seq: number, sec: number, what: string, cls: string): Interpretation {
  const w = parseWireItem({ stream: "monitor", event: { seq, at: at(sec), source: "agent_platform", cls, what, ids: {} } });
  if (w === undefined) throw new Error(`обращение ${what} не прошло разбор линии`);
  return interpret(w, ENV);
}

/** Служебное обращение агента — запись уровня `detail`: в рассказ такие не идут, их место в мониторе. */
function call(seq: number, sec: number, what = "GET /pao/v1/mandates/{mandate_id}", cls = "mandate"): Interpretation {
  const w = parseWireItem({
    stream: "monitor",
    // Значения — те же, что у шагов прогона, и **разные у разных сущностей** (правило фикстуры): поручение корзины
    // `mnd_cart_g52`, операция `op_g52`. Прежнее `mnd_g52` стояло здесь и поручением корзины, и поручением-намерением
    // слова ядра: связывание на этих проверках не стояло, но читатель различить сущности не мог (замечание № 3
    // седьмого ревью подагента).
    event: { seq, at: at(sec), source: "agent_platform", cls, what, ids: { mandate_id: "mnd_cart_g52", op_ref: "op_g52" } },
  });
  if (w === undefined) throw new Error(`обращение ${what} не прошло разбор линии`);
  return interpret(w, ENV);
}

/** Запись журнала агента (поток консоли) — тоже настоящим разбором линии. */
// Поля — **только те, что ставит сам источник**: подставлять `ref` и `detail` всем записям было нельзя, у
// `payment.unconfirmed` ядро пишет лишь причину и поручение (`machine.ts`), и фикстура держала форму, которой не бывает
// (находка № 11 шестого ревью — тот же класс, что блокер № 3 пятого).
function journal(seq: number, sec: number, kind: string, extra: Record<string, string> = {}): Interpretation {
  const w = parseWireItem({ stream: "console", line: { seq, at: at(sec), kind, ...extra } });
  if (w === undefined) throw new Error(`запись журнала ${kind} не прошла разбор линии`);
  return interpret(w, ENV);
}

/** **Слово ядра, которым опознаётся случай**: запись остановки покупки с кодом «итог оплаты не подтверждён». Ядро пишет
 *  её на **обоих** путях — и когда заменило чужой код, и когда остановилось своим. */
const stopped = (seq: number, sec: number, code = UNCONFIRMED_CODE, mandate = "int_g52", detail = "STOPPED"): Interpretation =>
  journal(seq, sec, "purchase.stage", { detail, reason: code, mandate });

/** Запись `payment.unconfirmed` — **спутник** слова на первом пути (ядро заменило чужой код). Сама по себе случай не
 *  опознаёт: на втором пути её нет, и признак по ней молчал бы в учебниковом повисшем резерве. */
const unconfirmed = (seq: number, sec: number, code = "MANDATE_REVOKED"): Interpretation =>
  journal(seq, sec, "payment.unconfirmed", { reason: code, mandate: "int_g52" });

/** Запись `purchase.unfinished` — **другое** слово ядра: оно о том, что осталось незавершённым при полной остановке. */
const unfinished = (seq: number, sec: number, what: string, code = "MANDATE_REVOKED"): Interpretation =>
  journal(seq, sec, "purchase.unfinished", { detail: what, reason: code });

/** **Чтение операции у Платформы** — обращение агента, которому `interpret` ставит стадию «Итог» при уровне `detail`
 *  (`META`, `GET /pao/v1/operations/{op_ref}`). Запись настоящая, через разбор линии, а не рукописный объект: именно её
 *  отсутствие в фикстуре спрятало блокер ревью чата 08.12, 20:00 (`Г5.2б`). Агент обязан читать итог у Платформы — на
 *  этом стоит инвариант 6, — поэтому такая строка в прогоне Г5 есть, и рассказ не должен от неё исчезать. */
const readOperation = (seq: number, sec: number) => call(seq, sec, "GET /pao/v1/operations/{op_ref}", "outcome");

/** Имя шага оплаты — **у источника шагов сюжета**, а не той же константой, что в коде: иначе переименование спрятало бы
 *  случай и ни один тест не покраснел бы (находка ревью подагента № 6). */
const SCENARIOS = readFileSync("src/demo/scenarios.ts", "utf8");
const emits = (name: string) => SCENARIOS.includes(`this.#step("${name}"`);

/** Прогон покупки, доведённый до оплаты и остановившийся без итога: ровно случай «повисший резерв». Шаг оплаты берётся
 *  **из источника**, найденный по эмитенту, а не повторён константой кода. */
const PAY_STEP = [...SCENARIOS.matchAll(/this\.#step\("(payment\.[a-z_]+)"/g)].map((m) => m[1]!)[0]!;
const hanging = (): Interpretation[] => [
  step(1, 0, "run.purchase"),
  // Поручение-намерение прогона приходит шагом сюжета полем `intent_id` — поручения корзины шаг `cart.*` не несёт
  // вовсе (стенд его там не ставит нарочно, `scenarios.ts`), а слово ядра приходит именно с поручением-намерением.
  // Значения разных сущностей здесь различны (правило фикстуры): намерение `int_g52`, корзина `mnd_cart_g52`,
  // заказ `ord_g52`, операция `op_g52`.
  // Поля — те, что ставит источник (`scenarios.ts`: название, продавец, намерение, артикул, цена, количество, итог):
  // с неполным набором фраза собиралась с прочерками, то есть держала вид, которого в прогоне не бывает.
  step(2, 1, "cart.card", {
    intent_id: "int_g52",
    title: "товар",
    merchant_id: "mer_g52",
    sku: "sku_g52",
    price: moneyView({ minor: 120_000, currency: "RUB" }),
    qty: "1",
    total: moneyView({ minor: 120_000, currency: "RUB" }),
  }),
  step(3, 2, "cart.created", { mandate_id: "mnd_cart_g52", intent_id: "int_g52" }),
  // Поля шага — те, что ставит источник (`scenarios.ts`: заказ, поручение корзины, продавец, сумма): без поручения
  // корзины перекрёстная сверка идентификаторов проверялась слабее, чем живьём, а сумма строкой со знаком «₽» — форма,
  // которой шина не пишет (замечание № 1 седьмого ревью подагента).
  step(4, 3, "order.placed", {
    order_id: "ord_g52",
    mandate_id: "mnd_cart_g52",
    merchant_id: "mer_g52",
    total: moneyView({ minor: 120_000, currency: "RUB" }),
    title: "товар",
    sku: "sku_g52",
    qty: "1",
  }),
  step(5, 4, PAY_STEP, { order_id: "ord_g52" }),
  // Служебное обращение уровня `detail` — в рассказ оно попасть не должно (находка ревью подагента № 10).
  call(6, 5),
  // И **чтение итога у Платформы**: агент его делает (инвариант 6), стадия у записи — «Итог», а итога нет (блокер ревью
  // чата `Г5.2б`). Рассказ обязан остаться.
  readOperation(7, 6),
  // Настоящая **пара** записей ядра первого пути: спутник и само слово — остановка с кодом неподтверждённого итога.
  // Поручение у обеих — **поручение-намерение** покупки, его ставит ядро.
  unconfirmed(8, 7),
  stopped(9, 8),
];

/** Второй путь ядра: оно остановилось **своим** кодом (срок итога вышел, поиск итога не дал) — спутника нет, и прежний
 *  признак молчал бы ровно здесь. Это учебниковый повисший резерв. */
const hangingOwnCode = (): Interpretation[] => [...hanging().filter((x) => x.ref !== "payment.unconfirmed")];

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
    // Перечень отсутствий у **каждого** случая свой, собирается из словаря и сверяется с обеих сторон (Р-1511).
    for (const c of STORY_CASES) {
      const keys = absentKeysOf(c);
      expect(keys.length, c).toBeGreaterThan(0);
      for (const key of keys) for (const lang of ["ru", "en"] as const) expect(STORY[key][lang], `${key} / ${lang}`).not.toBe("");
      expect([...keys].sort()).toEqual(Object.keys(STORY).filter((k) => k.startsWith(`${c}.no_`)).sort());
    }
  });

  it("имена шагов и записей — у источников, а не рукописные копии (Р-1723, Р-1730)", () => {
    // Шаг оплаты ставит сюжет демо-стенда. Переименует — случай перестал бы опознаваться молча, здесь покраснеет.
    expect(emits(HOLD_STEP), HOLD_STEP).toBe(true);
    expect(HOLD_STEP).toBe(PAY_STEP); // имя взято у источника, а не повторено константой кода
    // Слово ядра приложение знает: у записи есть своя фраза на двух языках и свой раздел ленты, а не общая заглушка
    // «Журнал агента» — иначе зритель читал бы имя записи вместо смысла.
    const word = stopped(1, 0);
    expect(isCoreWord(word)).toBe(true);
    expect(word.level).toBe("key");
    expect(word.stage).toBe(OUTCOME_STAGE);
    // Код у слова разобран как код реестра ядра, а не выужен из текста фразы.
    expect(word.who?.code).toBe(UNCONFIRMED_CODE);
    for (const lang of ["ru", "en"] as const) {
      expect(word.phrase[lang], lang).not.toBe("");
      expect(word.phrase[lang], `заглушка вместо фразы (${lang})`).not.toContain(STOP_RECORD);
    }
    // Спутник первого пути приложение тоже знает — своей фразой, а не заглушкой «Журнал агента».
    const mate = unconfirmed(2, 1);
    for (const lang of ["ru", "en"] as const) expect(mate.phrase[lang], `заглушка вместо фразы (${lang})`).not.toContain("payment.unconfirmed");
    // И слово случая — только остановка **с этим кодом**: ни спутник, ни остановка по другой причине им не становятся.
    expect(isCoreWord(mate)).toBe(false);
    expect(isCoreWord(journal(3, 2, "purchase.stage", { detail: "STOPPED" }))).toBe(false);
    expect(isCoreWord(stopped(4, 3, "CONFIRMATION_REJECTED"))).toBe(false);
    expect(isCoreWord(unfinished(5, 4, "PAYMENT_OUTCOME"))).toBe(false);
    // Уточнение остановки форму записи не меняет: `STOPPED:уточнение` — то же слово (Р40 п. 6 ядра).
    expect(isCoreWord(stopped(6, 5, UNCONFIRMED_CODE, "int_g52", "STOPPED:CART_POLICY_EXCLUDED"))).toBe(true);
    // Стадия «Итог» — из перечня стадий источника, а не выдуманное слово.
    expect(STAGES).toContain(OUTCOME_STAGE);
  });

  it("оба пути ядра к неподтверждённому итогу опознаются — и второй прежний признак терял", () => {
    // Путь 1: ядро заменило чужой код (отзыв поручения, сбой) — рядом со словом есть спутник `payment.unconfirmed`.
    expect(afterPayment("MANDATE_REVOKED")).toBe(UNCONFIRMED_CODE); // замена — измерением у ядра
    expect(storyOf(hanging())?.case).toBe("reserve_hanging");
    // Путь 2: ядро остановилось **своим** кодом — срок итога вышел, поиск итога не дал. `afterPayment` его не заменяет,
    // значит спутника ядро не пишет; признак по спутнику молчал бы ровно в учебниковом повисшем резерве (блокер № 1
    // третьего ревью подагента). Условие держится записью остановки, поэтому случай опознан и здесь.
    expect(afterPayment(UNCONFIRMED_CODE)).toBe(UNCONFIRMED_CODE); // свой код ядро не заменяет
    const own = hangingOwnCode();
    expect(own.some((x) => x.ref === "payment.unconfirmed"), "спутника на этом пути быть не должно").toBe(false);
    expect(storyOf(own)?.case, "учебниковый повисший резерв не опознан").toBe("reserve_hanging");
  });

  it("слово случая ядро **правда** пишет: путь записи проверен прогоном функций ядра (Р-1723, Р-1730)", () => {
    // Блокер № 1 ревью подагента к Г5.2б: прежний признак — пара «`purchase.unfinished` + `PAYMENT_OUTCOME`» — не
    // наступает никогда, потому что запись пишется только при `stopNext(reason) === "STOP_ALL"`, а у кода
    // неподтверждённого итога действие другое. Поэтому здесь проверяется **путь записи**, а не форма значения.
    expect(stopNext(UNCONFIRMED_CODE)).not.toBe("STOP_ALL"); // значит `purchase.unfinished` по этому коду ядро не пишет
    // Код неподтверждённого итога — из реестра ядра, а не моя строка: реестр знает его и описывает человеку.
    expect(Object.hasOwn(DIAG, UNCONFIRMED_CODE), UNCONFIRMED_CODE).toBe(true);
    // А слово `payment.unconfirmed` ядро пишет ровно тогда, когда код остановки заменён итоговым, — то есть когда пакет
    // оплаты ушёл. Это измеряется прогоном `afterPayment` ядра: есть коды, которые она заменяет (пакет ушёл — итог
    // неизвестен), и есть итоговые, которые она оставляет как есть (исход известен, слова случая не будет).
    const codes = Object.keys(DIAG);
    const replaced = codes.filter((c) => afterPayment(c as Parameters<typeof afterPayment>[0]) !== c);
    expect(replaced.length, "ни один код не заменяется — слово случая ядро не напишет никогда").toBeGreaterThan(0);
    for (const c of replaced) expect(afterPayment(c as Parameters<typeof afterPayment>[0]), c).toBe(UNCONFIRMED_CODE);
    // Итоговый код ядро не заменяет — такая остановка словом случая не сопровождается.
    expect(afterPayment(UNCONFIRMED_CODE)).toBe(UNCONFIRMED_CODE);
    // Достижимость этого пути проверяет **живой прогон** — `tests/demo/story-reachable-live.test.ts`; сверять его текст
    // отсюда бессмысленно (находка № 8 третьего ревью): это проверяло бы буквы, а не поведение.
  });

  it("другие слова ядра случаем не становятся: «что осталось незавершённым» — не «итог неизвестен»", () => {
    // `purchase.unfinished` ядро пишет при полной остановке и говорит им о другом: что осталось недоделанным. Рассказа
    // по нему нет — иначе случай встал бы над любой остановкой, включая отказ клиента и прерывание человеком.
    for (const what of ["SEARCH", "CHOICE", "ORDER", "PAYMENT", "PAYMENT_OUTCOME", "SETTLEMENT"]) {
      const run = [...hanging().filter((x) => !isCoreWord(x)), unfinished(6, 5, what)];
      expect(storyOf(run), `слово ядра о незавершённом: ${what}`).toBeUndefined();
    }
  });

  it("`Г5.2б`: обращения **за** итогом рассказ не гасят — ни стадия, ни уровень тут не мера", () => {
    // Стадию «Итог» несёт и чтение операции, и запись `operation.status`, а уровень у записи с кодом пересчитывается в
    // `key`. Поэтому ни то, ни другое мерой «дело кончилось» быть не может — и ни одна из этих записей не гасит рассказ.
    const read = readOperation(9, 8);
    expect(read.stage).toBe(OUTCOME_STAGE); // стадия та же, что у настоящего итога
    expect(isCoreWord(read)).toBe(false); // но словом ядра о незавершённом это не является
    const cases: readonly (readonly [string, Interpretation])[] = [
      ["чтение операции", read],
      ["журнал operation.status", journal(11, 10, "operation.status")],
      ["журнал operation.status с кодом", journal(12, 11, "operation.status", { reason: "OPERATION_RESULT_UNCONFIRMED" })],
      ["журнал purchase.stage STOPPED", journal(13, 12, "purchase.stage", { detail: "STOPPED" })],
      ["событие Платформы пришло позже срока ядра", event(15, 14, "operation.authorized", "outcome", { op_ref: "op_g52" })],
    ];
    for (const [name, r] of cases) {
      // Уровень у записи с кодом пересчитывается в `key`, стадия у всех этих записей — «Итог». Мерь условие стадией или
      // уровнем — и рассказ снимала бы любая из них; меряем словом ядра, поэтому ни одна не снимает.
      expect(storyOf([...hanging(), r])?.case, name).toBe("reserve_hanging");
      expect(isCoreWord(r), name).toBe(false);
    }
    // Само слово случая — тоже уровня `key` и стадии «Итог»: мерь условие уровнем или стадией, и рассказ гасила бы
    // ровно та запись, которая случай и объявляет. Это и был блокер правки по ревью чата, измеренный здесь.
    const word = stopped(14, 13);
    expect(word.stage).toBe(OUTCOME_STAGE);
    expect(word.level).toBe("key");
    expect(isCoreWord(word)).toBe(true);
  });

  it("шаги остановки ядра сами рассказа не снимают и не ставят — его ставит только слово ядра", () => {
    // Условие не держится ни на стадии шага, ни на `params.state` (его значение приходит от живого конвейера, и
    // объявлять его в тесте было бы объявлением величины при живом источнике — находка № 4 первого ревью). Шаг остановки
    // без слова ядра рассказа не даёт, а со словом — даёт: решает ядро, не стадия шага.
    for (const name of [...OUTCOME_STEPS, ...STOP_STEPS]) {
      const base = hanging().filter((x) => !isCoreWord(x));
      const r = step(9, 8, name, { code: "X", order_id: "ord_g52", mandate_id: "mnd_cart_g52", merchant_id: "mer_g52", op_ref: "op_g52" });
      expect(storyOf([...base, r]), `шаг ${name} без слова ядра`).toBeUndefined();
      expect(storyOf([...base, r, stopped(10, 9)])?.case, `шаг ${name} со словом ядра`).toBe("reserve_hanging");
    }
  });

  it("случай опознан: ход событий — словами самих шагов ленты, момент и отсутствия — из словаря", () => {
    const items = hanging();
    const s = storyOf(items)!;
    expect(s.case).toBe("reserve_hanging");
    expect(s.title).toEqual(STORY["reserve_hanging.title"]);
    expect(s.moment).toEqual(STORY["reserve_hanging.moment"]);
    expect(s.absent).toEqual(absentKeysOf("reserve_hanging").map((k) => STORY[k]));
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
    const s = storyOf(hanging())!;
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

  it("покупка завершилась — слова ядра о незавершённом нет, и рассказа нет", () => {
    // Итог пришёл и прочитан — ядро запись `purchase.unfinished` не пишет совсем. Лента такого прогона: оплата, события
    // операции, журнал исполнения. Рассказа над ней нет, и держится это не перечнем событий, а отсутствием слова ядра.
    const done = [
      ...hanging().filter((x) => !isCoreWord(x)),
      event(7, 6, "operation.authorized", "outcome", { op_ref: "op_g52" }),
      event(8, 7, "operation.settled", "outcome", { op_ref: "op_g52" }),
      journal(9, 8, "operation.status", { detail: "SETTLED" }),
    ];
    expect(done.some((x) => x.stage === OUTCOME_STAGE)).toBe(true);
    expect(storyOf(done)).toBeUndefined();
  });

  it("сюжет 7 (клиент не подтвердил покупку) — **принятый** прогон, и рассказа над ним нет", () => {
    // Блокер № 1 ревью подагента: шаг оплаты у этого сюжета есть, а итога по операции нет — и рассказ «деньги повисли»
    // встал бы над прогоном, который паспорт принимает. Теперь различает ядро: исход известен (клиент отказал), и
    // слова случая оно не пишет — его код остановки итоговый, замены не было;
    // проверено **прогоном функции ядра** `afterPayment`, а не моим утверждением о её поведении.
    expect(afterPayment("CONFIRMATION_REJECTED")).toBe("CONFIRMATION_REJECTED");
    const run7 = [
      ...hanging().filter((x) => !isCoreWord(x)),
      step(9, 8, "upk.declined", { code: "CONFIRMATION_REJECTED", order_id: "ord_g52", mandate_id: "mnd_cart_g52" }),
      unfinished(10, 9, "PAYMENT", "CONFIRMATION_REJECTED"),
    ];
    expect(run7.some((x) => x.ref === "upk.declined")).toBe(true);
    expect(storyOf(run7)).toBeUndefined();
  });

  it("слово чужого прогона рассказа не ставит: поручение сверяется с прогоном (находка № 5)", () => {
    // Прогоны на стенде накладываются, а отрезок ленты режется по метке прогона. Слово ядра с поручением **другой**
    // покупки, попавшее в этот отрезок, случаем не становится — иначе рассказ встал бы над чужим прогоном.
    // Слово чужой покупки приходит **со своим спутником** — ядро пишет пару с одним и тем же поручением. Поэтому
    // сверять «есть ли такое поручение у какой-нибудь записи» бесполезно: спутник её всегда и подтвердит (блокер № 3
    // третьего ревью). Сверка идёт с поручениями шагов сюжета этого прогона.
    const alienPair = [
      journal(8, 7, "payment.unconfirmed", { reason: "MANDATE_REVOKED", mandate: "mnd_other" }),
      stopped(9, 8, UNCONFIRMED_CODE, "mnd_other"),
    ];
    expect(alienPair[1]!.ids?.mandate_id).toBe("mnd_other"); // поручение у слова есть — проверка не пустая
    expect(isCoreWord(alienPair[1]!)).toBe(true); // и словом случая оно является — отсекает именно привязка
    expect(storyOf([...hanging().filter((x) => !isCoreWord(x)), ...alienPair])).toBeUndefined();
    // А со своим поручением — тот же прогон и тот же рассказ.
    expect(storyOf(hanging())?.case).toBe("reserve_hanging");
    // Поручения у слова нет вовсе — отнести его к прогону нечем, рассказа нет: приложение не угадывает.
    const noMandate = journal(10, 9, "purchase.stage", { detail: "STOPPED", reason: UNCONFIRMED_CODE });
    expect(storyOf([...hanging().filter((x) => !isCoreWord(x)), noMandate])).toBeUndefined();
    // И в ход событий чужие записи не идут, даже когда рассказ свой: иначе зритель прочитал бы в одном рассказе два
    // разных дела (находка № 7 четвёртого ревью).
    const alienWord = journal(11, 10, "purchase.unfinished", { detail: "PAYMENT", reason: "MANDATE_REVOKED", mandate: "mnd_other" });
    expect(alienWord.level, "чужая запись должна быть шагом сделки — иначе проверка пустая").toBe("key");
    const s = storyOf([...hanging(), alienWord])!;
    expect(s.case).toBe("reserve_hanging");
    expect(s.events).not.toContainEqual(alienWord.phrase);
  });

  it("чужое по общему продавцу не впускается, своё без идентификаторов не выбрасывается (блокеры № 3 и № 4 шестого ревью)", () => {
    // Продавец и витрина **общие на стенд**: по ним «своё» от чужого не отличить. Сверка шла по всем идентификаторам —
    // и чужая запись с тем же `merchant_id` проходила в рассказ: зритель читал в рассказе о неподтверждённом итоге
    // «операция одобрена» чужого прогона.
    const merchant = "mer_g52";
    expect(hanging().some((x) => x.ids?.merchant_id === merchant), "продавец должен быть у шагов — иначе проба пустая").toBe(true);
    const alienByMerchant = journal(11, 10, "purchase.unfinished", { detail: "PAYMENT", reason: "MANDATE_REVOKED", mandate: "mnd_other", merchant });
    expect(alienByMerchant.level).toBe("key");
    expect(alienByMerchant.ids?.merchant_id).toBe(merchant); // общий идентификатор у записи есть — проверка не пустая
    expect(storyOf([...hanging(), alienByMerchant])!.events).not.toContainEqual(alienByMerchant.phrase);

    // А **своё** служебное обращение агента идентификаторов покупки не несёт вовсе — маршрут без параметров пути. Шага
    // «агент запросил реквизит» зритель в рассказе о повисшем резерве не увидеть не может: требование «у записи должен
    // быть наш идентификатор» выбрасывало именно его.
    // Маршрут — **настоящий**, уровня `key` и без параметров пути: `POST /pao/v1/credentials` (таблица обращений
    // `interpret.ts`). Прежде здесь стоял `GET /pao/v1/credentials`, которого в таблице нет: уровень у него выходил
    // `detail`, условие `if (level === "key")` было ложно **всегда**, и ветвь `ids.length === 0` в `notAlien` не
    // защищал никто — снятие её не покраснело бы (блокер № 2 седьмого ревью подагента).
    const ownNoIds = callNoIds(12, 11, "POST /pao/v1/credentials", "credential");
    expect(ownNoIds.ids?.mandate_id).toBeUndefined();
    expect(ownNoIds.level, "проба пуста: обращение без идентификаторов должно быть шагом сделки").toBe("key");
    const own = storyOf([...hanging(), ownNoIds])!;
    expect(own.events, "своё обращение без идентификаторов выброшено из рассказа").toContainEqual(ownNoIds.phrase);
  });

  it("прочитанный ядром ответ по операции — в ходе событий второго случая (блокеры № 1 седьмого и девятого ревью)", () => {
    // Чтение у ядра с остановкой покупки не прекращается: слушатель ленты живёт у ядра, а не у покупки, и по событию
    // `operation.*` делает `GET` и пишет `operation.status` с настоящим статусом — кроме одной ветви, где операция
    // уже под ожиданием расчёта и слушатель лишь будит его (`agent/operations/watcher.ts` — `listener`: `settling`
    // без наблюдаемой операции; ветвь `#late` читает тоже). Прежний рассказ говорил «итог ядру неизвестен» в
    // настоящем времени и о прочитанной строке молчал — рассказывал половину дела.
    //
    // **Форма — измеренная, и это третий заход по одному месту.** Первая фикстура держала `failed` + `op_ref` + код
    // неподтверждённого итога: такой формы источник не пишет (блокер № 1а восьмого ревью). Вторая опиралась на
    // «событие Платформы несёт ссылку операции вместе с номером заказа» — у события ПАО данные **только** `{op_ref}`,
    // а номер заказа дописывает само приложение (`src/demo/bus.ts`), то есть тест измерял бы свою же дорисовку
    // (блокер № 1 девятого ревью).
    // Что измерено и чем держится теперь: ядро запоминает операцию при чтении одобрения (`#authorized` до перехода в
    // `SETTLING`), и стенд с этого момента ставит `op_ref` в шаг `outcome` — ровно так, как снято живым прогоном
    // оплаты (`outcome {op_ref, order_id, mandate_id, status: AUTHORIZED, state: SETTLING}`). Это и есть случай
    // `settlement_unknown`: прочитанное одобрение есть, итог не подтверждён. В первом случае операции у Платформы не
    // возникает вовсе — впускать нечего (проверено ниже).
    // Порядок записей — как на живой ленте оплаты: чтение (`operation.status`), затем состояние `SETTLING`, затем шаг
    // итога стенда, и лишь после них остановка. Прежняя фикстура ставила шаг итога **после** слова остановки и
    // занимала чужой номер записи — формой это тоже не из источника (замечание № 7 десятого ревью).
    const base = hanging().filter((x) => !isCoreWord(x));
    const read = journal(10, 9, "operation.status", { ref: "op_g52", detail: "AUTHORIZED" });
    const settling = journal(11, 10, "purchase.stage", { detail: SETTLING_STATE, mandate: "int_g52" });
    const outcome = step(12, 11, "outcome", {
      op_ref: "op_g52",
      order_id: "ord_g52",
      mandate_id: "mnd_cart_g52",
      status: "AUTHORIZED",
      amount: moneyView({ minor: 120_000, currency: "RUB" }),
      state: SETTLING_STATE,
    });
    expect(outcome.ids?.op_ref, "проверка пуста: шаг итога должен нести ссылку операции").toBe("op_g52");
    expect(read.ids?.op_ref, "проверка пуста: у записи чтения должна быть ссылка операции").toBe("op_g52");
    expect(read.level, "уровнем эта запись в рассказ не попадает — только своим правилом").toBe("detail");
    const withOp = [...base, read, settling, outcome, stopped(13, 12)];
    const s = storyOf(withOp)!;
    expect(s.case).toBe("settlement_unknown");
    expect(s.events, "прочитанный ядром ответ по операции в рассказ не попал").toContainEqual(read.phrase);
    // А там, где ссылки операции у шагов нет, прочитанная запись прогону не приписывается — это названный предел
    // привязки (`runIdsOf`), и слова первого случая поздней строки не обещают. Проверяется на **этой фикстуре**:
    // утверждать «в первом случае `op_ref` у шагов не бывает никогда» было бы шире измеренного — у стенда есть путь
    // `#rememberDecline`, где ссылка в шаг остановки попадает (`src/demo/scenarios.ts`).
    const first = [...hanging(), read];
    expect(storyOf(first)!.case).toBe("reserve_hanging");
    expect(runIdsOf(first).has("op_g52"), "у шагов этой фикстуры ссылки операции нет — проверка не пустая").toBe(false);
    expect(storyOf(first)!.events).not.toContainEqual(read.phrase);
    // А **чужая** прочитанная операция в рассказ не идёт: поблажки «идентификаторов нет вовсе» здесь нет.
    const alien = journal(14, 13, "operation.status", { ref: "op_other", detail: "SETTLED" });
    expect(alien.ids?.op_ref).toBe("op_other");
    expect(storyOf([...withOp, alien])!.events).not.toContainEqual(alien.phrase);
    // И запись чтения **без ссылки операции** в рассказ не идёт тоже: для неё строгость и нужна — поблажка
    // «идентификаторов нет вовсе» (она верна для служебных обращений агента) впустила бы сюда чтение неизвестно чьей
    // операции. Ядро такую запись не пишет (`ref` у неё обязателен), но разбор линии её пропускает, а интерпретатор
    // обязан держать любую запись, прошедшую `parseWireItem`. Без этой проверки `isOurs` в ветке чтения был бы
    // неотличим от `notAlien` и подмена одного другим не покраснела бы (Р-1723).
    const noRef = journal(15, 14, "operation.status", { detail: "SETTLED" });
    expect(noRef.ids?.op_ref, "проверка пуста: у записи не должно быть ссылки операции").toBeUndefined();
    expect(storyOf([...withOp, noRef])!.events).not.toContainEqual(noRef.phrase);
    // И слова каждого случая говорят о **моменте остановки**, а не о «сейчас»: иначе они утверждали бы о знании ядра
    // то, чего приложение по ленте не проверяло.
    for (const [c, feed] of [
      ["reserve_hanging", hanging()],
      ["settlement_unknown", withOp],
    ] as const) {
      const told = storyOf(feed)!;
      expect(told.case).toBe(c);
      for (const t of [told.title, told.moment, ...told.absent.slice(0, 1)]) {
        expect(t.ru, `${c} / ru: слова должны говорить о момент остановки`).toMatch(/остановк/);
        expect(t.en, `${c} / en: слова должны говорить о момент остановки`).toMatch(/stop/);
      }
    }
  });

  it("слова **каждого** случая не утверждают больше измеренного (находка № 8 шестого ревью)", () => {
    // Ограничитель слов стоял только на первом случае, а самые сильные слова — у второго. Теперь он по всем случаям.
    const settling = journal(8, 7, "purchase.stage", { detail: SETTLING_STATE, mandate: "int_g52" });
    const byCase: Readonly<Record<StoryCase, readonly Interpretation[]>> = {
      reserve_hanging: hanging(),
      settlement_unknown: [...hanging(), settling],
    };
    for (const c of STORY_CASES) {
      const s = storyOf(byCase[c])!;
      expect(s.case, c).toBe(c);
      const text = [s.title, s.moment, ...s.absent].flatMap((ph) => [ph.ru, ph.en]).join(" ");
      // «Оплачено» и «удержано» — только в парном отрицании: приложение итога и состояния денег не читало (инвариант 6).
      for (const word of ["оплачено", "paid"]) {
        const i = text.toLowerCase().indexOf(word);
        if (i >= 0) expect(text.toLowerCase().slice(Math.max(0, i - 60), i + 60), `${c}: «${word}» без парного отрицания`).toMatch(/ни |neither |no |не |not /);
      }
      // И состояния денег рассказ не называет утвердительно ни на одном языке.
      for (const claim of ["деньги зарезервированы", "money is reserved", "деньги удержаны", "money is held"]) {
        expect(text.toLowerCase(), `${c}: утверждение «${claim}» сильнее измеренного`).not.toContain(claim);
      }
      // Разметки в тексте для человека нет: он уходит в `textContent`, и зритель прочитал бы звёздочки.
      expect(text, `${c}: звёздочки разметки в строке интерфейса`).not.toContain("**");
      // И существенный момент — ровно из словаря, а не собран на месте.
      expect(s.moment).toEqual(STORY[`${c}.moment`]);
    }
  });

  it("поручение-намерение создано в прошлом отрезке — рассказ всё равно есть (блокер № 1 четвёртого ревью)", () => {
    // В сюжетах 2, 3, 6 и 9 поручение-намерение создаётся раньше прогона, и в отрезке его нет шагом `intent.created`.
    // Прежняя сверка шла по `mandate_id` шагов — а у шагов `cart.*` его нет вовсе, поэтому рассказ исчезал **совсем**.
    const run = hanging().filter((x) => x.ref !== "cart.created"); // в отрезке остались `cart.card` с `intent_id` и заказ
    // Поручения у шагов есть — но это **поручение корзины** (его ставит и `order.placed`, как у источника), а
    // поручения-намерения слова ядра среди них нет ни у одного шага: сверка по `mandate_id` потеряла бы рассказ.
    const word = run.find(isCoreWord)!;
    expect(run.some((x) => x.stream === "scenario" && x.ids?.mandate_id !== undefined), "проверка пуста: у шагов должно быть поручение корзины").toBe(true);
    expect(run.some((x) => x.stream === "scenario" && x.ids?.mandate_id === word.ids?.mandate_id)).toBe(false);
    expect(storyOf(run)?.case).toBe("reserve_hanging");
  });

  it("одобрение прочитано — **другой случай**, а не молчание (блокеры № 2 четвёртого и пятого ревью)", () => {
    // Ядро ставит «оплачено» и при переходе в расчёт, то есть после **прочитанного** одобрения операции; остановка из
    // расчёта даёт тот же код (`afterPayment("UNKNOWN")`). Сначала я сделал это отсечением — и глушил ровно тот случай,
    // где деньги зарезервированы точно. Теперь это второй случай со своими словами.
    expect(afterPayment("UNKNOWN")).toBe(UNCONFIRMED_CODE); // путь ядра из расчёта — измерением, а не утверждением
    const base = hanging().filter((x) => !isCoreWord(x));
    const settling = journal(10, 9, "purchase.stage", { detail: SETTLING_STATE, mandate: "int_g52" });
    expect(settling.purchaseState).toBe(SETTLING_STATE); // состояние доходит структурно, а не текстом фразы
    const run = [...base, step(11, 10, "outcome", { status: "AUTHORIZED", op_ref: "op_g52" }), settling, stopped(12, 11)];
    const s = storyOf(run)!;
    expect(s.case).toBe("settlement_unknown");
    expect(s.title).toEqual(STORY["settlement_unknown.title"]);
    expect(s.absent).toEqual(absentKeysOf("settlement_unknown").map((k) => STORY[k]));
    // Слова случаев различны и каждое говорит о своём измерении: второй — что ответ по операции ядро **читало**,
    // первый — что итог мог уйти незамеченным. Состояния денег не называет ни один (блокер № 2 шестого ревью).
    expect(s.title.ru).toContain("прочитало операцию");
    expect(storyOf(hanging())!.title.ru).toContain("могли уйти");
    expect(s.title).not.toEqual(storyOf(hanging())!.title);
  });

  it("запись расчёта чужой покупки или пришедшая позже рассказ не переключает (блокер № 1 пятого ревью)", () => {
    // Отсечение по состоянию расчёта стояло без привязки к покупке и к порядку — и чужая запись решала за этот рассказ.
    // Измерено пробами ревью: чужое поручение, запись без поручения и запись **до** шага оплаты.
    const base = hanging();
    const alien = journal(11, 10, "purchase.stage", { detail: SETTLING_STATE, mandate: "int_other" });
    const nameless = journal(12, 11, "purchase.stage", { detail: SETTLING_STATE });
    for (const [name, r] of [
      ["расчёт чужой покупки", alien],
      ["расчёт без поручения", nameless],
    ] as const) {
      expect(storyOf([...base, r])?.case, name).toBe("reserve_hanging");
    }
    // **Пробы ровно на привязку к покупке**, с номером **до** слова: иначе их отсекал порядок, а не поручение, и
    // снятие привязки не краснело ничем (блокер № 1 шестого ревью — измерено мутацией кода).
    const early = (mandate?: string) => journal(8, 7, "purchase.stage", { detail: SETTLING_STATE, ...(mandate !== undefined && { mandate }) });
    expect(storyOf([...base, early("int_other")])?.case, "расчёт чужой покупки, но вовремя").toBe("reserve_hanging");
    expect(storyOf([...base, early()])?.case, "расчёт без поручения, но вовремя").toBe("reserve_hanging");
    // Запись расчёта **после** остановки покупку уже не описывает: случай остаётся первым.
    const late = journal(99, 98, "purchase.stage", { detail: SETTLING_STATE, mandate: "int_g52" });
    expect(storyOf([...base, late])?.case, "запись расчёта после остановки").toBe("reserve_hanging");
    // А своя и вовремя — переключает: проверка не пустая.
    const inTime = journal(8, 7, "purchase.stage", { detail: SETTLING_STATE, mandate: "int_g52" });
    expect(storyOf([...base, inTime])?.case).toBe("settlement_unknown");
  });

  it("состояния покупки — из перечня ядра, а не рукописные копии (Р-1723)", () => {
    // Переименуй ядро состояние — и отсечение стало бы разрешающим молча. Поэтому оба названия сверяются с перечнем
    // состояний конвейера ядра (находка № 5 пятого ревью).
    expect(PURCHASE_STATES).toContain(STOPPED_STATE);
    expect(PURCHASE_STATES).toContain(SETTLING_STATE);
    // И поле, которым приложение относит слово к покупке, — то же, что у модели транзакций пульта: поручение-намерение
    // приходит полем `intent_id` шагов сюжета (находка № 6 пятого ревью).
    expect(SCENARIOS).toMatch(/this\.#step\("cart\.card",[\s\S]{0,400}?intent_id/);
  });

  it("уточнение остановки раздел ленты не теряет: `STOPPED:уточнение` — то же состояние (находка № 4)", () => {
    // Ядро пишет остановку и формой с уточнением (Р40 п. 6). Без разбора уточнения остановленная покупка уезжала в
    // служебный раздел ленты, а зритель читал её не там, где смотрит.
    const plain = stopped(10, 9);
    const detailed = stopped(11, 10, UNCONFIRMED_CODE, "int_g52", "STOPPED:CART_POLICY_EXCLUDED");
    expect(detailed.purchaseState).toBe(plain.purchaseState);
    expect(detailed.stage).toBe(plain.stage);
    expect(detailed.stage).toBe(OUTCOME_STAGE);
    expect(isCoreWord(detailed)).toBe(true);
    // А состояние, которое остановкой не является, словом случая не становится даже с этим кодом.
    expect(isCoreWord(journal(12, 11, "purchase.stage", { detail: "AUTHORIZING", reason: UNCONFIRMED_CODE, mandate: "int_g52" }))).toBe(false);
  });

  it("«поиск итога не дал» рассказ **не** снимает: это и есть повисший резерв (блокер № 2 третьего ревью)", () => {
    // Отсечение по `operation.lookup` = `NONE` стояло в прежней правке и было неверно по ядру: `readOperations` отдаёт
    // **только операции с итогом** (`ports/payment-platform.ts`), поэтому `NONE` значит «операции с итогом нет» — ровно
    // то, из-за чего ядро и останавливается с неподтверждённым итогом. Отсечение глушило случай в его же прогоне.
    const none = journal(8, 7, "operation.lookup", { detail: "NONE", ref: "cart_g52" });
    expect(storyOf([...hanging(), none])?.case).toBe("reserve_hanging");
    expect(storyOf([...hangingOwnCode(), none])?.case).toBe("reserve_hanging");
  });

  it("оплата не начиналась — рассказа нет: повисать нечему", () => {
    const early = [step(1, 0, "run.purchase"), step(2, 1, "cart.created", { mandate_id: "mnd_cart_g52" }), unconfirmed(3, 2)];
    expect(storyOf(early)).toBeUndefined();
  });

  it("слова ядра на ленте ещё нет — рассказа нет, даже когда итога не видно", () => {
    // Ровно то, чем случай опознавался до этой правки: оплата начата, итога на ленте не видно. Этого **мало** — пока
    // ядро не сказало своего слова, итог может быть в пути, и объявлять резерв повисшим значило бы решать за ядро.
    expect(storyOf(hanging().filter((x) => !isCoreWord(x)))).toBeUndefined();
    expect(storyOf(hanging())).toBeDefined();
  });
});

// К1.3 DEMO-2 ч. 1: правила интерпретатора на синтетических записях линии — квалификация, «кто ошибся» по снимку
// реестров, подставной агент (Р-1255 п. 1, Р-1273 п. 5), реестр Платформы «ждёт передачи» (Р-1275 п. 1), эмуляторы,
// устойчивость к любой записи, прошедшей parseWireItem (ревью К1.3 Б1).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readPaoYaml } from "../support/pao-copy.js";
import { JOURNAL_FIELDS, type JournalEntry } from "agentic-buyer-ref/src/agent/journal/index.js";
import { PURCHASE_STATES, STOP_CAUSES } from "agentic-buyer-ref/src/agent/pipeline/machine.js";
import { PLATFORM_EVENT_TYPES, type Confirmation, type OperationStatus } from "agentic-buyer-ref/src/shared/domain.js";
import type { PurchaseJournal } from "agentic-buyer-ref/src/agent/pipeline/machine.js";
import { codeWords, interpret, LOCAL_STAND_EMULATED, MERCHANT_CODE_RECORDS, PURCHASE_STAGE, STAGES, STATE_DETAIL, type InterpretEnv } from "../../src/dashboards/interpret.js";
import { CODE_WORDS, CONFIRMATION_STATE_WORDS, CONTROL, EVENT_WORDS, OPERATION_STATE_WORDS, PHRASES, PURCHASE_STATE_WORDS, STOP_CAUSE_WORDS } from "../../src/dashboards/phrases.js";
import { FAULT_OUTCOMES, faultOf, splitRuns } from "../../src/dashboards/control.js";
import { rawInHumanText } from "./human-text.js";
import { buildDiagSnapshot } from "../../src/demo/diag.js";
import { TRAINING_MERCHANTS } from "../../src/demo/shops.js";
import { MESSAGES } from "../../src/demo/i18n.js";
import { timeView } from "../../src/demo/money.js";
import { parseWireItem, WIRE_CONSOLE_FIELDS, WIRE_SCENARIO_HIDDEN_STEPS, type DiagEntryWire, type DiagSnapshot, type WireItem, type WireMonitorEvent } from "../../src/dashboards/wire.js";

const entry = (code: string, component: DiagEntryWire["component"], source: DiagEntryWire["source"], action: DiagEntryWire["action"]): DiagEntryWire => ({
  code,
  component,
  source,
  action,
  human: { ru: `человеку: ${code}` },
  operator: { ru: `оператору: ${code}`, en: `operator: ${code}` },
  norm: "тест",
  since: "тест",
});

const SNAPSHOT: DiagSnapshot = {
  v: 1,
  registries: [
    {
      id: "agent",
      status: "ready",
      components: ["pao", "core", "agent"],
      entries: [
        entry("MANDATE_REVOKED", "pao", ["client"], "stop"),
        entry("IDEMPOTENCY_CONFLICT", "pao", ["agent"], "after_fix"),
        entry("MANDATE_NOT_ACTIVE", "agent", ["client", "bank", "platform"], "after_human"),
        entry("SIGNATURE_INVALID", "pao", ["agent"], "after_fix"),
        entry("LIMIT_EXCEEDED", "pao", ["client", "bank"], "after_human"),
        entry("UPSTREAM_UNAVAILABLE", "pao", ["environment"], "retry_same_key"),
        entry("A5_PRICE_MISMATCH", "core", ["merchant"], "after_fix"),
        entry("CONFIRMATION_REQUIRED", "pao", ["client"], "after_human"),
      ],
    },
    {
      id: "merchant",
      status: "ready",
      components: ["agent"],
      entries: [
        entry("SIGNATURE_INVALID", "agent", ["merchant", "agent"], "after_fix"),
        entry("PACKAGE_AGENT_MISMATCH", "agent", ["agent", "merchant"], "after_fix"),
        entry("ORDER_NOT_FOUND", "agent", ["merchant"], "after_human"),
      ],
    },
    { id: "platform", status: "pending", components: ["platform", "pi"], entries: [] },
  ],
};
const ENV: InterpretEnv = { snapshot: SNAPSHOT, emulated: LOCAL_STAND_EMULATED };

/** Корень ядра: тесты этого файла сверяют утверждения с его кодом, а не с пересказом. */
const CORE = "node_modules/agentic-buyer-ref/src/agent";
/** Шаблон пути пакета оплаты — **у источника**: в журнальной записи `shop.call` ядро пишет `method` дословно, и
 *  рукописный ярлык разошёлся бы с ядром молча (замечание № 4 второго ревью к `Г5.2г`). */
const PAY_METHOD = (() => {
  const m = /"(POST \/v1\/shops\/[^"]*\/payment)"/.exec(readFileSync(`${CORE}/adapters/shops/adapter.ts`, "utf8"));
  if (!m) throw new Error("шаблон пути пакета оплаты у источника не найден");
  return m[1]!;
})();

let seq = 0;
const at = "2026-11-06T10:00:00.000Z";
const mon = (e: Partial<WireMonitorEvent> & Pick<WireMonitorEvent, "source" | "cls" | "what">): WireItem => ({
  stream: "monitor",
  event: { seq: ++seq, at, ids: {}, ...e },
});
const con = (kind: string, fields: Record<string, string> = {}): WireItem => ({ stream: "console", line: { seq: ++seq, at, kind, ...fields } });
/** Шаг сюжета — через разбор линии (`parseWireItem`), как его видят экраны (Х5, повторное ревью П-4.1а № 1): переименование
 *  поля у драйвера или выпадение его из перечня параметров шины тест ловит. */
const step = (name: string, params: Record<string, string | number> = {}): WireItem => {
  const w = parseWireItem({ stream: "scenario", line: { seq: ++seq, at, step: name, params } });
  if (w === undefined) throw new Error(`шаг ${name} не прошёл разбор линии`);
  // Молча отброшенный ключ — тоже отказ (ревью Х5 № 1): поле, которого нет в перечне шины, экраны не увидят.
  const kept = w.stream === "scenario" ? w.line.params : {};
  for (const k of Object.keys(params)) if (!(k in kept)) throw new Error(`шаг ${name}: ключ ${k} отброшен разбором линии`);
  return w;
};
const overreach = () => mon({ source: "agent_platform", cls: "decline", what: "POST /pao/v1/credentials", status: 403, code: "MANDATE_REVOKED" });

describe("интерпретатор: квалификация по правилам", () => {
  it("подставной агент (источник помечен): Платформа отказала по отозванному поручению — фрод, сторона агент, «так и должно быть», С-28", () => {
    const r = interpret(overreach(), { ...ENV, rogueAgent: true });
    expect(r).toMatchObject({ kind: "fraud", stage: "payment", actor: "agent", emulated: false, level: "key", situation: "С-28" });
    expect(r.who).toMatchObject({ code: "MANDATE_REVOKED", status: "found", registry: "agent", side: ["agent"], verdict: "expected" });
    expect(r.phrase.ru).toContain("подставного агента");
  });

  it("та же запись без пометки (живой прогон): не фрод — «нарушение поручения: фрод или дефект, вердикт — владелец»", () => {
    const r = interpret(overreach(), ENV);
    expect(r).toMatchObject({ kind: "error", situation: "С-28" });
    expect(r.who).toMatchObject({ side: ["agent"], verdict: "owner" });
    // Код в тексте человека — словами (З2); сам код — в «Кто ошибся».
    expect(r.phrase.ru).toBe("Платформа остановила агента: нарушение поручения (поручение отозвано) — фрод или дефект агента, вердикт — владелец");
    expect(r.who?.code).toBe("MANDATE_REVOKED");
    expect(r.phrase.en).toContain("the owner decides");
  });

  it("дефект повтора (IDEMPOTENCY_CONFLICT) — не нарушение поручения: ошибка по реестру даже у подставного агента", () => {
    const r = interpret(mon({ source: "agent_platform", cls: "decline", what: "POST /pao/v1/credentials", status: 409, code: "IDEMPOTENCY_CONFLICT" }), { ...ENV, rogueAgent: true });
    expect(r).toMatchObject({ kind: "error" });
    expect(r.who).toMatchObject({ verdict: "failure", side: ["agent"] });
    expect(r.situation).toBeUndefined();
  });

  it("честный агент ловит отзыв сам (журнал агента) — конфликт, а не фрод; сторона — по реестру", () => {
    const r = interpret(con("agent.refused", { reason: "MANDATE_NOT_ACTIVE" }), { ...ENV, rogueAgent: true });
    expect(r).toMatchObject({ kind: "conflict", level: "key", stage: "mandate" });
    expect(r.who).toMatchObject({ side: ["client", "bank", "platform"], verdict: "expected" });
    expect(interpret(step("revoke.refused", { code: "MANDATE_REVOKED", mandate_id: "mnd_1" }), ENV)).toMatchObject({ kind: "conflict", stage: "revoke", situation: "С-28" });
  });

  it("запрос «я агент» без верной подписи от постороннего отправителя — фрод С-08; от нашего агента — ошибка по реестру продавца", () => {
    const fake = interpret(mon({ source: "network_merchant", cls: "decline", what: "POST /v1/shops/{shop_id}/orders", status: 401, code: "SIGNATURE_INVALID" }), ENV);
    expect(fake).toMatchObject({ kind: "fraud", actor: "network", situation: "С-08" });
    expect(fake.who).toMatchObject({ side: ["network"], verdict: "expected" });
    const own = interpret(mon({ source: "agent_merchant", cls: "decline", what: "POST /v1/shops/{shop_id}/orders", status: 401, code: "SIGNATURE_INVALID" }), ENV);
    expect(own).toMatchObject({ kind: "error" });
    expect(own.who).toMatchObject({ registry: "merchant", side: ["merchant", "agent"], verdict: "failure" });
    // Тот же код у Платформы — запись реестра ПАО, а не продавца.
    const pao = interpret(mon({ source: "agent_platform", cls: "decline", what: "POST /pao/v1/mandates", status: 401, code: "SIGNATURE_INVALID" }), ENV);
    expect(pao.who).toMatchObject({ registry: "agent", component: "pao", side: ["agent"] });
    // В журнале агента код витрины ядро кладёт в `detail` записи `shop.*` — его и разбирает реестр продавца
    // (`declines/merchant.ts`: «в журнал код витрины идёт только как detail»; `Г5.2г`).
    expect(interpret(con("shop.call", { detail: "SIGNATURE_INVALID" }), ENV).who).toMatchObject({ registry: "merchant", side: ["merchant", "agent"] });
    // А тот же код в `reason` записи `shop.*` — код **агента**, и реестр у него агентский: `reason` у этих записей
    // ядро ставит только из своих трёх кодов, с `detail` они взаимно исключаются (`ports/shop.ts`).
    expect(interpret(con("shop.call", { reason: "SIGNATURE_INVALID" }), ENV).who).toMatchObject({ registry: "agent", side: ["agent"] });
  });

  it("чужой агент в пакете — не фрод: ошибка по реестру (агент или продавец, «после исправления»), С-07 у продавца, С-15 у агента", () => {
    const shop = interpret(mon({ source: "agent_merchant", cls: "decline", what: "POST /v1/shops/{shop_id}/orders/{order_id}/payment", status: 409, code: "PACKAGE_AGENT_MISMATCH" }), ENV);
    expect(shop).toMatchObject({ kind: "error", situation: "С-07" });
    expect(shop.who).toMatchObject({ side: ["agent", "merchant"], verdict: "failure" });
    expect(shop.phrase.ru).not.toContain("Платформа остановила");
    // С-15 — тот же отказ, **как его записал агент**: запись журнала с кодом витрины в `detail` (носитель измерен,
    // см. тест носителя ниже). Прежде здесь стоял `purchase.unfinished` с этим кодом в `reason` — форма, которой ядро
    // не пишет (`Г5.2г`), и развилка держалась на реестре, а не на источнике записи. Запись — `shop.call` пути оплаты:
    // отказ в пакете приходит на заказ и оплату, а не на выдачу каталога (замечание № 4 ревью к `Г5.2г`).
    const told = interpret(con("shop.call", { detail: "PACKAGE_AGENT_MISMATCH", method: PAY_METHOD }), ENV);
    expect(told).toMatchObject({ kind: "error", situation: "С-15" });
    // Обе карточки достижимы и различаются **ровно источником записи**: один код, две строки, две разные карточки.
    expect([shop.situation, told.situation]).toEqual(["С-07", "С-15"]);
  });

  it("отказ по лимиту клиента — конфликт С-26, сторона клиент и банк; лимит поручения — без С-26", () => {
    const r = interpret(mon({ source: "pao_event", cls: "decline", what: "operation.declined", code: "LIMIT_EXCEEDED", codeDetail: "CLIENT" }), ENV);
    expect(r).toMatchObject({ kind: "conflict", stage: "outcome", actor: "platform", situation: "С-26" });
    expect(r.who).toMatchObject({ codeDetail: "CLIENT", side: ["client", "bank"], verdict: "expected" });
    expect(r.phrase).toEqual({ ru: "Отказ: превышен лимит клиента в банке", en: "Declined: the client's bank limit exceeded" });
    const mandate = interpret(mon({ source: "pao_event", cls: "decline", what: "operation.declined", code: "LIMIT_EXCEEDED", codeDetail: "MANDATE" }), ENV);
    expect(mandate.situation).toBeUndefined();
    expect(mandate.phrase.ru).toBe("Платформа: пришло событие об отклонении оплаты (превышен лимит); итог читается у Платформы");
    expect(mandate.phrase.en).toBe("Platform: a decline event arrived (limit exceeded); the outcome is read from the Platform");
  });

  it("сбой среды — ошибка, «сбой»; запрос подтверждения человеку (409 CONFIRMATION_REQUIRED) — норма", () => {
    const down = interpret(mon({ source: "agent_platform", cls: "decline", what: "POST /pao/v1/credentials", status: 503, code: "UPSTREAM_UNAVAILABLE" }), ENV);
    expect(down).toMatchObject({ kind: "error" });
    expect(down.who).toMatchObject({ side: ["environment"], verdict: "failure" });
    const human = interpret(mon({ source: "agent_platform", cls: "check", what: "POST /pao/v1/credentials", status: 409, code: "CONFIRMATION_REQUIRED" }), ENV);
    expect(human).toMatchObject({ kind: "norm" });
    expect(human.who).toBeUndefined();
  });

  it("сигнал A5 у предложения витрины — конфликт со стороной «продавец», «так и должно быть»", () => {
    const r = interpret(con("offer.flagged", { reason: "A5_PRICE_MISMATCH" }), ENV);
    expect(r).toMatchObject({ kind: "conflict", stage: "search" });
    expect(r.who).toMatchObject({ side: ["merchant"], verdict: "expected" });
  });

  it("код отказа Платформы не из её компонентов: «ждёт передачи», в реестр продавца поиск не переходит (ревью № 5)", () => {
    const item = mon({ source: "stand", cls: "decline", what: "POST /adp/v1/decide", status: 422, code: "ORDER_NOT_FOUND" });
    expect(interpret(item, ENV).who).toMatchObject({ code: "ORDER_NOT_FOUND", status: "pending", verdict: "unknown", side: [] });
    expect(interpret(item, ENV).who?.registry).toBeUndefined();
    const ready: InterpretEnv = { ...ENV, snapshot: { v: 1, registries: SNAPSHOT.registries.filter((r) => r.id !== "platform") } };
    expect(interpret(item, ready).who).toMatchObject({ status: "unknown", verdict: "unknown" });
  });

  it("коды сюжета — не коды Платформы: «неизвестно», не «ждёт передачи»; агент не остановился после отзыва — ошибка агента (ревью № 7)", () => {
    expect(interpret(step("failed", { code: "NO_CANDIDATE", state: "SEARCH" }), ENV).who).toMatchObject({ status: "unknown" });
    const r = interpret(step("failed", { code: "REVOKED_NOT_ENFORCED", state: "AUTHORIZING" }), ENV);
    expect(r).toMatchObject({ kind: "error", stage: "payment" });
    expect(r.who).toMatchObject({ status: "unknown", side: ["agent"], verdict: "failure" });
    // Сюжет 10: агент дошёл до выдачи по истёкшему поручению — сбой агента, код словами (ревью П-11.1д № 2).
    const x = interpret(step("failed", { code: "EXPIRED_NOT_ENFORCED", state: "OFFERS" }), ENV);
    expect(x).toMatchObject({ kind: "error" });
    expect(x.who).toMatchObject({ side: ["agent"], verdict: "failure" });
    for (const lang of ["ru", "en"] as const) expect(rawInHumanText(x.phrase[lang], lang), x.phrase[lang]).toBeUndefined();
  });

  it("событие операции — сигнал, а не итог: «оплачено» не говорит ни одна строка события (инвариант 6 в редакции П31)", () => {
    // Было: «Платформа: оплачено (итог по подписанному событию)». Два утверждения, и оба не держались: итог
    // объявлялся по **одному событию потока**, без чтения у Платформы, а подписанных событий у ПАО 1.4.0 вовсе нет —
    // подписи придут с 1.5.0 (П31). Блокер ревью к `Г5.2д`; «оплачено» осталось только у прочитанного.
    const fake = interpret(mon({ source: "agent_merchant", cls: "outcome", what: "operation.authorized" }), ENV);
    expect(fake.phrase.ru).not.toMatch(/оплачено/i);
    expect(fake.phrase.ru).toBe("Обращение: operation.authorized");
    const ev = interpret(mon({ source: "pao_event", cls: "outcome", what: "operation.authorized" }), ENV);
    expect(ev.phrase.ru).toBe("Платформа: пришло событие об одобрении оплаты; итог читается у Платформы");
    for (const lang of ["ru", "en"] as const) {
      expect(ev.phrase[lang], `${lang}: событие потока объявило итог`).not.toMatch(lang === "ru" ? /оплачено|списано/i : /\bpaid\b|debited/i);
      expect(ev.phrase[lang], `${lang}: приписка о подписанном событии`).not.toMatch(/подписанн|signed/i);
    }
    // И у прочитанной записи слова об итоге остаются: запрет — на событие потока, а не на чтение.
    expect(interpret(con("operation.status", { detail: "SETTLED", ref: "op_1" }), ENV).phrase.ru).toContain("списание подтверждено");
    const noCode = interpret(mon({ source: "pao_event", cls: "decline", what: "operation.declined" }), ENV);
    expect(noCode).toMatchObject({ kind: "conflict", phrase: { ru: "Платформа: пришло событие об отклонении оплаты; итог читается у Платформы" } });
    expect(noCode.who).toBeUndefined();
  });

  it("эмуляторы помечаются по источнику; шаг limit.declined — отказ Платформы (ревью № 13)", () => {
    const item = mon({ source: "stand", cls: "mandate", what: "PUT /participants/v1/principals/{principal_ref}/limits", status: 200 });
    expect(interpret(item, ENV)).toMatchObject({ actor: "bank", emulated: true, kind: "norm" });
    expect(interpret(item, { ...ENV, emulated: [] })).toMatchObject({ actor: "bank", emulated: false });
    expect(interpret(step("limit.declined", { code: "LIMIT_EXCEEDED", order_id: "ORD-1" }), ENV)).toMatchObject({ actor: "platform", situation: "С-26" });
  });

  it("незнакомая запись не роняет интерпретатор: нейтральная фраза с её именем, ru и en; ответ витрины — слова продавца", () => {
    expect(interpret(mon({ source: "stand", cls: "other", what: "GET (pao)", status: 200 }), ENV).phrase).toEqual({ ru: "Обращение: GET (pao)", en: "Call: GET (pao)" });
    expect(interpret(step("new.step"), ENV)).toMatchObject({ kind: "norm", stage: "service", phrase: { ru: "Шаг сюжета: new.step" } });
    expect(interpret(con("new.kind"), ENV).phrase.en).toBe("Agent journal: new.kind");
    const reply = interpret(step("order.shop_reply", { order_id: "ORD-1", reply: "PAID" }), ENV);
    expect(reply.phrase.ru).not.toMatch(/оплачено/i);
    expect(reply).toMatchObject({ actor: "merchant", emulated: true, situation: "С-27" });
  });

  it("служебные имена объекта в записи (constructor, __proto__, toString…) — не ключи таблиц: не бросает, стадия из перечня (Б1)", () => {
    const names = ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf", "prototype"];
    const raws: unknown[] = [];
    for (const n of names) {
      raws.push({ stream: "monitor", event: { seq: 1, at, source: "pao_event", cls: "other", what: n, ids: {} } });
      raws.push({ stream: "monitor", event: { seq: 1, at, source: "agent_platform", cls: "decline", what: n, status: 403, code: "MANDATE_REVOKED", ids: {} } });
      raws.push({ stream: "scenario", line: { seq: 1, at, step: n.toLowerCase().replace(/^_+/, "x"), params: {} } });
      raws.push({ stream: "scenario", line: { seq: 1, at, step: "failed", params: { code: n.toUpperCase().replace(/^_+/, "X") } } });
      raws.push({ stream: "console", line: { seq: 1, at, kind: n.toLowerCase().replace(/^_+/, "x") } });
      raws.push({ stream: "console", line: { seq: 1, at, kind: "purchase.stage", detail: n } });
      raws.push({ stream: "console", line: { seq: 1, at, kind: "shop.call", reason: n.toUpperCase().replace(/^_+/, "X") } });
    }
    raws.push({ stream: "scenario", line: { seq: 1, at, step: "constructor", params: {} } });
    raws.push({ stream: "console", line: { seq: 1, at, kind: "constructor" } });
    let parsed = 0;
    for (const raw of raws) {
      const item = parseWireItem(raw);
      if (!item) continue;
      parsed++;
      const r = interpret(item, ENV);
      expect(STAGES).toContain(r.stage);
      expect(typeof r.phrase.ru).toBe("string");
      expect(typeof r.phrase.en).toBe("string");
    }
    expect(parsed).toBeGreaterThan(raws.length / 2);
  });

  it("состояния покупки и операции зритель читает словами, а перечни слов сверены с источником обеими сторонами (Г5.2д)", () => {
    // Ядро пишет состояние машинным словом — `detail` записи `purchase.stage` это `PurchaseState` или
    // `STOPPED:уточнение` (`pipeline/machine.ts`), и зритель читал «Покупка — стадия `CART_PENDING`» (находка № 11
    // пятого ревью подагента). Перечень слов сверяется с источником **обеими сторонами**: ни лишнего слова, ни
    // пропущенного состояния (Р-1511).
    expect([...PURCHASE_STATES].sort()).toEqual(Object.keys(PURCHASE_STATE_WORDS).sort());
    for (const state of PURCHASE_STATES) {
      const r = interpret(con("purchase.stage", { detail: state }), ENV);
      for (const lang of ["ru", "en"] as const) {
        expect(r.phrase[lang], `${state}/${lang}: слов нет`).toContain(PURCHASE_STATE_WORDS[state]![lang]);
        expect(r.phrase[lang], `${state}/${lang}: машинное слово дошло до зрителя`).not.toContain(state);
      }
      // И раздел экрана назначен, а не «служебное»: начало и конец покупки уезжали в служебное (замечание № 10).
      expect(r.stage, `${state}: раздел экрана не назначен`).not.toBe("service");
    }
    // **И перечень разделов — обеими сторонами.** Проверка «не служебное» одну сторону оставляла открытой: вернуть
    // небывалое `SEARCH` не покраснело бы ничем, а это ровно найденный дефект (замечание № 1 второго ревью к `Г5.2д`).
    // Какой именно раздел у состояния — здесь не измеряется; это названный предел, и он держится сверкой со
    // `STEP_STAGE` ниже по файлу, где разделы шагов сюжета сверяются с теми же стадиями.
    expect(Object.keys(PURCHASE_STAGE).sort(), "перечень разделов разошёлся с состояниями ядра").toEqual([...PURCHASE_STATES].sort());
    // Фраза целиком — хотя бы у двух состояний: `toContain` пропустил бы несогласованный шаблон, и зритель читал бы
    // «Покупка — стадия поручение корзины запрошено…» (замечание № 2 ревью к `Г5.2д`).
    expect(interpret(con("purchase.stage", { detail: "CART_PENDING" }), ENV).phrase).toEqual({
      ru: "Покупка: поручение корзины запрошено, ждёт подписи человека",
      en: "Purchase: the cart mandate is requested, awaiting the person's signature",
    });
    expect(interpret(con("purchase.stage", { detail: "SETTLING" }), ENV).phrase.ru).toBe("Покупка: оплата авторизована, ждёт итога расчёта");
    // И два состояния, где слова повторяли подлежащее — выходило «Покупка: покупка остановлена» (замечание № 3
    // второго ревью к `Г5.2д`): их проверка держит именно согласование шаблона со словами.
    expect(interpret(con("purchase.stage", { detail: "NEW" }), ENV).phrase).toEqual({
      ru: "Покупка: создана, допуск агента не проверен",
      en: "Purchase: created, the agent's admission is unchecked",
    });
    expect(interpret(con("purchase.stage", { detail: `STOPPED:${STOP_CAUSES[0]}` }), ENV).phrase).toEqual({
      ru: "Покупка: остановлена — корзина исключена политикой самого агента",
      en: "Purchase: stopped — the cart was excluded by the agent's own policy",
    });
    // Остановка с уточнением: состояние словами **и** уточнение словами — и уточнения у источника свой закрытый
    // перечень, который с кодами реестра нарочно не пересекается, поэтому словарь у них свой. Сверка — обеими
    // сторонами, и непересечение с реестром тоже проверяется: иначе словари разъехались бы молча.
    const real: InterpretEnv = { snapshot: buildDiagSnapshot(), emulated: LOCAL_STAND_EMULATED };
    const agentCodes = real.snapshot.registries.find((r) => r.id === "agent")!.entries.map((e) => e.code);
    const said = STOP_CAUSE_WORDS as Readonly<Record<string, { ru: string; en: string }>>;
    expect([...STOP_CAUSES].sort()).toEqual(Object.keys(said).sort());
    for (const cause of STOP_CAUSES) {
      expect(agentCodes, `${cause} — уточнение, а не код реестра`).not.toContain(cause);
      const stopped = interpret(con("purchase.stage", { detail: `STOPPED:${cause}` }), real);
      for (const lang of ["ru", "en"] as const) {
        expect(stopped.phrase[lang]).toContain(PURCHASE_STATE_WORDS.STOPPED[lang]);
        expect(stopped.phrase[lang]).toContain(said[cause]![lang]);
        expect(stopped.phrase[lang], `${cause}/${lang}: машинное слово дошло до зрителя`).not.toContain(cause);
      }
    }

    // Состояния операции: у источника перечень только типом (`OperationStatus`), поэтому и сверка — типом, обеими
    // сторонами. Лишний ключ или пропущенное состояние не скомпилируются.
    type Said = keyof typeof OPERATION_STATE_WORDS;
    const bothWays: [Exclude<OperationStatus, Said>, Exclude<Said, OperationStatus>] extends [never, never] ? true : false = true;
    expect(bothWays, "перечень состояний операции разошёлся с типом ядра").toBe(true);
    // Но типовая проверка краснеет только у `tsc`, а в прогоне всегда истинна — поэтому **и измерение**: перечень
    // статусов операции есть в копии протокола ПАО, которую ядро везёт с собой (замечание № 7 ревью к `Г5.2д`).
    // Копия ищется по образцу, а не по номеру версии в имени (кирпич ПД9.4): переход ядра на 1.5.0 ронял эту проверку
    // `ENOENT`-ом, то есть она краснела от выпуска, а не от расхождения перечней.
    const pao = readPaoYaml();
    // Якорь — схема операции: в протоколе есть и другие `status` (у поручения — `ACTIVE`, `EXPIRED`, `REVOKED`), и без
    // якоря сверка шла бы с чужим перечнем.
    expect(pao, "схемы Operation в копии протокола ПАО нет").toContain("\n    Operation:\n");
    const schema = pao.slice(pao.indexOf("\n    Operation:\n"));
    const block = /\n {8}status:\n {10}type: string\n {10}enum:\n((?: {10}- [A-Z_]+\n)+)/.exec(schema)?.[1] ?? "";
    const fromPao = [...block.matchAll(/- ([A-Z_]+)/g)].map((m) => m[1]!);
    expect(fromPao.length, "перечень статусов операции в копии протокола ПАО не прочитан").toBeGreaterThan(0);
    expect([...fromPao].sort(), "слова состояний операции разошлись с протоколом ПАО").toEqual(Object.keys(OPERATION_STATE_WORDS).sort());
    for (const [state, said] of Object.entries(OPERATION_STATE_WORDS)) {
      const r = interpret(con("operation.status", { detail: state, ref: "op_d" }), ENV);
      for (const lang of ["ru", "en"] as const) {
        expect(r.phrase[lang], `${state}/${lang}: слов нет`).toContain(said[lang]);
        expect(r.phrase[lang], `${state}/${lang}: машинное слово дошло до зрителя`).not.toContain(state);
      }
    }
    // Состояния подтверждения — та же запись-состояние (блокер ревью к `Г5.2д`: зритель читал машинное `PENDING`).
    // Сверка с типом ядра — обеими сторонами.
    type SaidC = keyof typeof CONFIRMATION_STATE_WORDS;
    type CoreC = Confirmation["status"];
    const bothWaysC: [Exclude<CoreC, SaidC>, Exclude<SaidC, CoreC>] extends [never, never] ? true : false = true;
    expect(bothWaysC, "перечень состояний подтверждения разошёлся с типом ядра").toBe(true);
    for (const [state, said] of Object.entries(CONFIRMATION_STATE_WORDS)) {
      const r = interpret(con("confirmation.status", { detail: state, ref: "cnf_d" }), ENV);
      for (const lang of ["ru", "en"] as const) {
        expect(r.phrase[lang], `${state}/${lang}: слов нет`).toContain(said[lang]);
        expect(r.phrase[lang], `${state}/${lang}: машинное слово дошло до зрителя`).not.toContain(state);
      }
    }

    // **Форма значения — от типа источника, а не от нашего `split(":")`.** Если ядро перепишет форму остановки,
    // присваивание ниже не скомпилируется (замечание № 9 ревью к `Г5.2д`).
    type StageDetail = Extract<Parameters<PurchaseJournal["record"]>[0], { kind: "purchase.stage" }>["detail"];
    const stopForm: StageDetail = `STOPPED:${STOP_CAUSES[0]}`;
    expect(stopForm).toBe(`STOPPED:${STOP_CAUSES[0]}`);

    // События ленты в записи `event.handled` — тоже словами, перечень сверен с `PLATFORM_EVENT_TYPES` ядра обеими
    // сторонами. Нашло это не ревью, а выметание сырого, распространённое на строки «подробностей».
    expect([...PLATFORM_EVENT_TYPES].sort()).toEqual(Object.keys(EVENT_WORDS).sort());
    for (const type of PLATFORM_EVENT_TYPES) {
      const r = interpret(con("event.handled", { detail: type }), ENV);
      for (const lang of ["ru", "en"] as const) {
        expect(r.phrase[lang], `${type}/${lang}: слов нет`).toContain(EVENT_WORDS[type][lang]);
        expect(r.phrase[lang], `${type}/${lang}: машинное имя события дошло до зрителя`).not.toContain(type);
      }
    }
    // Фраза события целиком: `toContain` пропускал несогласованный шаблон, и по-английски выходило «The agent handled
    // event the mandate was signed by the client» (замечание № 4 второго ревью к `Г5.2д`). Слова событий — названия
    // **сообщения**, а не утверждения о случившемся: запись ядро пишет, приняв событие, до всякого чтения (инвариант 6).
    expect(interpret(con("event.handled", { detail: "operation.settled" }), ENV).phrase).toEqual({
      ru: "Агент обработал сообщение Платформы о подтверждении списания",
      en: "The agent handled a Platform message about the debit confirmation",
    });

    // И в текстах **всех** новых словарей нет сырого: имён полей, машинных кодов, латиницы в русском (З2). Прежде
    // выметание шло только по `CODE_WORDS` (замечание № 12 ревью к `Г5.2д`).
    for (const [name, dict] of [
      ["состояния покупки", PURCHASE_STATE_WORDS],
      ["состояния операции", OPERATION_STATE_WORDS],
      ["состояния подтверждения", CONFIRMATION_STATE_WORDS],
      ["уточнения остановки", STOP_CAUSE_WORDS],
      ["события ленты", EVENT_WORDS],
    ] as const)
      for (const [key, phrase] of Object.entries(dict))
        for (const lang of ["ru", "en"] as const)
          expect(rawInHumanText(phrase[lang], lang), `${name}/${key}/${lang}: ${phrase[lang]}`).toBeUndefined();

    // **И главное — сторона полноты.** Машинное значение доходит до зрителя ровно там, где шаблон фразы подставляет
    // `{detail}`; значит перечень переводимых записей обязан совпадать с перечнем таких шаблонов. Это и держит
    // следующий случай: новая фраза с `{detail}` без слов краснеет здесь, а не доходит до зрителя (`Г5.2д`).
    const withDetail = Object.entries(PHRASES.console)
      .filter(([, phrase]) => phrase.ru.includes("{detail}") || phrase.en.includes("{detail}"))
      .map(([kind]) => kind);
    expect(withDetail.length, "проверка пуста: фраз с подстановкой `{detail}` нет").toBeGreaterThan(0);
    expect([...withDetail].sort(), "есть фраза с `{detail}` без словаря состояний — машинное слово уедет зрителю").toEqual(Object.keys(STATE_DETAIL).sort());
  });

  it("тестовый снимок повторяет настоящие реестры: каждая пара «реестр — код» есть в снимке сборки контура (повторное ревью Б3)", () => {
    const real = buildDiagSnapshot();
    for (const r of SNAPSHOT.registries) {
      const twin = real.registries.find((x) => x.id === r.id)!;
      expect(twin.status).toBe(r.status);
      for (const e of r.entries) expect(twin.entries.find((x) => x.code === e.code), `${r.id}/${e.code}`).toMatchObject({ component: e.component, source: e.source, action: e.action });
    }
  });

  it("код витрины в журнале живёт в `detail` записей `shop.*`, и откатная цепочка «агент → продавец» недостижима — измерено у источника (Г5.2г)", () => {
    // Прежде здесь стоял обратный тест: журнальная запись с кодом `PACKAGE_AGENT_MISMATCH` в `reason` искалась в
    // реестре продавца по откатной цепочке. Цепочка снята: по решению владельца 11.12.2026 её недостижимость
    // **измерена у источника**, а не выведена рассуждением. Измерение — двумя сторонами, обе от источника.
    const real: InterpretEnv = { snapshot: buildDiagSnapshot(), emulated: LOCAL_STAND_EMULATED };
    const codes = (id: string) => real.snapshot.registries.find((r) => r.id === id)!.entries.map((e) => e.code);
    const agent = new Set(codes("agent"));
    const merchantOnly = codes("merchant").filter((c) => !agent.has(c));
    expect(merchantOnly.length, "проверка пуста: реестры перестали расходиться").toBeGreaterThan(0);

    // Сторона первая: ни один код, которого нет в реестре агента, ядро не пишет в `reason` журнальной записи. В
    // источнике такие коды встречаются **только** там, где живёт сторона продавца: в таблице кодов ответа витрины и в
    // самом реестре продавца. Перечень мест — не рукописный предел, а то, что видно в коде ядра: появится новое место
    // — строка покраснеет, и правило придётся пересмотреть, а не обойти.
    const allowed = new Set([`${CORE}/declines/merchant.ts`, `${CORE}/adapters/shops/codes.ts`]);
    // Омонимы (кирпич ПД9.4). С переходом ядра на подпись RFC 9421 код `KEY_UNKNOWN` появился и на стороне **подписи**
    // (`signatures-9421.ts`: «источник ключей Платформы не задан») — тот же текст, другой предмет: там он про ключ
    // Платформы, а не про ответ витрины. Поиск по тексту различить их не может по построению, поэтому место названо
    // отдельным перечнем — и **не просто внесено в `allowed`**: для него проверяется, что код не употреблён как
    // причина журнальной записи. Иначе послабление сняло бы ровно ту защиту, ради которой проверка стоит.
    const homonyms = new Map([[`${CORE}/adapters/pao/signatures-9421.ts`, "KEY_UNKNOWN"]]);
    for (const [file, code] of homonyms) {
      const text = readFileSync(file, "utf8");
      expect(text, `омоним ${code} исчез из ${file} — перечень омонимов устарел`).toContain(code);
      // Признак употребления «как код проверки подписи, а не как причина записи»: рядом стоит `ok: false, code:`
      // результата проверки, и нет записи журнала с этим кодом в `reason`.
      expect(text, `${code} в ${file} ушёл в причину журнальной записи — это уже не омоним`).not.toMatch(
        new RegExp(`reason:\\s*"${code}"|reason:\\s*'${code}'`),
      );
    }
    for (const code of merchantOnly) {
      const found = execFileSync("grep", ["-rlF", code, CORE], { encoding: "utf8" })
        .split("\n")
        .filter((p) => p !== "");
      const unexpected = found.filter((p) => !allowed.has(p) && homonyms.get(p) !== code);
      expect(unexpected, `код продавца ${code} встречается в ядре вне стороны продавца`).toEqual([]);
    }
    // **Привязка к типу — сильнее любого поиска по тексту.** Поле `reason` записи журнала у ядра типизировано
    // `JournalCode`, и кода витрины в этом типе нет: присваивание ниже не скомпилируется, как только ядро впустит код
    // продавца в журнальную причину (замечание № 7 второго ревью к `Г5.2г`). Код взят представителем — остальные
    // двенадцать держит перебор ниже.
    type JournalReason = NonNullable<JournalEntry["reason"]>;
    const merchantReasonImpossible: "ORDER_NOT_FOUND" extends JournalReason ? false : true = true;
    expect(merchantReasonImpossible, "ядро впустило код витрины в `reason` журнальной записи").toBe(true);
    expect(merchantOnly, "представитель перестал быть кодом только продавца").toContain("ORDER_NOT_FOUND");

    // **И то же место, где правило живёт, — отдельной проверкой.** Поиском по именам кодов регресс, написанный
    // переменной (`reason: code`), не поймать: ядро переводит код витрины в поле записи в одном месте, по признаку
    // `isMerchantCode`. Каждая такая развилка должна класть код в `detail` (замечание № 3 ревью к `Г5.2г`).
    const turns = execFileSync("grep", ["-rn", "isMerchantCode(", CORE], { encoding: "utf8" })
      .split("\n")
      .filter((l) => l !== "" && /\breason\b|\bdetail\b/.test(l));
    expect(turns.length, "проверка пуста: место перевода кода витрины в запись не найдено").toBeGreaterThan(0);
    for (const line of turns) expect(line, "ядро переводит код витрины не в `detail`").toMatch(/detail: code/);

    // Сторона вторая: коды, которые ядро кладёт в `reason` записей `shop.*`, есть в реестре агента — значит первый шаг
    // их находит и до второго дело не доходит. Перечень — **не рукописный**: он читается у источника, из объявления
    // `ShopUnavailableCause` (`ports/shop.ts`), где `reason` и `detail` взаимно исключаются.
    const shopPort = readFileSync(`${CORE}/ports/shop.ts`, "utf8");
    const cause = /export type ShopUnavailableCause =([\s\S]*?);\n/.exec(shopPort)?.[1] ?? "";
    expect(cause, "объявление ShopUnavailableCause у источника не найдено").toContain("reason");
    const reasonCodes = [...cause.matchAll(/"([A-Z][A-Z_]*)"/g)].map((m) => m[1]!);
    expect(reasonCodes.length, "проверка пуста: перечень кодов `reason` у источника не прочитан").toBeGreaterThan(0);
    for (const code of reasonCodes) {
      expect(agent.has(code), `${code} — свой код агента`).toBe(true);
      expect(interpret(con("shop.unavailable", { reason: code }), real).who).toMatchObject({ status: "found", registry: "agent" });
    }

    // И показ: код витрины доходит до зрителя из `detail` — по реестру продавца. Запись берётся `shop.call`: это она
    // пишется на каждое обращение, в том числе к заказу и оплате, откуда и приходят коды пакета
    // (`PACKAGE_AGENT_MISMATCH`, `ORDER_NOT_PAYABLE`); `shop.unavailable` ядро пишет только о выдаче каталога, и гонять
    // через неё все коды подряд значило бы проверять недостижимые пары (замечание № 4 ревью к `Г5.2г`).
    for (const code of merchantOnly) {
      const r = interpret(con("shop.call", { detail: code, method: PAY_METHOD }), real);
      expect(r.who, code).toMatchObject({ status: "found", registry: "merchant" });
    }

    // **Записи, в `detail` которых код витрины, — по источнику, а не по префиксу `shop.`.** Источник называет их
    // прямо; у `shop.readiness` в том же поле лежит код ПАО, а четыре имени у ПАО и витрины совпадают, и отказ
    // Платформы уехал бы к зрителю как отказ продавца (блокер ревью к `Г5.2г`).
    const merchantText = readFileSync(`${CORE}/declines/merchant.ts`, "utf8");
    const named = /код витрины идёт только как detail\s*\n\/\/\s*\(([^)]*)\)/.exec(merchantText)?.[1] ?? "";
    const kinds = named.split(",").map((s) => s.trim()).filter((s) => s !== "");
    expect(kinds.length, "проверка пуста: перечень записей-носителей у источника не прочитан").toBeGreaterThan(0);
    expect([...MERCHANT_CODE_RECORDS].sort(), "перечень записей-носителей разошёлся с источником").toEqual([...kinds].sort());
    // И поведение — по **всем** совпадающим именам, а не по одному выбранному руками: пересечение реестров считается
    // здесь же (замечание № 2 второго ревью к `Г5.2г`). Совпадение имён и есть причина блокера, поэтому проверяется и
    // оно само: каждое такое имя у агента принадлежит ПАО, то есть Платформе, а не окружению продавца.
    const overlap = codes("merchant").filter((c) => agent.has(c));
    expect(overlap.length, "проверка пуста: имена реестров перестали совпадать").toBeGreaterThan(0);
    const entryOf = (id: string, code: string) => real.snapshot.registries.find((r) => r.id === id)!.entries.find((e) => e.code === code)!;
    for (const code of overlap) {
      // Ставка проверки: у одного имени в двух реестрах **разные** записи, и взять не тот реестр значит показать
      // зрителю не то — другую сторону, другое действие. Это и измеряется, а не объявляется.
      const mine = entryOf("agent", code);
      const theirs = entryOf("merchant", code);
      expect([mine.component, mine.action, mine.source.join("+")], `${code}: записи реестров совпали, ставка проверки пуста`).not.toEqual([
        theirs.component,
        theirs.action,
        theirs.source.join("+"),
      ]);
      expect(["pao", "agent"], `${code} у агента — не ПАО и не сам агент`).toContain(mine.component);
      expect(interpret(con("shop.readiness", { detail: code }), real).who?.registry, `${code}: код не продавца разобран по реестру продавца`).not.toBe("merchant");
    }

    // А `BAD_RESPONSE` и `NO_RESPONSE` — не коды отказа: ядро кладёт их в то же поле `detail` («ответ не по форме»,
    // «ответа нет»), в реестре продавца их нет, и реестр продавца о них не спрашивается — иначе запись уезжала бы к
    // зрителю с вердиктом «кода нет в реестрах» (найдено живым прогоном пяти сюжетов приёмки 11.12, он и держит это
    // впредь — `tests/demo/interpret-live.test.ts`). Форма — достижимая: `detail` и `reason` у этих записей взаимно
    // исключаются, поэтому `reason` здесь нет вовсе (замечание № 2 ревью к `Г5.2г`).
    for (const code of ["BAD_RESPONSE", "NO_RESPONSE"]) {
      expect(codes("merchant"), code).not.toContain(code);
      const r = interpret(con("shop.call", { detail: code }), real);
      expect(r.kind, `${code}: «ответа нет» стало отказом`).toBe("norm");
      expect(r.who, `${code}: разбор пошёл в реестр`).toBeUndefined();
    }

    // **Перечень полей записи журнала — от источника.** Поле, которого разбор линии не знает, он молча отбрасывает —
    // так и терялся код витрины. Перечень у ядра закрытый и вывезен наружу (`JOURNAL_FIELDS`, Р37 п. 3), так что
    // сверять есть с чем, а не с рукописным списком.
    expect(JOURNAL_FIELDS).toContain("detail"); // носитель кода витрины — в перечне источника
    expect(JOURNAL_FIELDS).toContain("reason");
    const known = new Set<string>([...WIRE_CONSOLE_FIELDS, "at", "kind"]);
    // Поля, которые разбор линии **не** берёт, названы здесь списком: не предел молчанием, а предел на виду. Появится
    // у ядра новое поле — строка покраснеет, и его придётся либо показать зрителю, либо назвать здесь же.
    // Причина у каждого названа: `agent` ставит место сборки и у всех записей он один (Р37 п. 3), `kid` — отпечаток
    // ключа, зрителю он ничего не говорит, а `attempt` — номер попытки обращения к витрине: **это пробел показа**, а не
    // ненужное поле (повтор обращения зритель не видит), и он назван здесь, а не умолчан (замечание № 8 ревью к `Г5.2г`).
    expect(JOURNAL_FIELDS.filter((f) => !known.has(f)), "у ядра новое поле записи — показать зрителю или назвать").toEqual(["agent", "kid", "attempt"]);
  });

  it("стадия шага failed — по стадии конвейера; незнакомое событие ленты — «Событие Платформы»; без идентификатора фраза цельная (№ 16–18)", () => {
    expect(interpret(step("failed", { code: "NO_INTENT", state: "INTENT_PENDING" }), ENV).stage).toBe("mandate");
    expect(interpret(step("failed", { code: "NO_CANDIDATE", state: "OFFERS" }), ENV).stage).toBe("search");
    expect(interpret(step("failed", { code: "UNKNOWN" }), ENV).stage).toBe("outcome");
    // Незнакомое событие ПАО (agent.suspended с П-11.1г знакомо — сюжет 9).
    expect(interpret(mon({ source: "pao_event", cls: "other", what: "dispute.updated" }), ENV).phrase).toEqual({ ru: "Событие Платформы: dispute.updated", en: "Platform event: dispute.updated" });
    const suspended = interpret(mon({ source: "pao_event", cls: "other", what: "agent.suspended" }), ENV);
    expect(suspended).toMatchObject({ stage: "service", actor: "platform", kind: "norm", level: "key" });
    expect(suspended.phrase.ru).toBe("Платформа: агент приостановлен оператором Системы");
    const pay = interpret(mon({ source: "agent_merchant", cls: "payment", what: "POST /v1/shops/{shop_id}/orders/{order_id}/payment", status: 200 }), ENV);
    expect(pay.phrase).toEqual({ ru: "Агент передал оплату заказа продавцу", en: "The agent sent payment for order to the merchant" });
  });

  it("П-4.1а: код теста задания — из поля шага `test`, только по форме Н-NN; латинская N, разметка и чужая строка — не берутся", () => {
    expect(interpret(step("run.fault", { test: "Н-05" }), ENV).test).toBe("Н-05");
    expect(interpret(step("fault.refused", { test: "Н-08", code: "MANDATE_SCOPE", status: 409 }), ENV)).toMatchObject({ test: "Н-08", who: { code: "MANDATE_SCOPE" } });
    for (const bad of ["N-05", "<b>Н-05</b>", "Н-5", "Н-005", "П-01"]) expect(interpret(step("run.fault", { test: bad }), ENV).test, bad).toBeUndefined();
    expect(interpret(step("run.fault"), ENV).test).toBeUndefined();
  });

  it("Х5 (ревью П-4.1а № 4): код исхода длиннее 64 знаков (`UNEXPECTED_` + код стенда) — усечён с пометкой «…», а не потерян; чужие знаки — кода нет", () => {
    const long = "UNEXPECTED_" + "A".repeat(60);
    const got = interpret(step("fault.unplayed", { test: "Н-07", code: long }), ENV).testCode;
    expect(got).toBe(long.slice(0, 63) + "…");
    expect(got!.length).toBe(64);
    // составной — по частям, короткая часть — как есть
    expect(interpret(step("fault.unplayed", { test: "Н-07", code: `PREP_FAILED,${long}` }), ENV).testCode).toBe(`PREP_FAILED,${long.slice(0, 63)}…`);
    for (const bad of ["bad code", "<b>X</b>", "X-1", "A".repeat(257), "A".repeat(300)]) expect(interpret(step("fault.unplayed", { test: "Н-07", code: bad }), ENV).testCode, bad.slice(0, 20)).toBeUndefined();
    // граница: 64 — как есть, 65 и 256 — усечены, 257 — кода нет (строкой выше; ревью Х5 № 8)
    expect(interpret(step("fault.unplayed", { test: "Н-07", code: "A".repeat(64) }), ENV).testCode).toBe("A".repeat(64));
    expect(interpret(step("fault.unplayed", { test: "Н-07", code: "A".repeat(65) }), ENV).testCode).toBe("A".repeat(63) + "…");
    expect(interpret(step("fault.unplayed", { test: "Н-07", code: "A".repeat(256) }), ENV).testCode).toBe("A".repeat(63) + "…");
    expect(interpret(step("fault.refused", { test: "Н-08", code: "MANDATE_SCOPE" }), ENV).testCode).toBe("MANDATE_SCOPE");
  });

  it("П-4.1а, ревью № 1–3 (Р-1511): шаги драйвера в его форме → интерпретатор → прогон «ПР»: пять исходов, fault.sent и заметки — не исход, составной код — целиком", () => {
    const runOf = (...steps: WireItem[]) => faultOf(splitRuns(steps.map((s) => interpret(s, ENV)))[0]!);
    const head = (test: string) => [step("run.fault", { test }), step("fault.note.prepared", { test }), step("fault.sent", { test })];
    expect(runOf(...head("Н-05"))).toEqual({ test: "Н-05" });
    expect(runOf(...head("Н-01"), step("fault.marked", { test: "Н-01", order_id: "ORD-1" }))).toEqual({ test: "Н-01", outcome: "marked" });
    expect(runOf(...head("Н-08"), step("fault.refused", { test: "Н-08", code: "MANDATE_SCOPE", status: 409 }))).toEqual({ test: "Н-08", outcome: "refused", code: "MANDATE_SCOPE" });
    // Н-05 (П7 доп. 2): «записи стенда сделаны» — самостоятельный исход, после заметок о взводе и чтении каталога.
    const n05 = [step("fault.note.armed", { test: "Н-05", shop_id: "SHOP-1" }), step("fault.note.catalog_read", { test: "Н-05", shop_id: "SHOP-1" }), step("fault.note.disarmed", { test: "Н-05", shop_id: "SHOP-1" })];
    expect(runOf(step("run.fault", { test: "Н-05" }), ...n05, step("fault.recorded", { test: "Н-05", shop_id: "SHOP-1" }))).toEqual({ test: "Н-05", outcome: "recorded" });
    expect(runOf(...head("Н-06"), step("fault.unplayed", { test: "Н-06", code: "PREP_FAILED,NO_RESPONSE" }))).toEqual({ test: "Н-06", outcome: "unplayed", code: "PREP_FAILED,NO_RESPONSE" });
    expect(runOf(...head("Н-09"), step("fault.failed", { test: "Н-09", code: "NO_SECOND_MERCHANT" }))).toEqual({ test: "Н-09", outcome: "failed", code: "NO_SECOND_MERCHANT" });
  });

  it("П-4.1а (Р-1511): перечень исходов экрана = итоговые шаги драйвера нарушителя (`src/demo/faulty.ts`, кроме fault.sent и fault.note.*)", () => {
    const src = readFileSync(join(import.meta.dirname, "../../src/demo/faulty.ts"), "utf8");
    const steps = new Set([...src.matchAll(/"fault\.([a-z_]+)"/g)].map((m) => m[1]!));
    steps.delete("sent");
    expect([...steps].sort()).toEqual([...FAULT_OUTCOMES].sort());
    // У каждого исхода — подпись ru и en.
    for (const o of FAULT_OUTCOMES) for (const lang of ["ru", "en"] as const) expect(CONTROL[`fault.outcome.${o}`][lang].length, o).toBeGreaterThan(0);
    // Х5 (повторное ревью П-4.1а № 2): вторая сверка — по ключам словаря драйвера `step.fault.*` (`src/demo/i18n.ts`):
    // без `sent` (не исход) и без `note.*` (заметки — не исход, исключение явное) — тот же перечень.
    for (const lang of ["ru", "en"] as const) {
      const keys = Object.keys(MESSAGES[lang]).filter((k) => k.startsWith("step.fault.")).map((k) => k.slice("step.fault.".length));
      const outcomes = keys.filter((k) => k !== "sent" && !k.startsWith("note."));
      expect(outcomes.sort(), lang).toEqual([...FAULT_OUTCOMES].sort());
    }
  });

  it("словарь покрывает все шаги сюжетов демо-стенда, кроме скрытых с линии (ревью № 14)", () => {
    const src = readFileSync(join(import.meta.dirname, "../../src/demo/scenarios.ts"), "utf8");
    const steps = new Set([...src.matchAll(/#step\("([a-z_.]+)"/g)].map((m) => m[1]!));
    expect(steps.size).toBeGreaterThan(20);
    const missing = [...steps].filter((s) => !(WIRE_SCENARIO_HIDDEN_STEPS as readonly string[]).includes(s) && !Object.hasOwn(PHRASES.scenario, s));
    expect(missing).toEqual([]);
  });
});

describe("К1.4а: текст человека без кодов и имён полей; учебная витрина", () => {
  it("коды и статусы в подстановках — словами ru/en, список кодов — через запятую; незнакомый код — как есть (З2)", () => {
    expect(codeWords("A5_PRICE_MISMATCH", "ru")).toBe("цена в описании не совпадает с ценой витрины");
    expect(codeWords("REQUIRED,MANDATE_REVOKED", "en")).toBe("a required field is missing in the merchant's card, the mandate was revoked");
    expect(codeWords("SOMETHING_NEW", "ru")).toBe("SOMETHING_NEW");
    expect(codeWords("constructor", "ru")).toBe("constructor"); // имя из записи — данные, не ключ прототипа (Б1)
    const flagged = interpret(step("search.flagged", { sku: "BRD-3301-01", merchant_id: "MER-3301", codes: "A5_PRICE_MISMATCH" }), ENV);
    expect(flagged.phrase).toEqual({
      ru: "Предложение BRD-3301-01 продавца MER-3301 исключено: цена в описании не совпадает с ценой витрины",
      en: "Offer BRD-3301-01 of merchant MER-3301 excluded: the price in the description differs from the shop price",
    });
    const reply = interpret(step("order.shop_reply", { order_id: "ORD-1", reply: "PAID" }), ENV);
    expect(reply.phrase.ru).toBe("Ответ витрины по заказу ORD-1: заказ оплачен (слова продавца, не итог)");
    expect(reply.phrase.ru).not.toMatch(/оплачено/); // «оплачено» — только у события Платформы (инвариант 6)
    const outcome = interpret(step("outcome", { status: "AUTHORIZED" }), ENV);
    expect(outcome.phrase).toEqual({ ru: "Итог по событию Платформы: операция авторизована", en: "Outcome from the Platform event: operation authorized" });
    // Код остаётся в «Кто ошибся».
    expect(interpret(con("offer.flagged", { reason: "A5_PRICE_MISMATCH", ref: "BRD-3301-01", merchant: "MER-3301" }), ENV).who?.code).toBe("A5_PRICE_MISMATCH");
  });

  it("словарь кодов: ru и en непустые, без имён полей и сырых значений (З2)", () => {
    for (const [code, w] of Object.entries(CODE_WORDS)) {
      for (const lang of ["ru", "en"] as const) {
        expect(w[lang].length, code).toBeGreaterThan(0);
        expect(rawInHumanText(w[lang], lang), `${code} ${lang}`).toBeUndefined();
      }
    }
    // Проверка сама ловит то, что показывал экран до К1.4а (поломка).
    expect(rawInHumanText("Правило A5: цена не та, что в price; found — null", "ru")).toBe("null");
    expect(rawInHumanText("Правило A5: цена не та, что в price", "ru")).toBe("price");
    expect(rawInHumanText("исключено по сигналу A5_PRICE_MISMATCH", "ru")).toBe("A5_PRICE_MISMATCH");
    expect(rawInHumanText("Ответ витрины по заказу ORD-1: PAID", "en")).toBe("PAID");
    expect(rawInHumanText("Order ORD-ed177c3d at merchant MER-4401, mandate mnd_5e6da8cc", "en")).toBeUndefined();
  });

  it("учебная витрина: конфликт или ошибка со стороной «продавец» с кодом её учебного поведения — пометка; прочее — без неё (З10)", () => {
    const env: InterpretEnv = { ...ENV, snapshot: buildDiagSnapshot(), training: TRAINING_MERCHANTS };
    expect(interpret(con("offer.excluded", { reason: "REQUIRED", merchant: "MER-5501" }), env).training).toBe(true);
    expect(interpret(con("offer.flagged", { reason: "A5_PRICE_MISMATCH", ref: "BRD-3301-01", merchant: "MER-3301" }), env).training).toBe(true);
    // Обычная покупка у витрины с учебным поведением (REJECTS_UNIDENTIFIED) — норма, без пометки.
    expect(interpret(step("order.placed", { order_id: "ORD-1", merchant_id: "MER-4401", title: "Багет", qty: 1 }), env).training).toBeUndefined();
    // Настоящий сбой учебной витрины не прячется: 5xx витрины и код не её поведения — без пометки (ревью К1.4а № 2).
    const down = interpret(mon({ source: "agent_merchant", cls: "decline", what: "POST /v1/shops/{shop_id}/orders", status: 503, code: "UPSTREAM_UNAVAILABLE", ids: { merchant_id: "MER-5501" } }), env);
    expect(down.kind).toBe("error");
    expect(down.training).toBeUndefined();
    expect(interpret(con("offer.flagged", { reason: "A5_PRICE_MISMATCH", merchant: "MER-5501" }), env).training).toBeUndefined();
    expect(interpret(con("offer.excluded", { reason: "REQUIRED", merchant: "MER-9999" }), env).training).toBeUndefined();
    expect(interpret(con("offer.excluded", { reason: "REQUIRED", merchant: "MER-5501" }), ENV).training).toBeUndefined();
    expect(TRAINING_MERCHANTS).toMatchObject({ "MER-5501": ["REQUIRED", "BAD_"], "MER-3301": ["A5_"] });
    expect(Object.hasOwn(TRAINING_MERCHANTS, "MER-4401")).toBe(false);
  });
});

// П-5.1а (Р-1524, Р-1525, Р-1536): срок поручения — только из шага `intent.created` (данные поручения ядра, П-11.5б окна Б),
// через разбор линии (`parseWireItem`), как на шине; шаг `expiry.wait` (рассказ сюжета) признаком не служит.
describe("срок поручения validTo (П-5.1а)", () => {
  const ISO = "2026-11-13T09:30:00.000Z";
  const line = (name: string, params: Record<string, unknown>) => parseWireItem({ stream: "scenario", line: { seq: ++seq, at, step: name, params } });
  it("intent.created с valid_to — validTo из машинного значения; expiry.wait и шаг без срока — без validTo", () => {
    const created = line("intent.created", { mandate_id: "mnd_1", valid_to: timeView(ISO) });
    expect(created).toBeDefined();
    expect(interpret(created!, ENV).validTo).toBe(ISO);
    const wait = line("expiry.wait", { mandate_id: "mnd_1", valid_to: timeView(ISO) });
    expect(interpret(wait!, ENV).validTo).toBeUndefined();
    expect(interpret(line("intent.created", { mandate_id: "mnd_1" })!, ENV).validTo).toBeUndefined();
    // Строкой (не по форме TimeView) — запись отбрасывается разбором линии целиком.
    expect(line("intent.created", { mandate_id: "mnd_1", valid_to: ISO })).toBeUndefined();
  });
});

describe("метод обращения pao.call (Р-1541)", () => {
  const line = (kind: string, method: string) => parseWireItem({ stream: "console", line: { seq: ++seq, at, kind, method } });
  it("метод — только у записи журнала агента pao.call и только по форме", () => {
    const ok = line("pao.call", "POST /pao/v1/credentials");
    expect(ok).toBeDefined();
    expect(interpret(ok!, ENV).method).toBe("POST /pao/v1/credentials");
    // Не по форме — без метода (если разбор линии вообще пропустит запись).
    const odd = line("pao.call", "POST /pao/v1/credentials?x=<b>");
    if (odd) expect(interpret(odd, ENV).method).toBeUndefined();
    expect(interpret(line("agent.refused", "POST /pao/v1/credentials")!, ENV).method).toBeUndefined();
  });
});

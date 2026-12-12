// Г5.2в: **достижимость случая «повисший резерв» — живым прогоном, а не объявлением** (блокеры № 1 и № 2 ревью
// подагента к Г5.2б).
//
// Зачем этот тест существует. Случай опознавался словом ядра, которое я вывел из перечня `UNFINISHED`
// (`PAYMENT_OUTCOME` — «пакет ушёл, итог не подтверждён»). Чтением ядра выяснилось, что пары «запись
// `purchase.unfinished` + `PAYMENT_OUTCOME`» не бывает: запись пишется только при `stopNext(reason) === "STOP_ALL"`
// (`agent/pipeline/purchase.ts`), а `stopNext("OPERATION_RESULT_UNCONFIRMED")` даёт `NOTIFY_HUMAN`
// (`agent/declines/table.ts`), тогда как `PAYMENT_OUTCOME` выдаётся **только** при этом коде. То есть рассказ не
// показался бы ни в одном прогоне, и ни один тест этого не поймал бы: все они стояли на фикстуре, собранной руками.
//
// Отсюда правило, по которому написан этот тест: **признак случая привязывается к живому прогону**, где ядро
// действительно останавливается с неизвестным итогом. Такой прогон на стенде есть — отзыв поручения при ожидающем
// подтверждении (П2 доп. 6 и доп. 8): пакет оплаты ушёл, подтверждения не будет, итог ядру неизвестен. Он же проверен
// отдельно в `pult-actions.test.ts`; здесь измеряется **журнал ядра** этого прогона, а не шаги сюжета.
//
// Что тест даёт сверх зелёного: перестанет ядро писать слово, которым опознаётся случай, — покраснеет здесь, а не
// молча исчезнет показ у зрителя.
//
// **Чего этот тест не покрывает, и это названо, а не умолчано.** У ядра два пути к коду «итог оплаты не подтверждён»:
//   путь 1 — ядро остановилось **чужим** кодом после отправки пакета (отзыв поручения, сбой), и `afterPayment` заменил
//     код. Этот путь здесь и прогоняется живьём;
//   путь 2 — ядро остановилось **своим** кодом. Живого прогона на него здесь **нет, и это пробел покрытия, а не
//     доказанная невозможность**: своё первое объяснение («стенд задерживает событие, а не итог, поэтому поиск операцию
//     находит») покрывает только один из путей ядра — `#outcome`. Ревью назвало ещё три места, откуда ядро приходит к
//     тому же коду само: граница ожидания расчёта `reservation_ttl_sec` (`steps.ts`, `UNREAD`/`EXPIRED`), срок
//     `confirmation_wait_ms` в `#awaitRequest` и `CONFIRMATION_STOP.NONE` (`purchase.ts`). Граница расчёта — стендовый
//     параметр, значит путь 2 живьём, скорее всего, достижим; **не проверено**. Пока он закрыт прогоном функции ядра
//     `afterPayment` и фикстурой в `tests/dashboards/story.test.ts`.
// Признак оба пути опознаёт одной записью, поэтому пробел — в покрытии, а не в условии.
//
// **Ограничение привязки, которое этот тест не снимает (расхождение № 35 STATUS).** Слово ядра несёт только
// поручение-намерение, и прогон опознаётся по нему. Здесь это честно: прогон один, намерение у него своё. Но два
// прогона по **одному** намерению (сюжеты 2, 3, 5, 6, 9) приложение различить не может — ни слово прошлой покупки в
// отрезке следующей, ни слово, записанное ядром через минуты и приклеившееся к следующей метке, этот тест не ловит и
// поймать не может: отличить их нечем, пока в записи остановки нет ни заказа, ни операции. Сказано здесь потому, что
// STATUS ссылается на «код и живой тест», и ссылка должна быть верной (замечание № 2 седьмого ревью подагента).
//
// **Второго случая рассказа (`settlement_unknown`) живого прогона здесь тоже нет, и это названный пробел.** Он
// опознаётся записью состояния `SETTLING` по той же покупке до остановки, то есть прогоном, где ядро прочитало
// операцию у Платформы, а итог оплаты так и не подтвердило: граница ожидания расчёта `reservation_ttl_sec`
// (`agent/operations/watcher.ts`). Измерено, почему прогона нет, и измерение уточнено восьмым ревью: параметр берётся
// **из файла параметров ядра** — демо-стенд подаёт `agentic-buyer-ref/config/params.stand.json` (`src/demo/stand.ts`,
// `agentParamsPath`), а там `reservation_ttl_sec` — 604 800 с, то есть неделя: за прогон демо окно наблюдения не
// истекает никогда. Своего файла параметров приложение не заводит нарочно («значения принадлежат ядру», там же),
// поэтому живой прогон второго случая требует либо правки параметров ядра, либо отступления от этого правила — и то и
// другое решает владелец, строкой в тесте это не делается.
// **Измерено 12.12.2026 и опровергнуто: дело не в длине границы.** Ядро закрыло свою половину (`agentic-buyer-ref#126`,
// слит владельцем: граница стадии 6 — меньшее из своего предела `settlement_wait_max_sec` = 120 с и `reservation_ttl_sec`),
// прогон запущен на ядре с `main` — и упёрся в другое: **приложение стадию 6 ядра не ведёт**, у покупки ядра она
// отдельным вызовом `settle(signal?)`, а демо вызывает только `intent … authorize` и отпускает покупку в `SETTLING`
// (ноль вызовов `settle` по всему `src/` и `tests/`). За 170 с после `SETTLING` в журнале нет ни второго `GET`, ни
// остановки — отсчёт границы у ядра не начинается, и случай недостижим при любом её значении. Подробный дамп ленты и
// разбор — у самого прогона ниже; строка — в STATUS «Открыто», вопрос — в PR #97. Абзац ниже сохранён как прежнее
// объяснение, снятое измерением: длина границы была причиной не единственной и не главной.
// **И путь без правки параметров искали — измерением, а не рассуждением (решение владельца 11.12.2026, п. 1).** Пробой
// живого стенда проверено: покупка доходит до расчёта (`purchase.stage SETTLING` в журнале), отзыв поручения-намерения
// с пульта Платформа принимает (`outcome: done`, 200) — и остановки покупки **не происходит** ни через 5, ни через 20
// секунд: в `SETTLING` итоговых кодов `STOP_ALL` у ядра нет (его собственные слова — `pipeline/machine.ts`, ветка
// `SETTLING`). Остальные рычаги стенда к отказу расчёта тоже не ведут: проход клиринга всегда доводит операцию до
// `SETTLED`, сбои стенда «П» (Н-02, Н-03–05, Н-11, Н-12) ответа по расчёту не касаются, а `expireReservations` — про
// удержания бюджета мандата (П3), не про состояние операции. Значит пути без правки параметров нет, и закрывается
// пробел задачей ядру (короткое окно `reservation_ttl` для стендового прогона, параметр остаётся у ядра) — строка
// «Открыто» в STATUS. **До её закрытия второй случай вживую непроверен, и так и называется.**
// Поэтому здесь он **не сделан** — второй случай закрыт прогоном функции ядра
// (`afterPayment("UNKNOWN")`) и фикстурой в `tests/dashboards/story.test.ts`. Правило файла требует живого прогона на
// каждый путь, и по второму оно пока не выполнено — сказано прямо, а не умолчано.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BusItem, ScenarioLine } from "../../src/demo/bus.js";
import { startDemo, type Demo } from "../../src/demo/run.js";
import type { Reaction } from "../../src/pult/actions.js";
import { splitRuns } from "../../src/dashboards/control.js";
import { interpret, LOCAL_STAND_EMULATED, type InterpretEnv } from "../../src/dashboards/interpret.js";
import { isCoreWord, isOutcomeRead, READ_RECORD, runIdsOf, SETTLING_STATE, STOP_RECORD, STOPPED_STATE, storyOf, UNCONFIRMED_CODE } from "../../src/dashboards/story.js";
import { parseWireItem } from "../../src/dashboards/wire.js";
import { OPERATION_STATE_WORDS, PHRASES } from "../../src/dashboards/phrases.js";
import { buildDiagSnapshot } from "../../src/demo/diag.js";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

/** Параметры ядра — **тот же файл, что демо-стенд подаёт ядру** (`src/demo/stand.ts`, `agentParamsPath()`): граница
 *  ожидания расчёта читается у источника, а не пишется числом в тесте (Р-1730). Своего файла параметров приложение не
 *  заводит нарочно — значения принадлежат ядру. */
const CORE_PARAMS = JSON.parse(readFileSync(createRequire(import.meta.url).resolve("agentic-buyer-ref/config/params.stand.json"), "utf8")) as Readonly<Record<string, number | undefined>> & {
  readonly reservation_ttl_sec: number;
};

describe("Г5.2в: случай «повисший резерв» достижим живым прогоном", { timeout: 180_000 }, () => {
  let demo: Demo;
  const items = (): readonly BusItem[] => demo.bus.history();
  const steps = (): ScenarioLine[] => items().flatMap((i) => (i.stream === "scenario" ? [i.line] : []));
  const journal = () => items().flatMap((i) => (i.stream === "console" ? [i.line] : []));
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  async function until<T>(f: () => T | undefined, ms = 60_000): Promise<T> {
    const end = Date.now() + ms;
    for (;;) {
      const v = f();
      if (v !== undefined) return v;
      if (Date.now() > end) throw new Error("не дождались");
      await pause(50);
    }
  }
  const lastStep = () => steps().reduce((s, x) => Math.max(s, x.seq), 0);
  const after = (n: number, name: string) => () => steps().find((s) => s.seq > n && s.step === name);
  const post = (path: string) => fetch(`${demo.monitor.url}${path}`, { method: "POST", headers: { origin: demo.monitor.url } });

  beforeAll(async () => {
    demo = await startDemo({ actions: true });
  }, 120_000);
  afterAll(async () => {
    await demo?.close();
  });

  it("ядро останавливается с неизвестным итогом и говорит об этом журналом — слово случая измерено, а не объявлено", async () => {
    // Сюжет 4 до ожидания подтверждения клиентом: подписи ставит эмулятор банка (П2 п. 5).
    await demo.scenarios.settled();
    const n = lastStep();
    expect((await post("/scenario/upk")).status).toBe(202);
    const w = await until(after(n, "intent.awaiting_signature"));
    await demo.stand.stand.issuer.sign(String(w.params.mandate_id));
    await until(after(n, "cart.card"));
    expect((await post("/scenario/cart/accept")).status).toBe(202);
    const cw = await until(after(n, "cart.awaiting_signature"));
    await demo.stand.stand.issuer.sign(String(cw.params.mandate_id));
    await until(after(n, "upk.required"));

    // Человек отзывает поручение, пока подтверждение ожидается: пакет оплаты у продавца уже есть, подтверждения не
    // будет, итога ядро не узнает. Это и есть повисший резерв со стороны агента.
    const r = (await (await post(`/pult/act/revoke?mandate=${String(w.params.mandate_id)}`)).json()) as Reaction;
    expect(r).toMatchObject({ action: "revoke", outcome: "done" });
    await demo.scenarios.settled();

    // Причину остановки называет ядро — измерением по шагам, а не ожиданием: это `OPERATION_RESULT_UNCONFIRMED`.
    const stop = steps().filter((s) => s.seq > n && s.step === "failed");
    expect(stop.map((s) => s.params.code)).toEqual([UNCONFIRMED_CODE]);

    // **Главное измерение кирпича.** Слово ядра, которым опознаётся случай, в журнале этого прогона есть: запись
    // остановки покупки с кодом неподтверждённого итога.
    // Отсечка по номеру записи: без неё слово **прошлого** прогона прошло бы за наше, и тест зеленел бы по другой
    // причине (находка № 9 четвёртого ревью). Журнал — тот же поток шины, номера общие.
    const word = journal().filter((l) => l.seq > n && l.kind === STOP_RECORD && String(l.detail).startsWith(STOPPED_STATE) && l.reason === UNCONFIRMED_CODE);
    expect(word.length, `записи остановки с ${UNCONFIRMED_CODE} в журнале прогона нет — случай опознавать нечем`).toBeGreaterThan(0);
    // Поручение у слова есть — иначе отнести его к прогону было бы нечем.
    expect(word.every((l) => typeof l.mandate === "string" && l.mandate.length > 0)).toBe(true);

    // И обратная сторона: записи `purchase.unfinished` с «итог оплаты не подтверждён» в этом прогоне **нет** — ровно то,
    // что чтение ядра и показало. Признак `Г5.2б`, построенный на ней, не сработал бы никогда.
    expect(journal().filter((l) => l.kind === "purchase.unfinished" && l.detail === "PAYMENT_OUTCOME")).toEqual([]);

    // Оплаты нет ни шагом сюжета, ни словом журнала (инвариант 6): случай именно про отсутствие итога.
    expect(steps().some((s) => s.seq > n && s.step === "outcome" && s.params.status === "AUTHORIZED")).toBe(false);

    // **И до конца: рассказ по этой самой ленте собирается.** Слова в журнале мало — зритель читает рассказ, а между
    // ними лежат разбор линии, интерпретация и нарезка на прогоны. Прежний признак провалился именно здесь: в фикстуре
    // всё сходилось, а в прогоне случая не бывало. Поэтому измеряется не слово, а показ.
    const env: InterpretEnv = { snapshot: buildDiagSnapshot(), emulated: LOCAL_STAND_EMULATED };
    const feed = items().flatMap((i) => {
      const w = parseWireItem(i.stream === "monitor" ? { stream: "monitor", event: i.event } : i.stream === "scenario" ? { stream: "scenario", line: i.line } : { stream: "console", line: i.line });
      return w === undefined ? [] : [interpret(w, env)];
    });
    const runs = splitRuns(feed);
    const told = runs.filter((r) => storyOf(r.items) !== undefined);
    expect(told.length, "лента живого прогона есть, а рассказа по ней нет — показ до зрителя не доходит").toBe(1);
    // И рассказ достался **именно** прогону этой покупки, а не соседнему: проверяется поручением, иначе находка о
    // наложении прогонов осталась бы непойманной (находка № 9 третьего ревью).
    const mine = told[0]!;
    const mandate = String(word[0]!.mandate);
    expect(mine.items.some((x) => x.stream === "scenario" && x.ids?.mandate_id === mandate)).toBe(true);
    const story = storyOf(mine.items)!;
    // Случай именно первый: одобрения операции ядро здесь не читало — проверяется **по ленте этого прогона**, а не
    // объявлением. Прочитай оно одобрение, случай был бы второй (`settlement_unknown`), и это тоже верный рассказ.
    expect(mine.items.some((x) => x.purchaseState === SETTLING_STATE)).toBe(false);
    expect(story.case).toBe("reserve_hanging");
    // Ход событий — словами самих шагов этой ленты, на двух языках, и слово ядра среди них.
    for (const lang of ["ru", "en"] as const) {
      expect(story.title[lang], lang).not.toBe("");
      expect(story.events.length, lang).toBeGreaterThan(0);
    }
    expect(story.events).toContainEqual(mine.items.find(isCoreWord)!.phrase);
    // И **прочитанной ядром записи об операции в этом прогоне нет вовсе** — измерено, а не предположено: подтверждения
    // клиент не дал, событий `operation.*` Платформа не присылала, читать ядру было нечего. Поэтому показ прочитанного
    // (блокер № 1 восьмого ревью) здесь проверить нельзя, и он измеряется следующим прогоном — оплаченным.
    expect(journal().filter((l) => l.seq > n && l.kind === READ_RECORD)).toEqual([]);
  });

  it("прочитанная ядром запись об операции относится к своему прогону — связкой, измеренной на живой ленте", async () => {
    // Зачем этот прогон здесь. Рассказ показывает прочитанную ядром строку `operation.status`, а у неё нет ни
    // поручения, ни заказа — только ссылка операции. Относится она к прогону через **шаг сюжета**: ядро запоминает
    // операцию, прочитав одобрение (`#authorized`, до перехода в `SETTLING`), и стенд с этого момента ставит `op_ref`
    // в шаг итога. Фикстурой это не доказать: ровно такие «правильные по форме» связки в этой задаче дважды
    // оказывались несуществующими — в том числе прежнее объяснение этого самого теста, «связку даёт событие
    // Платформы вместе с номером заказа», снятое как ложное (у события ПАО данные только `{op_ref}`, а `order_id`
    // дописывает демо-шина приложения). Поэтому форма берётся с живой ленты.
    //
    // Рассказа в этом прогоне нет и быть не должно: покупка оплачена. Измеряется **связка**, а не показ, и это
    // названный предел: прогона, где рассказ и прочитанная строка встречаются вместе, на стенде нет (первый случай
    // чтения не даёт вовсе — измерено выше; второй требует параметра состава `reservation_ttl_sec`, которого стенд не
    // задаёт).
    await demo.scenarios.settled();
    const n0 = lastStep();
    expect((await post("/scenario/intent")).status).toBe(202);
    const iw = await until(after(n0, "intent.awaiting_signature"));
    await demo.stand.stand.issuer.sign(String(iw.params.mandate_id));
    await demo.scenarios.settled();
    const n = lastStep();
    expect((await post("/scenario/purchase")).status).toBe(202);
    await until(after(n, "cart.card"));
    expect((await post("/scenario/cart/accept")).status).toBe(202);
    const cw = await until(after(n, "cart.awaiting_signature"));
    await demo.stand.stand.issuer.sign(String(cw.params.mandate_id));
    await demo.scenarios.settled();

    // Ядро прочитало операцию у Платформы и записало прочитанное — это и есть носитель показа.
    const read = await until(() => journal().find((l) => l.seq > n && l.kind === READ_RECORD));
    expect(typeof read.ref, "у прочитанной записи должна быть ссылка операции").toBe("string");
    expect(read.mandate, "поручения у прочитанной записи нет — на этом и стоит нужда в связке").toBeUndefined();

    // **Отнести запись к прогону даёт шаг сюжета `outcome`** — его ставит стенд, как только ядро прочитало одобрение
    // и запомнило операцию (`#authorized`). Измеряется именно он: номер заказа у строки монитора события — дорисовка
    // **самого приложения** (демо-шина читает операцию и добавляет `order_id`, `src/demo/bus.ts`), у события ПАО
    // данные только `{op_ref}`, поэтому опираться на событие значило бы измерять свою же дорисовку (блокер № 1
    // девятого ревью подагента).
    const outcome = steps().find((s) => s.seq > n && s.step === "outcome" && s.params.op_ref === read.ref);
    expect(outcome, "шага итога со ссылкой этой операции на ленте нет — отнести прочитанную запись к прогону нечем").toBeDefined();

    // **Порядок записей — тоже измерением.** На него опирается фикстура второго случая в `tests/dashboards/story.test.ts`
    // («чтение → состояние расчёта → шаг итога»), и без этой проверки она была бы «по живой ленте» только на словах
    // (замечание № 4 одиннадцатого ревью): переставь ядро или стенд записи — фикстура осталась бы зелёной.
    const settlingRecord = journal().find((l) => l.seq > n && l.kind === STOP_RECORD && l.detail === SETTLING_STATE);
    expect(settlingRecord, "записи состояния расчёта на ленте нет").toBeDefined();
    expect(read.seq).toBeLessThan(settlingRecord!.seq);
    expect(settlingRecord!.seq).toBeLessThan(outcome!.seq);

    // И до конца: на настоящей ленте прочитанная запись опознаётся как **своя** — тем же кодом, которым рассказ её
    // впускает в ход событий.
    const env: InterpretEnv = { snapshot: buildDiagSnapshot(), emulated: LOCAL_STAND_EMULATED };
    const feed = items().flatMap((i) => {
      const w = parseWireItem(i.stream === "monitor" ? { stream: "monitor", event: i.event } : i.stream === "scenario" ? { stream: "scenario", line: i.line } : { stream: "console", line: i.line });
      return w === undefined ? [] : [interpret(w, env)];
    });
    const run = splitRuns(feed).find((r) => r.items.some((x) => isOutcomeRead(x) && x.ids?.op_ref === read.ref))!;
    expect(run, "прочитанная запись не попала ни в один прогон").toBeDefined();
    const line = run.items.find((x) => isOutcomeRead(x) && x.ids?.op_ref === read.ref)!;
    expect(runIdsOf(run.items).has(String(read.ref)), "ссылка операции не опознана как своя — показ прочитанного до зрителя не дойдёт").toBe(true);
    // И фраза строки — из словаря, с прочитанным статусом, **на двух языках**: «непусто» держало бы почти ничего
    // (замечание № 6 десятого ревью). Шаблон берётся у словаря, а статус — у записи ядра.
    expect(PHRASES.console[READ_RECORD], "фразы прочитанной записи нет в словаре").toBeDefined();
    expect(line.phrase.ru).not.toBe(line.phrase.en);
    // Статус в записи ядра — машинное слово, а зрителю он доходит **словами**: кирпич `Г5.2д`. Прежде здесь стояла
    // метка дефекта (фраза содержала `AUTHORIZED`); теперь — проверка самого перевода, обеими сторонами и на двух
    // языках, со словами из словаря, а не из этого теста.
    expect(String(read.detail), "статус у записи ядра — машинное слово").toMatch(/^[A-Z][A-Z_]*$/);
    const said = (OPERATION_STATE_WORDS as Readonly<Record<string, { ru: string; en: string }>>)[String(read.detail)];
    expect(said, `состояния операции ${String(read.detail)} нет в словаре`).toBeDefined();
    for (const lang of ["ru", "en"] as const) {
      expect(line.phrase[lang], lang).toContain(said![lang]);
      expect(line.phrase[lang], `${lang}: машинное слово дошло до зрителя`).not.toContain(String(read.detail));
    }
  });

  // **Второй случай рассказа — живым прогоном** (задача чата `7652636978`; специальный акцепт владельца 12.12.2026,
  // 14:59: «Да, акцепт: живой прогон второго случая рассказа — задачей ядра (#126), затем живой тест в приложении»).
  //
  // Что изменилось с ядром `agentic-buyer-ref#126`: граница ожидания расчёта на стадии 6 — не срок резерва Платформы
  // (неделя), а **меньшее из своего предела ядра `settlement_wait_max_sec` и `reservation_ttl_sec`**. Предел берётся из
  // того же файла параметров ядра, который демо-стенд подаёт ядру (`src/demo/stand.ts`, `agentParamsPath()`), — поэтому
  // здесь он читается **оттуда же**, а не пишется числом (Р-1730): меняется стенд ядра — меняется и это измерение.
  //
  // Прогон: покупка доходит до расчёта (`SETTLING`), клиринг никто не проводит — у демо-стенда прохода клиринга в этом
  // сюжете нет, — и ядро на границе спрашивает Платформу последний раз, получает по-прежнему `AUTHORIZED` и
  // останавливает покупку кодом «итог оплаты не подтверждён». Измеряется то, что просила задача: время от прочитанного
  // одобрения до последнего `GET`, число `GET` до границы и то, что **итог пришёл после ответа Платформы**, а не вместо
  // него (инвариант 6).
  const BORDER_SEC = Math.min(CORE_PARAMS.settlement_wait_max_sec ?? Number.POSITIVE_INFINITY, CORE_PARAMS.reservation_ttl_sec);
  //
  // **Прогон написан и не исполняется — и причина измерена, а не предположена.** Прогон запускался на ядре с `main`
  // (граница 120 с, ключ `settlement_wait_max_sec` в `node_modules/agentic-buyer-ref/config/params.stand.json`) и
  // упёрся не в границу. Дамп ленты после перехода покупки в расчёт (12.12.2026, 20:51:17):
  //
  //   J 20:51:17.016 purchase.stage SETTLING
  //   J 20:51:17.027 pao.call 200
  //   — и за следующие 170 с в журнале **ни одной записи**: ни второго `GET` операции, ни остановки покупки.
  //
  // Почему: **приложение стадию 6 ядра не ведёт.** У покупки ядра стадия 6 — отдельный вызов `settle(signal?)`
  // (`agentic-buyer-ref`, `agent/pipeline/purchase.ts`), и демо его не делает: по ленте покупки вызываются `intent`,
  // `awaitIntent`, `search`, `cart`, `awaitCart`, `placeOrder`, `authorize` (`src/demo/scenarios.ts`) — и на этом
  // покупка отпускается в состоянии `SETTLING`. Поиск по `src/` и `tests/` даёт **ноль** вызовов `settle` ядра. Значит
  // отсчёт границы у ядра не начинается вовсе, и второй случай недостижим **при любом** значении границы: ни неделя, ни
  // 120 с тут ничего не меняют. Прежнее объяснение («дело в длине границы») измерением опровергнуто.
  //
  // Поэтому прогон стоит пропуском, а не зелёным и не красным: тело готово и начнёт мерить в тот день, когда
  // приложение стадию 6 поведёт. Кто и как её ведёт — решение не теста: вызов `settle` меняет, что показывает демо во
  // **всех** сюжетах (клиринга в демо никто не проводит, значит каждая покупка доходила бы до границы и
  // останавливалась кодом «итог не подтверждён»). Строка — в STATUS «Открыто», вопрос — в PR #97.
  it.skip(
    `второй случай рассказа (settlement_unknown) — живой прогон: граница ${String(BORDER_SEC)} с; пропуск, пока приложение не ведёт стадию 6 ядра (settle), см. STATUS «Открыто»`,
    async () => {
      await demo.scenarios.settled();
      const n0 = lastStep();
      expect((await post("/scenario/intent")).status).toBe(202);
      const iw = await until(after(n0, "intent.awaiting_signature"));
      await demo.stand.stand.issuer.sign(String(iw.params.mandate_id));
      await demo.scenarios.settled();
      const n = lastStep();
      expect((await post("/scenario/purchase")).status).toBe(202);
      await until(after(n, "cart.card"));
      expect((await post("/scenario/cart/accept")).status).toBe(202);
      const cw = await until(after(n, "cart.awaiting_signature"));
      await demo.stand.stand.issuer.sign(String(cw.params.mandate_id));

      // Ядро прочитало одобрение операции у Платформы — отсюда у него и идёт отсчёт границы (`authorizedAt` ядра).
      const authRead = await until(() => journal().find((l) => l.seq > n && l.kind === READ_RECORD && l.detail === "AUTHORIZED"));
      // И само говорит, что перешло к расчёту: это то состояние, которым второй случай отличается от первого.
      const settling = await until(() => journal().find((l) => l.seq > n && l.kind === STOP_RECORD && l.detail === SETTLING_STATE));
      expect(authRead.seq).toBeLessThan(settling.seq);

      // Ждём границу. Запас к сроку — на прогон покупки и такт шины; ожидание не настенная оценка случая, а предел.
      const stop = await until(
        () => journal().find((l) => l.seq > n && l.kind === STOP_RECORD && String(l.detail).startsWith(STOPPED_STATE) && l.reason === UNCONFIRMED_CODE),
        (BORDER_SEC + 60) * 1000,
      );

      // **Измерения задачи.** Время — по метке самой ленты, а не по часам теста: мерить своим временем то, что пишет
      // ядро, значит мерить задержку шины вместе со сроком.
      const reads = journal().filter((l) => l.seq > n && l.kind === READ_RECORD);
      const lastRead = reads[reads.length - 1]!;
      const waitedSec = (Date.parse(lastRead.at) - Date.parse(authRead.at)) / 1000;
      // Число `GET` до границы: один на входе в ожидание и один на самой границе — меньше двух означало бы, что ядро
      // закрыло ожидание, не спросив Платформу.
      expect(reads.length, `GET операции за прогон: ${String(reads.length)} — на входе в ожидание и на границе должно быть не меньше двух`).toBeGreaterThanOrEqual(2);
      // Срок выдержан по метке ленты. Допуск назван: вверх — такт шины и запись в журнал, вниз — ничего, раньше
      // границы ядро закрывать ожидание не вправе.
      expect(waitedSec, `от прочитанного одобрения до последнего GET прошло ${waitedSec.toFixed(1)} с при границе ${String(BORDER_SEC)} с`).toBeGreaterThanOrEqual(BORDER_SEC - 1);
      expect(waitedSec, `от прочитанного одобрения до последнего GET прошло ${waitedSec.toFixed(1)} с при границе ${String(BORDER_SEC)} с`).toBeLessThanOrEqual(BORDER_SEC + 30);

      // **Инвариант 6: итог — из прочитанного у Платформы.** Последний `GET` ядро сделало **до** записи остановки, и
      // Платформа на нём ответила по-прежнему `AUTHORIZED`: расчёт не подтверждён, а не «агент перестал ждать».
      expect(lastRead.seq, "запись остановки пришла раньше последнего GET — тогда итог не из ответа Платформы").toBeLessThan(stop.seq);
      expect(lastRead.detail, "на границе Платформа ответила не AUTHORIZED — тогда это другой случай").toBe("AUTHORIZED");
      expect(reads.some((l) => l.detail === "SETTLED"), "расчёт подтверждён — это не второй случай").toBe(false);

      // **И показ: рассказ по этой же ленте собирается и опознаёт именно второй случай.** Слово ядра у первого и
      // второго случая одно; различает их прочитанное одобрение, и оно здесь на ленте есть.
      const env: InterpretEnv = { snapshot: buildDiagSnapshot(), emulated: LOCAL_STAND_EMULATED };
      const feed = items().flatMap((i) => {
        const w = parseWireItem(i.stream === "monitor" ? { stream: "monitor", event: i.event } : i.stream === "scenario" ? { stream: "scenario", line: i.line } : { stream: "console", line: i.line });
        return w === undefined ? [] : [interpret(w, env)];
      });
      const mine = splitRuns(feed).find((r) => r.items.some((x) => isOutcomeRead(x) && x.ids?.op_ref === lastRead.ref))!;
      expect(mine, "прогон с прочитанной операцией в ленте не найден").toBeDefined();
      expect(mine.items.some((x) => x.purchaseState === SETTLING_STATE), "состояния расчёта в прогоне нет — случай не отличить от первого").toBe(true);
      const story = storyOf(mine.items)!;
      expect(story, "лента живого прогона есть, а рассказа по ней нет").toBeDefined();
      expect(story.case).toBe("settlement_unknown");
      for (const lang of ["ru", "en"] as const) {
        expect(story.title[lang], lang).not.toBe("");
        expect(story.events.length, lang).toBeGreaterThan(0);
      }
      expect(story.events).toContainEqual(mine.items.find(isCoreWord)!.phrase);

      // Числа прогона — в вывод: итог задачи записывается измеренным, а не пересказанным.
      console.info(`[settlement_unknown] граница ${String(BORDER_SEC)} с · GET за прогон ${String(reads.length)} · от одобрения до последнего GET ${waitedSec.toFixed(1)} с · статус на границе ${String(lastRead.detail)}`);
    },
    (BORDER_SEC + 120) * 1000,
  );
});

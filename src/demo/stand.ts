// Демо-стенд (П2): стенд Платформы и настоящий агент в одном процессе, только 127.0.0.1.
//
// Стенд Платформы (createStand) включает эмуляторы банка, токен-сервиса и эквайрера, экран мандатов банка (UI-К2) и
// страницу УПК. Витрины продавцов поднимает эмулятор createMerchants. Агент собирается через createAgentCore ядра
// agentic-buyer-ref и проходит допуск по фикстуре агента Платформы.
//
// Решение ОПКЦ — асинхронное (РП72 п. 10): сообщение эквайрера уходит в настоящий ADP стенда (POST /adp/v1/decide).
// Ответ продавцу (PAID, AWAITING_CONFIRMATION, DECLINED) зависит от решения ADP, без подмены. Это сборка стенда, а не
// решение приложения (инвариант 2): приложение ответ ADP только передаёт дальше.
//
// Обход до kuzin4u/agentic-buyer-ref#105 (П2 п. 4): у пакета агента нет exports, поэтому импортируются внутренние пути
// src/… Это не контракт. Обход снимается кирпичом, который поднимет коммит агента.
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_FIXTURES, agentApplication } from "agentic-ps-platform/fixtures";
import { createMerchants, createStand, type MerchantsStand, type Stand } from "agentic-ps-platform/stand";
import { createAgentCore, type AgentCore } from "agentic-buyer-ref/src/agent/compose.js";
import { MemoryJournal } from "agentic-buyer-ref/src/agent/journal/index.js";
import { generateKey } from "agentic-buyer-ref/src/agent/signer/index.js";
import type { CallRecord } from "./bus.js";
import { DEMO_SHOPS } from "./shops.js";
import { t, type Lang } from "./i18n.js";

/** Адреса экранов и служб демо-стенда. Все на 127.0.0.1. */
export interface DemoUrls {
  /** ПАО стенда: к нему обращается агент. */
  readonly pao: string;
  /** Эмулятор витрин продавцов. */
  readonly merchants: string;
  /** Экран мандатов в приложении банка стенда (UI-К2, эмулятор банка). */
  readonly bankApp: string;
  /** Страница УПК (эмулятор УПК). */
  readonly upk: string;
}

/** Непрозрачная часть ссылки клиента демо-стенда — наша. */
export const DEMO_PRINCIPAL_PART = "prn_demo";

/** Ссылка клиента банка стенда: **форма — из источника** (Р-1723). С Платформы v0.50.0 (переход п. 3) ПИ-8 принимает
 *  только `bank:<код участника банка>:prn_<непрозрачная часть>`; прежняя форма `pr_…` отвергается 400 `REQUEST_INVALID`
 *  ещё до записи лимитов. Код банка берётся **у стенда** (`participant_code` эмитента) и литералом не пишется:
 *  иначе копия разошлась бы со стендом молча. Разбор у Платформы идёт от **последнего** `:prn_`, поэтому код участника
 *  с двоеточиями (у стенда он такой) ссылку не ломает. */
export const demoPrincipal = (issuerCode: string): string => `bank:${issuerCode}:${DEMO_PRINCIPAL_PART}`;

export interface DemoStand {
  readonly stand: Stand;
  readonly merchants: MerchantsStand;
  /** Клиент банка стенда, от имени которого агент действует (идентификатор клиента, не реквизит): собран
   *  `demoPrincipal` по коду участника **этого** стенда. Одно место на приложение — сюжеты, драйвер «ПР» и монитор
   *  берут ссылку отсюда. */
  readonly principalRef: string;
  readonly agent: AgentCore;
  /** Журнал ядра агента: его читает консоль агента. */
  readonly journal: MemoryJournal;
  readonly agentCode: string;
  readonly urls: DemoUrls;
  /** Режим сбоев стенда включён (`demo: { faults: true }`, П-1.3): прогон тестов пульта, срок подтверждения 45 с. */
  readonly faults: boolean;
  /** Действия кнопок реакции у стенда есть (`stand.demo`): режим показа (`DEMO_ACTIONS=1`, `{ actions: true }`) или режим
   *  сбоев (П-8.1, Р-1526 В2). */
  readonly actions: boolean;
  /** Каталог ключей агента приложения — только при режиме сбоев: из него драйвер нарушителя «ПР» загружает ключ (П7).
   *  Без флага поля нет. Путь, не ключ: сам ключ читает только драйвер. */
  readonly keysDir?: string;
  /** Обращения к витринам эмулятора: метод, путь без строки запроса, статус, код при 4xx и 5xx. Тел нет (инвариант 1).
   *  Живой массив без копии: шина читает его по индексу. */
  merchantCalls(): readonly CallRecord[];
  /** keyid ключей нашего агента: созданный при старте и те, что реестр вернул при допуске. По нему монитор отличает
   *  обращение агента от прочих. Подпись проверяет Платформа или витрина, а не монитор. */
  isAgentKid(kid: string): boolean;
  /** Решение ADP стенда по операции (ответ на сообщение эквайрера в этой сборке): решение и причина. */
  adpDecision(opRef: string): AdpDecision | undefined;
  /** Чей предел сработал при LIMIT_EXCEEDED — по уведомлению банку client.limit_declined (ПИ-8): CLIENT, MANDATE,
   *  INSTRUMENT; ждёт доставки уведомления фоновым проходом не дольше waitMs. */
  limitSource(opRef: string, waitMs?: number): Promise<string | undefined>;
  close(): Promise<void>;
}

export interface AdpDecision {
  readonly decision: string;
  readonly reason?: string;
}

/** Сколько решений ADP держать для монитора. */
const ADP_KEPT = 200;

/** Журнал обращений к витринам — по образцу stand.calls() Платформы. Хук ставится до listen. Из тела ответа берётся
 *  только поле code и только при 4xx и 5xx. */
function recordCalls(app: MerchantsStand["app"], out: CallRecord[]): void {
  app.addHook("onSend", async (req, reply, payload) => {
    const path = req.url.split("?")[0] ?? "";
    // keyid из заголовка, как прислал клиент: подпись здесь не проверяется. Монитор сверяет его с ключами нашего агента
    // (isAgentKid); в ленту keyid не идёт.
    const sig = req.headers["signature-input"];
    const kid = typeof sig === "string" ? /;keyid="([^"]+)"/.exec(sig)?.[1] : undefined;
    // Неподписанный запрос вне протокола витрин `/v1/…` — страница для человека (`/shops`, `/shops/{id}` — Платформа
    // v0.47.0, З12) или запрос браузера (favicon): не на шину, иначе он «по сети», а 404 и 429 — «конфликт» (ревью П-8.0
    // № 3). Подписанный запрос пишется при любом пути: обращение агента не по протоколу монитор должен показать (ревью
    // П-1.3 № 2).
    if (kid === undefined && !path.startsWith("/v1/") && path !== "/v1") return payload;
    let code: string | undefined;
    if (reply.statusCode >= 400 && typeof payload === "string") {
      try {
        const c = (JSON.parse(payload) as { code?: unknown } | null)?.code;
        if (typeof c === "string") code = c;
      } catch {
        // тело не JSON — кода нет
      }
    }
    out.push({
      method: req.method,
      path,
      status: reply.statusCode,
      source: "network",
      ...(code !== undefined && { code }),
      ...(kid !== undefined && { kid }),
    });
    return payload;
  });
}

/** Период фоновых проходов стенда (только локальный стенд демо). */
const STAND_PASS_MS = 1000;

/** Параметры агента берутся из его пакета. Свой файл параметров приложение не заводит: значения принадлежат ядру. */
function agentParamsPath(): string {
  return createRequire(import.meta.url).resolve("agentic-buyer-ref/config/params.stand.json");
}

/**
 * Адрес конфигурации ПАО. **Литерал здесь — вынужденный, и вот почему он не остаётся без стража.** Первая редакция
 * выводила его из типа `PaoUnsignedOperationKey` ядра подписи, и это краснело бы на сборке при любом расхождении с
 * контрактом — но импорт `@kuzin4u/agentic-core` в сборку стенда **запрещён границей драйвера** (П7 п. 6, дополнение 1:
 * основной вход ядра подписи — только в `faulty.ts` и в одном точечном исключении), и красный тест границы это поймал.
 * Пакет Платформы путь тоже не экспортирует (в `exports` только `./stand` и `./fixtures`).
 *
 * Поэтому страж перенесён в прогон: `tests/demo/pd9-wire-profile.test.ts` читает исходник адаптера ядра агента и
 * требует, чтобы этот же путь был там — расхождение краснеет проверкой, а не 404-м посреди сюжета.
 */
export const PAO_CONFIGURATION_PATH = "/.well-known/pao-configuration";

/** Запись ключа Платформы в форме, которую ждёт проверяющий ядра. Описана здесь структурно, без импорта типа из ядра
 *  подписи — по той же границе драйвера; поля совпадают с `KeyRecord9421` по построению, и это сверяет прогон. */
interface PlatformKeyRecord {
  readonly alg: string;
  readonly publicKey: string;
  readonly status: "ACTIVE";
}

/**
 * Ключи Платформы из конфигурации ПАО — источником служит сам контракт, а не сборка стенда (ПАО 1.5.0 §2).
 * Возвращает поиск по `keyid`: подпись называет `keyid`, и проверяющий ядра по нему ищет запись.
 *
 * **Пустой список — отказ, а не тихое «проверять нечем».** Если бы мы вернули поиск, ничего не находящий, проверка
 * подписи ответов осталась бы включённой и молча не находила ключей: каждый ответ отвергался бы как неподписанный, и
 * выглядело бы это как поломка Платформы. Fail-closed здесь означает упасть при сборке — там, где причина ещё видна.
 */
async function loadPlatformKeys(app: Stand["app"]): Promise<(keyid: string) => PlatformKeyRecord | undefined> {
  // Запрос идёт **внутренним вызовом стенда**, а не по сети, и это не мелочь удобства. Первая редакция ходила
  // `fetch`-ем на тот же путь — и красный тест монитора показал, почему так нельзя: обращение сборки легло в ленту
  // рядом с обращениями агента, но источником `network_platform` вместо `agent_platform_open`. То есть сборка
  // **притворялась агентом** в картине, по которой читают, кто с кем говорил. Ключи нужны сборке, а не агенту;
  // по проводу за ними ходит сам агент при старте (Р33 п. 10, шаг 1), и это его обращение в ленте и видно.
  const res = await app.inject({ method: "GET", url: PAO_CONFIGURATION_PATH });
  if (res.statusCode !== 200) throw new Error(`конфигурация ПАО стенда недоступна: ${res.statusCode}`);
  const body = res.json() as { platform_keys?: readonly { kid: string; alg: string; public_key?: string; publicKey?: string }[] };
  const keys = body.platform_keys ?? [];
  if (keys.length === 0) throw new Error("стенд Платформы не опубликовал ни одного ключа в platform_keys — проверять подпись ответов нечем");
  const byKid = new Map<string, PlatformKeyRecord>(
    keys.map((k) => [k.kid, { alg: k.alg, publicKey: k.public_key ?? k.publicKey ?? "", status: "ACTIVE" as const }]),
  );
  return (keyid: string) => byKid.get(keyid);
}

/**
 * Настройка полного профиля RFC 9421 у агента демо-стенда — **вынесена сюда именованной величиной, потому что одна из
 * её половин сейчас выключена, и выключение должно быть видно в прогоне, а не в комментарии** (условие 2 решения чата
 * 16.12.2026, кирпич `ПД9.5`).
 *
 * `verifyResponses: false` — временно, до правки ядра агента (`agentic-buyer-ref#130`, кирпич `ПД8-Х2`): ядро проверяет
 * подпись ответа у **всех** операций, включая `GET /.well-known/pao-configuration`, которая по контракту не
 * подписывается. Включение даёт `result: "unknown"` / `NO_RESPONSE` на чтении конфигурации, то есть **молча отключает
 * проверку версии ПАО при подключении** — потеря хуже той, что мы принимаем.
 *
 * Почему это не «просто флаг»: зелёный прогон сам по себе читается как «подпись ответов проверяется». Поэтому
 * `RESPONSE_VERIFICATION_GAP` названо явно, печатается в stderr при подъёме стенда и сверяется прогоном
 * (`tests/demo/pd9-wire-profile.test.ts`): уйдёт дыра — проверка покраснеет и потребует убрать и запись, и
 * предупреждение. Так состояние нельзя оставить «временным» молча.
 */
export const RESPONSE_VERIFICATION_GAP = {
  /** Подпись обращений — включена; это и есть предмет задачи ПД9. */
  signRequests: true,
  /**
   * Проверка подписи ответов — выключена до правки ядра. **Возврат к `true` — кирпич `ПД9.6`**, и он ещё не сделан:
   * держится слиянием `agentic-buyer-ref#130` (кирпич `ПД8-Х2` окна А), а слияние там — владельца.
   *
   * Код здесь обязан указывать **вперёд**, на невыполненную работу. В первой редакции стоял `ПД9.5` — код кирпича,
   * которым эта величина и заведена, то есть ссылка указывала сама на себя: читающий нашёл бы закрытый кирпич и решил,
   * что возврат уже сделан. Вторая ветка проверки такого не ловит — она сторожит состояние сборки, а не номер в
   * комментарии (находка ревью `7782150439`).
   */
  verifyResponses: false,
  /** Что именно не проверяется, словами — для stderr и для прогона. */
  why: "подпись ответов Платформы НЕ проверяется: ядро агента проверяет её и у операций без подписи (конфигурация ПАО), до правки agentic-buyer-ref#130",
  /**
   * Код кирпича, который дыру закрывает, — **отдельным полем, чтобы его можно было проверить, а не только прочитать**.
   * Проверка требует, чтобы такого кирпича ещё не было среди коммитов ветки: как только он появится, адрес станет
   * указывать назад, и проверка покраснеет. Это и есть мера против того, что нашло ревью: исправить номер руками можно,
   * но пока он не сверяется с историей, следующая такая же ошибка пройдёт молча.
   */
  closedBy: "ПД9.6",
} as const;

/** passMs — период фоновых проходов стенда; 0 — без проходов (тест вызывает их сам). По умолчанию STAND_PASS_MS. */
export async function startDemoStand(o: { lang?: Lang; passMs?: number; faults?: boolean; actions?: boolean } = {}): Promise<DemoStand> {
  const faults = o.faults === true;
  // Режим показа (`DEMO_ACTIONS=1`): действия без сбоев; режим сбоев включает действия сам (сбоев без действий не бывает).
  const actionsOnly = !faults && o.actions === true;
  const fixture = AGENT_FIXTURES.find((f) => f.registered && f.class === "BUYER");
  if (!fixture) throw new Error("в AGENT_FIXTURES нет зарегистрированного агента BUYER");

  const journal = new MemoryJournal();
  const merchantCalls: CallRecord[] = [];
  const adpDecisions = new Map<string, AdpDecision>();
  const dirs: string[] = [];
  let stand: Stand | undefined;
  let merchants: MerchantsStand | undefined;
  let agent: AgentCore | undefined;
  let passes: NodeJS.Timeout | undefined;
  let passing: Promise<void> | null = null;
  const release = async () => {
    clearInterval(passes);
    // Идущий проход — дождаться до закрытия стенда (ревью К2.2а № 5).
    await passing;
    try {
      agent?.close();
    } finally {
      await Promise.allSettled([merchants?.close(), stand?.close()]);
      for (const d of dirs) rmSync(d, { recursive: true, force: true });
    }
  };

  try {
    const keysDir = mkdtempSync(join(tmpdir(), "demo-keys-"));
    dirs.push(keysDir);
    const stateDir = mkdtempSync(join(tmpdir(), "demo-state-"));
    dirs.push(stateDir);

    // Свой набор витрин (стенд v0.41.0, передача #5): «Масса Мадре» с каталогом пекарни на месте SHOP-1042 (Р-1278).
    // Режим сбоев (П-1.3, Р-1355 ответ 1) — только для прогона тестов пульта: сбои Н-02…Н-12 по кнопкам, срок 45 с
    // (ответ Платформы по #112). Режим показа (`DEMO_ACTIONS=1`, П-8.1) — `{ actions: true }`: действия кнопок без сбоев,
    // срок 900 с. Без флагов — стенд без режима, кнопок нет (Р-1526 В2).
    const s = createStand({ shops: DEMO_SHOPS, ...(faults ? { demo: { faults: true } } : actionsOnly ? { demo: { actions: true } } : {}) });
    stand = s;
    merchants = createMerchants(s, {
      decide: async (msg) => {
        const op_ref = (msg as { op_ref?: unknown }).op_ref;
        const res = await s.app.inject({ method: "POST", url: "/adp/v1/decide", payload: msg });
        const d = res.json() as { decision?: string; reason?: string };
        // Ответ ADP — только решение и причина: для кода в строке события монитора (operation.declined кода не несёт, К2.2б).
        // Сообщение эквайрера не читается вовсе: его составляет эмулятор продавца (ревью К2.2б № 1; инвариант 1).
        if (typeof op_ref === "string" && typeof d.decision === "string") {
          adpDecisions.set(op_ref, { decision: d.decision, ...(typeof d.reason === "string" && { reason: d.reason }) });
          while (adpDecisions.size > ADP_KEPT) adpDecisions.delete(adpDecisions.keys().next().value!);
        }
        if (d.decision === "APPROVE") {
          // Ответ эмитента (ПИ-3) после одобрения ADP имитирует эта сборка стенда, а не эмулятор банка (как в контуре
          // агента, режим adpAsync). Только после APPROVE: отказ или запрос подтверждения ADP одобрением не становится.
          const issuer = await s.app.inject({
            method: "POST",
            url: "/adp/v1/events",
            payload: { op_ref, msg_type: "ISSUER_RESPONSE", issuer_approved: true },
          });
          if (issuer.statusCode !== 202) throw new Error(`ответ эмитента не принят: ${issuer.statusCode}`);
          return { approved: true, reason: null };
        }
        return { approved: false, reason: d.reason ?? d.decision ?? null };
      },
    });

    recordCalls(merchants.app, merchantCalls);

    const { descriptor } = generateKey(keysDir);
    const decision = await s.admit(agentApplication(fixture, { alg: descriptor.alg, public_key: descriptor.public_key }), fixture.operator);
    if (!decision.admitted) throw new Error(`стенд не допустил агента фикстуры: ${JSON.stringify(decision)}`);

    const [pao, merchantsUrl, bankApp, upk] = await Promise.all([s.listen(), merchants.listen(), s.bankApp.listen(), s.upk.listen()]);

    // Ключи Платформы для проверки подписи её ответов и событий (ПАО 1.5.0 §2, РП92 п. 5). Берутся **по проводу**, из
    // `GET /pao/v1/configuration`, а не из внутренностей стенда: это ровно тот путь, которым их получает настоящий агент,
    // и значит проверка меряет контракт, а не нашу сборку. Поиск — по `keyid` подписи; статус `ACTIVE` стоит потому, что
    // конфигурация отдаёт живые ключи работающего процесса, иных там нет.
    const platformKeys = await loadPlatformKeys(s.app);

    // Условие 2 решения чата: пока проверка подписи ответов выключена, стенд **говорит об этом вслух** при каждом
    // подъёме. Зелёный прогон молчащего стенда читался бы как «подпись ответов проверяется» — а это ровно тот класс
    // ошибок, из-за которого мы и ведём разговор: неисполненная мера неотличима от исполненной.
    if (!RESPONSE_VERIFICATION_GAP.verifyResponses) console.error(`ПД9: ${RESPONSE_VERIFICATION_GAP.why}`);

    agent = createAgentCore({
      paramsPath: agentParamsPath(),
      keysDir,
      stateDir,
      journal,
      pao: {
        baseUrl: pao,
        agentCode: fixture.agent_code,
        // Полный профиль RFC 9421 включается здесь, в месте сборки: у ядра агента он выключен по умолчанию (К1.2), и
        // стенд Платформы v0.54.0 его принимает и подписывает ответы сам. Обе половины включены парой — подписывать
        // обращения, не проверяя подпись ответов, значило бы доверять ответу на слово.
        //
        // ИЗВЕСТНОЕ СЛЕДСТВИЕ, измерено кирпичом ПД9.2 (расхождение ядра, правится в ядре — `CLAUDE.md` п. 36):
        // `verifyResponses` ядро применяет ко **всем** ответам, включая `GET /.well-known/pao-configuration` — а это
        // операция **без подписи** по самому контракту (`PaoUnsignedOperationKey`), и Платформа её не подписывает.
        // Поэтому ответ конфигурации бракуется, и в журнале агента обращение записано `result: "unknown"`,
        // `reason: "NO_RESPONSE"` — то есть «ответа не было», хотя стенд ответил 200. Замер прямой: при
        // `verifyResponses: false` та же запись становится `result: "ok"`. Обход в приложении не делаем — правка
        // принадлежит ядру (пропускать проверку у операций без подписи), и задача на неё названа в канале.
        //
        // ПОЭТОМУ ЗДЕСЬ ПОКА `verifyResponses: false` — **подтверждено чатом 16.12.2026 как временное**, с двумя
        // условиями: кирпич `ПД9.6` возвращает `true` после слияния правки ядра, и до тех пор дыра обязана быть видна в
        // прогоне. Значения взяты из `RESPONSE_VERIFICATION_GAP` — именованной величины с объяснением, а не записаны
        // здесь двумя булевыми литералами: иначе выключенную половину профиля не отличить от сознательной настройки.
        rfc9421: { ...RESPONSE_VERIFICATION_GAP, platformKeys },
      },
    });
    const self = await agent.start();

    // Фоновые проходы стенда раз в секунду (Р-1255 п. 4): сборщик итогов операций (operation.declined по отказу ADP вне
    // пути авторизации), уведомления участников и их доставка банку, срок резервов. Своего таймера у стенда нет — проход
    // вызывает тот, кто стенд поднял; в рабочей Платформе это её фоновые задачи. Проходы не накладываются; сбой прохода
    // не роняет стенд — следующий проход повторит.
    // Первая ошибка каждого прохода — в stderr: постоянный сбой (например, итоги не собираются) виден (ревью К2.2а № 6).
    const reported = new Set<string>();
    const PASSES: readonly [string, () => Promise<unknown>][] = [
      ["collectOperationOutcomes", () => s.collectOperationOutcomes()],
      ["notifyParticipants", () => s.notifyParticipants()],
      ["deliverParticipantNotifications", () => s.deliverParticipantNotifications()],
      ["expireReservations", () => s.expireReservations()],
    ];
    const passMs = o.passMs ?? STAND_PASS_MS;
    if (passMs > 0) {
      passes = setInterval(() => {
        if (passing) return;
        passing = (async () => {
          for (const [name, pass] of PASSES) {
            try {
              await pass();
            } catch (e) {
              if (!reported.has(name)) {
                reported.add(name);
                console.error(t(o.lang ?? "ru", "cli.pass_failed"), name, e);
              }
            }
          }
        })().finally(() => {
          passing = null;
        });
      }, passMs);
      passes.unref();
    }
    const agentKids = new Set<string>([descriptor.kid, ...self.keys.map((k) => k.kid)]);

    const a = agent;
    const m = merchants;
    return {
      stand: s,
      merchants: m,
      agent: a,
      journal,
      agentCode: fixture.agent_code,
      principalRef: demoPrincipal(s.issuer.participant_code),
      urls: { pao, merchants: merchantsUrl, bankApp, upk },
      faults,
      actions: faults || actionsOnly,
      // Каталог ключей агента — только в режиме сбоев, для драйвера нарушителя «ПР» (П7); без флага его нет.
      ...(faults && { keysDir }),
      merchantCalls: () => merchantCalls,
      isAgentKid: (kid) => agentKids.has(kid),
      adpDecision: (opRef) => adpDecisions.get(opRef),
      limitSource: async (opRef, waitMs = 3000) => {
        const end = Date.now() + waitMs;
        type Notice = { notification_id?: string; type?: string; data?: { op_ref?: string; reason?: string } };
        for (;;) {
          // Все страницы ленты банка по after (ревью К2.2б, Н5): иначе после сотни уведомлений нужное не найдётся.
          let after: string | undefined;
          for (;;) {
            const r = await s.issuer.getNotifications(after);
            const list = (r.body as { notifications?: Notice[] } | null)?.notifications ?? [];
            const n = list.find((x) => x.type === "client.limit_declined" && x.data?.op_ref === opRef);
            if (n?.data?.reason) return n.data.reason;
            const last = list.at(-1)?.notification_id;
            if (list.length === 0 || last === undefined || last === after) break;
            after = last;
          }
          if (Date.now() > end) return undefined;
          await new Promise((ok) => setTimeout(ok, 200));
        }
      },
      close: release,
    };
  } catch (e) {
    // Сбой освобождения не заменяет причину сбоя запуска.
    await release().catch((r: unknown) => console.error(t(o.lang ?? "ru", "cli.release_failed"), r));
    throw e;
  }
}

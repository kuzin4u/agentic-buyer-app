// Контролёр «Контроль» (К2.2 DEMO-2; Р-1244, Р-1245, Р-1344, Р-1384, Р-1386): сверка ленты интерпретаций одного прогона
// сюжета с его паспортом (К2.1). По каждому пункту паспорта — «принято», «ждёт» или «не принято» с причиной; итог — «принято
// N из N». Расхождения выносятся владельцу: вердикт приёмки ставит только он (К2.3). Чистая функция: факты — только из
// интерпретаций, время — параметрами; код агента и Платформы не импортируется (Р-1246 п. 3).
//
// Срок ожидания (Р-1384 п. 3, Р-1386): сюжет не закрывается по последнему шагу — события Платформы приходят лентой ПАО и
// отстают от шагов сюжета, а до срока может прийти и нарушение (второе «оплачено», запрещённая запись). Поэтому до срока
// итог — только «ждёт» или «не принято», «принято» — только после срока. Срок = max(начало прогона, последняя запись по часам
// шины) + waitMs; события Платформы (`pao_event`) несут время из ленты ПАО и в отсчёт не входят (ревью К2.2 № 3). Нарушение,
// которое уже видно (запрет, лишнее повторение, порядок), — «не принято» сразу: ожидание его не исправит.
//
// Часы: шаги сюжета и обращения шина демо-стенда штампует часами стенда (`stand.now()`), журнал агента — часами процесса;
// пока часы стенда не сдвигают (`setClock` никто не вызывает), они совпадают. `now` передаётся по тем же часам, что у шины
// (повторное ревью К2.2 № 1; перевод шины на часы процесса — STATUS «Открыто»).
//
// Контракт для нарезки ленты (К2.3; повторное ревью К2.2 № 2, № 6): в прогон входят только записи этого сюжета — от его
// первого шага до первого шага следующего, без фоновых записей вне сюжетов, иначе срок отодвигается без предела. Вердикт
// после срока может смениться при пересчёте, если событие Платформы опоздало сверх срока: экран показывает итог на момент
// пересчёта, а вердикт владельца фиксирует итог, при котором он поставлен.
import type { Interpretation } from "./interpret.js";
import { matches, PASSPORTS, type Expectation, type Forbid, type Passport } from "./passports.js";

/** Прогон сюжета: записи от метки `run.<имя>` до следующей метки (К2.3а, Р-1391). */
export interface Run {
  /** Имя сюжета из метки. */
  readonly name: string;
  /** Паспорт сюжета; нет — метка неизвестного сюжета: «паспорта нет — сюжет не сверяется» (ревью К2.3а № 5). */
  readonly passport?: Passport;
  /** seq метки начала. */
  readonly startSeq: number;
  /** Время метки начала — по часам шины: начало прогона для срока ожидания контролёра. */
  readonly startedAt: Date;
  /** Записи прогона по возрастанию seq, метка — первой. */
  readonly items: readonly Interpretation[];
  /** В прогоне работал эмулятор клиента «Авто» (П5 п. 3): режим был включён на метке (последний `client.auto_*` до неё —
   *  `client.auto_on`) или внутри прогона встретился `client.auto_on` (дополнение к Р-1507, 13.11). */
  readonly clientAuto: boolean;
}

const RUN_PREFIX = "run.";
/** Шаги эмулятора клиента о режиме (окно Б, PR #13; Р-1507): вне прогонов. Перечень сверен с кодом эмулятора
 *  (`CLIENT_STEPS`, `src/demo/client-emulator.ts`) тестом (Р-1511, Р-1512); по ним же — строка «Авто» пульта (`feed.ts`). */
export const CLIENT_AUTO_ON = "client.auto_on";
export const CLIENT_AUTO_OFF = "client.auto_off";

/** Разбивка ленты на прогоны по меткам начала сюжета: прогон — от метки до следующей метки. Записи до первой метки — вне
 *  сюжетов, в прогоны не входят; угадывать сюжет по шагам нельзя (Р-1391). Метка неизвестного сюжета начинает прогон без
 *  паспорта — его показывают, но не сверяют (ревью К2.3а № 5). Порядок — по seq шины (П2, дополнение 5).
 *  Шаги режима эмулятора клиента (`client.auto_on` / `client.auto_off`) ни в какой прогон не входят и срок не сдвигают; прогон
 *  помечается «Авто», если режим был включён на его метке или внутри него встретился `client.auto_on` (Р-1507 и дополнение
 *  13.11). */
export function splitRuns(list: readonly Interpretation[]): Run[] {
  const runs: { name: string; passport?: Passport; startSeq: number; startedAt: Date; items: Interpretation[]; clientAuto: boolean }[] = [];
  let auto = false;
  for (const r of [...list].sort((a, b) => a.seq - b.seq)) {
    if (r.stream === "scenario" && (r.ref === CLIENT_AUTO_ON || r.ref === CLIENT_AUTO_OFF)) {
      auto = r.ref === CLIENT_AUTO_ON;
      // Включение внутри прогона помечает прогон — и тогда, когда там же «Авто» выключили: эмулятор работал (дополнение к
      // Р-1507, ответ чата 13.11 по П-4.3, вариант (а)).
      const cur = runs[runs.length - 1];
      if (auto && cur) cur.clientAuto = true;
    } else if (r.stream === "scenario" && r.ref.startsWith(RUN_PREFIX)) {
      const name = r.ref.slice(RUN_PREFIX.length);
      const passport = PASSPORTS.find((p) => p.name === name);
      runs.push({ name, ...(passport && { passport }), startSeq: r.seq, startedAt: new Date(r.at), items: [r], clientAuto: auto });
    } else runs[runs.length - 1]?.items.push(r);
  }
  return runs;
}

/** Исход прогона драйвера нарушителя «ПР» (`run.fault`; П-4.1а, № 5 окна Б): совершено и помечено, остановлено защитой,
 *  записи стенда сделаны (П7 доп. 2 — самостоятельный исход, Н-05), помечено, но не разыграно, не разыграно. Промежуточный
 *  шаг `fault.sent` и заметки `fault.note.*` исходом не считаются. Перечень — по коду драйвера нарушителя (окно Б), тест
 *  сверяет их (Р-1511): новый исход драйвера без строки здесь краснеет. */
export const FAULT_OUTCOMES = ["marked", "refused", "recorded", "unplayed", "failed"] as const;
export type FaultOutcome = (typeof FAULT_OUTCOMES)[number];
export interface FaultRun {
  /** Код теста задания (Н-NN) — из поля шага (`Interpretation.test`), не из текста. */
  readonly test?: string;
  /** Нет — исхода ещё нет: «идёт» (Р-1510). Срок прогона без паспорта — от последней записи (`runDeadline`, П-4.3); на
   *  исход он не влияет, только на пометки раннего запуска. */
  readonly outcome?: FaultOutcome;
  /** Код защиты или причины целиком, составной — через запятую (`PREP_FAILED,NO_RESPONSE`; у «остановлено», «не
   *  разыграно», «помечено, но не разыграно»). */
  readonly code?: string;
}
const FAULT_RUN = "fault";
const FAULT_STEP: ReadonlyMap<string, FaultOutcome> = new Map(FAULT_OUTCOMES.map((o) => [`fault.${o}`, o] as const));

/** Прогон драйвера нарушителя: код теста из метки, исход — по последнему шагу исхода этого теста. Не прогон «ПР» — нет. */
export function faultOf(run: Run): FaultRun | undefined {
  if (run.name !== FAULT_RUN) return undefined;
  const test = run.items[0]?.test;
  let last: { outcome: FaultOutcome; r: Interpretation } | undefined;
  for (const r of run.items) {
    const outcome = r.stream === "scenario" ? FAULT_STEP.get(r.ref) : undefined;
    if (outcome !== undefined && r.test === test) last = { outcome, r };
  }
  // Код — из поля шага целиком (`testCode`), а не первая часть составного кода в `who.code` (ревью П-4.1а № 2). Часть длиннее
  // 64 знаков сокращается с «…» в `codeOfTest` (`interpret.ts`; Х5, ревью П-4.1а № 4).
  const code = last && last.outcome !== "marked" && last.outcome !== "recorded" ? last.r.testCode : undefined;
  return { ...(test !== undefined && { test }), ...(last && { outcome: last.outcome }), ...(code !== undefined && { code }) };
}

/** Срок ожидания по умолчанию, мс. Не меньше окна перестановки событий Платформы `event_reorder_window_ms` (5000 мс;
 *  сбой Н-12 по умолчанию задерживает событие `operation.*` на это окно) — с запасом втрое на фоновые проходы стенда и
 *  опрос шины: иначе тест Н-12 дал бы «не принято» раньше, чем событие придёт (Р-1386 п. 4). */
export const DEFAULT_WAIT_MS = 15_000;

export type CheckState = "accepted" | "waiting" | "rejected";

/** Почему пункт не принят или ждёт. */
export type CheckReason = "missing" | "too_few" | "too_many" | "order" | "forbidden";

export interface CheckItem {
  readonly id: string;
  readonly what: Expectation["what"];
  /** expect — ожидание паспорта, forbid — запрет. */
  readonly type: "expect" | "forbid";
  readonly state: CheckState;
  /** Причины «ждёт» или «не принято»; первая — главная. */
  readonly reasons: readonly CheckReason[];
  /** Условие выполнено на сейчас (до срока пункт при этом «ждёт»). */
  readonly met: boolean;
  /** Сколько записей совпало и их seq — для разбора владельцем. */
  readonly count: number;
  readonly seqs: readonly number[];
  /** Для ожидания с times — сколько нужно ровно. */
  readonly times?: number;
}

export interface ControlResult {
  readonly no: Passport["no"];
  readonly state: CheckState;
  /** «Принято N из N»: принятые пункты (только после срока) и все пункты паспорта (ожидания и запреты). */
  readonly accepted: number;
  /** Выполнено на сейчас — для экрана до срока («выполнено N, ждём срок»). */
  readonly met: number;
  readonly total: number;
  readonly items: readonly CheckItem[];
  /** Срок ожидания, ISO по часам процесса. */
  readonly deadline: string;
}

export interface ControlOptions {
  /** Сейчас — по часам шины (тем же, что штампуют шаги сюжета и журнал агента). */
  readonly now: Date;
  /** Начало прогона — по часам шины; даёт нарезка ленты на прогоны (К2.3). Неподвижная точка отсчёта срока. */
  readonly startedAt: Date;
  /** Срок ожидания после начала прогона и после его последней записи, мс; по умолчанию DEFAULT_WAIT_MS. */
  readonly waitMs?: number;
  /** Сколько молчания позволено сюжету, который ждёт конца срока поручения (`Passport.waitsForMandateExpiry`), мс: срок
   *  стенда с запасом. Передаёт тот, кто срок задаёт, — демо-стенд или живой тест; на показе это 180 с, в живом тесте 6 с.
   *  Берётся наибольшим из этой величины и обычного срока, и только для такого сюжета: прочие ждут как прежде, иначе
   *  настоящий провал зритель увидел бы позже, чем нужно. */
  readonly expiryWaitMs?: number;
}

/** Ошибка входа контролёра: нечитаемое время, неверный срок. */
export class ControlInputError extends Error {}

const time = (d: Date, what: string): number => {
  const v = d.getTime();
  if (!Number.isFinite(v)) throw new ControlInputError(`${what}: время не читается`);
  return v;
};

/** Запись по часам шины: шаг сюжета, журнал агента, обращение на шине; событие Платформы — время из ленты ПАО. */
const processClock = (r: Interpretation) => r.stream !== "monitor" || r.source !== "pao_event";

const first = (seqs: readonly number[]) => (seqs.length > 0 ? Math.min(...seqs) : undefined);

/** Срок ожидания прогона, мс: max(начало, последняя запись по часам шины) + waitMs; события Платформы в отсчёт не входят.
 *  Одно правило для прогона с паспортом (`control`) и без него (ревью К2.3б № 6, П-4.3). */
export function runDeadline(list: readonly Interpretation[], startedAt: Date, waitMs: number): number {
  if (!Number.isFinite(waitMs) || waitMs < 0) throw new ControlInputError(`срок ожидания не по форме: ${String(waitMs)}`);
  let last = time(startedAt, "начало прогона");
  for (const r of list) {
    if (!processClock(r)) continue;
    const at = Date.parse(r.at);
    if (!Number.isFinite(at)) throw new ControlInputError(`запись ${r.seq}: время не читается`);
    last = Math.max(last, at);
  }
  return last + waitMs;
}

/** Индексы наибольшей возрастающей подпоследовательности `fs` (строго по возрастанию); из равных по длине — с наименьшими
 *  индексами, то есть ближе к порядку паспорта (Р-1386 п. 2, ревью К2.2 № 4). */
function longestIncreasing(fs: readonly number[]): Set<number> {
  const n = fs.length;
  // len[i] — длина наибольшей возрастающей подпоследовательности, начинающейся в i.
  const len = new Array<number>(n).fill(1);
  for (let i = n - 1; i >= 0; i--) for (let j = i + 1; j < n; j++) if (fs[j]! > fs[i]! && len[j]! + 1 > len[i]!) len[i] = len[j]! + 1;
  const keep = new Set<number>();
  let need = Math.max(0, ...len);
  let prev = -Infinity;
  for (let i = 0; i < n && need > 0; i++) {
    if (len[i] === need && fs[i]! > prev) {
      keep.add(i);
      prev = fs[i]!;
      need--;
    }
  }
  return keep;
}

/** Сверка прогона сюжета с паспортом. `list` — интерпретации только этого прогона (порядок не важен). */
export function control(passport: Passport, list: readonly Interpretation[], o: ControlOptions): ControlResult {
  // Срок тишины: обычный — заданный вызовом или умолчание. Длинный срок действует **только пока идёт названная пауза**: запись
  // о её начале есть, а записи о конце ещё нет. Пришла запись о конце — снова обычный срок, и «принято» наступает вовремя.
  // Так длинная тишина остаётся свойством одной паузы, а не всего прогона: иначе правильно законченный сюжет ещё минуты
  // показывал бы «ожидание» (ревью чата 24.12.2026, 17:17; `П-1`, `А-5` реестра). Считать по паре, а не по «последняя запись
  // равна началу», пришлось потому, что живой замер первой редакции этого не подтвердил: после записи о начале паузы успевают
  // лечь служебные чтения мандата, и красное в паузе оставалось (см. `Passport.expiryPause`).
  const plain = o.waitMs ?? DEFAULT_WAIT_MS;
  const pause = passport.expiryPause;
  const inPause = pause !== undefined && list.some((r) => r.ref === pause.from) && !list.some((r) => r.ref === pause.until);
  const waitMs = inPause && o.expiryWaitMs !== undefined ? Math.max(plain, o.expiryWaitMs) : plain;
  const now = time(o.now, "сейчас");
  const deadline = runDeadline(list, o.startedAt, waitMs);
  const open = now < deadline;

  const hits = (e: Forbid) => list.filter((r) => matches(r, e.match)).map((r) => r.seq);
  const expects = passport.expect.map((e) => {
    const seqs = hits(e);
    const reasons: CheckReason[] = [];
    if (e.times !== undefined && seqs.length > e.times) reasons.push("too_many");
    const short = e.times !== undefined ? seqs.length < e.times : seqs.length === 0;
    return { e, seqs, reasons, short };
  });

  // Порядок шагов сюжета (stream scenario): первые совпадения — по возрастанию seq. Виновник — шаг вне наибольшей
  // возрастающей подпоследовательности, а не правильные шаги после опоздавшего (Р-1386 п. 2, ревью К2.2 № 4; П-4.3).
  const steps = expects.filter((x) => x.e.match.stream === "scenario" && first(x.seqs) !== undefined);
  const inOrder = longestIncreasing(steps.map((x) => first(x.seqs)!));
  steps.forEach((x, i) => {
    if (!inOrder.has(i)) x.reasons.push("order");
  });
  for (const x of expects) {
    const f = first(x.seqs);
    if (x.e.after !== undefined && f !== undefined) {
      const before = expects.find((y) => y.e.id === x.e.after);
      const fb = before ? first(before.seqs) : undefined;
      if ((fb === undefined || fb > f) && !x.reasons.includes("order")) x.reasons.push("order");
    }
  }

  const items: CheckItem[] = expects.map(({ e, seqs, reasons, short }) => {
    const all: CheckReason[] = [...reasons];
    if (short) all.push(seqs.length === 0 ? "missing" : "too_few");
    const violated = reasons.length > 0; // too_many и order — видно сразу
    const state: CheckState = violated ? "rejected" : short ? (open ? "waiting" : "rejected") : open ? "waiting" : "accepted";
    return { id: e.id, what: e.what, type: "expect", state, reasons: all, met: !violated && !short, count: seqs.length, seqs, ...(e.times !== undefined && { times: e.times }) };
  });
  for (const f of passport.forbid) {
    const seqs = hits(f);
    const hit = seqs.length > 0;
    items.push({ id: f.id, what: f.what, type: "forbid", state: hit ? "rejected" : open ? "waiting" : "accepted", reasons: hit ? ["forbidden"] : [], met: !hit, count: seqs.length, seqs });
  }

  const state: CheckState = items.some((i) => i.state === "rejected") ? "rejected" : open ? "waiting" : "accepted";
  return {
    no: passport.no,
    state,
    accepted: items.filter((i) => i.state === "accepted").length,
    met: items.filter((i) => i.met).length,
    total: items.length,
    items,
    deadline: new Date(deadline).toISOString(),
  };
}

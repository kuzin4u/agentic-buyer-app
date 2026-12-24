// Доска «Ход по стадиям» пульта DEMO-2 (П-2.1, модель пульта 1.23 v1.20): колонки стадий, карточка транзакции стоит в
// колонке, пока не придёт событие, и перескакивает в следующую в момент события. Чистые функции над моделью транзакций
// (`tx.ts`): что на карточке и в какой она колонке. Тексты карточки — фразы интерпретатора ru/en (данные для textContent,
// инвариант 4); «завершена» — только по итогу из события Платформы (инвариант 6, модель транзакций).
import type { Interpretation, Kind, Stage, Texts } from "../dashboards/interpret.js";
// Отрезки колонок (`segments`) — здесь, а не в `graph.ts`: «График» импортирует доску, обратный импорт дал бы цикл.
import type { PultMandate, PultTx, TxModel, TxOpKind, TxOutcomeKind } from "./tx.js";
import { safePhrase } from "./engine.js";
// Участники операции (Д16) — данными, одной таблицей на пульт и монитор.
import { CALL_PARTIES, EVENT_PARTIES, LEGACY_ROLE_HINT, partiesForRef, PARTY_CODES as PARTY_ORDER, type PartyCode } from "../dashboards/parties.js";
import { CALLS, EVENTS } from "../dashboards/interpret.js";

/** Колонки доски — как в модели 1.23 (`BOARD_COLS`). «После операции» — расчёт и возврат после итога (после MVP на стенде
 *  событий расчёта нет: колонка пустая, но остаётся — структура экранов модели сохраняется, Р-1426). */
// Ключ колонки «Подтверждение» — `confirmation` (в модели — `confirm`): слово `confirm` в скриптах страницы пульта
// запрещено тестом границы П5 п. 5 — там это вызов подтверждения за клиента.
export const BOARD_COLUMNS = ["mandate", "select", "cart", "confirmation", "pay", "result", "post", "done"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

/** Стадия интерпретатора → колонка доски. `service` колонки не меняет. Общая для доски и «Графика» (П-2.2). */
export const STAGE_COLUMN: Readonly<Record<Stage, BoardColumn | undefined>> = {
  mandate: "mandate",
  search: "select",
  cart: "cart",
  confirmation: "confirmation",
  payment: "pay",
  outcome: "result",
  revoke: "result",
  service: undefined,
};

/**
 * Полоса участников шага (Д16): кто участвует, кто действует сейчас, кто подписал и кто проверил. Отдельный тип, а не
 * голый список кодов: на экране полоса и выделение действующего — разные вещи, и «участник» без «действующего» показал бы
 * всех одинаково, то есть ровно то, что Д16 и просили исправить.
 */
export interface PartyBand {
  /** Участники в порядке хода операции. */
  readonly parties: readonly PartyCode[];
  /** Действующий сейчас — выделяется на полосе; `undefined`, если роль записи не сводится ни к одному участнику. */
  readonly acting?: PartyCode;
  readonly signedBy?: readonly PartyCode[];
  readonly checkedBy?: readonly PartyCode[];
}

/**
 * Участники колонки доски — объединение участников всех маршрутов и событий, которые в эту колонку попадают; порядок — как
 * в `PARTY_CODES`, чтобы заголовки колонок не меняли порядок ролей между собой. Считается из таблиц один раз: колонка —
 * свойство стадии, а стадия у маршрута постоянна.
 *
 * Колонки `post` и `done` на стенде пусты: событий расчёта нет (Р-1426), а «Завершены» — не стадия. У них полосы нет, и
 * это записано пустым списком, а не отсутствием ключа: «участников нет» видно на экране, «ключа нет» — нет.
 */
export const COLUMN_PARTIES: Readonly<Record<BoardColumn, readonly PartyCode[]>> = (() => {
  const acc: Partial<Record<BoardColumn, Set<PartyCode>>> = {};
  for (const col of BOARD_COLUMNS) acc[col] = new Set<PartyCode>();
  const add = (stage: Stage, codes: readonly PartyCode[]) => {
    const col = STAGE_COLUMN[stage];
    if (col === undefined) return; // service колонки не меняет
    for (const c of codes) acc[col]!.add(c);
  };
  for (const [what, rule] of Object.entries(CALLS)) add(rule.stage, CALL_PARTIES[what]?.parties ?? []);
  for (const [what, rule] of Object.entries(EVENTS)) add(rule.stage, EVENT_PARTIES[what]?.parties ?? []);
  const order = (s: Set<PartyCode>): readonly PartyCode[] => PARTY_ORDER.filter((c) => s.has(c));
  return Object.fromEntries(BOARD_COLUMNS.map((col) => [col, order(acc[col]!)])) as Record<BoardColumn, readonly PartyCode[]>;
})();

export interface BoardCard {
  /** Номер транзакции (поручение корзины) или поручения-намерения, пока покупки нет. */
  readonly id: string;
  readonly kind: "tx" | "mandate";
  readonly column: BoardColumn;
  readonly intentId?: string;
  /** Поручение корзины, если оно известно: «Остановить покупку» — только при нём (ревью П-8.1 № 2); номер транзакции
   *  `cart:…` (конфликт звеньев — корзин две, единственной нет), `order:…`, `op:…`, `confirmation:…` — не корзина. */
  readonly cartMandateId?: string;
  /** Продавцы покупки — для разреза «продавец» (П-2.3): все, не первый встреченный; у транзакции с конфликтом звеньев их
   *  несколько — она видна в разрезе любого своего продавца (ревью П-2.3 № 4). */
  readonly merchantIds?: readonly string[];
  /** Время входа в текущую колонку — время записи, которая её туда перевела (для «Завершены» — событие итога): начало
   *  последнего отрезка `segments`, тем же кодом, что у «Графика» (ревью П-2.1 № 6). */
  readonly enteredAt?: string;
  readonly outcome?: TxOutcomeKind;
  /** seq события итога — порядок «Завершены»: последние итоги сначала (повторное ревью П-2.1 № 4). */
  readonly outcomeSeq?: number;
  readonly code?: string;
  readonly worst: Kind;
  /** Конфликт звеньев — итога нет, решает человек (модель транзакций, Р-1444). */
  readonly linkConflict?: true;
  /** Есть операции или итоговые события подтверждения, связанные с корзиной только номером заказа, а шаг итога агента уже
   *  пришёл (Р-1458, Р-1460, П-3.2а). */
  readonly unconfirmed?: true;
  /** Событие операции пришло, шага итога агента ещё нет — «ждём шаг агента» (повторное ревью П-2.1 № 1, П-3.2а). */
  readonly pending?: true;
  /** «Оплачено» после отзыва поручения корзины (В5). */
  readonly afterRevoke?: true;
  /** Два «оплачено» по одной корзине (R46). */
  readonly doubleDebit?: true;
  /** Запрос подтверждения покупки истёк — по событию Платформы `confirmation.expired` с номером запроса этой покупки (Х4,
   *  ревью П-2.1 № 12). Пометка, не итог: итог транзакции и вердикты не меняются (П-04 — «истёк» итогом не становится). */
  readonly confirmationExpired?: true;
  /** Операции транзакции с итогом каждой — когда их больше одной (повтор после отказа, В6). */
  readonly ops?: readonly { readonly opRef: string; readonly kind?: TxOpKind }[];
  /** Последняя ключевая запись: время и фраза ru/en. */
  readonly last?: { readonly at: string; readonly phrase: Texts };
  /** Участники шага последней ключевой записи (Д16). Нет — у записи нет маршрута (шаг сюжета, строка журнала агента) или
   *  маршрут в таблице участников не назван: полосу тогда не рисуем, а не показываем пустую. */
  readonly parties?: PartyBand;
  /** seq первой записи — порядок карточек в колонке. */
  readonly order: number;
}

export interface BoardView {
  readonly cards: readonly BoardCard[];
}

/** Колонка транзакции: итог по событию — «Завершены»; иначе — по стадии последней ключевой записи. */
export function txColumn(t: PultTx): BoardColumn {
  if (t.outcome) return "done";
  return STAGE_COLUMN[t.stage] ?? "mandate";
}

/** Колонка поручения без покупки по стадии: конвейер в поиске или корзине — «Подбор»; иначе — «Поручение». */
const mandateStageColumn = (s: Stage): BoardColumn => (s === "search" || s === "cart" ? "select" : "mandate");

/** Колонка поручения без покупки: отозвано — «Завершены»; иначе — по стадии (`mandateStageColumn`). */
export function mandateColumn(m: PultMandate): BoardColumn {
  if (m.status === "revoked") return "done";
  return mandateStageColumn(m.stage);
}

export interface Segment {
  readonly col: BoardColumn;
  readonly from: string;
  /** Конец отрезка — начало следующего; у последнего нет (идёт до «сейчас»). */
  readonly to?: string;
}

/** Колонка записи: транзакция — по стадии (`STAGE_COLUMN`), поручение без покупки — по `mandateStageColumn`. */
export const recordColumn = (kind: "tx" | "mandate", r: Interpretation): BoardColumn | undefined =>
  kind === "tx" ? STAGE_COLUMN[r.stage] : r.stage === "service" ? undefined : mandateStageColumn(r.stage);

/** Отрезки колонок по записям — один код для доски (время входа в колонку, П-2.1 № 6) и «Графика» (П-2.2): смена колонки —
 *  новая ключевая запись другой колонки, итог — отрезок «Завершены» с его времени. Время монотонно: записи идут по seq, а у
 *  событий Платформы `at` — по часам Платформы; начало отрезка не раньше начала предыдущего (ревью П-2.2 № 3). */
export function segments(
  kind: "tx" | "mandate",
  seqs: readonly number[],
  bySeq: ReadonlyMap<number, Interpretation>,
  done?: { at: string; seq: number },
): Segment[] {
  const segs: { col: BoardColumn; from: string; to?: string }[] = [];
  const open = (col: BoardColumn, at: string) => {
    const last = segs[segs.length - 1];
    if (last && last.col === col) return;
    const from = last && Date.parse(at) < Date.parse(last.from) ? last.from : at;
    if (last) last.to = from;
    segs.push({ col, from });
  };
  for (const s of seqs) {
    if (done && s >= done.seq) break;
    const r = bySeq.get(s);
    if (!r || r.level !== "key") continue;
    const col = recordColumn(kind, r);
    if (col) open(col, r.at);
  }
  if (done) open("done", done.at);
  return segs;
}

/** Итог строки: транзакция — событие итога Платформы; поручение без покупки — событие отзыва `mandate.revoked`. */
export function doneOf(
  kind: "tx" | "mandate",
  x: PultTx | PultMandate,
  bySeq: ReadonlyMap<number, Interpretation>,
): { at: string; seq: number } | undefined {
  if (kind === "tx") {
    const o = (x as PultTx).outcome;
    return o ? { at: o.at, seq: o.seq } : undefined;
  }
  if ((x as PultMandate).status !== "revoked") return undefined;
  const r = x.seqs.map((s) => bySeq.get(s)).find((y) => y?.source === "pao_event" && y.ref === "mandate.revoked");
  return r ? { at: r.at, seq: r.seq } : undefined;
}

function lastKey(seqs: readonly number[], bySeq: ReadonlyMap<number, Interpretation>): BoardCard["last"] {
  for (let i = seqs.length - 1; i >= 0; i--) {
    const r = bySeq.get(seqs[i]!);
    // Запись с похожим на номер карты — скрыта (инвариант 1; ревью П-5.1 № 5): номер не уходит в SSE пульта.
    if (r && r.level === "key") return { at: r.at, phrase: safePhrase(r) };
  }
  return undefined;
}

/**
 * Полоса участников последней ключевой записи (Д16). Действующий берётся по роли записи через `LEGACY_ROLE_HINT`: прежняя
 * роль `platform` разделяется на ПС и РД, `bank` — на ЭМ и ЭК, `merchant` — на ТР и ЭК. Не сводится ни к одному участнику —
 * полоса показывается **без** выделения, а не с произвольно выбранным: лучше не выделить никого, чем выделить не того.
 *
 * Из нескольких подходящих кодов берётся **первый по ходу операции** — то есть первый в `parties`, а не первый в списке
 * кодов роли. Первая редакция шла по списку кодов и на `POST /participants/v1/merchants/{id}/payments` выделяла ТР, хотя
 * обращение делает эквайрер: участники там идут `ЭК → ПС`, торговец — третьим. Порядок `parties` задан как «порядок хода
 * операции», значит действующий — тот, с кого ход начинается; прежняя редакция зависела от того, как я перечислил коды в
 * `LEGACY_ROLE_HINT`, то есть ни от чего.
 */
function lastBand(seqs: readonly number[], bySeq: ReadonlyMap<number, Interpretation>): PartyBand | undefined {
  for (let i = seqs.length - 1; i >= 0; i--) {
    const r = bySeq.get(seqs[i]!);
    if (!r || r.level !== "key") continue;
    const row = partiesForRef(r.ref);
    if (!row) return undefined;
    const codes = LEGACY_ROLE_HINT[r.actor] ?? [];
    const acting = row.parties.find((c) => codes.includes(c));
    return {
      parties: row.parties,
      ...(acting !== undefined && { acting }),
      ...(row.signedBy !== null && { signedBy: row.signedBy }),
      ...(row.checkedBy !== null && { checkedBy: row.checkedBy }),
    };
  }
  return undefined;
}

/** Карточки доски: транзакции и поручения-намерения без покупки. Поручение с покупкой показывает его транзакция. */
export function boardView(model: TxModel, items: readonly Interpretation[]): BoardView {
  const bySeq = new Map(items.map((r) => [r.seq, r] as const));
  const cards: BoardCard[] = [];
  // Время входа в колонку — начало последнего отрезка, если он той же колонки (иначе записей колонки нет — без времени).
  const entered = (kind: "tx" | "mandate", x: PultTx | PultMandate, column: BoardColumn) => {
    const last = segments(kind, x.seqs, bySeq, doneOf(kind, x, bySeq)).at(-1);
    return last && last.col === column ? last.from : undefined;
  };
  // События подтверждения Платформы по номеру запроса (инвариант 6: по событию, не со слов продавца) — по порядку шины.
  const confEvents = items
    .filter((r) => r.source === "pao_event" && r.ref.startsWith("confirmation.") && typeof r.ids?.confirmation_id === "string")
    .sort((a, b) => a.seq - b.seq);
  /** Пометка «истекло» — только если последнее событие подтверждения покупки — `confirmation.expired` (повторный запрос
   *  после истёкшего снимает её; ревью Х4а № 2) и звенья не в конфликте (Р-1444; ревью Х4а № 1). */
  const lastExpired = (t: PultTx) => {
    const own = new Set(t.confirmationIds);
    const last = confEvents.filter((r) => own.has(r.ids!.confirmation_id!)).at(-1);
    return last !== undefined && last.ref === "confirmation.expired";
  };
  for (const t of model.txs) {
    const last = lastKey(t.seqs, bySeq);
    const column = txColumn(t);
    const enteredAt = entered("tx", t, column);
    const expired = t.outcome === undefined && !t.linkConflict && lastExpired(t);
    cards.push({
      id: t.id,
      kind: "tx",
      column,
      ...(enteredAt !== undefined && { enteredAt }),
      ...(t.intentId !== undefined && { intentId: t.intentId }),
      ...(t.cartMandateId !== undefined && { cartMandateId: t.cartMandateId }),
      ...(t.merchantIds.length > 0 && { merchantIds: t.merchantIds }),
      ...(t.outcome && { outcome: t.outcome.kind, outcomeSeq: t.outcome.seq }),
      ...(t.outcome?.code !== undefined && { code: t.outcome.code }),
      worst: t.worst,
      ...(t.linkConflict && { linkConflict: true as const }),
      ...((t.unconfirmedOps || t.unconfirmedConfirmations) && { unconfirmed: true as const }),
      ...(t.pendingOps && { pending: true as const }),
      ...(t.afterRevoke && { afterRevoke: true as const }),
      ...(t.doubleDebit && { doubleDebit: true as const }),
      ...(expired && { confirmationExpired: true as const }),
      ...(t.ops.length > 1 && { ops: t.ops.map((o) => ({ opRef: o.opRef, ...(o.kind !== undefined && { kind: o.kind }) })) }),
      ...(last && { last }),
      ...((): { parties?: PartyBand } => {
        const band = lastBand(t.seqs, bySeq);
        return band ? { parties: band } : {};
      })(),
      order: t.seqs[0]!,
    });
  }
  for (const m of model.mandates) {
    if (m.txIds.length > 0) continue;
    const last = lastKey(m.seqs, bySeq);
    const column = mandateColumn(m);
    const enteredAt = entered("mandate", m, column);
    const band = lastBand(m.seqs, bySeq);
    cards.push({ id: m.id, kind: "mandate", column, ...(enteredAt !== undefined && { enteredAt }), worst: m.worst, ...(last && { last }), ...(band && { parties: band }), order: m.seqs[0]! });
  }
  cards.sort((a, b) => a.order - b.order);
  return { cards };
}

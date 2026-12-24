// Девять ролей и участники операции (Д16; решение владельца 21.12.2026, 21:53–22:03, постановка — наряд чата
// `agentic-buyer-ref#142` `7923308314`). Модель «Роли и функции» v1.3.
//
// Зачем отдельным файлом данными, а не литералами по коду: при показе Яндексу и АРБ зритель должен видеть **всех**
// участников операции, а не только того, кто действовал. Участники — свойство маршрута, а не экрана, поэтому таблица
// одна и её полноту сверяет тест: у каждого маршрута `CALLS` и события `EVENTS` обязана быть строка.
//
// **Главное ограничение, записанное здесь намеренно (постановка, конец раздела 2).** Эта таблица — **замысел**, снятый
// с модели ролей. Пульт обязан показывать **факт**. Поля `signedBy` и `checkedBy` говорят, кто подписывает и проверяет
// **по замыслу**; где стенд делает иначе, подгонять под таблицу нельзя — расхождение идёт в STATUS и в «Вопрос окна».
// Поэтому ни одно поле отсюда не участвует в решениях: таблица только показывает.

/** Код роли — две буквы кириллицей, как в модели v1.3 и как на экране. */
export const PARTY_CODES = ["РД", "ИЗ", "КЛ", "АГ", "ПС", "ЭМ", "ЭК", "ТР", "УП"] as const;
export type PartyCode = (typeof PARTY_CODES)[number];

export interface PartyDef {
  readonly code: PartyCode;
  /** Название роли по языкам; `en` — из модели, не перевод на ходу. */
  readonly title: Readonly<Record<"ru" | "en", string>>;
  /** Цвет роли по постановке; на экране — через переменную оформления, не литералом в разметке. */
  readonly color: string;
  /** Роль заведена, но в нынешних маршрутах не участвует: в легенде показывается с пометкой. */
  readonly absent?: true;
}

/** Девять ролей (постановка, раздел 1). Порядок — как в постановке: он же порядок легенды. */
export const PARTIES: readonly PartyDef[] = [
  { code: "РД", title: { ru: "реестродержатель", en: "registry holder" }, color: "violet" },
  // ИЗ в нынешних маршрутах не участвует; появится с работой Р4 Плана 2 (допуск агента оператором).
  { code: "ИЗ", title: { ru: "изготовитель агента", en: "agent maker" }, color: "lilac", absent: true },
  { code: "КЛ", title: { ru: "клиент", en: "client" }, color: "pink" },
  { code: "АГ", title: { ru: "агент", en: "agent" }, color: "sky" },
  { code: "ПС", title: { ru: "платёжная система", en: "payment system" }, color: "yellow" },
  { code: "ЭМ", title: { ru: "банк-эмитент", en: "issuing bank" }, color: "teal" },
  { code: "ЭК", title: { ru: "банк-эквайрер", en: "acquiring bank" }, color: "blue" },
  { code: "ТР", title: { ru: "торговец", en: "merchant" }, color: "orange" },
  { code: "УП", title: { ru: "поверхность подтверждения", en: "confirmation surface" }, color: "green" },
];

export interface PartyRow {
  /** Участники в порядке хода операции. */
  readonly parties: readonly PartyCode[];
  /** Кто подписывает по замыслу; `null` — подписи на маршруте нет (канал процессинга или чтение без подписи). */
  readonly signedBy: readonly PartyCode[] | null;
  /** Кто проверяет подпись по замыслу; `null` — проверять нечего. */
  readonly checkedBy: readonly PartyCode[] | null;
  /** Чем именно подписано или как проверено — короткой строкой для хроники; без неё строка показывается без пояснения. */
  readonly note?: Readonly<Record<"ru" | "en", string>>;
}

const row = (
  parties: readonly PartyCode[],
  signedBy: readonly PartyCode[] | null,
  checkedBy: readonly PartyCode[] | null,
  note?: Readonly<Record<"ru" | "en", string>>,
): PartyRow => ({ parties, signedBy, checkedBy, ...(note && { note }) });

/** Участники обращений — по таблице постановки, раздел 2. Ключи совпадают с `CALLS` монитора (тест полноты). */
export const CALL_PARTIES: Readonly<Record<string, PartyRow>> = {
  "POST /pao/v1/mandates": row(["АГ", "ПС", "РД"], ["АГ"], ["ПС"], { ru: "агент подписал по RFC 9421, Платформа проверила по ключу из реестра", en: "agent signed per RFC 9421, platform verified against registry key" }),
  "GET /pao/v1/mandates/{mandate_id}": row(["АГ", "ПС"], ["АГ"], ["ПС"]),
  "GET /pao/v1/mandates/{mandate_id}/verify": row(["АГ", "ПС"], ["АГ"], ["ПС"]),
  "POST /pao/v1/mandates/{mandate_id}/relinquish": row(["АГ", "ПС"], ["АГ"], ["ПС"]),
  "POST /participants/v1/mandates/{mandate_id}/sign": row(["КЛ", "ЭМ", "ПС"], ["КЛ", "ЭМ"], ["ПС"], { ru: "клиент подписал в приложении банка, эмитент — над хэшем мандата; Платформа проверила по списку доверенных участников", en: "client signed in bank app, issuer over mandate hash; platform verified against trusted participants" }),
  "POST /participants/v1/mandates/{mandate_id}/revoke": row(["КЛ", "ЭМ", "ПС", "АГ"], ["ЭМ"], ["ПС"]),
  "PUT /participants/v1/principals/{principal_ref}/limits": row(["КЛ", "ЭМ", "ПС"], ["ЭМ"], ["ПС"], { ru: "эмитент записал с версией", en: "issuer wrote a versioned record" }),
  "GET /pao/v1/merchants/{merchant_id}/readiness": row(["АГ", "ПС", "ЭК", "ТР"], ["ЭК"], ["ПС"], { ru: "знак готовности подписал эквайрер", en: "readiness mark signed by acquirer" }),
  "GET /v1/shops": row(["АГ", "ТР"], null, null),
  "GET /v1/shops/{shop_id}/catalog": row(["АГ", "ТР"], null, null),
  "POST /v1/shops/{shop_id}/orders": row(["АГ", "ТР", "РД"], ["АГ"], ["ТР"], { ru: "торговец проверил по каталогу ключей реестра", en: "merchant verified against registry key catalogue" }),
  "POST /pao/v1/credentials": row(["АГ", "ПС", "РД"], ["АГ"], ["ПС"]),
  "POST /v1/shops/{shop_id}/orders/{order_id}/payment": row(["АГ", "ТР", "ЭК"], ["АГ"], ["ТР"], { ru: "агент подписал пакет агентской оплаты", en: "agent signed the agent payment package" }),
  "POST /participants/v1/merchants/{merchant_id}/payments": row(["ЭК", "ПС", "ТР"], ["ЭК"], ["ПС"]),
  "POST /adp/v1/decide": row(["ЭК", "ПС", "ЭМ"], null, ["ПС"], { ru: "канал процессинга mTLS: отдельной подписи обращения нет", en: "mTLS processing channel: no separate request signature" }),
  "POST /adp/v1/events": row(["ЭК", "ПС", "ЭМ"], null, ["ПС"], { ru: "канал процессинга mTLS: отдельной подписи обращения нет", en: "mTLS processing channel: no separate request signature" }),
  "POST /v1/shops/{shop_id}/orders/{order_id}/confirmation": row(["АГ", "ТР", "ЭК"], ["АГ"], ["ТР"]),
  "GET /pao/v1/confirmations/{confirmation_id}": row(["АГ", "ПС", "УП"], ["АГ"], ["ПС"]),
  "POST /participants/v1/confirmations/{confirmation_id}": row(["КЛ", "УП", "ПС"], ["КЛ"], ["ПС"], { ru: "клиент подтвердил одноразовым кодом", en: "client confirmed with a one-time code" }),
  "GET /pao/v1/operations/{op_ref}": row(["АГ", "ПС"], ["АГ"], ["ПС"]),
};

/** Участники событий ленты — по таблице постановки. Ключи совпадают с `EVENTS` монитора (тест полноты). */
export const EVENT_PARTIES: Readonly<Record<string, PartyRow>> = {
  "mandate.signed": row(["ПС", "АГ", "КЛ", "ЭМ"], ["ПС"], ["АГ"]),
  "mandate.rejected": row(["ПС", "АГ", "КЛ", "ЭМ"], ["ПС"], ["АГ"]),
  "mandate.revoked": row(["ПС", "АГ", "КЛ", "ЭМ"], ["ПС"], ["АГ"]),
  "mandate.exhausted": row(["ПС", "АГ", "КЛ", "ЭМ"], ["ПС"], ["АГ"]),
  "confirmation.required": row(["ПС", "АГ", "КЛ", "УП"], ["ПС"], ["АГ"]),
  "confirmation.approved": row(["ПС", "АГ", "КЛ", "УП"], ["ПС"], ["АГ"]),
  "confirmation.rejected": row(["ПС", "АГ", "КЛ", "УП"], ["ПС"], ["АГ"]),
  "confirmation.expired": row(["ПС", "АГ", "КЛ", "УП"], ["ПС"], ["АГ"]),
  "operation.authorized": row(["ПС", "АГ", "ЭМ", "ЭК"], ["ПС"], ["АГ"]),
  "operation.declined": row(["ПС", "АГ", "ЭМ", "ЭК"], ["ПС"], ["АГ"]),
  "operation.settled": row(["ПС", "АГ", "ЭМ", "ЭК", "ТР"], ["ПС"], ["АГ"]),
  "operation.refunded": row(["ПС", "АГ", "ЭМ", "ЭК", "ТР"], ["ПС"], ["АГ"]),
  // банк-поручитель эмитента — участник служебных событий допуска (постановка, последняя строка таблицы)
  "agent.suspended": row(["РД", "ПС", "АГ", "ЭМ"], ["ПС"], ["АГ"]),
  "agent.reinstated": row(["РД", "ПС", "АГ", "ЭМ"], ["ПС"], ["АГ"]),
};

/** Участники шага: обращение или событие. Неизвестный ключ — `null`, а не пустая полоса: «участники неизвестны» и
 *  «участников нет» на экране не должны выглядеть одинаково. */
export function partiesOf(what: string, isEvent: boolean): PartyRow | null {
  const table = isEvent ? EVENT_PARTIES : CALL_PARTIES;
  return Object.hasOwn(table, what) ? (table[what] as PartyRow) : null;
}

/**
 * Участники записи по её `ref` — у записей монитора `ref` равен `what` (шаблон обращения или тип события). События
 * ищутся первыми: ключи двух таблиц не пересекаются (у обращений в ключе есть метод и путь, у событий — точка), так что
 * порядок на ответ не влияет, но проверять его дважды дешевле, чем хранить третью таблицу соответствий.
 * Запись не монитора (шаг сюжета, строка журнала агента) участников не имеет: там нет маршрута — ответ `null`.
 */
export function partiesForRef(ref: string): PartyRow | null {
  return partiesOf(ref, true) ?? partiesOf(ref, false);
}

/** Определение роли по коду; неизвестный код — `null`. */
export function partyDef(code: string): PartyDef | null {
  return PARTIES.find((p) => p.code === code) ?? null;
}

/**
 * Прежние роли пульта → роли модели (постановка, раздел 1). `platform` разделяется по маршруту: на маршрутах реестра —
 * `РД`, иначе `ПС`; `bank` — `ЭМ` или `ЭК`; `merchant` — `ТР` или `ЭК`. Разделить по одному коду роли нельзя, поэтому
 * действующий участник шага берётся из таблицы участников, а не из `actor`: `actor` остаётся для совместимости.
 * `network` ролью не считается — это пометка «посторонний отправитель» (постановка, раздел 1).
 */
export const LEGACY_ROLE_HINT: Readonly<Record<string, readonly PartyCode[]>> = {
  client: ["КЛ"],
  agent: ["АГ"],
  platform: ["ПС", "РД"],
  bank: ["ЭМ", "ЭК"],
  merchant: ["ТР", "ЭК"],
};

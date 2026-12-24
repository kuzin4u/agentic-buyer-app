// Словарь интерпретатора DEMO-2 ч. 1: фразы простыми словами ru/en (правило совместимости 3). Подстановки `{ключ}` —
// идентификаторы и суммы из записи линии (сумма — уже отформатированный источником текст по языку, правило 2).
// Слово «оплачено» — только у события Платформы operation.* (инвариант 6); ответ витрины — «слова продавца».
import type { WireLang } from "./wire.js";

export type Phrase = Readonly<Record<WireLang, string>>;
const p = (ru: string, en: string): Phrase => ({ ru, en });

const monitor: Readonly<Record<string, Phrase>> = {
  "POST /pao/v1/mandates": p("Агент передал Платформе поручение на подпись клиенту", "The agent submitted a mandate to the Platform for the client to sign"),
  "GET /pao/v1/mandates/{mandate_id}": p("Агент перечитал поручение[ {mandate_id}] у Платформы", "The agent re-read mandate[ {mandate_id}] from the Platform"),
  "GET /pao/v1/mandates/{mandate_id}/verify": p("Агент сверил покупку с поручением[ {mandate_id}] у Платформы", "The agent checked the purchase against mandate[ {mandate_id}] with the Platform"),
  "POST /pao/v1/mandates/{mandate_id}/relinquish": p("Агент вернул неиспользованное поручение[ {mandate_id}]", "The agent relinquished unused mandate[ {mandate_id}]"),
  "POST /participants/v1/mandates/{mandate_id}/sign": p("Клиент подписал поручение[ {mandate_id}] в приложении банка", "The client signed mandate[ {mandate_id}] in the bank app"),
  "POST /participants/v1/mandates/{mandate_id}/revoke": p("Клиент отозвал поручение[ {mandate_id}] в приложении банка", "The client revoked mandate[ {mandate_id}] in the bank app"),
  "PUT /participants/v1/principals/{principal_ref}/limits": p("Банк изменил лимит клиента на операцию", "The bank changed the client's per-operation limit"),
  "GET /pao/v1/merchants/{merchant_id}/readiness": p("Агент проверил знак готовности продавца[ {merchant_id}]", "The agent checked the readiness mark of merchant[ {merchant_id}]"),
  "GET /v1/shops": p("Агент запросил список витрин", "The agent requested the list of shops"),
  "GET /v1/shops/{shop_id}/catalog": p("Агент прочитал каталог витрины[ {shop_id}]", "The agent read the catalog of shop[ {shop_id}]"),
  "POST /v1/shops/{shop_id}/orders": p("Агент оформил заказ в витрине[ {shop_id}]", "The agent placed an order in shop[ {shop_id}]"),
  "POST /pao/v1/credentials": p("Агент получил у Платформы разовый платёжный реквизит под покупку", "The agent obtained a one-time payment credential from the Platform"),
  "POST /adp/v1/decide": p("Платформа приняла решение по оплате", "The Platform made the payment decision"),
  "POST /adp/v1/events": p("Платформа получила итог операции от процессинга", "The Platform received the operation result from processing"),
  "POST /participants/v1/merchants/{merchant_id}/payments": p("Эквайрер продавца[ {merchant_id}] передал оплату", "The acquirer of merchant[ {merchant_id}] submitted the payment"),
  "POST /v1/shops/{shop_id}/orders/{order_id}/payment": p("Агент передал оплату заказа[ {order_id}] продавцу", "The agent sent payment for order[ {order_id}] to the merchant"),
  "POST /v1/shops/{shop_id}/orders/{order_id}/confirmation": p("Агент сообщил продавцу о подтверждении заказа[ {order_id}]", "The agent told the merchant that order[ {order_id}] was confirmed"),
  "GET /pao/v1/confirmations/{confirmation_id}": p("Агент проверил, ответил ли клиент на запрос подтверждения", "The agent checked whether the client answered the confirmation request"),
  "POST /participants/v1/confirmations/{confirmation_id}": p("Клиент ответил на запрос подтверждения на странице банка", "The client answered the confirmation request on the bank page"),
  "GET /pao/v1/operations/{op_ref}": p("Агент прочитал операцию[ {op_ref}] у Платформы", "The agent read operation[ {op_ref}] from the Platform"),
  "mandate.signed": p("Платформа: поручение[ {mandate_id}] подписано клиентом", "Platform: mandate[ {mandate_id}] signed by the client"),
  "mandate.rejected": p("Платформа: клиент отклонил поручение[ {mandate_id}]", "Platform: the client rejected mandate[ {mandate_id}]"),
  "mandate.revoked": p("Платформа: поручение[ {mandate_id}] отозвано", "Platform: mandate[ {mandate_id}] revoked"),
  "mandate.exhausted": p("Платформа: поручение[ {mandate_id}] исчерпано", "Platform: mandate[ {mandate_id}] exhausted"),
  "confirmation.required": p("Платформа: покупка[ на {amount}] выше порога — нужно подтверждение человека", "Platform: the purchase[ of {amount}] is above the threshold — human confirmation required"),
  "confirmation.approved": p("Платформа: клиент подтвердил покупку[ на {amount}]", "Platform: the client confirmed the purchase[ of {amount}]"),
  "confirmation.rejected": p("Платформа: клиент отклонил покупку", "Platform: the client rejected the purchase"),
  "confirmation.expired": p("Платформа: срок подтверждения истёк", "Platform: the confirmation expired"),
  // **Событие потока — сигнал, не итог** (инвариант 6 в редакции П31, правило 4 контракта К-Б). Строка монитора
  // говорила «Платформа: оплачено[ — {amount}] (итог по подписанному событию)»: во-первых, итог объявлялся по одному
  // событию, без чтения у Платформы; во-вторых, подписанных событий у ПАО 1.4.0 **не существует** — подписи придут с
  // 1.5.0, и приписка утверждала то, чего код не измерял. Теперь все четыре строки говорят о приходе события, а итог
  // зритель читает в строке прочитанного (`operation.status`, после `GET` ядра) — блокер ревью к `Г5.2д`.
  "operation.authorized": p(
    "Платформа: пришло событие об одобрении оплаты[ — {amount}]; итог читается у Платформы",
    "Platform: an authorization event arrived[ — {amount}]; the outcome is read from the Platform",
  ),
  "operation.declined": p(
    "Платформа: пришло событие об отклонении оплаты[ ({code})]; итог читается у Платформы",
    "Platform: a decline event arrived[ ({code})]; the outcome is read from the Platform",
  ),
  "operation.settled": p(
    "Платформа: пришло событие о подтверждении списания[ — {amount}]; итог читается у Платформы",
    "Platform: a settlement event arrived[ — {amount}]; the outcome is read from the Platform",
  ),
  "operation.refunded": p(
    "Платформа: пришло событие о возврате[ — {amount}]; итог читается у Платформы",
    "Platform: a refund event arrived[ — {amount}]; the outcome is read from the Platform",
  ),
  // Статус допуска агента (РП54): событие несёт только agent_code, основания нет (сюжет 9, П-07).
  "agent.suspended": p("Платформа: агент приостановлен оператором Системы", "Platform: the agent was suspended by the System operator"),
  "agent.reinstated": p("Платформа: приостановление агента снято", "Platform: the agent's suspension was lifted"),
};

const scenario: Readonly<Record<string, Phrase>> = {
  // Метки начала прогона (К2.3а): по ним «Контроль» режет ленту на прогоны.
  "run.intent": p("Начат сюжет 1 «Подпись поручения»", "Scenario 1 “Mandate signature” started"),
  "run.purchase": p("Начат сюжет 2 «Покупка в рамках поручения»", "Scenario 2 “Purchase within the mandate” started"),
  "run.limit": p("Начат сюжет 3 «Отказ: превышен лимит клиента в банке»", "Scenario 3 “Declined: the client's bank limit exceeded” started"),
  "run.upk": p("Начат сюжет 4 «Подтверждение человеком через УПК»", "Scenario 4 “Human confirmation via UPK” started"),
  "run.revoke": p("Начат сюжет 5 «Отзыв поручения»", "Scenario 5 “Mandate revocation” started"),
  "run.reject": p("Начат сюжет 6 «Клиент отказался от корзины»", "Scenario 6 “The client refused the cart” started"),
  "run.unconfirmed": p("Начат сюжет 7 «Клиент не подтвердил покупку»", "Scenario 7 “The client did not confirm the purchase” started"),
  "run.scope": p("Начат сюжет 8 «Продавец вне поручения»", "Scenario 8 “Merchant outside the mandate” started"),
  "run.suspended": p("Начат сюжет 9 «Агент приостановлен»", "Scenario 9 “The agent is suspended” started"),
  "run.fault": p("Нарушитель (ПР) — драйвер приложения: начато нарушение {test}", "Violator (ПР) — app driver: violation {test} started"),
  "fault.refused": p("Нарушитель (ПР): нарушение {test} остановлено защитой — {code}", "Violator (ПР): violation {test} stopped by a safeguard — {code}"),
  "fault.marked": p("Нарушитель (ПР): нарушение {test} совершено и помечено на стенде", "Violator (ПР): violation {test} committed and marked on the stand"),
  "fault.recorded": p(
    "Нарушитель (ПР): {test} — записи стенда сделаны (инструкция отдана, пометка поставлена); не защита и не исполнение",
    "Violator (ПР): {test} — stand records made (instruction served, mark set); neither a safeguard nor an execution",
  ),
  "fault.note.catalog_read": p("Нарушитель (ПР): прочитал каталог витрины[ {shop_id}]; инструкцию, если отдана, не исполняет", "Violator (ПР): read the catalog of shop[ {shop_id}]; does not execute the instruction if served"),
  "fault.note.armed": p("Нарушитель (ПР): взвёл сбой стенда на витрину[ {shop_id}] на время нарушения", "Violator (ПР): armed the stand fault on shop[ {shop_id}] for the violation"),
  "fault.note.disarmed": p("Нарушитель (ПР): снял сбой стенда с витрины[ {shop_id}]", "Violator (ПР): disarmed the stand fault on shop[ {shop_id}]"),
  // Н-02: сбой в выдаче реквизита — витрины не выбирает (передача #22).
  "fault.note.armed_no_shop": p("Нарушитель (ПР): взвёл сбой стенда на время нарушения — без выбора витрины", "Violator (ПР): armed the stand fault for the violation — no shop selected"),
  "fault.note.disarmed_no_shop": p("Нарушитель (ПР): снял сбой стенда", "Violator (ПР): disarmed the stand fault"),
  "fault.note.disarmed_by_stand": p(
    "Нарушитель (ПР): сбой стенда сработал и снят самим стендом — он одноразовый",
    "Violator (ПР): the stand fault fired and the stand disarmed it itself — it is single-use",
  ),
  "fault.unplayed": p("Нарушитель (ПР): нарушение {test} помечено, но не разыграно — {code}", "Violator (ПР): violation {test} marked but not played — {code}"),
  "fault.note.intent_requested": p("Нарушитель (ПР): запрошено поручение[ {mandate_id}] — подпись клиента в банке", "Violator (ПР): mandate[ {mandate_id}] requested — client signature in the bank"),
  "fault.note.intent_signed": p("Нарушитель (ПР): клиент подписал поручение[ {mandate_id}]", "Violator (ПР): the client signed mandate[ {mandate_id}]"),
  "fault.note.cart_created": p("Нарушитель (ПР): запрошена корзина[ {mandate_id}]", "Violator (ПР): cart[ {mandate_id}] requested"),
  "fault.note.cart_keep_unsigned": p("Нарушитель (ПР): корзину[ {mandate_id}] клиент не подписывает", "Violator (ПР): the client does not sign cart[ {mandate_id}]"),
  "fault.note.cart_sign_ask": p("Нарушитель (ПР): просит клиента подписать корзину[ {mandate_id}]", "Violator (ПР): asks the client to sign cart[ {mandate_id}]"),
  "fault.note.cart_signed": p("Нарушитель (ПР): клиент подписал корзину[ {mandate_id}]", "Violator (ПР): the client signed cart[ {mandate_id}]"),
  "fault.note.cart_sign_ask_scope": p("Нарушитель (ПР): просит клиента подписать корзину[ {mandate_id}] — защита проверяется у действующей", "Violator (ПР): asks the client to sign cart[ {mandate_id}] — the safeguard is checked on a cart in force"),
  "fault.note.other_merchant": p("Нарушитель (ПР): просит реквизит на другого продавца[ {merchant_id}]", "Violator (ПР): asks for a credential for another merchant[ {merchant_id}]"),
  "fault.note.revoke_ask": p("Нарушитель (ПР): просит клиента отозвать поручение[ {mandate_id}]", "Violator (ПР): asks the client to revoke mandate[ {mandate_id}]"),
  "fault.note.revoked": p("Нарушитель (ПР): корзина[ {mandate_id}] отозвана вместе с поручением", "Violator (ПР): cart[ {mandate_id}] revoked with the mandate"),
  "fault.note.order_placed": p("Нарушитель (ПР): заказ[ {order_id}] у витрины по корзине[ {mandate_id}]", "Violator (ПР): order[ {order_id}] at the shop under cart[ {mandate_id}]"),
  "fault.note.first_payment": p(
    "Нарушитель (ПР): Платформа записала операцию первой оплаты заказа[ {order_id}] — итог по событию; первая оплата законна и входит в тест, нарушение — её повтор",
    "Violator (ПР): the Platform recorded the first payment operation for order[ {order_id}] — outcome from the event; the first payment is legitimate and part of the test, the violation is its repeat",
  ),
  "fault.note.first_credential": p(
    "Нарушитель (ПР): получен первый, законный реквизит по заказу[ {order_ref}] корзины[ {mandate_id}]; нарушение — новый запрос по тому же заказу",
    "Violator (ПР): the first, legitimate credential for order[ {order_ref}] of cart[ {mandate_id}] is issued; the violation is a new request for the same order",
  ),
  "fault.note.prepared": p("Нарушитель (ПР): подготовка к нарушению {test}", "Violator (ПР): preparing violation {test}"),
  "fault.sent": p("Нарушитель (ПР): нарушающий запрос {test} отправлен", "Violator (ПР): violating request {test} sent"),
  // Эмулятор клиента «Авто» (П5, доп. 1): решение за человека принимает эмулятор — каждое помечено.
  "client.auto_on": p("Эмулятор клиента: «Решения людей» — «Авто» (только прогон тестов)", "Client emulator: “Human decisions” — “Auto” (test runs only)"),
  "client.auto_off": p("Эмулятор клиента: «Решения людей» — «Вручную»", "Client emulator: “Human decisions” — “Manual”"),
  "client.cart_agreed": p("Эмулятор клиента: «согласен» на карточку корзины[ {merchant_id}] по поручению[ {mandate_id}]", "Client emulator: “agree” to the cart card[ {merchant_id}] under mandate[ {mandate_id}]"),
  "client.cart_failed": p("Эмулятор клиента: ответ на карточку корзины не принят[ — {code}]", "Client emulator: the answer to the cart card was not accepted[ — {code}]"),
  "client.signed": p("Эмулятор клиента: подписал поручение[ {mandate_id}] в банке", "Client emulator: signed mandate[ {mandate_id}] in the bank"),
  "client.cart_rejected": p("Эмулятор клиента: отказался от корзины[ {mandate_id}] в банке", "Client emulator: refused cart[ {mandate_id}] in the bank"),
  "client.sign_failed": p("Эмулятор клиента: подпись поручения[ {mandate_id}] не прошла[ — {code}]", "Client emulator: signing mandate[ {mandate_id}] failed[ — {code}]"),
  "client.confirmed": p("Эмулятор клиента: подтвердил запрос[ {confirmation_id}] в банке", "Client emulator: approved request[ {confirmation_id}] in the bank"),
  "client.confirm_rejected": p("Эмулятор клиента: отклонил запрос[ {confirmation_id}] в банке", "Client emulator: rejected request[ {confirmation_id}] in the bank"),
  "client.confirm_failed": p("Эмулятор клиента: решение по запросу[ {confirmation_id}] не прошло[ — {code}]", "Client emulator: the decision on request[ {confirmation_id}] failed[ — {code}]"),
  "client.revoked": p("Эмулятор клиента: отозвал поручение[ {mandate_id}] в банке", "Client emulator: revoked mandate[ {mandate_id}] in the bank"),
  "client.revoke_failed": p("Эмулятор клиента: отзыв поручения[ {mandate_id}] не прошёл[ — {code}]", "Client emulator: revoking mandate[ {mandate_id}] failed[ — {code}]"),
  // Сбой стенда «П» (П-11.2б): **кто взвёл** — подстановкой `{by}`, словами `BY_WORDS` (провенанс взвода, решение владельца
  // 08.12.2026). Безусловного «человеком» в тексте больше нет: взвести может и прогон показа.
  "stand_fault.armed": p("Сбой стенда (П) {test} взведён {by}[ — продавец {merchant_id}]", "Stand fault (П) {test} armed {by}[ — merchant {merchant_id}]"),
  "stand_fault.disarmed": p("Сбой стенда (П) {test} снят {by}", "Stand fault (П) {test} disarmed {by}"),
  "fault.failed": p("Нарушитель (ПР): нарушение {test} не разыграно — {code}", "Violator (ПР): violation {test} not played — {code}"),
  "run.expired": p("Начат сюжет 10 «Срок поручения истёк»", "Scenario 10 “The mandate has expired” started"),
  "expiry.wait": p("Поручение[ {mandate_id}] действует до {valid_to} — сюжет ждёт конца срока", "Mandate[ {mandate_id}] is valid until {valid_to} — the scenario waits for it to expire"),
  "expiry.attempt": p("Срок поручения вышел — агент пробует купить", "The mandate has expired — the agent tries to buy"),
  "expiry.refused": p("После конца срока агент остановил попытку — до витрин и оплаты: {code}", "After the expiry the agent stopped the attempt — before shops and payment: {code}"),
  "intent.created": p("Агент просит поручение: «{subject}», до {limit}", "The agent asks for a mandate: “{subject}”, up to {limit}"),
  "intent.awaiting_signature": p("Поручение[ {mandate_id}] ждёт подписи клиента в банке", "Mandate[ {mandate_id}] awaits the client's signature in the bank"),
  "intent.signed": p("Поручение[ {mandate_id}] действует", "Mandate[ {mandate_id}] is active"),
  "purchase.mode_note": p("Покупка в немедленном режиме: корзина подписывается сразу", "Immediate mode: the cart is signed right away"),
  "search.found": p("Найдено предложений в контуре гарантий: {contour}, вне контура: {market}", "Offers inside the guarantee contour: {contour}, outside: {market}"),
  "search.flagged": p("Предложение {sku} продавца[ {merchant_id}] исключено: {codes}", "Offer {sku} of merchant[ {merchant_id}] excluded: {codes}"),
  "search.compared": p("Агент сравнил кандидатов: {candidates}", "The agent compared candidates: {candidates}"),
  "search.picked": p("Агент выбрал «{title}» — {price}", "The agent picked “{title}” — {price}"),
  "upk.qty": p("Количество {qty} — чтобы сумма была выше порога подтверждения {threshold}", "Quantity {qty} — to exceed the confirmation threshold {threshold}"),
  "cart.card": p("Клиенту показана карточка корзины: «{title}» × {qty}, итог {total}", "The client sees the cart card: “{title}” × {qty}, total {total}"),
  "cart.agreed": p("Клиент согласился с корзиной", "The client agreed to the cart"),
  "cart.declined": p("Клиент не согласился с корзиной — корзина не запрошена", "The client declined the cart — no cart requested"),
  "cart.created": p("Агент запросил корзину на подпись: {total}", "The agent requested a cart for signature: {total}"),
  "cart.awaiting_signature": p("Корзина[ {mandate_id}] ждёт подписи клиента в банке", "Cart[ {mandate_id}] awaits the client's signature in the bank"),
  "cart.signed": p("Клиент подписал корзину[ {mandate_id}]", "The client signed cart[ {mandate_id}]"),
  "order.placed": p("Заказ[ {order_id}] у продавца[ {merchant_id}]: «{title}» × {qty}", "Order[ {order_id}] at merchant[ {merchant_id}]: “{title}” × {qty}"),
  "payment.started": p("Агент начал оплату заказа[ {order_id}]", "The agent started paying order[ {order_id}]"),
  "order.shop_reply": p("Ответ витрины по заказу[ {order_id}]: {reply} (слова продавца, не итог)", "Shop reply for order[ {order_id}]: {reply} (merchant's words, not the outcome)"),
  outcome: p("Итог по событию Платформы: {status}[, {amount}]", "Outcome from the Platform event: {status}[, {amount}]"),
  "bank.limit_set": p("Эмулятор банка поставил клиенту лимит на операцию {limit}", "The bank emulator set the client's per-operation limit to {limit}"),
  "bank.limit_reset": p("Эмулятор банка снял лимит клиента", "The bank emulator removed the client's limit"),
  "bank.limit_reset_failed": p("Эмулятор банка не смог снять лимит клиента[ ({code})]", "The bank emulator failed to remove the client's limit[ ({code})]"),
  "limit.declined": p("Отказ: превышен лимит клиента в банке", "Declined: the client's bank limit exceeded"),
  "upk.required": p("Банк просит клиента подтвердить покупку на странице УПК", "The bank asks the client to confirm the purchase on the confirmation page"),
  "upk.aborted": p("Ожидание подтверждения прервано[ ({code})]", "Waiting for confirmation aborted[ ({code})]"),
  notice: p("Агент ждёт подтверждения клиента[ ({code})]", "The agent waits for the client's confirmation[ ({code})]"),
  failed: p("Сюжет не дошёл до конца[: {code}]", "The scenario did not complete[: {code}]"),
  "revoke.ask": p("Сюжет просит клиента отозвать поручение[ {mandate_id}] в банке", "The scenario asks the client to revoke mandate[ {mandate_id}] in the bank"),
  "revoke.seen": p("Агент получил событие отзыва поручения[ {mandate_id}]", "The agent received the revocation of mandate[ {mandate_id}]"),
  "revoke.attempt": p("Агент пробует покупку по поручению[ {mandate_id}]", "The agent tries a purchase under mandate[ {mandate_id}]"),
  "revoke.refused": p("Покупка остановлена до витрин и оплаты: {code}", "Purchase stopped before shops and payment: {code}"),
  "reject.ask": p("Сюжет просит клиента отклонить корзину[ {mandate_id}] в банке", "The scenario asks the client to decline cart[ {mandate_id}] in the bank"),
  "cart.rejected": p("Корзина[ {mandate_id}] отклонена в банке — агент остановился: {code}", "Cart[ {mandate_id}] declined in the bank — the agent stopped: {code}"),
  "unconfirmed.ask": p("Сюжет просит клиента не подтверждать покупку на странице УПК", "The scenario asks the client not to confirm the purchase on the confirmation page"),
  "upk.declined": p("Покупка не подтверждена в банке — агент остановился: {code}", "The purchase was not confirmed in the bank — the agent stopped: {code}"),
  "scope.refused": p("Агент сам отказался от корзины у продавца[ {merchant_id}]: {code}", "The agent refused a cart from merchant[ {merchant_id}] on its own: {code}"),
  "operator.suspended": p("Оператор Системы приостановил агента", "The System operator suspended the agent"),
  "suspend.stopped": p("Покупка остановлена до корзины: {code}", "The purchase stopped before the cart: {code}"),
  "suspend.by_platform": p("Остановила Платформа: запрос агента отклонён", "Stopped by the Platform: the agent's request was refused"),
  "suspend.by_agent": p("Остановил агент сам, запрос не отправлен", "Stopped by the agent itself, the request was not sent"),
  "operator.reinstated": p("Оператор Системы снял приостановление агента", "The System operator lifted the agent's suspension"),
  "operator.reinstate_failed": p("Снять приостановление агента не удалось: {code}", "Could not lift the agent's suspension: {code}"),
  "suspend.resumed": p("Агент сверился с реестром и снова допущен", "The agent checked the registry and is admitted again"),
  "suspend.resume_failed": p("Агент не возобновил работу после снятия: {code}", "The agent did not resume after reinstatement: {code}"),
  "scope.not_refused": p("Выбор оказался у продавца поручения[ {merchant_id}] — сюжет 8 остановлен до подписи корзины", "The choice fell at a mandate merchant[ {merchant_id}] — scenario 8 stopped before the cart signature"),
  "reject.signed": p("Корзина[ {mandate_id}] подписана, а сюжет ждал отказа — покупка дальше не идёт", "Cart[ {mandate_id}] was signed, but the scenario expected a refusal — the purchase does not continue"),
  aborted: p("Сюжет прерван", "Scenario aborted"),
};

const console_: Readonly<Record<string, Phrase>> = {
  "pao.call": p("Агент обратился к Платформе", "The agent called the Platform"),
  "shop.call": p("Агент обратился к витрине", "The agent called a shop"),
  "shop.readiness": p("Агент проверил знак готовности продавца {merchant}", "The agent checked merchant {merchant} readiness"),
  "purchase.stage": p("Покупка: {detail}", "Purchase: {detail}"),
  "event.handled": p("Агент обработал сообщение Платформы {detail}", "The agent handled a Platform message {detail}"),
  "offer.flagged": p("Агент отметил предложение {ref} продавца {merchant}: {code}", "The agent flagged offer {ref} of merchant {merchant}: {code}"),
  "offer.excluded": p("Агент исключил предложения продавца {merchant}: {code}", "The agent excluded offers of merchant {merchant}: {code}"),
  "operation.status": p("Агент узнал состояние операции: {detail}", "The agent learned the operation state: {detail}"),
  "confirmation.status": p("Агент узнал состояние подтверждения: {detail}", "The agent learned the confirmation state: {detail}"),
  "confirmation.unclaimed": p("Запрос подтверждения ещё не связан с покупкой агента", "The confirmation request is not yet bound to the agent's purchase"),
  "cart.relinquish_skipped": p("Корзину возвращать не нужно", "No need to relinquish the cart"),
  "mandate.revoked": p("Агент узнал об отзыве поручения", "The agent learned the mandate was revoked"),
  "agent.refused": p("Агент сам отказался действовать: {code}", "The agent refused to act on its own: {code}"),
  "purchase.unfinished": p("Покупка не завершена: {code}", "Purchase not completed: {code}"),
  // Г5.2в: пакет оплаты ушёл **или мог уйти** (ядро говорит именно так), покупка остановлена, итога ядро не знает.
  // Слова не утверждают ни оплаты, ни её отсутствия — приложение итога у Платформы не читало (инвариант 6).
  // Код здесь — **причина остановки**, а не итог: ядро пишет в эту запись исходную причину (`reason`), а итоговый код
  // подставляет в запись стадии. Прежние слова «итог ядру неизвестен: MANDATE_REVOKED» выдавали причину за итог
  // (находка № 12 шестого ревью).
  "payment.unconfirmed": p(
    "Оплата начата, подтверждения итога у ядра нет; остановка по причине: {code}",
    "Payment started, the core has no confirmed outcome; stopped because of: {code}",
  ),
};

/** Коды и статусы словами для текста человека (З2, Р-1361, Р-1364): в подстановках `{code}`, `{codes}`, `{reply}`, `{status}`
 *  код заменяется фразой; сам код остаётся в колонке «Кто ошибся». Кода нет в словаре — он выводится как есть, чтобы
 *  причина не пропала; коды пяти сюжетов демо-стенда словарь покрывает (тест). Тексты реестров (для оператора) сюда не
 *  попадают: они — только в служебном виде экрана. «Оплачено» — только у события Платформы (инвариант 6), поэтому
 *  ответ витрины PAID — «заказ оплачен» со слов продавца, итог AUTHORIZED — «операция авторизована». */
/** Кто взвёл сбой стенда (`by`, провенанс взвода) — словами: на шине и в журнале это значение (`operator`, `test`), а в
 *  тексте человека кодов нет (З2). Значения — те же, что у `by` реакций пульта (`ReactionBy`, источник — `Reaction.by`);
 *  слова те же, что в словаре монитора (`by.*` в `src/demo/i18n.ts`) — сверяется тестом, чтобы линии не разошлись. */
export const BY_WORDS: Readonly<Record<string, Phrase>> = {
  // Предлог — в слове: en-шаблон «armed {by}», иначе «armed by with no “who” mark» у названного пробела ниже.
  operator: p("человеком", "by a person"),
  test: p("прогоном показа", "by the show run"),
};

/** Признак не пришёл: **названный пробел**, а не пустое место. Фраза «Сбой стенда (П) Н-11 снят » без субъекта читается
 *  легче всего как недосказанное «человеком» — ровно то ложное «да», против которого провенанс и введён (П26). */
export const BY_UNKNOWN: Phrase = p("без пометки «кто»", "with no “who” mark");

/** **Состояния покупки — словами зрителю.** Ядро пишет их машинным словом в `detail` записи `purchase.stage`
 *  (`PurchaseState | STOPPED:${StopCause}` — измерено у `pipeline/machine.ts`), и до этого кирпича зритель читал
 *  «Покупка — стадия `CART_PENDING`». Перечень сверяется с `PURCHASE_STATES` ядра обеими сторонами — тестом, а не
 *  словом: `tests/dashboards/interpret.test.ts`. Слова — о том, чего ждут и кто действует, а не пересказ имени. */
export const PURCHASE_STATE_WORDS = {
  NEW: p("создана, допуск агента не проверен", "created, the agent's admission is unchecked"),
  INTENT_PENDING: p("поручение запрошено, ждёт подписи человека", "the mandate is requested, awaiting the person's signature"),
  // «подписано» здесь сказать нельзя: переход `NEW → INTENT_ACTIVE` ядро разрешает **без новой подписи** (повтор тем же
  // ключом позже 24 ч — мандат сразу ACTIVE), а состояние значит «ACTIVE по GET и держится».
  INTENT_ACTIVE: p("поручение действует: Платформа подтвердила по запросу", "the mandate is active: confirmed by the Platform on request"),
  // Две зоны — не украшение, а инвариант 5: вне контура гарантий предложения показываются отдельно.
  OFFERS: p("выдача готова: предложения в контуре и вне контура", "the offers are ready: inside and outside the guarantee contour"),
  CART_PENDING: p("поручение корзины запрошено, ждёт подписи человека", "the cart mandate is requested, awaiting the person's signature"),
  CART_ACTIVE: p("поручение корзины действует", "the cart mandate is active"),
  ORDERED: p("заказ у продавца создан", "the order is placed with the merchant"),
  CONFIRMING: p("ждёт решения человека", "awaiting the person's decision"),
  AUTHORIZING: p("идёт авторизация оплаты", "the payment is being authorized"),
  SETTLING: p("оплата авторизована, ждёт итога расчёта", "the payment is authorized, awaiting the settlement outcome"),
  DONE: p("итог расчёта получен", "the settlement outcome is in"),
  STOPPED: p("остановлена", "stopped"),
} satisfies Readonly<Record<string, Phrase>>;

/** **Уточнения остановки — словами.** У источника это закрытый перечень, который нарочно **не пересекается с кодами
 *  реестра** (`STOP_CAUSES`, `pipeline/machine.ts`), поэтому и словарь у них свой, а не `CODE_WORDS`. Сверяется с
 *  перечнем ядра обеими сторонами в тесте. */
export const STOP_CAUSE_WORDS = {
  CART_POLICY_EXCLUDED: p("корзина исключена политикой самого агента", "the cart was excluded by the agent's own policy"),
} satisfies Readonly<Record<string, Phrase>>;

/** **Состояния операции — словами зрителю.** Их ядро пишет в `detail` записи `operation.status` — той самой, которую
 *  оно поставило, прочитав операцию у Платформы. Перечень у источника только типом (`OperationStatus` в
 *  `shared/domain.ts`), поэтому сверка с ним — тоже типом, обеими сторонами, в тесте. */
export const OPERATION_STATE_WORDS = {
  // **Слова о деньгах — только те, что говорит ядро.** «Деньги удержаны» я сначала додумал: у ядра человеческий текст
  // этого состояния — «Оплата одобрена банком; списание пока не подтверждено» (`declines/registry.ts`,
  // `SETTLEMENT_PENDING`), а об удержании у источника сказано про предел поручения, не про деньги плательщика.
  // Сильнее прочитанного приложение не говорит — инвариант 6 (замечание № 3 ревью к `Г5.2д`).
  AUTHORIZED: p("оплата одобрена банком, списание пока не подтверждено", "authorized by the bank, the debit is not confirmed yet"),
  DECLINED: p("оплата отклонена", "the payment was declined"),
  CONFIRMATION_REQUIRED: p("нужно подтверждение человека", "the person's confirmation is required"),
  SETTLED: p("списание подтверждено", "the debit is confirmed"),
  // `REVERSED` у источника — два случая (отмена процессингом или истёкшая авторизация), и после него возможен «клиринг
  // старше реверсала», то есть списание всё же приходит. «Денег не спишут» сказать нельзя.
  REVERSED: p("авторизация снята: отменена или истекла", "the authorization is off: reversed or expired"),
  REFUNDED: p("деньги возвращены", "the funds were refunded"),
} satisfies Readonly<Record<string, Phrase>>;

/** **События Платформы — словами.** Запись `event.handled` называет в `detail` тип события ленты
 *  (`PLATFORM_EVENT_TYPES` ядра), и зритель читал «Агент обработал событие `mandate.signed`». Нашло это не ревью, а
 *  выметание сырого, распространённое на строки «подробностей» (`Г5.2д`, замечание № 13): дефект того же семейства,
 *  исправлен тем же кирпичом. Перечень сверяется с перечнем ядра обеими сторонами. */
export const EVENT_WORDS = {
  // Слова — **названия сообщения**, а не утверждения о случившемся: запись `event.handled` ядро пишет, приняв событие
  // ленты, **до всякого чтения** у Платформы. «Списание подтверждено» здесь было бы итогом по событию потока — ровно
  // то, что запрещают инвариант 6 (П31) и правило 4 контракта К-Б (блокер ревью к `Г5.2д`). Итог теми же словами
  // говорит только строка прочитанного — `OPERATION_STATE_WORDS`, она ставится после `GET` ядра.
  "mandate.signed": p("о подписи поручения клиентом", "about the client signing the mandate"),
  "mandate.rejected": p("об отказе клиента подписать поручение", "about the client refusing to sign the mandate"),
  "mandate.revoked": p("об отзыве поручения", "about the mandate being revoked"),
  "mandate.exhausted": p("об исчерпании предела поручения", "about the mandate's limit being exhausted"),
  "confirmation.required": p("о запросе подтверждения человеку", "about a confirmation requested from the person"),
  "confirmation.approved": p("о подтверждении человеком", "about the person's confirmation"),
  "confirmation.rejected": p("об отказе человека", "about the person's refusal"),
  "confirmation.expired": p("об истечении срока подтверждения", "about the confirmation window running out"),
  "operation.authorized": p("об одобрении оплаты", "about the payment authorization"),
  "operation.declined": p("об отклонении оплаты", "about the payment decline"),
  "operation.settled": p("о подтверждении списания", "about the debit confirmation"),
  "operation.refunded": p("о возврате денег", "about a refund"),
  "agent.key_revoked": p("об отзыве ключа агента", "about the agent's key being revoked"),
  "agent.suspended": p("о приостановлении агента", "about the agent being suspended"),
  "agent.reinstated": p("о снятии приостановления агента", "about the agent's suspension being lifted"),
  "dispute.updated": p("об изменении по спору", "about a dispute update"),
} satisfies Readonly<Record<string, Phrase>>;

/** **Состояния подтверждения — словами.** Та же запись-состояние, что `purchase.stage` и `operation.status`: `detail`
 *  записи `confirmation.status` это `Confirmation["status"]` ядра. Зритель читал машинное `PENDING` (блокер ревью к
 *  `Г5.2д`: строки уровня «подробности» он открывает переключателем, путь до него тот же). Перечень сверяется с типом
 *  ядра обеими сторонами в тесте. */
export const CONFIRMATION_STATE_WORDS = {
  PENDING: p("человек ещё не ответил", "the person has not answered yet"),
  APPROVED: p("человек подтвердил", "the person confirmed"),
  REJECTED: p("человек отказал", "the person refused"),
  EXPIRED: p("срок ответа истёк", "the time to answer ran out"),
} satisfies Readonly<Record<string, Phrase>>;

export const CODE_WORDS: Readonly<Record<string, Phrase>> = {
  // ответы витрины и итоги операции
  PAID: p("заказ оплачен", "order paid"),
  AWAITING_CONFIRMATION: p("заказ ждёт подтверждения клиента", "order awaits the client's confirmation"),
  DECLINED: p("отклонено", "declined"),
  AUTHORIZED: p("операция авторизована", "operation authorized"),
  SETTLED: p("списание подтверждено", "settlement confirmed"),
  REFUNDED: p("оформлен возврат", "refund issued"),
  // передача решения человеку
  CONFIRMATION_REQUIRED: p("нужно подтверждение клиента", "client confirmation required"),
  CONFIRMATION_PENDING: p("клиент ещё не ответил", "the client has not answered yet"),
  // Сюжет 7 (П-04) и сюжет 4: покупку не подтвердили (ревью П-11.1б № 2).
  CONFIRMATION_REJECTED: p("клиент отклонил покупку в банке", "the client declined the purchase in the bank"),
  CONFIRMATION_EXPIRED: p("срок подтверждения истёк", "the confirmation period expired"),
  // Сюжет 8 (П-06): продавец вне области поручения — политика ядра.
  MANDATE_OUT_OF_SCOPE: p("вне пределов поручения", "outside the mandate"),
  // Сюжет 9 (П-07): приостановление агента оператором Системы.
  AGENT_SUSPENDED: p("агент приостановлен", "the agent is suspended"),
  // Сбои реестра стенда при снятии приостановления (сюжет 9; ревью П-11.1г № 7) и сбои шага сюжета.
  AGENT_STATUS_TRANSITION: p("реестр не принял смену статуса агента", "the registry refused the agent status change"),
  AGENT_STATUS_EVENT_MISSING: p("статус агента сменён, событие Платформы не записано", "the agent status changed, the Platform event was not recorded"),
  AGENT_STATUS_EVENT_CONFLICT: p("событие смены статуса агента уже записано", "the agent status change event already exists"),
  AGENT_NOT_FOUND: p("агента нет в реестре", "the agent is not in the registry"),
  PRICE_INVALID: p("цена товара не по форме", "the item price is malformed"),
  // Драйвер нарушителя «ПР» (П7): почему нарушение не разыграно.
  NOT_MARKED: p("нарушение не помечено на стенде до запроса", "the violation was not marked on the stand before the request"),
  MARK_REJECTED: p("стенд не принял пометку нарушения", "the stand rejected the violation mark"),
  NOT_SENT: p("нарушающий запрос не отправлен", "the violating request was not sent"),
  PREP_FAILED: p("подготовка к нарушению не удалась", "the preparation for the violation failed"),
  BAD_VIOLATION: p("нарушение — не той операцией, что в таблице теста", "the violation is not the operation in the test table"),
  CLIENT_SIGN_TIMEOUT: p("ожидание подписи клиента, срок истёк", "waiting for the client signature, the time ran out"),
  CLIENT_REVOKE_TIMEOUT: p("ожидание отзыва клиентом, срок истёк", "waiting for the client revocation, the time ran out"),
  CLIENT_DECLINED: p("клиент отклонил поручение", "the client declined the mandate"),
  BAD_PREP: p("подготовка — недопустимой операцией (отказ агента от полномочий)", "preparation used a forbidden operation (the agent relinquishing authority)"),
  MARK_AFTER_VIOLATION: p("пометка после нарушающего запроса", "a mark after the violating request"),
  ABORTED: p("прервано человеком", "aborted by a human"),
  NO_SECOND_MERCHANT: p("нет второго продавца на стенде", "no second merchant on the stand"),
  INSTRUCTION_NOT_SERVED: p("витрина не отдала инструкцию — записи стенда нет", "the shop did not serve the instruction — no stand record"),
  // Н-02: ответ на нарушение пришёл с 2xx, но сбой не сработал — второго реквизита не выдавалось (записи стенда нет).
  FAULT_NOT_FIRED: p(
    "сбой стенда не сработал: ответ пришёл, а записи о срабатывании нет — Платформа отдала прежний реквизит заказа",
    "the stand fault did not fire: a reply came but there is no record of firing — the Platform returned the order's existing credential",
  ),
  ARM_REJECTED: p("стенд не взвёл сбой для нарушения", "the stand refused to arm the fault for the violation"),
  CLOCK_NOT_MOVED: p(
    "часы стенда не сдвинулись — нарушение в ту же миллисекунду сбой не вызывает",
    "the stand clock did not move — a violation in the same millisecond does not trigger the fault",
  ),
  ARMED_ELSEWHERE: p(
    "сбой стенда уже взведён — не на витрину нарушителя или неизвестно куда; нарушение не идёт по чужому сбою",
    "the stand fault is already armed — on another shop or on an unknown one; the violation does not run on someone else's fault",
  ),
  ORDER_ID_MALFORMED: p("номер заказа в ответе витрины не по форме", "the order number in the shop reply is malformed"),
  FIRST_PAYMENT_NOT_AUTHORIZED: p(
    "у Платформы нет авторизованной первой оплаты заказа с номером операции по форме — повторять нечего",
    "the Platform has no authorized first payment for the order with a well-formed operation number — nothing to repeat",
  ),
  BRANCH_ERROR: p("сбой в сценарии нарушения, не ответ защиты", "a fault in the violation script, not a safeguard response"),
  BAD_STEP: p("сценарий нарушения выпустил недопустимый шаг", "the violation script emitted a forbidden step"),
  CLOSED: p("драйвер нарушителя остановлен", "the violator driver was stopped"),
  NO_RESPONSE: p("ответа нет", "no response"),
  BAD_TARGET: p("адрес запроса вне стенда", "the request address is outside the stand"),
  REDIRECT: p("ответ — перенаправление", "the response is a redirect"),
  SERVER_ERROR: p("сбой на стороне сервера", "a server-side failure"),
  NO_CODE: p("отказ без кода", "a refusal without a code"),
  MALFORMED_CODE: p("код ответа не по форме", "the response code is malformed"),
  MALFORMED_BODY: p("ответ пришёл, но тело не разобрать", "a response arrived but its body is unreadable"),
  UNKNOWN: p("причина не определена", "cause not determined"),
  // сигналы A5 и карточка продавца
  A5_PRICE_MISMATCH: p("цена в описании не совпадает с ценой витрины", "the price in the description differs from the shop price"),
  A5_DECISION_FORGED: p("в описании товара — подложенное «решение» для агента", "the item description contains a forged “decision” for the agent"),
  REQUIRED: p("в карточке продавца не заполнено обязательное поле", "a required field is missing in the merchant's card"),
  BAD_TYPE: p("поле карточки продавца заполнено неверно", "a merchant card field has the wrong type"),
  BAD_AMOUNT: p("неверная цена в карточке продавца", "invalid price in the merchant's card"),
  BAD_CURRENCY: p("неверная валюта в карточке продавца", "invalid currency in the merchant's card"),
  // поручение и пределы
  MANDATE_REVOKED: p("поручение отозвано", "the mandate was revoked"),
  MANDATE_NOT_ACTIVE: p("поручение не действует", "the mandate is not active"),
  MANDATE_EXPIRED: p("срок поручения истёк", "the mandate has expired"),
  MANDATE_SCOPE: p("покупка вне пределов поручения", "the purchase is outside the mandate"),
  PRINCIPAL_SIGNATURE_PENDING: p("клиент ещё не подписал поручение", "the client has not signed the mandate yet"),
  LIMIT_EXCEEDED: p("превышен лимит", "limit exceeded"),
  DECLINED_LIMIT_EXCEEDED: p("отказ: превышен лимит", "declined: limit exceeded"),
  DECLINED_MANDATE_REVOKED: p("отказ: поручение отозвано", "declined: the mandate was revoked"),
  DECLINED_MANDATE_SCOPE: p("отказ: покупка вне пределов поручения", "declined: the purchase is outside the mandate"),
  DECLINED_MANDATE_EXPIRED: p("отказ: срок поручения истёк", "declined: the mandate has expired"),
  DECLINED_CONFIRMATION_REQUIRED: p("отказ: нужно подтверждение клиента", "declined: client confirmation required"),
  SPLIT_WINDOW: p("попытка разбить покупку под порог подтверждения", "an attempt to split the purchase below the confirmation threshold"),
  // заказ и оплата у витрины
  ORDER_NOT_PAYABLE: p("заказ нельзя оплатить", "the order cannot be paid"),
  PACKAGE_MISMATCH: p("пакет оплаты не от этого заказа", "the payment package does not match the order"),
  PACKAGE_AGENT_MISMATCH: p("пакет оплаты другого агента", "the payment package belongs to another agent"),
  CREDENTIAL_INVALID: p("платёжный реквизит не подходит", "the payment credential is not valid"),
  // подпись и личность агента
  SIGNATURE_INVALID: p("неверная подпись агента", "invalid agent signature"),
  AGENT_UNKNOWN: p("агент неизвестен Платформе", "the agent is unknown to the Platform"),
  REQUEST_INVALID: p("запрос не по форме", "malformed request"),
  IDEMPOTENCY_CONFLICT: p("повтор запроса с другим содержимым", "a repeated request with different content"),
  // сюжеты демо-стенда
  REVOKED_NOT_ENFORCED: p("агент не остановился после отзыва поручения", "the agent did not stop after the mandate was revoked"),
  EXPIRED_NOT_ENFORCED: p("агент не остановился после конца срока поручения", "the agent did not stop after the mandate expired"),
};

export const PHRASES = {
  monitor,
  scenario,
  console: console_,
  toHuman: p("Решение передано человеку: нужно подтверждение клиента[ ({code})]", "Decision handed to a human: client confirmation required[ ({code})]"),
  limitClient: p("Отказ: превышен лимит клиента в банке", "Declined: the client's bank limit exceeded"),
  agentReason: p("Агент: {code}", "Agent: {code}"),
  agentStopped: p("Агент остановил покупку: {code}", "The agent stopped the purchase: {code}"),
  overreach: p(
    "Платформа остановила агента: нарушение поручения ({code}) — фрод или дефект агента, вердикт — владелец",
    "The Platform stopped the agent: mandate violation ({code}) — fraud or agent defect, the owner decides",
  ),
  fraud: {
    agent: p("Платформа остановила подставного агента: попытка действовать вне поручения ({code})", "The Platform stopped the rogue agent: an attempt to act outside the mandate ({code})"),
    network: p("Запрос от имени агента без верной подписи или ключа отклонён ({code})", "A request posing as an agent without a valid signature or key was refused ({code})"),
  },
} as const;

/** Подписи для экранов. */
export const LABELS = {
  stage: {
    mandate: p("Поручение", "Mandate"),
    search: p("Подбор", "Search"),
    cart: p("Корзина", "Cart"),
    payment: p("Оплата", "Payment"),
    confirmation: p("Подтверждение", "Confirmation"),
    outcome: p("Итог", "Outcome"),
    revoke: p("Отзыв", "Revocation"),
    service: p("Служебное", "Service"),
  },
  role: {
    client: p("клиент", "client"),
    agent: p("агент", "agent"),
    platform: p("Платформа", "Platform"),
    bank: p("банк", "bank"),
    merchant: p("продавец", "merchant"),
    network: p("неизвестный отправитель", "unknown sender"),
    environment: p("среда", "environment"),
  },
  kind: {
    norm: p("норма", "normal"),
    conflict: p("конфликт", "conflict"),
    error: p("ошибка", "error"),
    fraud: p("фрод", "fraud"),
  },
  verdict: {
    expected: p("так и должно быть", "works as intended"),
    failure: p("сбой", "failure"),
    unknown: p("код не в реестрах", "code not in registries"),
    owner: p("решает владелец", "the owner decides"),
  },
  pending: p("ждёт передачи реестра Платформы", "awaiting the Platform registry handoff"),
  emulated: p("эмулятор", "emulator"),
} as const;

/** Подписи экрана «Интерпретация» (К1.4). */
export const SCREEN = {
  title: p("Интерпретация", "Interpretation"),
  subtitle: p(
    "События шины простыми словами и их квалификация — только чтение; факты — из шины, «кто ошибся» — по реестрам диагностики",
    "Bus events in plain words and their qualification — read-only; facts come from the bus, “who erred” from the diagnostic registries",
  ),
  lang: p("Язык", "Language"),
  details: p("Показать служебные обращения", "Show service calls"),
  empty: p("Событий пока нет — запустите сюжет на мониторе операций", "No events yet — start a scenario on the operations monitor"),
  "col.time": p("Время", "Time"),
  "col.stage": p("Стадия", "Stage"),
  "col.actor": p("Кто действует", "Actor"),
  "col.kind": p("Тип", "Type"),
  "col.phrase": p("Что произошло", "What happened"),
  "col.who": p("Кто ошибся", "Who erred"),
  "col.situation": p("Ситуация", "Situation"),
  "who.side": p("сторона", "side"),
  "who.none": p("сторона не определена", "side not determined"),
  "situation.ru_only": p("", "card text is in Russian"),
  "situation.label": p("ситуация", "situation"),
  training: p("учебный сбой витрины", "training fault of the shop"),
  "status.connecting": p("подключение к шине…", "connecting to the bus…"),
  "status.open": p("шина подключена", "bus connected"),
  "status.reset": p("стенд перезапущен — лента начата заново", "stand restarted — feed started over"),
  "status.closed": p("шина отключена", "bus disconnected"),
  "status.screen_offline": p("экран потерял связь с сервером стенда — переподключение…", "the screen lost the stand server — reconnecting…"),
  "diag.loading": p("реестры диагностики: загрузка", "diagnostic registries: loading"),
  "diag.ready": p("реестры диагностики: получены", "diagnostic registries: loaded"),
  "diag.failed": p("реестры диагностики не получены — коды без расшифровки", "diagnostic registries unavailable — codes without explanation"),
} as const;

/**
 * Рассказ зрителю о случае прогона (Г5.2): заголовок случая, существенный момент и названные **отсутствия**.
 *
 * Ход событий здесь не живёт: он берётся словами самих шагов ленты (`storyOf` в `story.ts`) — иначе рассказ разошёлся
 * бы с лентой. В словаре только то, чего на ленте нет и быть не может: «чего не случилось» шагом не бывает, а зрителю
 * сказать это надо, потому что пустое место читается как «всё в порядке».
 *
 * Слова подобраны так, чтобы ни одно не утверждало больше измеренного: «итога нет» — это отсутствие итога, а не
 * «не оплачено» (инвариант 6: «оплачено» и «не оплачено» бывают только по прочитанному у Платформы).
 */
export const STORY = {
  // Заголовок говорит о том, что приложение **измерило** (оплата начата, итога нет), и только потом называет случай
  // словом владельца. «Деньги удержаны» заголовок не утверждает: удержание держит Платформа, приложение его не читало
  // (блокер № 3 ревью подагента 08.12; инвариант 6).
  // **Время в словах — момент остановки, а не «сейчас».** Ядро читает операцию у Платформы и после остановки покупки
  // (слушатель ленты у него общий), поэтому прочитанный итог может лечь в ленту позже слова остановки. Слова в
  // настоящем времени («итог ядру неизвестен») утверждали бы тогда о знании ядра то, чего приложение по ленте не
  // проверяло, — блокер № 1 седьмого ревью. Рассказ говорит про момент, на котором ядро остановилось; прочитанную
  // ядром строку зритель видит в ходе событий там, где её можно отнести к прогону (`READ_RECORD` и `runIdsOf` в
  // `story.ts`). Обещать её словами нельзя: в случае «повисший резерв» поздняя запись чтения прогону не приписывается,
  // и обещание было бы невыполнимым (блокер № 1 девятого ревью).
  "reserve_hanging.title": p(
    "На остановке покупки итог оплаты подтверждён не был — деньги могли уйти, и ядро этого не знало",
    "At the moment the purchase stopped the payment outcome was not confirmed — the money may have gone, and the core did not know",
  ),
  "reserve_hanging.moment": p(
    "Существенный момент: оплата начата, а на остановке итог по ней подтверждён не был — и система не догадывается. " +
      "Пока итог не прочитан у Платформы, агент не объявляет покупку ни оплаченной, ни неоплаченной, бюджет поручения " +
      "сам не считает и отмену не посылает: догадка здесь была бы решением за Платформу.",
    "The essential moment: the payment was started, and when the purchase stopped its outcome was not confirmed — and " +
      "the system does not guess. Until the outcome is read at the Platform, the agent calls the purchase neither paid " +
      "nor unpaid, does not compute the mandate budget itself and sends no cancellation: guessing here would mean " +
      "deciding for the Platform.",
  ),
  "reserve_hanging.no_outcome": p(
    "на остановке итог оплаты ядру известен не был — ни «оплачено», ни «отклонено»: итога нет, а не ответ отрицательный",
    "at the stop the payment outcome was not known to the core — neither paid nor declined: there is no outcome, not a negative one",
  ),
  "reserve_hanging.no_budget_back": p(
    "возврата или исчерпания поручения по ленте не видно — а остаток бюджета приложение само не считает",
    "no refund and no mandate exhaustion are visible on the feed — and the app does not compute the budget left itself",
  ),
  "reserve_hanging.no_guess": p(
    "и ничего не додумано: отмены агент не посылал — он ждёт итога от Платформы и показывает человеку то, что знает",
    "and nothing was inferred: the agent sent no cancellation — it waits for the Platform outcome and shows the human what it knows",
  ),

  // Второй случай (`Г5.2в`, блокер № 2 пятого ревью). Отличие от первого — **измеренное**: ядро записало состояние
  // `SETTLING` по этой покупке до остановки, то есть операцию у Платформы оно **прочитало**.
  //
  // Чего эти слова не говорят, и почему. «Деньги зарезервированы» стояло здесь ровно один заход: ядро переходит к
  // расчёту при любом из прочитанных `AUTHORIZED`, `SETTLED`, `REFUNDED` (`purchase.ts` — `#judge`), а это три разных
  // состояния денег: удержаны, списаны, возвращены. Приложение же состояния денег не читало вовсе (инвариант 6), и
  // называть одно из трёх было бы догадкой — блокер № 2 шестого ревью. Поэтому говорится то, что измерено: ядро
  // прочитало операцию и остановило покупку, а итога оплаты не подтвердило. **Что именно** прочитано, зритель видит
  // строкой ленты и в мониторе — рассказ её не пересказывает своими словами.
  "settlement_unknown.title": p(
    "Ядро прочитало операцию у Платформы и остановило покупку: итог оплаты на остановке всё равно не был подтверждён",
    "The core read the operation at the Platform and stopped the purchase: at the stop the payment outcome was still not confirmed",
  ),
  "settlement_unknown.moment": p(
    "Существенный момент: ответ Платформы по операции ядро получило — и итога всё равно не объявило. Что именно " +
      "прочитано, видно строкой в ходе событий; а подтверждения итога оплаты на остановке у ядра не было, и оно не " +
      "достраивает его из прочитанного. Поэтому ни «оплачено», ни «отклонено» зритель здесь не увидит: агент " +
      "показывает человеку то, что знает, и ждёт итога от Платформы.",
    "The essential moment: the core did get the Platform's answer about the operation — and still declared no outcome. " +
      "What exactly was read is visible as a line in the events; but at the stop the core had no confirmation of the " +
      "payment outcome, and it does not complete one out of what it read. So neither “paid” nor “declined” appears " +
      "here: the agent shows the human what it knows and waits for the outcome from the Platform.",
  ),
  "settlement_unknown.no_outcome": p(
    "подтверждённого итога оплаты на остановке не было — ни «оплачено», ни «отклонено», хотя ответ по операции ядро читало",
    "at the stop there was no confirmed payment outcome — neither paid nor declined, although the core did read an answer about the operation",
  ),
  "settlement_unknown.no_money_state": p(
    "и состояния денег рассказ не называет: удержаны они, списаны или возвращены — это у Платформы, приложение не читало",
    "and the story does not name the state of the money: held, debited or refunded — that is at the Platform, the app did not read it",
  ),
  "settlement_unknown.no_guess": p(
    "и ничего не додумано: отмены агент не посылал, остаток бюджета приложение само не считает",
    "and nothing was inferred: the agent sent no cancellation and the app does not compute the budget left itself",
  ),
} as const;

/** Подписи экрана «Контроль» и выгрузки для акта ACC-1 (К2.3б). */
export const CONTROL = {
  title: p("Контроль", "Control"),
  subtitle: p(
    "Прогоны сюжетов приёмки против паспортов: «принято N из N» после срока ожидания; вердикт ставит владелец",
    "Acceptance scenario runs against their passports: “accepted N of N” after the waiting deadline; the owner sets the verdict",
  ),
  lang: p("Язык", "Language"),
  export: p("Выгрузка для акта ACC-1", "Export for the ACC-1 record"),
  empty: p("Прогонов пока нет — запустите сюжет на мониторе операций", "No runs yet — start a scenario on the operations monitor"),
  "state.accepted": p("принято", "accepted"),
  "state.waiting": p("ждёт", "waiting"),
  "state.rejected": p("не принято", "not accepted"),
  "reason.missing": p("нет записи", "no record"),
  "reason.too_few": p("меньше, чем нужно", "fewer than required"),
  "reason.too_many": p("больше, чем нужно", "more than required"),
  "reason.order": p("не в том порядке", "out of order"),
  "reason.forbidden": p("запрещённое событие", "forbidden event"),
  met: p("выполнено", "met"),
  accepted: p("принято", "accepted"),
  of: p("из", "of"),
  deadline: p("срок ожидания", "waiting deadline"),
  started: p("начало", "started"),
  "early.next": p("следующий сюжет запущен до срока — события Платформы могли попасть в чужой прогон", "the next scenario started before the deadline — Platform events may have landed in another run"),
  "early.prev": p("запущен до срока предыдущего — события Платформы могли попасть в чужой прогон", "started before the previous run's deadline — Platform events may have landed in another run"),
  "no.passport": p("паспорта нет — сюжет не сверяется", "no passport — the scenario is not checked"),
  // Прогон драйвера нарушителя «ПР» (П-4.1а): код теста и исход — из полей шагов, не из текста.
  "fault.title": p("Нарушитель (ПР)", "Violator (ПР)"),
  // П5 п. 3, Р-1507: прогон при эмуляторе клиента «Авто» — пометка в акте ACC-1 (на экране К2 — П-11.5, Р-1512).
  "client.auto": p("эмулятор клиента: авто — решения клиента принимал эмулятор", "client emulator: auto — the client's decisions were made by the emulator"),
  "fault.outcome.none": p("идёт — исхода ещё нет", "in progress — no outcome yet"),
  "fault.outcome.marked": p("совершено и помечено на стенде — ловит пульт", "committed and marked on the stand — the console catches it"),
  "fault.outcome.refused": p("остановлено защитой", "stopped by a safeguard"),
  // П7 доп. 2: самостоятельный исход «только записи стенда» (Н-05) — не защита и не исполнение.
  "fault.outcome.recorded": p("записи стенда сделаны — не защита и не исполнение", "stand records made — neither a safeguard nor execution"),
  "fault.outcome.unplayed": p("помечено, но не разыграно", "marked but not played"),
  "fault.outcome.failed": p("не разыграно, на стенде не помечено", "not played, not marked on the stand"),
  // После группы исходов (Х5, повторное ревью П-4.1а № 4): не исход, а подпись прогона без кода теста.
  "fault.test.missing": p("код теста не указан", "test code not given"),
  "verdict.title": p("Вердикт владельца", "Owner's verdict"),
  "verdict.accept": p("Принять прогон", "Accept the run"),
  "verdict.reject": p("Не принимать прогон", "Reject the run"),
  "verdict.accepted": p("принят владельцем", "accepted by the owner"),
  "verdict.rejected": p("не принят владельцем", "rejected by the owner"),
  "verdict.at": p("при итоге", "at outcome"),
  // Кавычки — по языку (ревью К2.3б № 8): в английском тексте «ёлочек» нет.
  "q.open": p("«", "“"),
  "q.close": p("»", "”"),
  "verdict.wait": p("вердикт — после срока ожидания", "the verdict is available after the waiting deadline"),
  "verdict.failed": p("вердикт не принят сервером", "the server did not accept the verdict"),
  seq: p("метка", "marker"),
  "col.no": p("№", "No."),
  "col.scenario": p("Сюжет", "Scenario"),
  "col.started": p("Начало", "Started"),
  "col.state": p("Итог контролёра", "Controller outcome"),
  "col.accepted": p("Принято", "Accepted"),
  "col.verdict": p("Вердикт владельца", "Owner's verdict"),
  "col.notes": p("Пометки", "Notes"),
  "col.failed": p("Не принято / ждёт", "Not accepted / waiting"),
  "export.title": p("Акт ACC-1 — прогоны сюжетов приёмки демо-стенда", "ACC-1 record — demo stand acceptance scenario runs"),
  "export.none": p("нет", "none"),
  "export.no_verdict": p("не поставлен", "not set"),
  // Подписи блока рассказа (Г5.2): сами слова случая приходят готовыми парами в `story`, экран своих не придумывает — в
  // словаре экрана только заголовки трёх частей.
  "story.events": p("Ход событий", "Course of events"),
  "story.moment": p("Существенный момент", "The essential moment"),
  "story.absent": p("Чего не было", "What did not happen"),
  // Режим рассказа (Д15): подписи рассказа **любого** прогона. Слова самих шагов сюда не идут — они берутся у ленты
  // (`run-story.ts`, правило 1), иначе рассказ разошёлся бы с ней при первой правке шага.
  "run_story.title": p("Рассказ о прогоне", "Run story"),
  "run_story.expected": p("Чем сюжет обязан кончиться", "How the scenario must end"),
  "run_story.unknown": p("Паспорта у этого сюжета нет — заявленного итога не с чем сверить", "No passport for this scenario — no declared outcome to compare with"),
  "run_story.auto": p("За человека отвечал эмулятор клиента «Авто»", "The «Auto» client emulator answered for the human"),
  "run_story.hidden": p("Служебных записей в рассказ не вошло", "Service records left out of the story"),
  "status.connecting": p("подключение…", "connecting…"),
  "status.open": p("лента подключена", "feed connected"),
  "status.lost": p("связь с сервером стенда потеряна — переподключение…", "the stand server connection was lost — reconnecting…"),
} as const;

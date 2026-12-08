// Акт ACC-1 пульта (П-6.2, часть окна Б; PR #16, К2): строки акта по 25 тестам задания v1.1 и выгрузка — Markdown-таблица и
// CSV. Чистые функции: вход — таблица тестирования (`testTable`, «сходится» в ней уже поставлено по вердиктам движка) и
// перечень записей, который передаёт вызывающий (протокол П-6.1 окна А — со статусами движка). Акт ничего
// не вычисляет: ни вердиктов, ни статусов, ни «сходится» — только раскладывает готовое по колонкам (инвариант 2). Подключение
// к экрану «Отчёт» — окно А (П-6.2).
//
// Ячейки — текстом (инвариант 4): Markdown — `markdownCell` (`\ | ` [ ] * _`, перевод строки, `& < >`) и сверх того
// автоссылки, упоминания, эмодзи и формулы GitHub (ревью П-4.3 № 3, ревью К2 № 1); CSV — по RFC 4180 и без формул в начале
// ячейки. В строках — только идентификаторы, коды и подписи (инвариант 1).
import { markdownCell } from "../dashboards/control-feed.js";
// Слова «кто взвёл» — тем же словарём, что у монитора и линии «Контроль» (П26): одна линия слов, без копии литералом.
import { BY_UNKNOWN, BY_WORDS } from "../dashboards/phrases.js";
import { STAND_TEST_KIND_LABEL } from "../dashboards/stand-tests.js";
// Пометка привязки по правилу — из движка, одним источником с экраном «Причины» (П28): копия литералом разошлась бы с ним
// молча (ревью слияния PR #20, № 5 — тот же довод, что у пометки провенанса).
import { ATTACHED_BY_RULE } from "./engine.js";
import type { PultActionKind } from "./actions.js";
import { PULT, type Phrase } from "./phrases.js";
import type { ProtoEntry, ProtoStatus } from "./protocol.js";
import { AGREE_LABEL, TABLE_NOTE, TEST_KIND_LABEL, type Agree, type TestCode, type TestRow, type TestTable } from "./testtable.js";

export type Acc1Lang = "ru" | "en";
const p = (ru: string, en: string): Phrase => ({ ru, en });

/** Запись, которую акт получает аргументом (протокол П-6.1 окна А, `ProtoEntry`): идентификатор (`П-NNN`), привязка — к
 *  тесту (тогда только к нему) или к объекту прогона, статус, время появления, вид реакции и секунд до неё — как их
 *  поставил движок (ревью К2 № 4). Акт ничего из этого не вычисляет, только подписывает словами. Источника записи
 *  (эмулятор клиента, драйвер «ПР», оператор) у `ProtoEntry` нет — сначала поле у окна А, затем в акте, после MVP (STATUS
 *  «Открыто»); пометки «Авто» и «ПР» акт ставит на строке теста (П5 п. 3, П7 п. 4). */
export interface Acc1Record {
  /** `П-NNN` — `ProtoEntry.no`. */
  readonly id: string;
  readonly test?: TestCode;
  /** Объект прогона — `ProtoEntry.obj`; у записи системы `""` — в строку теста не попадает. */
  readonly obj?: string;
  /** Типы — по `ProtoEntry`: расхождение с П-6.1 роняет сборку (ревью № 3). */
  readonly status: ProtoEntry["status"];
  /** Время появления записи — `ProtoEntry.at`, как есть. */
  readonly at: ProtoEntry["at"];
  /** Вид реакции — `ProtoEntry.reaction`. */
  readonly action?: ProtoEntry["reaction"];
  /** Секунд от появления до реакции — `ProtoEntry.reactSec`. */
  readonly reactSec?: ProtoEntry["reactSec"];
  /** Доказательство присоединено к остановке правилом, а не идентификатором — `ProtoEntry.attachedByRule` (П28, вариант (1)).
   *  Пометка пишется в замечании строки теми же словами, что на экране «Причины» (`ATTACHED_BY_RULE` движка): читатель акта
   *  видит, что привязка сделана правилом, а не номером. Акт её не вычисляет — только подписывает (инвариант 2). */
  readonly attachedByRule?: true;
}

/** Подписи статусов и реакций — из словаря пульта окна А (один источник с панелью «Журнал»); `Record` по типу движка:
 *  новый статус или вид реакции без подписи — ошибка сборки, а не код в акте (ревью К2 № 4). */
export const ACC1_STATUS_LABEL: Readonly<Record<ProtoStatus, Phrase>> = {
  open: PULT["proto.st.open"],
  reacted: PULT["proto.st.reacted"],
  prevented: PULT["proto.st.prevented"],
  cleared: PULT["proto.st.cleared"],
  closed: PULT["proto.st.closed"],
  stopped: PULT["proto.st.stopped"],
};
export const ACC1_ACTION_LABEL: Readonly<Record<PultActionKind, Phrase>> = {
  stop: PULT["act.kind.stop"],
  remind: PULT["act.kind.remind"],
  remind_note: PULT["act.kind.remind_note"],
  revoke: PULT["act.kind.revoke"],
  review: PULT["act.kind.review"],
};

/** Строка акта ACC-1. */
export interface Acc1Row {
  readonly test: TestCode;
  readonly kind: Phrase;
  /** Ожидание на стенде — столбец M задания v1.1. */
  readonly expected: Phrase;
  readonly fact: Phrase;
  readonly agree: Agree;
  /** Замечание: известная причина «нет» или «не проверено» и записи журнала этого теста. Пусто — замечаний нет. */
  readonly note: Phrase;
  /** Прогон при эмуляторе клиента «Авто» (П5 п. 3). */
  readonly auto: boolean;
  /** Строка судится по прогону драйвера нарушителя «ПР» (П7 п. 4). */
  readonly violatorDriver: boolean;
  /** У-01…У-04 сыграны автоматическим прогоном — роль оператора играл тест (ответ чата #issuecomment-6881016969, п. 2; Б5). */
  readonly operatorByTest: boolean;
  /** **Кто взвёл сбой стенда у этой строки** (П26, решение владельца 08.12.2026, 15:23: «да, делать в этой задаче»).
   *  Поле есть у **каждой** строки акта и пустым не бывает — у него три состояния, и все три названы словами:
   *  взвёл человек, взвёл прогон показа; взвод был **без пометки «кто»** (названный пробел, `BY_UNKNOWN`); взвода у теста
   *  строки не было вовсе — тогда так и написано, а не оставлено пусто. Пустое место читалось бы как «взвёл человек» —
   *  то ложное «да», против которого провенанс и введён. Акт признак **не вычисляет**: берёт `TestRow.armed` как есть и
   *  подписывает словами (инвариант 2). */
  readonly armedBy: Phrase;
  /** Метка прогона; пусто — прогона нет. */
  readonly run: string;
}

/** Известная причина «нет» или «не проверено», которую пульт на стенде не может снять сам (адрес — STATUS, DECISIONS). */
export interface KnownNote {
  readonly applies: (r: TestRow) => boolean;
  readonly note: Phrase;
}
/** Известные причины — сейчас ни одной: обе снялись, когда недостижимая ветка стала достижимой.
 *  - **Н-02** — было «не проверено» с причиной «сбой стенда честным агентом не вызвать, а пометку „ПР“ по Н-02 стенд не
 *    принимает» (П11, Р-1556). Снято задачей по передаче #22: стенд `#v0.49.1` принимает пометку (передача #120 исполнена в
 *    v0.49.0), в драйвере есть ветка Н-02, и живой прогон даёт «да» с паспортом R23 / R25 в узле У2
 *    (`tests/demo/acc1-n02-live.test.ts`) — по «Пересмотру» П11.
 *  - **Н-08** — было «нет» с причиной «ветка „сработало, защитила Платформа“ на стенде недостижима, № 10» (Р-1546,
 *    П9 п. 4); снято после кирпича № 10 окна А (`cf35e9e`, Р-1548) — живой Н-08 даёт «да» (`acc1-n08-live.test.ts`).
 *  Механизм остаётся: он нужен каждый раз, когда строка акта не может сойтись по причине вне пульта. */
export const KNOWN_NOTES: Partial<Readonly<Record<TestCode, KnownNote>>> = {};

const AUTO_LABEL: Phrase = p("эмулятор клиента: авто", "client emulator: auto");
/** Пометка провенанса У-01…У-04 (Б5): «да» автоматического прогона — готовность пульта, не пройденный тест оператора.
 *  Экспортируется, чтобы тесты сверяли **эту** строку, а не её копию литералом: копия осталась бы зелёной на устаревшем
 *  тексте или покраснела бы не там, где правка (ревью слияния PR #20, № 5). */
export const OPERATOR_BY_TEST_LABEL: Phrase = p(
  "автоматический прогон: роль оператора играл тест — окончательное «да» ставит ручная приёмка владельца",
  "automated run: the operator's role was played by a test — the final \"yes\" is given by the owner's manual acceptance",
);

/** Параметры акта. `known` — известные причины (по умолчанию `KNOWN_NOTES`; подмена — для теста границы замечаний, ревью
 *  К8 № 1). `operatorByTest` — акт собран автоматическим прогоном 25 тестов (П-11.5б): у строк оператора (У-01…У-04) с
 *  прогоном — пометка провенанса.
 *
 *  **Откуда берётся `operatorByTest` (П26, Б5 № 1 вариант (б)).** Из провенанса прогона — липкого признака сборки
 *  демо-стенда (`ActProvenance` в `src/demo/pult-act.ts`): нажатие, пришедшее с `by=test`, поднимает его на весь прогон.
 *  Так помечается и акт, собранный кнопкой «Собрать отчёт» на том же стенде (прежде он провенанса не несла вовсе: параметр
 *  умел ставить только файл теста), и акт автоматического прогона 25 тестов. Считать признак по журналу реакций нельзя:
 *  журнал — окно последних нажатий, и в длинном прогоне нажатия теста из него вытесняются (повторное ревью Б-К4, блокер 1).
 *  Источник признака один — поэтому поля `reactions` у акта нет.
 *
 *  **Два словаря провенанса в одном продукте — соответствие (решение владельца 19.11.2026, 22:55, вариант (а); П26
 *  дополнение 2, кирпич К0б П-К4).** Признак «кто нажал» существует в двух словарях:
 *  - у **пульта** (`ReactionBy` и перечень `REACTION_BY`, `src/demo/pult-act.ts`; приходит параметром `?by=`) человек
 *    это **`operator`**, а значение `"human"` в этом словаре **отклоняется** как не из перечня;
 *  - у **контракта `/ui/v1`** (`UI_SIGNED_BY`, `src/contract/ui-v1/common.ts`; ставит сервер, из тела не берётся)
 *    человек это **`human`**, и есть значение `emulator` — нажатие в **эмуляторе клиента демо-стенда**
 *    (`DEMO_FAULTS=1`, режим «Авто», П5), то есть подпись машиной от имени клиента;
 *  - **`test` в обоих словарях означает одно и то же** — нажатие или подпись сделал прогон тестов, а не человек.
 *  **Куда какой признак доходит сегодня.** В **этот** акт попадает только признак пульта, и только одним полем —
 *  `operatorByTest` выше; поля для `UiSignedBy` ни в `Acc1Row`, ни в `Acc1Record` нет. Признак `/ui` сегодня живёт в
 *  журнале покупки и в `principles.signed` (§ 5.14) и **в акт ещё не идёт**: у карточки акта `/ui` (`ActCardResponse`,
 *  § 5.13) поля `by` нет, и сама карточка пока не собирается. Соответствие названо здесь заранее, потому что оба
 *  признака сойдутся в акте, как только поле появится, — и читающему акт различие в словах про человека ни о чём не
 *  скажет: `operator` пульта и `human` контракта — **одна роль**, человек. Сведение словарей к одному отложено, **не
 *  отменено**: оно потянуло бы пульт, его тесты и акт, прошедший приёмку с 24 «да». **Условие пересмотра:** свести
 *  словари до показа акта в НСПК либо при следующей правке словаря ролей или самого акта. */
export interface Acc1Opts {
  readonly known?: Partial<Readonly<Record<TestCode, KnownNote>>>;
  readonly operatorByTest?: boolean;
}
// Пометка — только у строки с прогоном: без прогона тест оператора не играл (ревью Б5 № 10).
const isOperatorRow = (r: TestRow) => (r.kind === "toward" || r.kind === "prevented") && r.run !== undefined;

/** Слова «кто взвёл» — **из словаря дашбордов** (`BY_WORDS`, `BY_UNKNOWN`), одним источником с линией «Контроль» и
 *  монитором: копия литералом разошлась бы с ними молча (тот же довод, что у `ATTACHED_BY_RULE` выше). Незнакомое
 *  значение показывается как есть — пропажа признака не должна читаться как «человек». */
/** Приставка пометки. Экспортируется ради того же, что `OPERATOR_BY_TEST_LABEL`: тесты сверяют **эту** строку, а не её
 *  копию литералом (замечание ревью подагента № 6 — половина сверки была объявлена, а не измерена). */
export const ARMED_BY_PREFIX: Phrase = p("взвёл:", "armed:");
/** Взвода **в окне этой строки** нет. Слова говорят ровно это и не утверждают больше: «взвода сбоя не было» было бы
 *  утверждением о мире, которого код не измерял, — у строки П-xx с замечанием «все прогоны — со взведённым сбоем стенда»
 *  акт противоречил бы себе в двух своих же колонках (находка ревью подагента № 4). Это **не** пробел в признаке
 *  (`BY_UNKNOWN`), и путать их нельзя. */
export const ARMED_NOT_APPLICABLE: Phrase = p("взвод к строке не относится", "no arming applies to this row");
/** Взвёл драйвер нарушителя «ПР»: слова — **из источника** вида строки (`STAND_TEST_KIND_LABEL.violator`, П7 п. 4), а не
 *  новым литералом и не третьим значением `by`: маршрут реакций такого значения не принимает (см. `ARM_STEPS`). */
const ARMED_BY_DRIVER: Phrase = STAND_TEST_KIND_LABEL.violator;
/** Значение признака не из перечня: называется **незнакомым**, а не выводится как законное «кто». Длина обрезается —
 *  значение приходит со шины, и в акт не должна попадать произвольно длинная строка (находка ревью подагента № 5;
 *  инвариант 1 — в акте только идентификаторы, коды и подписи). */
const ARMED_BY_ALIEN: Phrase = p("значение не из перечня —", "value not in the list —");
const ALIEN_MAX = 32;
const alien = (v: string): Phrase => {
  const cut = Array.from(v).slice(0, ALIEN_MAX).join("");
  const shown = `«${cut}${cut === v ? "" : "…"}»`;
  return joinP([ARMED_BY_ALIEN, p(shown, shown)], " ");
};
/** Перечень знакомых значений — ключи `BY_WORDS`; равенство перечню источника (`REACTION_BY` маршрута) проверяется
 *  тестом в обе стороны, поэтому второго списка здесь не появляется (Р-1723). */
const armedPhrase = (r: TestRow): Phrase => {
  if (r.armed === undefined) return ARMED_NOT_APPLICABLE;
  if (r.armed.kind === "driver") return joinP([ARMED_BY_PREFIX, ARMED_BY_DRIVER], " ");
  const by = r.armed.by;
  const who = by === undefined ? BY_UNKNOWN : Object.hasOwn(BY_WORDS, by) ? BY_WORDS[by]! : alien(by);
  return joinP([ARMED_BY_PREFIX, who], " ");
};
const RECORDS_LABEL: Phrase = p("записи:", "records:");

const joinP = (parts: readonly Phrase[], sep: string): Phrase => p(parts.map((x) => x.ru).join(sep), parts.map((x) => x.en).join(sep));
/** `П-001 (<время>) — закрыто, остановить покупку, до реакции 12 с` — части, которых у записи нет, не пишутся; «до
 *  реакции … с» — подписями панели «Журнал» (`log.react`, `card.sec`), как в `pult.js` (ревью № 1). */
const recText = (x: Acc1Record): Phrase => {
  const parts = [ACC1_STATUS_LABEL[x.status]];
  if (x.action) parts.push(ACC1_ACTION_LABEL[x.action]);
  if (x.reactSec !== undefined) parts.push(joinP([PULT["log.react"], p(`${x.reactSec}`, `${x.reactSec}`), PULT["card.sec"]], " "));
  // Пометка привязки — последней частью записи, теми же словами, что в «Причинах» (П28; `ATTACHED_BY_RULE` движка).
  if (x.attachedByRule === true) parts.push(ATTACHED_BY_RULE);
  const head = `${x.id} (${x.at}) —`;
  return joinP([p(head, head), joinP(parts, ", ")], " ");
};
/** Записи — через « · », замечания строки — через «; » (`acc1Rows`): граница замечания и записи видна (ревью № 2). */
const recList = (rs: readonly Acc1Record[]): Phrase => joinP([RECORDS_LABEL, joinP(rs.map(recText), " · ")], " ");
/** Запись относится к строке: задан тест — только к нему; иначе — по объекту прогона (ревью К2 № 3). */
const belongs = (x: Acc1Record, r: TestRow) => (x.test !== undefined ? x.test === r.test : x.obj !== undefined && r.objs.includes(x.obj));

/** Строки акта: по одной на тест, в порядке таблицы. Параметры — `Acc1Opts` (известные причины и провенанс одним объектом:
 *  флаг не требует передавать `KNOWN_NOTES` явно — ревью Б5 № 11). */
export function acc1Rows(table: TestTable, records: readonly Acc1Record[] = [], opts: Acc1Opts = {}): Acc1Row[] {
  const known = opts.known ?? KNOWN_NOTES;
  return table.rows.map((r) => {
    const kn = known[r.test];
    const mine = records.filter((x) => belongs(x, r));
    const notes: Phrase[] = [];
    if (kn?.applies(r)) notes.push(kn.note);
    if (mine.length) notes.push(recList(mine));
    return {
      test: r.test,
      kind: TEST_KIND_LABEL[r.kind],
      expected: r.expected,
      fact: r.fact,
      agree: r.agree,
      note: joinP(notes, "; "),
      auto: r.auto,
      violatorDriver: r.driver !== undefined,
      operatorByTest: opts.operatorByTest === true && isOperatorRow(r),
      armedBy: armedPhrase(r),
      run: r.run ?? "",
    };
  });
}

/** Записи, не попавшие ни в одну строку (записи о системе, о другом прогоне), — акт их не теряет (ревью К2 № 3). */
export function acc1Unlinked(table: TestTable, records: readonly Acc1Record[] = []): Acc1Record[] {
  return records.filter((x) => !table.rows.some((r) => belongs(x, r)));
}

const HEAD: Readonly<Record<Acc1Lang, readonly string[]>> = {
  ru: ["№ теста", "Вид", "Ожидание на стенде (MVP, задание v1.1)", "MVP — факт", "MVP — сходится", "Замечание", "Пометки (П5, П7, П26)", "Метка прогона"],
  en: ["Test No.", "Kind", "Expected on the stand (MVP, task v1.1)", "MVP — fact", "MVP — agrees", "Remark", "Marks (П5, П7, П26)", "Run label"],
};
export const ACC1_TITLE: Phrase = p("Акт ACC-1 — таблица тестирования пульта (задание v1.1)", "ACC-1 record — console test table (task v1.1)");
const UNLINKED_LABEL: Phrase = p("Записи без строки теста", "Records not linked to a test row");

const marks = (r: Acc1Row, lang: Acc1Lang): string =>
  [
    ...(r.auto ? [AUTO_LABEL[lang]] : []),
    ...(r.violatorDriver ? [STAND_TEST_KIND_LABEL.violator[lang]] : []),
    ...(r.operatorByTest ? [OPERATOR_BY_TEST_LABEL[lang]] : []),
    // Провенанс взвода — последней пометкой и **у каждой строки**, без условия: его отсутствие и есть то, что скрывает
    // подмену (П26, решение владельца 08.12.2026).
    r.armedBy[lang],
  ].join("; ");
const cells = (r: Acc1Row, lang: Acc1Lang): string[] => [
  r.test,
  r.kind[lang],
  r.expected[lang],
  r.fact[lang],
  AGREE_LABEL[r.agree][lang],
  r.note[lang],
  marks(r, lang),
  r.run,
];

/** Ячейка Markdown акта: `markdownCell` и сверх того одно правило с двумя ветками (ревью П-4.3 № 3, ревью К2 № 1,
 *  Р-1549, Р-1550; проверено рендером GitHub в абзаце и в ячейке таблицы):
 *  - символ, который является разметкой при разборе, гасится ссылкой на символ: `~` → `&#126;` — по CommonMark ссылка на
 *    символ разметкой не бывает, и `~~s~~` из данных показывается буквально; `<span>` её не гасит: тильда в нём
 *    становится пустым зачёркиванием и пропадает из текста;
 *  - символ, который GitHub достраивает после разбора, гасится `<span>`: `:`, `@`, `$`, `#` и точка после `www` — иначе
 *    ссылка на почту, упоминание, эмодзи, формула, ссылка на задачу или PR (`#16`, `owner/repo#9`), `www.`-ссылка
 *    (`http<span>:</span>//`, `m<span>@</span>e.x`, `<span>#</span>16`, `www<span>.</span>e.x`); у `: @ $` обратная
 *    косая не гасит, у точки после `www` гасит, но `<span>` выбран, чтобы в заменах не было косой.
 *  `#` гасится первым: в ссылке на символ `&#126;`, которую ставит замена тильды, тоже есть `#` (ревью К5 № 4).
 *  `GH-N` и голый хэш коммита GitHub тоже делает ссылками — не гасятся, после MVP (STATUS «Открыто»).
 *  Обратной косой в этих заменах нет: правильность не зависит от того, удвоила ли `markdownCell` косую раньше (CodeQL
 *  `js/incomplete-sanitization`, оповещение № 4). `&#126;` и `<span>` — разметка акта, не данные. */
export function acc1MdCell(s: string): string {
  return markdownCell(s)
    .replace(/#/g, "<span>#</span>")
    .replace(/~/g, "&#126;")
    .replace(/(www)\./gi, "$1<span>.</span>")
    .replace(/[:@$]/g, (c) => `<span>${c}</span>`);
}

/** Заголовок акта: `# ` — разметка акта, текст — через ячейку (ревью К2 № 9, ревью К5 № 2). */
export const acc1MdTitle = (s: string): string => `# ${acc1MdCell(s)}`;

/** Ячейка CSV (RFC 4180): всегда в кавычках, кавычка — удвоением; перевод строки — пробел; начало `= + - @` и табуляция,
 *  в том числе после пробелов, — с апострофом, чтобы таблица не приняла текст за формулу (ревью К2 № 10). */
export function acc1CsvCell(s: string): string {
  const flat = s.replace(/[\r\n]+/g, " ");
  const safe = /^\s*[=+\-@]/.test(flat) || flat.startsWith("\t") ? `'${flat}` : flat;
  return `"${safe.replace(/"/g, '""')}"`;
}

const BUILT_LABEL: Phrase = p("Время сборки:", "Built at:");
const LOCAL_LABEL: Phrase = p("местное:", "local:");
/** Время сборки внутри акта (Р-1553, П8): акт без пульта привязан к моменту, на который посчитана таблица (`TestTable.at`).
 *  UTC — до секунды; местное — по часовому поясу процесса стенда (`timeZone` — для теста), со смещением от UTC. Время не
 *  разбирается `Date`; неразборчивое — пишется как есть. */
export function acc1BuiltAt(at: string, lang: Acc1Lang, timeZone?: string): string {
  const d = new Date(at);
  if (!Number.isFinite(d.getTime())) return `${BUILT_LABEL[lang]} ${at}`;
  const utc = d.toISOString().replace(/\.\d{3}Z$/, "Z");
  const local = new Intl.DateTimeFormat(lang === "ru" ? "ru-RU" : "en-US", {
    ...(timeZone !== undefined && { timeZone }),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "shortOffset",
  }).format(d);
  return `${BUILT_LABEL[lang]} ${utc} (UTC) · ${LOCAL_LABEL[lang]} ${local}`;
}

const totalsLine = (t: TestTable, lang: Acc1Lang): string => {
  const s = t.totals;
  return lang === "ru"
    ? `Итого: тестов ${s.tests}, сходится ${s.yes}, не сходится ${s.no}, нет случая ${s.noCase}, не проверено ${s.unchecked}.`
    : `Total: ${s.tests} tests, ${s.yes} agree, ${s.no} do not agree, ${s.noCase} no case, ${s.unchecked} not checked.`;
};

/** Акт ACC-1 в Markdown: заголовок, время сборки, таблица 25 строк, записи без строки теста, итоги, примечание таблицы. */
export function acc1Markdown(table: TestTable, lang: Acc1Lang, records: readonly Acc1Record[] = [], opts: Acc1Opts = {}): string {
  const line = (xs: readonly string[]) => `| ${xs.map(acc1MdCell).join(" | ")} |`;
  const head = HEAD[lang];
  const out = [acc1MdTitle(ACC1_TITLE[lang]), "", acc1MdCell(acc1BuiltAt(table.at, lang)), "", line(head), `|${head.map(() => "---").join("|")}|`];
  for (const r of acc1Rows(table, records, opts)) out.push(line(cells(r, lang)));
  const free = acc1Unlinked(table, records);
  if (free.length) out.push("", acc1MdCell(`${UNLINKED_LABEL[lang]}: ${recList(free)[lang]}`));
  out.push("", acc1MdCell(totalsLine(table, lang)), "", acc1MdCell(TABLE_NOTE[lang]));
  return out.join("\n");
}

function csvWith(sep: "," | ";", table: TestTable, lang: Acc1Lang, records: readonly Acc1Record[], opts: Acc1Opts): string {
  const line = (xs: readonly string[]) => xs.map(acc1CsvCell).join(sep);
  const out = [line(HEAD[lang]), ...acc1Rows(table, records, opts).map((r) => line(cells(r, lang)))];
  const free = acc1Unlinked(table, records);
  if (free.length) out.push(line(["", "", "", "", "", `${UNLINKED_LABEL[lang]}: ${recList(free)[lang]}`, "", ""]));
  // Время сборки — последней строкой, в колонке «Замечание», по образцу записей без теста: первая строка остаётся
  // заголовком колонок (Р-1553, П8; В3 (а)).
  out.push(line(["", "", "", "", "", acc1BuiltAt(table.at, lang), "", ""]));
  return out.join("\r\n") + "\r\n";
}

/** Акт ACC-1 в CSV для машинного чтения: строка заголовка, 25 строк, строка записей без теста (если есть) и строка времени
 *  сборки; разделитель — запятая, без BOM, конец строки — CRLF (RFC 4180). */
export function acc1Csv(table: TestTable, lang: Acc1Lang, records: readonly Acc1Record[] = [], opts: Acc1Opts = {}): string {
  return csvWith(",", table, lang, records, opts);
}

/** Знак порядка байтов UTF-8 (U+FEFF): без него Excel читает файл в кодировке системы и портит кириллицу. Кодом знака, не
 *  литералом — невидимый знак в исходнике теряется при правке (ревью К3 № 2). */
export const UTF8_BOM = String.fromCharCode(0xfeff);

/** Акт ACC-1 в CSV для Excel с русскими настройками (К3, решение владельца 13.11): UTF-8 с BOM, разделитель «;» (так Excel
 *  с русскими настройками делит колонки), остальное — как в `acc1Csv`. Отдавать файлом в UTF-8. */
export function acc1CsvExcel(table: TestTable, lang: Acc1Lang, records: readonly Acc1Record[] = [], opts: Acc1Opts = {}): string {
  return UTF8_BOM + csvWith(";", table, lang, records, opts);
}

/** Выгрузки акта и подписи кнопок для экрана «Отчёт» (кнопки — окно А, П-6.2). */
export const ACC1_EXPORTS = ["md", "csv", "csv_excel"] as const;
export type Acc1Export = (typeof ACC1_EXPORTS)[number];
export const ACC1_EXPORT_LABEL: Readonly<Record<Acc1Export, Phrase>> = {
  md: p("Markdown", "Markdown"),
  csv: p("CSV (машинное чтение)", "CSV (machine-readable)"),
  // «;» Excel делит на колонки только при региональных настройках с «;» (Россия, большая часть Европы) — в en это сказано
  // прямо: при en-US файл ляжет в одну колонку (ревью К3 № 1).
  csv_excel: p("CSV для Excel", "CSV for Excel (semicolon-separated)"),
};

// Режим рассказа (Д15): **любой прогон показывается зрителю связной историей**, а не только два опознанных случая.
//
// Что здесь уже было и чего не хватало. `story.ts` строит рассказ там, где ядро сказало «итог оплаты мне неизвестен»
// (`reserve_hanging`, `settlement_unknown`), и показывает его в «Контроле». Прогон, прошедший нормально, рассказа не
// получал вовсе — а на показе это самый частый прогон. Этот модуль даёт историю **каждому** прогону, а особый случай
// остаётся `storyOf` и входит в неё существенным моментом.
//
// Правила, унаследованные намеренно и не ослабленные:
//   1. **Слова берутся у ленты, а не пишутся заново** (`Interpretation.phrase`, уже парами ru/en). Свой текст на шаг
//      разошёлся бы с лентой при первой правке шага, и зритель читал бы складную неправду — прямой запрет `story.ts`.
//   2. **Приложение ничего не решает за ядро** (инвариант 2): итог прогона берётся из паспорта сюжета и из записей, а не
//      выводится рассуждением. Нет паспорта — нет и заявленного итога, и это сказано словом, а не пустым местом.
//   3. **Данные витрин — данные** (инвариант 5): текст продавца попадает в фразу интерпретатора и выводится как текст.
//
// Чего этот модуль **не** делает: не судит, прошёл ли сюжет. Это работа контролёра (`control.ts`), и у него свой срок
// ожидания. Рассказ показывает ход, а вердикт — рядом, своим полем.
import type { Interpretation, Texts } from "./interpret.js";
import type { Run } from "./control.js";
import { LEGACY_ROLE_HINT, partiesForRef, type PartyCode } from "./parties.js";
import { storyOf, type Story } from "./story.js";
// Подписи рассказа лежат в словаре экрана «Контроль» (`CONTROL`): там же живут подписи блока рассказа `story.*`, и
// разносить родственные подписи по двум словарям значило бы искать их потом в двух местах.
import { CONTROL } from "./phrases.js";

/** Шаг рассказа: что произошло, словами ленты, и кто в этом участвовал. */
export interface RunStoryStep {
  readonly seq: number;
  readonly at: string;
  /** Фраза интерпретатора — пара ru/en; своего текста здесь нет (правило 1). */
  readonly phrase: Texts;
  /** Стадия шага: по ней рассказ делится на главы. */
  readonly stage: Interpretation["stage"];
  /** Участники шага (Д16); нет — у записи нет маршрута (шаг сюжета, строка журнала агента). */
  readonly parties?: readonly PartyCode[];
  /** Шаг — отказ или нарушение: зритель должен видеть, где именно история свернула. */
  readonly kind: Interpretation["kind"];
  /** Код отказа, если он пришёл: без него «что-то пошло не так» нечем подтвердить. Берётся из разбора `who`, где его
   *  ставит интерпретатор, — своего разбора кодов здесь нет. */
  readonly code?: string;
}

export interface RunStory {
  /** Имя сюжета из метки прогона. */
  readonly name: string;
  /** Заголовок: название сюжета из паспорта; паспорта нет — имя метки, и это видно по `known`. */
  readonly title: Texts;
  /** Паспорт найден: у прогона есть заявленный итог и ожидания. Нет — рассказ идёт, но без заявленного итога. */
  readonly known: boolean;
  /** Заявленный итог сюжета из паспорта — чем прогон обязан кончиться. */
  readonly expected?: Texts;
  /** Ход событий: ключевые шаги прогона по порядку ленты. */
  readonly steps: readonly RunStoryStep[];
  /** Особый случай, если ядро его объявило (`storyOf`): существенный момент и чего в ленте не было. */
  readonly special?: Story;
  /** Прогон вёл эмулятор клиента «Авто» — зритель должен знать, что за человека отвечала машина (П5 п. 3). */
  readonly clientAuto: boolean;
  /** Шагов в прогоне всего, включая служебные: по нему видно, сколько рассказ не показывает. */
  readonly recordsTotal: number;
}

/**
 * Рассказ одного прогона.
 *
 * В ход событий идут **ключевые** записи (`level: "key"`): служебные обращения — не рассказ, их место на мониторе. Это
 * то же правило, по которому отбирает `storyOf`, и держится оно тем же полем, а не вторым перечнем шагов.
 *
 * Метка прогона (`run.*`) из шагов исключена: она не событие сделки, а граница нарезки, и в истории читалась бы как
 * первое действие участника.
 */
export function runStory(run: Run): RunStory {
  const steps: RunStoryStep[] = [];
  for (const r of run.items) {
    if (r.level !== "key") continue;
    if (r.stream === "scenario" && r.ref.startsWith(RUN_MARK)) continue;
    // Участники шага: сперва точно — по маршруту обращения или имени события; если маршрута нет, шаг взят из журнала агента
    // («Агент сравнил кандидатов: 7»), и тогда называется хотя бы **действующий**, выведенный из актора записи.
    // Почему это нужно: репетиция показа 24.12.2026 (`П-1`) замерила, что без вывода по актору колонка участников пуста у
    // большинства шагов рассказа — 18 из 26 в сюжете 2, 27 из 42 в сюжете 4. Для `Д16` обещано «видны участники», и
    // зритель вправе видеть их у шага, а не у трети шагов. Точность при этом не выдумывается: по маршруту — все стороны
    // шага, по актору — только тот, кто действует, без домыслов о второй стороне.
    const row = partiesForRef(r.ref);
    const byActor = row ? undefined : LEGACY_ROLE_HINT[r.actor]?.slice(0, 1);
    const parties = row?.parties ?? byActor;
    steps.push({
      seq: r.seq,
      at: r.at,
      phrase: r.phrase,
      stage: r.stage,
      ...(parties?.length && { parties }),
      kind: r.kind,
      ...(r.who?.code !== undefined && { code: r.who.code }),
    });
  }
  const special = storyOf(run.items);
  return {
    name: run.name,
    // Заголовок — из паспорта; его нет, когда метка названа сюжетом, которого мы не знаем. Тогда в заголовке стоит само
    // имя метки на обоих языках: выдумывать название нечем, а прятать прогон нельзя — он был.
    title: run.passport ? run.passport.title : { ru: run.name, en: run.name },
    known: run.passport !== undefined,
    ...(run.passport && { expected: run.passport.outcome.text }),
    steps,
    ...(special && { special }),
    clientAuto: run.clientAuto,
    recordsTotal: run.items.length,
  };
}

/** Метка начала прогона — та же, что режет ленту на прогоны (`splitRuns`). */
const RUN_MARK = "run.";

/** Рассказы всех прогонов ленты, в порядке прогонов. */
export const runStories = (runs: readonly Run[]): readonly RunStory[] => runs.map(runStory);

/**
 * Главы рассказа — шаги, сгруппированные по стадиям, в порядке первого появления стадии. Группировка нужна показу:
 * «Поручение», «Выбор», «Оплата», «Итог» читаются как части истории, а плоский список — как журнал.
 *
 * Стадия не переупорядочивается: если прогон вернулся в прежнюю стадию (повтор после отказа), появится **вторая** глава
 * той же стадии, а не склейка с первой. Склейка переставила бы события во времени, то есть соврала бы о ходе.
 */
export interface RunStoryChapter {
  readonly stage: Interpretation["stage"];
  readonly steps: readonly RunStoryStep[];
}

export function chaptersOf(story: RunStory): readonly RunStoryChapter[] {
  const out: { stage: Interpretation["stage"]; steps: RunStoryStep[] }[] = [];
  for (const s of story.steps) {
    const last = out[out.length - 1];
    if (last && last.stage === s.stage) last.steps.push(s);
    else out.push({ stage: s.stage, steps: [s] });
  }
  return out;
}

/** Ключи словаря рассказа прогона — для показа; сами тексты живут в `phrases.ts` (`LABELS`), здесь их нет. */
export const RUN_STORY_LABELS = ["run_story.title", "run_story.expected", "run_story.unknown", "run_story.auto", "run_story.hidden"] as const;
export type RunStoryLabel = (typeof RUN_STORY_LABELS)[number];

/** Подписи рассказа прогона — из того же словаря, что и прочие тексты показа; экран своих не придумывает. */
export const runStoryLabels = (): Readonly<Record<RunStoryLabel, Texts>> =>
  Object.fromEntries(RUN_STORY_LABELS.map((k) => [k, CONTROL[k]])) as Readonly<Record<RunStoryLabel, Texts>>;

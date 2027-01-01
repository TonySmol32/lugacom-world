import type { Kind, Outfit } from './animals'
import { BUNNY, toWorld, type LevelId } from './level'
import { DECK_Y, KIOSKS, OWL_SPOT, SHOPS } from './fairLayout'

export interface Line {
  me?: boolean
  t: string
}

export interface NpcDef {
  id: string
  level: LevelId
  name: string
  species: string
  kind: Kind
  x: number
  z: number
  color: string
  pitch: number
  face: number // куда смотрит в начале
  lines: Line[]
  outfit?: Outfit
  sleepy?: boolean
  hops?: boolean
  wifi?: boolean
  /** короткие реплики-пузыри над головой: «все обсуждают праздник» */
  chatter?: string[]
  /** прогулка по эллипсу (или туда-обратно, если rx или rz = 0) */
  walk?: { cx: number; cz: number; rx: number; rz: number; w: number; ph: number }
  /** продавец закрытого магазина */
  shop?: boolean
  /** высота, на которой стоит персонаж (если не на земле) */
  y?: number
  /** с какого расстояния можно заговорить (по умолчанию 3.6) */
  range?: number
}

/** Вступительная катсцена: Лугаком выходит из домика, осматривается и говорит */
export const INTRO_LINES: Line[] = [
  { me: true, t: 'Какой прекрасный день!' },
  { me: true, t: 'О нет, кто-то рассыпал по пути пакеты данных!' },
  { me: true, t: 'Нужно постараться собрать как можно больше по пути на ярмарку.' },
]

/** Реплики у компьютера (вместо флажка) */
export const COMPUTER_TOAST = 'Компьютер включён! Сейчас перенесёмся на Ярмарку…'

const bunnyPos = toWorld(BUNNY.s, BUNNY.lat)
const shop = (id: string) => SHOPS.find((s) => s.id === id)!
const kiosk = (id: string) => KIOSKS.find((k) => k.id === id)!

const CLOSED = 'Ярмарка ещё не началась'

/** Персонажи по уровням */
export const NPCS: NpcDef[] = [
  // =================== Лес Интернета (обучение) ===================
  {
    id: 'rabbit',
    level: 'forest',
    name: 'Клик',
    species: 'Зайчик',
    kind: 'rabbit',
    x: bunnyPos.x,
    z: bunnyPos.z,
    color: '#ffc83a',
    pitch: 880,
    face: -0.6,
    hops: true,
    lines: [
      { t: 'Привет, Лугаком! Я Зайчик Клик. Видишь эти платформы? Наверх нужно ПРЫГАТЬ!' },
      { t: 'Жми {JUMP} — и скачи с платформы на платформу. Держи кнопку подольше — прыгнешь выше!' },
      { me: true, t: 'А что там, на самом верху?' },
      { t: 'Компьютер! Включи его — и он перенесёт тебя прямо на Ярмарку Интернет. Давай, ты сможешь!' },
    ],
  },

  // =================== Ярмарка Интернет (хаб) ===================
  // ---- продавцы магазинов: все закрыты ----
  {
    id: 'shop-emoji',
    level: 'fair',
    name: 'Эмодзи',
    species: 'Кошка',
    kind: 'cat',
    x: shop('emoji').keeper.x,
    z: shop('emoji').keeper.z,
    face: shop('emoji').rot,
    color: '#ff9ad2',
    pitch: 700,
    shop: true,
    outfit: { palette: { body: 0xf3a8c8, belly: 0xfff0f6, dark: 0xb5568a }, noBuiltin: true, shirt: 0xffffff, stripe: 0xff5fa8, hat: 'beret', hatCol: 0xff5fa8, bow: 0xff5fa8 },
    chatter: ['Мяу! Скоро праздник!', 'Все смайлики наготове!'],
    lines: [
      { t: 'Привет, Лугаком! Я Кошка Эмодзи — у меня лучшие смайлики в интернете!' },
      { t: `Но лавка пока закрыта. ${CLOSED}, мы ещё развешиваем гирлянды.` },
      { me: true, t: 'А когда она начнётся?' },
      { t: 'Скоро-скоро! Загляни позже — подберём смайлик на любое настроение.' },
    ],
  },
  {
    id: 'shop-bakery',
    level: 'fair',
    name: 'Байт',
    species: 'Медведь',
    kind: 'bear',
    x: shop('bakery').keeper.x,
    z: shop('bakery').keeper.z,
    face: shop('bakery').rot,
    color: '#d4a070',
    pitch: 250,
    sleepy: true,
    shop: true,
    outfit: { noBuiltin: true, apron: 0xffffff, hat: 'chef' },
    chatter: ['Хррр... тесто подходит', 'Булочки-байты скоро!'],
    lines: [
      { t: 'Хррр... ой! Не сплю! Я Медведь Байт, пекарь.' },
      { t: `Пекарня закрыта. ${CLOSED}, а мои булочки не любят ждать — они поднимаются строго к открытию.` },
      { me: true, t: 'Пахнет очень вкусно!' },
      { t: 'Это тесто. Оно ещё не дошло... хррр... Приходи позже.' },
    ],
  },
  {
    id: 'shop-cafe',
    level: 'fair',
    name: 'Вайфай',
    species: 'Сова',
    kind: 'owl',
    x: shop('cafe').keeper.x,
    z: shop('cafe').keeper.z,
    face: shop('cafe').rot,
    color: '#ffd27a',
    pitch: 400,
    wifi: true,
    shop: true,
    outfit: { bow: 0xe0457b, glasses: 0x2b2090 },
    chatter: ['Ухуу! Сигнал отличный!', 'Кофе будет к открытию'],
    lines: [
      { t: 'Ухуу! Добро пожаловать в кафе «Вайфай»! Точнее, почти добро пожаловать.' },
      { t: `Мы закрыты: ${CLOSED.toLowerCase()}. Сигнал здесь — пять палочек из пяти, а вот кофе пока нет.` },
      { me: true, t: 'Ничего, я подожду!' },
      { t: 'Умница. Ухуу! Прогуляйся пока по площади.' },
    ],
  },
  {
    id: 'shop-exchange',
    level: 'fair',
    name: 'Кэш',
    species: 'Кот',
    kind: 'cat',
    x: shop('exchange').keeper.x,
    z: shop('exchange').keeper.z,
    face: shop('exchange').rot,
    color: '#b9a4ff',
    pitch: 620,
    shop: true,
    outfit: { shirt: 0x2fa860, bow: 0xffd84a },
    chatter: ['Мур. Считаю пакеты...', 'Обменник откроется скоро'],
    lines: [
      { t: 'Мяу. Я Кот Кэш, хозяин Обменника пакетов. Помню каждый пакет в этом мире!' },
      { t: `К сожалению, обменник закрыт. ${CLOSED}.` },
      { me: true, t: 'У меня уже {PACKETS} пакетов данных. Можно что-нибудь купить?' },
      { t: 'Пока нельзя. Но не выбрасывай их! Когда мы откроемся, пакеты станут настоящей валютой.' },
      { t: 'Собирай пакеты по всей площади и разбивай ящики — они тоже с данными. Возвращайся на открытие!' },
    ],
  },
  {
    id: 'shop-style',
    level: 'fair',
    name: 'Курсор',
    species: 'Мышь',
    kind: 'mouse',
    x: shop('style').keeper.x,
    z: shop('style').keeper.z,
    face: shop('style').rot,
    color: '#c9a8ff',
    pitch: 900,
    shop: true,
    outfit: { shirt: 0x7a52d6, stripe: 0xffffff, hat: 'beret', hatCol: 0xe0457b, scarf: 0xffd84a },
    chatter: ['Пик-пик! Примерка скоро!', 'Новая коллекция шапок!'],
    lines: [
      { t: 'Пик-пик! Я Мышь Курсор, модельер. Пиксель-Стиль — самая модная лавка на ярмарке!' },
      { t: `Но сейчас мы закрыты. ${CLOSED}, а я ещё не дошил последнюю шапку.` },
      { t: 'Приходи на открытие — подберу для тебя что-нибудь стильное. Енотам идут шарфы!' },
    ],
  },
  {
    id: 'shop-gadgets',
    level: 'fair',
    name: 'Пинг',
    species: 'Лягушка',
    kind: 'frog',
    x: shop('gadgets').keeper.x,
    z: shop('gadgets').keeper.z,
    face: shop('gadgets').rot,
    color: '#7dff6a',
    pitch: 760,
    hops: true,
    shop: true,
    outfit: { shirt: 0xffe14a, hat: 'cap', hatCol: 0x2f6fe0 },
    chatter: ['Пинг! Пинг!', 'Гаджеты греются!'],
    lines: [
      { t: 'Пинг!' },
      { me: true, t: 'Э-э... Понг?' },
      { t: 'Ура! Ты ответил! Тебя слышно за 12 миллисекунд — рекорд площади!' },
      { t: `Я Лягушка Пинг, хозяйка мастерской. Мастерская закрыта: ${CLOSED.toLowerCase()}. Паяльник греется, гаджеты ждут!` },
    ],
  },
  {
    id: 'shop-books',
    level: 'fair',
    name: 'Браузер',
    species: 'Лис',
    kind: 'fox',
    x: shop('books').keeper.x,
    z: shop('books').keeper.z,
    face: shop('books').rot,
    color: '#ff9a4d',
    pitch: 520,
    shop: true,
    outfit: { glasses: 0x3a2314 },
    chatter: ['Все вкладки открыты!', 'Книги ждут открытия'],
    lines: [
      { t: 'Привет, Лугаком! Я Лис Браузер. Тут у меня «Книги-закладки» — каждая ссылка с историей.' },
      { t: `Лавка закрыта: ${CLOSED.toLowerCase()}. Вкладок открыто сто двадцать, а покупателей — ни одного!` },
      { me: true, t: 'Я зайду на открытии.' },
      { t: 'Отлично! Только не забудь закрыть лишние вкладки... то есть двери. Ха-ха!' },
    ],
  },

  // ---- продавцы киосков (тоже ещё не торгуют) ----
  {
    id: 'kiosk-memes',
    level: 'fair',
    name: 'Мем',
    species: 'Мышонок',
    kind: 'mouse',
    x: kiosk('memes').vendor.x,
    z: kiosk('memes').vendor.z,
    face: kiosk('memes').rot,
    color: '#ffb36b',
    pitch: 980,
    shop: true,
    outfit: { palette: { body: 0xe6d6b0, dark: 0x8a7a50 }, shirt: 0xff7a3d, hat: 'cap', hatCol: 0x2b2090, shades: true, glasses: 0x111111 },
    chatter: ['Хи-хи! Свежие мемы!', 'Мем про ярмарку готов'],
    lines: [
      { t: 'Хи-хи! Я Мышонок Мем. Мой киоск пока закрыт — ярмарка ещё не началась.' },
      { t: 'Зато у меня уже есть мем про ярмарку. Он про то, что она ещё не началась!' },
      { me: true, t: 'Ха-ха, смешно!' },
      { t: 'Правда? Тогда я его пока придержу для открытия.' },
    ],
  },
  {
    id: 'kiosk-likes',
    level: 'fair',
    name: 'Лайк',
    species: 'Лягушка',
    kind: 'frog',
    x: kiosk('likes').vendor.x,
    z: kiosk('likes').vendor.z,
    face: kiosk('likes').rot,
    color: '#ff9ac0',
    pitch: 820,
    hops: true,
    shop: true,
    outfit: { palette: { body: 0xff9ac0, belly: 0xffe8f0, dark: 0xc2457a }, shirt: 0xe0457b, hat: 'party', hatCol: 0xe0457b },
    chatter: ['Ква-лайк! Скоро открытие!', 'Ставьте лайки празднику!'],
    lines: [
      { t: 'Ква-лайк! Я Лягушка Лайк. Раздаю лайки всем, кто хорошо прыгает!' },
      { t: `Только киоск пока закрыт. ${CLOSED}, так что лайки выдам позже.` },
      { me: true, t: 'А я неплохо прыгаю!' },
      { t: 'Вижу! Один лайк тебе авансом. 👍 Остальное — на открытии.' },
    ],
  },
  {
    id: 'kiosk-chat',
    level: 'fair',
    name: 'Облако',
    species: 'Медведица',
    kind: 'bear',
    x: kiosk('chat').vendor.x,
    z: kiosk('chat').vendor.z,
    face: kiosk('chat').rot,
    color: '#bcd4ff',
    pitch: 330,
    shop: true,
    outfit: { palette: { body: 0xdfe9f7, belly: 0xffffff, dark: 0x9fb4d6 }, noBuiltin: true, hat: 'sun', hatCol: 0x2fa860, apron: 0x8fe3a0 },
    chatter: ['Чай-чат заварится к открытию', 'Все только о празднике и говорят!'],
    lines: [
      { t: 'Ох, привет! Я Медведица Облако. Храню у себя всё: пирожки, секреты и фото чужих котов.' },
      { t: `Мой «Чат-чай» пока закрыт: ${CLOSED.toLowerCase()}.` },
      { t: 'А пока все только и обсуждают, что будет на празднике. Говорят, салют из пикселей!' },
    ],
  },
  {
    id: 'kiosk-stickers',
    level: 'fair',
    name: 'Логин',
    species: 'Сова',
    kind: 'owl',
    x: kiosk('stickers').vendor.x,
    z: kiosk('stickers').vendor.z,
    face: kiosk('stickers').rot,
    color: '#9fb4ff',
    pitch: 450,
    shop: true,
    outfit: { palette: { body: 0x6f7fb8, belly: 0xe8ecff, dark: 0x3a4478 }, shirt: 0xffd84a, glasses: 0x2b2090, hat: 'beanie', hatCol: 0x7a52d6 },
    chatter: ['Ухуу, стикеры готовы!', 'Ждём открытия'],
    lines: [
      { t: 'Ухуу. Я Сова Логин. Продаю стикеры — наклей на что хочешь, хоть на облако.' },
      { t: `Киоск закрыт. ${CLOSED}, а без открытия — никаких продаж. Таковы правила.` },
      { me: true, t: 'А пароль у ярмарки есть?' },
      { t: 'Конечно! Но я тебе его не скажу. Ухуу!' },
    ],
  },

  // ---- Филин Бубо: хозяин домика на холме, даёт квест (реплики зависят от этапа — см. owlLines) ----
  {
    id: 'owl-boss',
    level: 'fair',
    name: 'Бубо',
    species: 'Филин',
    kind: 'owl',
    x: OWL_SPOT.x,
    z: OWL_SPOT.z,
    y: DECK_Y + 0.62,
    face: 0,
    color: '#ffb347',
    pitch: 300,
    range: 5.8,
    outfit: {
      palette: { body: 0x9b6b43, belly: 0xf3e2c4, dark: 0x4a2c1a },
      scarf: 0xe53935,
      glasses: 0x2b2090,
      hat: 'beanie',
      hatCol: 0x2b2090,
    },
    lines: [],
  },

  // ---- гуляющие по площади ----
  {
    id: 'klik',
    level: 'fair',
    name: 'Клик',
    species: 'Зайчик',
    kind: 'rabbit',
    x: 7,
    z: 0,
    face: Math.PI / 2,
    color: '#ffc83a',
    pitch: 880,
    hops: true,
    walk: { cx: 0, cz: 0, rx: 7, rz: 7, w: 0.17, ph: 0.4 },
    chatter: ['Я прибежал первым!', 'Тут будет салют из пикселей!', 'Скорее бы начало!'],
    lines: [
      { t: 'Лугаком! Ты тоже на праздник? Я прибежал первым, представляешь?' },
      { t: 'Говорят, будет салют из пикселей и конкурс на самый высокий прыжок.' },
      { me: true, t: 'Здорово! А когда начало?' },
      { t: 'Никто не знает точно. Но все уже собрались и обсуждают! А я тут бегаю кругами, чтобы не заснуть от нетерпения.' },
    ],
  },
  {
    id: 'server',
    level: 'fair',
    name: 'Сервер',
    species: 'Пёс',
    kind: 'dog',
    x: 5.4,
    z: 40.4,
    face: -0.6,
    color: '#e0a15c',
    pitch: 300,
    outfit: { shirt: 0x2f6fe0, stripe: 0xffffff, hat: 'cap', hatCol: 0x1c2250, shades: true, glasses: 0x111111 },
    chatter: ['Гав! Всё работает стабильно', 'Аптайм — сто процентов!'],
    lines: [
      { t: 'Гав! Я Пёс Сервер. Охраняю вход на ярмарку. Аптайм — сто процентов, ни одной минуты простоя!' },
      { t: `${CLOSED}, поэтому лавки и киоски закрыты. Но гулять по площади можно!` },
      { me: true, t: 'А чем тут можно заняться?' },
      { t: 'Собирай пакеты данных — они лежат по всей площади. А ещё видишь деревянные ящики? Просто ударь по ящику — хоть вращением, хоть ударом вниз с прыжка — он разлетится, а оттуда посыплются пакеты!' },
    ],
  },
  {
    id: 'domain',
    level: 'fair',
    name: 'Домен',
    species: 'Лис',
    kind: 'fox',
    x: 8.6,
    z: 40.9,
    face: Math.PI,
    color: '#5fe0d0',
    pitch: 480,
    outfit: { palette: { body: 0x2fc7b8, belly: 0xe8fff8, dark: 0x1c3a38 }, noBuiltin: true, hat: 'top', hatCol: 0xffd84a, bow: 0xe0457b, glasses: 0x2b2090 },
    chatter: ['Читаю объявление...', 'Главный приз — золотой пакет!'],
    lines: [
      { t: 'Добрый день! Я Лис Домен. Моё имя знают все — и в адресной строке, и на ярмарке.' },
      { t: 'Вот, читаю объявление: ярмарка скоро откроется. Это уже третий раз за день!' },
      { t: 'Слышал, что главный приз праздника — золотой пакет. Ради такого стоит набрать побольше обычных.' },
    ],
  },
  {
    id: 'traffic',
    level: 'fair',
    name: 'Трафик',
    species: 'Кот',
    kind: 'cat',
    x: -1.8,
    z: -16.5,
    face: 0,
    color: '#7fb0ff',
    pitch: 560,
    walk: { cx: -2.2, cz: -16.5, rx: 0, rz: 7.2, w: 0.42, ph: 0 },
    outfit: { palette: { body: 0x44486a, belly: 0xc9cce8, dark: 0x22243a }, noBuiltin: true, hat: 'beanie', hatCol: 0xff7a3d, shirt: 0x59e0ff, stripe: 0xffffff },
    chatter: ['Бегу! Бегу!', 'Трафик сегодня огромный!'],
    lines: [
      { t: 'Мяу! Не задерживай, я бегу! Трафик сегодня огромный — все спешат на праздник!' },
      { me: true, t: 'Куда ты так торопишься?' },
      { t: 'Занять лучшее место перед сценой! А ярмарка, говорят, ещё даже не началась... ну ничего, я пока потренируюсь в беге.' },
    ],
  },
]

/** Метки диалога Филина: что произойдёт, когда разговор закончится */
export type OwlTag = 'intro' | 'reminder' | 'finish' | 'after'

/** «ключ / ключа / ключей» */
const keysWord = (n: number) => (n === 1 ? 'ключ' : 'ключа')

/** Реплики Филина в зависимости от этапа квеста и собранных ключей.
 *  Где именно лежат ключи — Филин не говорит: их нужно найти самому. */
export function owlLines(stage: number, mask: number): { lines: Line[]; tag: OwlTag } {
  const have = [0, 1, 2].filter((i) => mask & (1 << i)).length
  if (stage <= 0) {
    return {
      tag: 'intro',
      lines: [
        { t: 'Ухуу! Наконец-то гость! Я Филин Бубо. Проходи, не стесняйся.' },
        { t: 'Ярмарка давно должна была начаться, а всё стоит! На открытие нужен торт — а торта-то и нет.' },
        { me: true, t: 'А куда он делся?' },
        { t: 'Я забыл его дома! А мой дом далеко — туда ведёт только тот компьютер, через который ты пришёл на ярмарку. Он включается по паролю...' },
        { t: '...который я тоже забыл. Но вспомнить его можно: для этого нужно найти три волшебных ключа.' },
        { t: 'Они спрятаны где-то на ярмарке и вокруг неё. Где именно — не скажу: сам же и прятал, а теперь не помню! Присматривайся ко всему необычному и загляни в каждый уголок.' },
        { me: true, t: 'Понял! Три ключа — и будет торт!' },
        { t: 'Ухуу, удачи! Как найдёшь все три — возвращайся ко мне.' },
      ],
    }
  }
  if (stage === 1 && have < 3) {
    const left = 3 - have
    return {
      tag: 'reminder',
      lines: [
        { t: have === 0 ? 'Ухуу! Ну что, как успехи? Пока ни одного ключа?' : `Ухуу! Уже ${have} из 3 — молодец! Осталось совсем немного.` },
        { t: `Нужно найти ещё ${left} ${keysWord(left)}. Где они — не подскажу, сам забыл. Смотри внимательно: на ярмарке и вокруг неё много необычного!` },
      ],
    }
  }
  if (stage === 1) {
    return {
      tag: 'finish',
      lines: [
        { t: 'Ухуу! У тебя все три ключа! Дай-ка я на них посмотрю...' },
        { t: 'Так-так... Точно! Теперь я вспомнил пароль! «ВИШНЯ-НА-ТОРТЕ»! Ну конечно!' },
        { t: 'Компьютер, через который ты пришёл на ярмарку, уже проснулся и ждёт тебя. Он перенесёт тебя к моему дому, а там — торт для всей ярмарки.' },
        { me: true, t: 'Ура! Значит, ярмарка скоро откроется!' },
        { t: 'Именно! Только не задерживайся — крем тает!' },
      ],
    }
  }
  return {
    tag: 'after',
    lines: [
      { t: 'Компьютер у входа уже включён — он перенесёт тебя к моему дому. Заходи, когда будешь готов!' },
      { t: 'Торт лежит на кухне. Только не пробуй крем по дороге — он для всех гостей. Ухуу!' },
    ],
  }
}

// =====================================================================
//  Уровень «Тропа Филина»
// =====================================================================
export const TRAIL_INTRO: Line[] = [
  { me: true, t: 'Вот я и на месте! Дом Филина стоит на горе — в самом конце этой тропы.' },
  { me: true, t: 'Нужно добраться туда как можно быстрее. Вперёд!' },
]
export const TRAIL_QUAKE: Line[] = [
  { me: true, t: 'Что это?!' },
  { me: true, t: 'Земля трясётся… Похоже, что-то случилось там, на горе!' },
]
export const TRAIL_CAKE_FOUND: Line[] = [
  { me: true, t: 'Ух ты! Огромный торт… Он висит прямо в воздухе и ещё крутится!' },
  { me: true, t: 'Беру!' },
]
export const TRAIL_CAKE_TAKEN: Line[] = [
  { me: true, t: 'Есть! Торт у меня! Пора возвращаться на ярмарку — там все ждут угощения!' },
]
export const TRAIL_QUAKE2: Line[] = [{ me: true, t: 'Опять землетрясение?! Скорее на улицу!' }]
export const TRAIL_SKY: Line[] = [
  { me: true, t: 'Что это там в небе?! Огромный фиолетовый вирус!' },
  { me: true, t: 'Он летит в сторону деревни…' },
]
export const TRAIL_MINIS: Line[] = [
  { me: true, t: 'А это ещё кто?! Мини-вирусы!' },
  { me: true, t: 'Нужно срочно вернуться в деревню! Но сначала — разобраться с ними.' },
]

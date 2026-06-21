export type GrowthLevel = {
  level: number
  name: string
  minPoints: number
  description: string
  title: string
  motto: string
  unlockMessage: string
  accent: string
  imagePrompt: string
}

export const GROWTH_LEVELS: GrowthLevel[] = [
  {
    level: 1,
    name: '蚂蚁学徒',
    minPoints: 0,
    description: '认真搬运每一点知识，今天学一点，明天就更厉害一点。',
    title: '知识搬运员',
    motto: '小步前进，也很了不起。',
    unlockMessage: '第一位昆虫伙伴来啦，从今天开始认真积累知识。',
    accent: '#b45309',
    imagePrompt:
      'cute cartoon ant student character, carrying a tiny school backpack, holding a pencil and math notebook, standing on fresh green grass, bright warm color palette, children education illustration, clean background, friendly, high quality, soft light, storybook style',
  },
  {
    level: 2,
    name: '瓢虫观察员',
    minPoints: 20,
    description: '会认真发现错误，也会慢慢改正错误。',
    title: '细心侦察兵',
    motto: '每一次发现错误，都是进步开始。',
    unlockMessage: '你变得更细心了，瓢虫观察员正式加入图鉴。',
    accent: '#dc2626',
    imagePrompt:
      'cute cartoon ladybug child character with red shell and black spots, holding a magnifying glass and a math worksheet, standing beside leaves and flowers, bright cheerful colors, children education illustration, clean background, storybook style, high quality',
  },
  {
    level: 3,
    name: '蜜蜂采蜜员',
    minPoints: 50,
    description: '像采蜜一样收集知识，把每一次练习都变成甜甜的进步。',
    title: '勤劳采蜜家',
    motto: '一点点积累，会酿出甜甜的成长。',
    unlockMessage: '勤劳的蜜蜂伙伴被你解锁啦，继续采集成长能量。',
    accent: '#f59e0b',
    imagePrompt:
      'cute cartoon bee student character, holding a honey jar and workbook, smiling sunshine expression, yellow themed children illustration, clean background, warm and lively, education app hero image, high quality, storybook style',
  },
  {
    level: 4,
    name: '蝴蝶探索家',
    minPoints: 90,
    description: '愿意尝试新题目，在变化里找到自己的方法。',
    title: '冒险探索者',
    motto: '敢尝试新题目，就是勇敢的小探索家。',
    unlockMessage: '蝴蝶探索家为你展开翅膀，新的冒险开始了。',
    accent: '#db2777',
    imagePrompt:
      'cute cartoon butterfly explorer character, colorful wings, holding a treasure map and math flashcard, flying in a flower garden, dreamy pastel palette, children education illustration, clean background, high quality',
  },
  {
    level: 5,
    name: '螳螂小队长',
    minPoints: 140,
    description: '开始学会安排练习节奏，变得更有条理。',
    title: '节奏指挥官',
    motto: '会安排，会坚持，就会更稳。',
    unlockMessage: '螳螂小队长已报到，你的成长节奏更有条理了。',
    accent: '#16a34a',
    imagePrompt:
      'cute cartoon mantis leader character, wearing a small cape and badge, holding a checklist board, green themed friendly illustration, not scary, children education style, clean background, high quality',
  },
  {
    level: 6,
    name: '萤火虫发光者',
    minPoints: 200,
    description: '每坚持一天，都会发出一点更亮的光。',
    title: '夜光坚持者',
    motto: '坚持一点点，就会亮一点点。',
    unlockMessage: '萤火虫为你点亮夜空，你的坚持正在发光。',
    accent: '#65a30d',
    imagePrompt:
      'cute cartoon firefly child character, glowing tail, holding a glowing study notebook, warm night garden background, magical but simple, children growth illustration, soft glow, clean composition, high quality',
  },
  {
    level: 7,
    name: '蜻蜓巡逻员',
    minPoints: 280,
    description: '已经能快速发现题目里的关键信息，越来越敏捷。',
    title: '敏捷巡逻官',
    motto: '眼睛更快，思路更清楚。',
    unlockMessage: '蜻蜓巡逻员加入队伍，你已经越来越敏捷了。',
    accent: '#0891b2',
    imagePrompt:
      'cute cartoon dragonfly patrol character, transparent wings, holding a tiny telescope and record board, blue sky and pond side scene, refreshing clean children illustration, education theme, high quality',
  },
  {
    level: 8,
    name: '独角仙勇士',
    minPoints: 380,
    description: '遇到难题也不轻易退缩，敢挑战更复杂的题目。',
    title: '挑战勇士',
    motto: '难题不可怕，勇敢面对就会更强。',
    unlockMessage: '独角仙勇士已被你唤醒，难题也挡不住你。',
    accent: '#166534',
    imagePrompt:
      'cute cartoon rhinoceros beetle hero character, shiny shell, wearing a brave cape and medal, confident pose, forest green and gold accents, children education illustration, strong but adorable, high quality',
  },
  {
    level: 9,
    name: '七星甲虫守护者',
    minPoints: 500,
    description: '不仅自己进步，还能守护自己的知识宝藏。',
    title: '知识守护者',
    motto: '把努力留下来，就是最好的宝藏。',
    unlockMessage: '七星甲虫守护者降临，你已经拥有满满的知识宝藏。',
    accent: '#7f1d1d',
    imagePrompt:
      'cute cartoon seven star beetle guardian character, holding a star badge and knowledge treasure box, bright noble but friendly tone, children growth illustration, clean background, high quality',
  },
  {
    level: 10,
    name: '昆虫王国大师',
    minPoints: 650,
    description: '坚持打卡、认真练习、不断改错，终于成为昆虫王国里的成长大师。',
    title: '王国冠军',
    motto: '坚持到底的你，就是今天最闪亮的成长大师。',
    unlockMessage: '恭喜你成为昆虫王国大师，整座图鉴都为你欢呼。',
    accent: '#7c3aed',
    imagePrompt:
      'cute cartoon insect kingdom master character, crowned with leaves and stars, champion pose, colorful garden throne, bright celebratory children education illustration, premium hero artwork, clean background, high quality',
  },
]

export function getGrowthLevel(points: number) {
  let current = GROWTH_LEVELS[0]
  for (const level of GROWTH_LEVELS) {
    if (points >= level.minPoints) current = level
  }
  return current
}

export function getNextGrowthLevel(points: number) {
  return GROWTH_LEVELS.find((level) => level.minPoints > points) ?? null
}

const GROWTH_IMAGE_BASE: Record<number, string> = {
  1: '/growth/lv1',
  2: '/growth/lv2',
  3: '/growth/lv3',
  4: '/growth/lv4',
  5: '/growth/lv5',
  6: '/growth/lv6',
  7: '/growth/lv7',
  8: '/growth/lv8',
  9: '/growth/lv9',
  10: '/growth/lv10',
}

export function getGrowthImage(level: GrowthLevel, imageSize = 'portrait_4_3') {
  const base = GROWTH_IMAGE_BASE[level.level] ?? '/growth/lv1'
  return imageSize.includes('square') ? `${base}-square.png` : `${base}-portrait.png`
}

export function growthReasonLabel(reason: string) {
  if (reason === 'checkin') return '今日打卡'
  if (reason === 'practice_correct') return '答对题目'
  if (reason === 'practice_complete') return '完成练习'
  return '成长积分'
}

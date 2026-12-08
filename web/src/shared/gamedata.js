// Item, recipe, building and enemy definitions shared by server and client.

export const ITEMS = {
  wood: { name: { en: 'Wood', ar: 'خشب' }, glyph: '🪵', kind: 'material', stack: 60 },
  stone: { name: { en: 'Stone', ar: 'حجر' }, glyph: '🪨', kind: 'material', stack: 60 },
  metal: { name: { en: 'Scrap Metal', ar: 'معدن خردة' }, glyph: '⚙️', kind: 'material', stack: 40 },
  cloth: { name: { en: 'Cloth', ar: 'قماش' }, glyph: '🧵', kind: 'material', stack: 40 },
  herb: { name: { en: 'Herbs', ar: 'أعشاب' }, glyph: '🌿', kind: 'material', stack: 30 },
  crystal: { name: { en: 'Crystal Shard', ar: 'شظية كريستال' }, glyph: '💎', kind: 'material', stack: 20 },
  berries: { name: { en: 'Berries', ar: 'توت' }, glyph: '🫐', kind: 'food', stack: 20, food: 14, thirst: 4 },
  canned: { name: { en: 'Canned Food', ar: 'طعام معلّب' }, glyph: '🥫', kind: 'food', stack: 15, food: 38, thirst: 6 },
  rawmeat: { name: { en: 'Raw Meat', ar: 'لحم نيء' }, glyph: '🥩', kind: 'food', stack: 10, food: 16, health: -8 },
  cooked: { name: { en: 'Cooked Meat', ar: 'لحم مشوي' }, glyph: '🍖', kind: 'food', stack: 10, food: 46, health: 8 },
  water: { name: { en: 'Water Bottle', ar: 'زجاجة ماء' }, glyph: '💧', kind: 'drink', stack: 10, thirst: 48 },
  medkit: { name: { en: 'Medkit', ar: 'حقيبة إسعاف' }, glyph: '🩹', kind: 'medicine', stack: 5, health: 55 },
  bandage: { name: { en: 'Bandage', ar: 'ضمادة' }, glyph: '🧻', kind: 'medicine', stack: 10, health: 22 },

  axe: { name: { en: 'Axe', ar: 'فأس' }, glyph: '🪓', kind: 'weapon', stack: 1, dmg: 24, reach: 2.7, durability: 140, tool: 'wood', cooldown: 0.65 },
  knife: { name: { en: 'Knife', ar: 'سكين' }, glyph: '🔪', kind: 'weapon', stack: 1, dmg: 17, reach: 2.0, durability: 180, cooldown: 0.4 },
  spear: { name: { en: 'Spear', ar: 'رمح' }, glyph: '🔱', kind: 'weapon', stack: 1, dmg: 35, reach: 3.3, durability: 110, cooldown: 0.8 },
  pickaxe: { name: { en: 'Pickaxe', ar: 'معول' }, glyph: '⛏️', kind: 'weapon', stack: 1, dmg: 20, reach: 2.6, durability: 160, tool: 'stone', cooldown: 0.7 },
  bow: { name: { en: 'Bow', ar: 'قوس' }, glyph: '🏹', kind: 'weapon', stack: 1, dmg: 32, ranged: true, range: 48, ammo: 'arrow', durability: 90, cooldown: 0.9 },
  arrow: { name: { en: 'Arrow', ar: 'سهم' }, glyph: '➶', kind: 'ammo', stack: 60 },
  rifle: { name: { en: 'Rifle', ar: 'بندقية' }, glyph: '🔫', kind: 'weapon', stack: 1, dmg: 58, ranged: true, range: 130, ammo: 'ammo762', mag: 8, reload: 2.1, durability: 420, cooldown: 0.28 },
  ammo762: { name: { en: '7.62 Ammo', ar: 'ذخيرة 7.62' }, glyph: '📦', kind: 'ammo', stack: 90 },
  torch: { name: { en: 'Torch', ar: 'مشعل' }, glyph: '🔥', kind: 'tool', stack: 1, durability: 300, light: true },
};

export const EQUIP_SLOTS = ['weapon', 'light'];

/** Loot tables for harvesting a resource node. */
export const NODE_LOOT = {
  tree: [{ id: 'wood', min: 2, max: 4 }],
  rock: [
    { id: 'stone', min: 2, max: 4 },
    { id: 'metal', min: 1, max: 1, chance: 0.22 },
  ],
  scrap: [
    { id: 'metal', min: 1, max: 3 },
    { id: 'cloth', min: 1, max: 1, chance: 0.35 },
  ],
  bush: [
    { id: 'berries', min: 1, max: 3 },
    { id: 'herb', min: 1, max: 2, chance: 0.45 },
    { id: 'cloth', min: 1, max: 1, chance: 0.3 },
  ],
  crate: [
    { id: 'medkit', min: 1, max: 1, chance: 0.5 },
    { id: 'canned', min: 1, max: 2, chance: 0.55 },
    { id: 'ammo762', min: 4, max: 10, chance: 0.4 },
    { id: 'arrow', min: 3, max: 8, chance: 0.4 },
    { id: 'bandage', min: 1, max: 2, chance: 0.45 },
  ],
  crystal: [
    { id: 'crystal', min: 1, max: 2 },
    { id: 'metal', min: 1, max: 2, chance: 0.5 },
  ],
};

export const NODE_LABEL = {
  tree: { en: 'Tree', ar: 'شجرة' },
  rock: { en: 'Rock', ar: 'صخرة' },
  scrap: { en: 'Wreckage', ar: 'حطام' },
  bush: { en: 'Bush', ar: 'شجيرة' },
  crate: { en: 'Supply Crate', ar: 'صندوق إمداد' },
  crystal: { en: 'Crystal Vein', ar: 'عرق كريستال' },
};

export const RECIPES = [
  { id: 'axe', out: { id: 'axe', qty: 1 }, cost: { wood: 3, stone: 2 } },
  { id: 'knife', out: { id: 'knife', qty: 1 }, cost: { wood: 1, metal: 2 } },
  { id: 'pickaxe', out: { id: 'pickaxe', qty: 1 }, cost: { wood: 3, metal: 2 } },
  { id: 'spear', out: { id: 'spear', qty: 1 }, cost: { wood: 4, metal: 1 } },
  { id: 'bow', out: { id: 'bow', qty: 1 }, cost: { wood: 5, cloth: 3 } },
  { id: 'arrow', out: { id: 'arrow', qty: 5 }, cost: { wood: 2, stone: 1 } },
  { id: 'torch', out: { id: 'torch', qty: 1 }, cost: { wood: 2, cloth: 1 } },
  { id: 'bandage', out: { id: 'bandage', qty: 2 }, cost: { cloth: 2, herb: 1 } },
  { id: 'medkit', out: { id: 'medkit', qty: 1 }, cost: { cloth: 3, herb: 2, metal: 1 } },
  { id: 'water', out: { id: 'water', qty: 1 }, cost: { metal: 1, crystal: 1 } },
  { id: 'cooked', out: { id: 'cooked', qty: 1 }, cost: { rawmeat: 1 }, station: 'campfire' },
  { id: 'rifle', out: { id: 'rifle', qty: 1 }, cost: { metal: 8, wood: 4, cloth: 2 }, station: 'bench' },
  { id: 'ammo762', out: { id: 'ammo762', qty: 8 }, cost: { metal: 4, stone: 2 }, station: 'bench' },
  { id: 'campfire', out: { id: 'campfire', qty: 1 }, build: 'campfire', cost: { wood: 6, stone: 4 } },
  { id: 'storage_box', out: { id: 'storage_box', qty: 1 }, build: 'storage_box', cost: { wood: 8, metal: 2 } },
  { id: 'wall', out: { id: 'wall', qty: 1 }, build: 'wall', cost: { wood: 6, stone: 3 } },
  { id: 'door', out: { id: 'door', qty: 1 }, build: 'door', cost: { wood: 5, metal: 3 } },
  { id: 'shelter', out: { id: 'shelter', qty: 1 }, build: 'shelter', cost: { wood: 20, stone: 10, cloth: 6 } },
  { id: 'bench', out: { id: 'bench', qty: 1 }, build: 'bench', cost: { wood: 8, stone: 4 } },
];

export const BUILDINGS = {
  campfire: {
    name: { en: 'Campfire', ar: 'نار مخيّم' },
    radius: 1.6,
    hp: 120,
    light: 9,
    heat: 7,
    station: 'campfire',
    interact: { en: 'Warm up / cook', ar: 'تدفئة / طهي' },
  },
  storage_box: {
    name: { en: 'Storage Box', ar: 'صندوق تخزين' },
    radius: 1.2,
    hp: 200,
    station: 'storage',
    interact: { en: 'Open storage', ar: 'فتح التخزين' },
  },
  wall: { name: { en: 'Defensive Wall', ar: 'جدار دفاعي' }, radius: 1.9, hp: 400, solid: true },
  door: {
    name: { en: 'Door', ar: 'باب' },
    radius: 1.4,
    hp: 260,
    solid: true,
    interact: { en: 'Open / close', ar: 'فتح / إغلاق' },
  },
  shelter: {
    name: { en: 'Shelter', ar: 'مأوى' },
    radius: 3.4,
    hp: 700,
    solid: true,
    heat: 4,
    interact: { en: 'Sleep', ar: 'نوم' },
  },
  bench: {
    name: { en: 'Crafting Bench', ar: 'طاولة صناعة' },
    radius: 1.6,
    hp: 240,
    station: 'bench',
    interact: { en: 'Use bench', ar: 'استخدام الطاولة' },
  },
};

export const ENEMIES = {
  wolf: {
    name: { en: 'Wild Wolf', ar: 'ذئب بري' },
    hp: 60,
    speed: 5.4,
    dmg: 9,
    detect: 26,
    attackRange: 2.4,
    cooldown: 1.1,
    scale: 1,
    loot: [{ id: 'rawmeat', min: 1, max: 2 }],
  },
  zombie: {
    name: { en: 'Infected', ar: 'مصاب' },
    hp: 90,
    speed: 2.5,
    dmg: 14,
    detect: 30,
    attackRange: 2.2,
    cooldown: 1.4,
    scale: 1,
    loot: [{ id: 'cloth', min: 1, max: 2, chance: 0.6 }],
  },
  soldier: {
    name: { en: 'Raider', ar: 'غزاة' },
    hp: 120,
    speed: 3.6,
    dmg: 17,
    detect: 40,
    attackRange: 2.6,
    cooldown: 1.2,
    scale: 1.05,
    loot: [
      { id: 'ammo762', min: 2, max: 6, chance: 0.7 },
      { id: 'metal', min: 1, max: 2 },
    ],
  },
  bear: {
    name: { en: 'Bear', ar: 'دب' },
    hp: 180,
    speed: 5.0,
    dmg: 22,
    detect: 24,
    attackRange: 2.8,
    cooldown: 1.6,
    scale: 1.35,
    loot: [{ id: 'rawmeat', min: 2, max: 4 }],
  },
};

export const AVATARS = ['#d97757', '#6fa8dc', '#8fd18f', '#d8b45a', '#b6a0e0', '#e0a0b6'];

export const CHARACTERS = [
  { id: 'scout', name: { en: 'Scout', ar: 'الكشّاف' }, skin: '#c98d63', hair: '#2b2118', shirt: '#4d5a3a', pants: '#33342b', bonus: 'stamina' },
  { id: 'engineer', name: { en: 'Engineer', ar: 'المهندس' }, skin: '#e0b08a', hair: '#5a3b22', shirt: '#7a5a2e', pants: '#2c3038', bonus: 'build' },
  { id: 'medic', name: { en: 'Medic', ar: 'المسعف' }, skin: '#8d5a3c', hair: '#151210', shirt: '#8a8d93', pants: '#3a3f47', bonus: 'heal' },
  { id: 'hunter', name: { en: 'Hunter', ar: 'الصيّاد' }, skin: '#b57c52', hair: '#3d2a1a', shirt: '#3d4a44', pants: '#2a2a26', bonus: 'damage' },
];

export function itemName(id, lang) {
  const it = ITEMS[id];
  return it ? it.name[lang] || it.name.en : id;
}

export function buildingName(id, lang) {
  const b = BUILDINGS[id];
  return b ? b.name[lang] || b.name.en : id;
}

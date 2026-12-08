export type Lang = 'en' | 'ar';

const dict: Record<string, { en: string; ar: string }> = {
  title: { en: 'ASHFALL', ar: 'الرماد' },
  subtitle: { en: 'Survive together', ar: 'انجُ مع الآخرين' },
  create_room: { en: 'Create Room', ar: 'إنشاء غرفة' },
  join_room: { en: 'Join Room', ar: 'الانضمام لغرفة' },
  settings: { en: 'Settings', ar: 'الإعدادات' },
  back: { en: 'Back', ar: 'رجوع' },
  your_name: { en: 'Your Name', ar: 'اسمك' },
  avatar_color: { en: 'Avatar Colour', ar: 'لون الرمز' },
  create: { en: 'Create', ar: 'إنشاء' },
  join: { en: 'Join', ar: 'انضمام' },
  room_code: { en: 'Room Code', ar: 'رمز الغرفة' },
  enter_code: { en: 'Enter the 5-character code', ar: 'أدخل الرمز المكوّن من 5 أحرف' },
  invite_link: { en: 'Invite Link', ar: 'رابط الدعوة' },
  copy: { en: 'Copy', ar: 'نسخ' },
  copied: { en: 'Copied', ar: 'تم النسخ' },
  players: { en: 'Players', ar: 'اللاعبون' },
  empty_slot: { en: 'Empty slot', ar: 'مقعد فارغ' },
  ready: { en: 'Ready', ar: 'جاهز' },
  not_ready: { en: 'Not Ready', ar: 'غير جاهز' },
  start_game: { en: 'Start Game', ar: 'بدء اللعبة' },
  leave: { en: 'Leave', ar: 'مغادرة' },
  host: { en: 'Host', ar: 'المضيف' },
  offline: { en: 'Offline', ar: 'غير متصل' },
  choose_survivor: { en: 'Choose Survivor', ar: 'اختر الناجي' },
  waiting_host: { en: 'Waiting for the host to start…', ar: 'بانتظار المضيف لبدء اللعبة…' },
  need_players: { en: 'The host needs at least 2 players.', ar: 'يحتاج المضيف إلى لاعبين على الأقل.' },
  loading: { en: 'Entering the wasteland', ar: 'دخول الأرض القاحلة' },

  health: { en: 'Health', ar: 'الصحة' },
  hunger: { en: 'Hunger', ar: 'الجوع' },
  thirst: { en: 'Thirst', ar: 'العطش' },
  stamina: { en: 'Stamina', ar: 'الطاقة' },
  temp: { en: 'Temperature', ar: 'درجة الحرارة' },
  inventory: { en: 'Inventory', ar: 'الحقيبة' },
  crafting: { en: 'Crafting', ar: 'الصناعة' },
  building: { en: 'Building', ar: 'البناء' },
  pause: { en: 'Paused', ar: 'متوقف' },
  resume: { en: 'Resume', ar: 'متابعة' },
  main_menu: { en: 'Main Menu', ar: 'القائمة الرئيسية' },
  game_over: { en: 'You Died', ar: 'لقد مت' },
  respawn_in: { en: 'Respawning in', ar: 'الإحياء بعد' },
  seconds: { en: 's', ar: 'ث' },
  survivors_online: { en: 'Survivors online', ar: 'ناجون متصلون' }, 

  use: { en: 'Use', ar: 'استخدام' },
  equip: { en: 'Equip', ar: 'تجهيز' },
  unequip: { en: 'Unequip', ar: 'نزع' },
  drop: { en: 'Give to nearby player', ar: 'إعطاء لاعب قريب' },
  store: { en: 'Store', ar: 'تخزين' },
  take: { en: 'Take', ar: 'أخذ' },
  close: { en: 'Close', ar: 'إغلاق' },
  weapon: { en: 'Weapon', ar: 'سلاح' },
  light: { en: 'Light', ar: 'إضاءة' },
  durability: { en: 'Durability', ar: 'المتانة' },
  empty: { en: 'Empty', ar: 'فارغ' },
  storage: { en: 'Storage', ar: 'التخزين' },
  craft: { en: 'Craft', ar: 'صناعة' },
  requires: { en: 'Requires', ar: 'يتطلب' },
  nearby: { en: 'nearby', ar: 'قريب' },
  place: { en: 'Place', ar: 'تثبيت' },
  rotate: { en: 'Rotate', ar: 'تدوير' },
  cancel: { en: 'Cancel', ar: 'إلغاء' },
  build_hint: { en: 'Click / tap to place · R rotates · ESC cancels', ar: 'انقر للتثبيت · R للتدوير · ESC للإلغاء' },

  graphics: { en: 'Graphics', ar: 'الرسوميات' },
  low: { en: 'Low', ar: 'منخفض' },
  medium: { en: 'Medium', ar: 'متوسط' },
  high: { en: 'High', ar: 'عالي' },
  shadows: { en: 'Shadows', ar: 'الظلال' },
  master: { en: 'Master Volume', ar: 'الصوت العام' },
  sfx: { en: 'Effects Volume', ar: 'المؤثرات' },
  ambience: { en: 'Ambience Volume', ar: 'المحيط الصوتي' },
  language: { en: 'Language', ar: 'اللغة' },
  invert_look: { en: 'Invert Look', ar: 'عكس النظر' },
  sensitivity: { en: 'Look Sensitivity', ar: 'حساسية النظر' },
  apply: { en: 'Apply', ar: 'تطبيق' },

  gather: { en: 'Harvest', ar: 'جمع' },
  open: { en: 'Open', ar: 'فتح' },
  drink: { en: 'Drink water', ar: 'شرب الماء' },
  give: { en: 'Give item', ar: 'إعطاء غرض' },
  interact: { en: 'Interact', ar: 'تفاعل' },
  reload: { en: 'Reload', ar: 'تعبئة' },
  attack: { en: 'Attack', ar: 'هجوم' },
  jump: { en: 'Jump', ar: 'قفز' },
  sprint: { en: 'Sprint', ar: 'عدو' },
  crouch: { en: 'Crouch', ar: 'انخفاض' },

  night: { en: 'Night', ar: 'ليل' },
  dawn: { en: 'Dawn', ar: 'فجر' },
  day: { en: 'Day', ar: 'نهار' },
  dusk: { en: 'Dusk', ar: 'غروب' },
  clear: { en: 'Clear', ar: 'صافٍ' },
  rain: { en: 'Rain', ar: 'مطر' },
  storm: { en: 'Thunderstorm', ar: 'عاصفة رعدية' },
  day_label: { en: 'Day', ar: 'يوم' },
  ping: { en: 'Ping', ar: 'الاستجابة' },
  fps: { en: 'FPS', ar: 'إ.ث' },
  chat_hint: { en: 'Enter to chat', ar: 'Enter للدردشة' },
  room_closed: { en: 'Connection closed', ar: 'انقطع الاتصال' },
  reconnecting: { en: 'Reconnecting…', ar: 'إعادة الاتصال…' },
  conn_lost: { en: 'Lost connection to the host server.', ar: 'انقطع الاتصال بخادم الغرفة.' },
  players_count: { en: 'players', ar: 'لاعبين' },
  you: { en: 'You', ar: 'أنت' },
  kills: { en: 'Kills', ar: 'القتلات' },
  controls_hint: { en: 'WASD / arrows move · Mouse turns the camera (click to capture, drag to look) · Wheel or 1-6 quick slot · LMB attack · E interact / pick up · Q swap hands · G drop · Shift+G throw · I inventory · C craft · Space jump · Shift sprint · ESC pause', ar: 'WASD أو الأسهم للحركة · الفأرة لتدوير الكاميرا (انقر لالتقاط المؤشر، أو اسحب) · العجلة أو 1-6 للخانة السريعة · زر أيسر للهجوم · E للتفاعل والتقاط · Q لتبديل اليدين · G لإسقاط · Shift+G للرمي · I للحقيبة · C للصناعة · مسافة للقفز · Shift للعدو · ESC للإيقاف' },
  touch_hint: { en: 'Left stick moves · drag the screen to look', ar: 'المقبض الأيسر للحركة · اسحب الشاشة للنظر' },
  pickup: { en: 'Pick up', ar: 'التقاط' },
  place_item: { en: 'Place on ground', ar: 'وضع على الأرض' },
  throw_item: { en: 'Throw', ar: 'رمي' },
  equip_right: { en: 'Right hand', ar: 'اليد اليمنى' },
  equip_left: { en: 'Left hand', ar: 'اليد اليسرى' },
  swap_hands: { en: 'Swap hands', ar: 'تبديل اليدين' },
  hands: { en: 'Hands', ar: 'اليدان' },
  weight: { en: 'Weight', ar: 'الوزن' },
  size: { en: 'Size', ar: 'الحجم' },
  kind: { en: 'Type', ar: 'النوع' },
  actions: { en: 'Actions', ar: 'الإجراءات' },
  quick_slots: { en: 'Quick slots: wheel or 1-6', ar: 'خانات سريعة: عجلة الفأرة أو 1-6' },
  need_more: { en: 'Missing', ar: 'ناقص' },
  result: { en: 'Result', ar: 'الناتج' },
  drop_ground: { en: 'Drop', ar: 'إسقاط' },
  tool_bonus: { en: 'Tool bonus: +1 wood', ar: 'ميزة الأداة: +1 خشب' },
  storage_full: { en: 'Storage is full', ar: 'التخزين ممتلئ' },
  inv_full: { en: 'Inventory is full', ar: 'الحقيبة ممتلئة' },
};

export class I18n {
  lang: Lang = 'en';
  constructor() {
    const saved = (typeof localStorage !== 'undefined' && localStorage.getItem('ashfall_lang')) as Lang | null;
    if (saved === 'ar' || saved === 'en') this.lang = saved;
  }
  t(key: string): string {
    const entry = dict[key];
    if (!entry) return key;
    return entry[this.lang] || entry.en;
  }
  set(lang: Lang) {
    this.lang = lang;
    try { localStorage.setItem('ashfall_lang', lang); } catch { /* private mode */ }
    document.documentElement.lang = lang;
    document.body.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }
  get rtl() { return this.lang === 'ar'; }
}

export const i18n = new I18n();
export const t = (key: string) => i18n.t(key);

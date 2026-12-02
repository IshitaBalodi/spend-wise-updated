import type { Account } from '../schemas/phase1';
import type { IncomeSourceType, TransactionType } from '../schemas/finance';
import { addDaysIso, getTodayIso } from './financeMath';

export interface ParsedVoiceFieldsMeta {
  amount: boolean;
  category: boolean;
  account: boolean;
  toAccount: boolean;
  date: boolean;
  type: boolean;
}

export interface ParsedVoiceTransaction {
  transcript: string;
  amount: number | null;
  type: TransactionType;
  category: string;
  sourceType: IncomeSourceType | '';
  merchant: string;
  accountId: string;
  toAccountId: string;
  date: string;
  dateLabel: string;
  note: string;
  confidence: 'high' | 'medium' | 'low';
  matchedFields: ParsedVoiceFieldsMeta;
}

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

const NUMBER_UNITS: Record<string, number> = {
  // Romanized Hindi & English
  ek: 1,
  one: 1,
  do: 2,
  two: 2,
  teen: 3,
  three: 3,
  chaar: 4,
  char: 4,
  four: 4,
  paanch: 5,
  panch: 5,
  five: 5,
  chhe: 6,
  che: 6,
  chhah: 6,
  six: 6,
  saat: 7,
  sat: 7,
  seven: 7,
  aath: 8,
  ath: 8,
  eight: 8,
  nau: 9,
  nine: 9,
  das: 10,
  ten: 10,
  gyarah: 11,
  eleven: 11,
  barah: 12,
  twelve: 12,
  terah: 13,
  thirteen: 13,
  chaudah: 14,
  fourteen: 14,
  pandrah: 15,
  fifteen: 15,
  solah: 16,
  sixteen: 16,
  satrah: 17,
  seventeen: 17,
  atharah: 18,
  eighteen: 18,
  unnis: 19,
  nineteen: 19,
  bees: 20,
  bis: 20,
  twenty: 20,
  ikkis: 21,
  bais: 22,
  teis: 23,
  chaubis: 24,
  pachees: 25,
  pachis: 25,
  tees: 30,
  thirty: 30,
  paitis: 35,
  paintis: 35,
  chalis: 40,
  chaalis: 40,
  forty: 40,
  paintalis: 45,
  pachaas: 50,
  pachas: 50,
  fifty: 50,
  pachpan: 55,
  saath: 60,
  sath: 60,
  sixty: 60,
  paisath: 65,
  sattar: 70,
  seventy: 70,
  pachhattar: 75,
  assi: 80,
  eighty: 80,
  pachasi: 85,
  nabbe: 90,
  ninety: 90,
  pachanve: 95,
  ninyanve: 99,
  dedh: 1.5,
  dhai: 2.5,
  adhai: 2.5,

  // Devanagari Hindi number words
  एक: 1,
  दो: 2,
  तीन: 3,
  चार: 4,
  पांच: 5,
  पाँच: 5,
  छह: 6,
  छे: 6,
  सात: 7,
  आठ: 8,
  नौ: 9,
  दस: 10,
  ग्यारह: 11,
  बारह: 12,
  तेरह: 13,
  चौदह: 14,
  पंद्रह: 15,
  सोलह: 16,
  सत्रह: 17,
  अठारह: 18,
  उन्नीस: 19,
  बीस: 20,
  पच्चीस: 25,
  तीस: 30,
  पैंतीस: 35,
  चालीस: 40,
  पैंतालीस: 45,
  पचास: 50,
  पचपन: 55,
  साठ: 60,
  पैंसठ: 65,
  सत्तर: 70,
  पचहत्तर: 75,
  अस्सी: 80,
  पचासी: 85,
  नब्बे: 90,
  पचानवे: 95,
  डेढ़: 1.5,
  डेढ़: 1.5,
  ढाई: 2.5,
  अढ़ाई: 2.5,
};

const FRACTION_PREFIXES: Record<string, number> = {
  sava: 0.25,
  sawa: 0.25,
  सवा: 0.25,
  sadhe: 0.5,
  saadhe: 0.5,
  साढ़े: 0.5,
  साढे: 0.5,
  paune: -0.25,
  पौने: -0.25,
};

const MULTIPLIERS: Record<string, number> = {
  sau: 100,
  so: 100,
  hundred: 100,
  सौ: 100,
  hazaar: 1000,
  hazar: 1000,
  hajaar: 1000,
  thousand: 1000,
  k: 1000,
  हज़ार: 1000,
  हजार: 1000,
  lakh: 100000,
  lac: 100000,
  लाख: 100000,
  crore: 10000000,
  करोड़: 10000000,
};

const INCOME_KEYWORDS = [
  'salary',
  'tankhwah',
  'tankhah',
  'vetan',
  'pagar',
  'aaya',
  'aaye',
  'aayi',
  'aya',
  'aai',
  'mila',
  'mili',
  'mile',
  'received',
  'credited',
  'credit',
  'income',
  'bonus',
  'freelance',
  'client paid',
  'payment received',
  'refund',
  'cashback',
  'dividend',
  'interest mila',
  'gift mila',
  'kamai',
  'पगार',
  'सैलरी',
  'तनख्वाह',
  'आया',
  'आए',
  'आई',
  'मिला',
  'मिली',
  'मिले',
  'क्रेडिट',
  'रिफंड',
  'कैशबैक',
  'बोनस',
];

const TRANSFER_KEYWORDS = [
  'transfer',
  'self transfer',
  'transferred',
  'account me bheja',
  'account mein bheja',
  'bheja account',
  'shift kiya',
  'ट्रांसफर',
];

const CATEGORY_RULES: Array<{ category: string; keywords: string[] }> = [
  {
    category: 'Food & Dining',
    keywords: [
      'chai', 'tea', 'coffee', 'nashta', 'nasta', 'breakfast', 'lunch', 'dinner', 'khana', 'food',
      'swiggy', 'zomato', 'pizza', 'burger', 'biryani', 'momos', 'samosa', 'maggi', 'paratha',
      'dosa', 'idli', 'thali', 'restaurant', 'cafe', 'hotel', 'dhaba', 'juice', 'snack', 'snacks',
      'ice cream', 'mithai', 'sweets', 'bakery', 'cake', 'canteen', 'mess', 'tiffin', 'roti',
      'चाय', 'कॉफी', 'नाश्ता', 'खाना', 'लंच', 'डिनर', 'समोसा', 'होटल', 'रेस्टोरेंट', 'मिठाई',
    ],
  },
  {
    category: 'Groceries',
    keywords: [
      'sabzi', 'sabji', 'vegetable', 'vegetables', 'fruits', 'fal', 'doodh', 'dudh', 'milk',
      'grocery', 'groceries', 'kirana', 'ration', 'blinkit', 'zepto', 'instamart', 'bigbasket',
      'dmart', 'reliance fresh', 'bread', 'paneer', 'dahi', 'curd', 'atta', 'chawal', 'rice',
      'dal', 'oil', 'tel', 'masala', 'eggs', 'anda', 'chicken', 'mutton', 'supermarket',
      'सब्जी', 'फल', 'दूध', 'किराना', 'राशन', 'आटा', 'चावल', 'पनीर',
    ],
  },
  {
    category: 'Transport',
    keywords: [
      'petrol', 'diesel', 'fuel', 'cng', 'uber', 'ola', 'rapido', 'auto', 'rickshaw', 'e-rickshaw',
      'cab', 'taxi', 'metro', 'bus', 'train', 'irctc', 'ticket', 'parking', 'toll', 'fastag',
      'flight', 'petrol pump', 'bike service', 'puncture', 'servicing', 'travel', 'kiraya auto',
      'पेट्रोल', 'डीजल', 'ऑटो', 'रिक्शा', 'मेट्रो', 'बस', 'ट्रेन', 'टिकट', 'टैक्सी', 'कैब',
    ],
  },
  {
    category: 'Bills & Utilities',
    keywords: [
      'bijli', 'electricity', 'electric', 'water', 'paani', 'pani', 'gas', 'cylinder', 'lpg',
      'wifi', 'broadband', 'internet', 'recharge', 'jio', 'airtel', 'vi', 'bsnl', 'mobile bill',
      'postpaid', 'prepaid', 'dth', 'tata play', 'dish tv', 'bill', 'utility', 'society bill',
      'बिजली', 'पानी', 'गैस', 'सिलेंडर', 'वाईफाई', 'रिचार्ज', 'बिल',
    ],
  },
  {
    category: 'Rent',
    keywords: [
      'rent', 'kiraya', 'flat', 'room rent', 'house rent', 'pg', 'hostel', 'maintenance', 'brokerage',
      'किराया', 'रेंट', 'फ्लैट', 'हॉस्टल', 'पीजी',
    ],
  },
  {
    category: 'Shopping',
    keywords: [
      'shopping', 'amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'nykaa', 'kapde', 'kapda',
      'clothes', 'shoes', 'juta', 'joota', 'chappal', 'shirt', 'tshirt', 'jeans', 'kurta',
      'electronics', 'phone', 'charger', 'earphone', 'watch', 'bag', 'gift', 'salon', 'haircut',
      'खरीदारी', 'शॉपिंग', 'कपड़े', 'जूते', 'गिफ्ट',
    ],
  },
  {
    category: 'Health',
    keywords: [
      'dawai', 'dava', 'medicine', 'medicines', 'pharmacy', 'medical', 'chemist', 'doctor',
      'hospital', 'clinic', 'checkup', 'lab test', 'blood test', 'dentist', 'gym', 'protein',
      'apollo', '1mg', 'pharmeasy', 'netmeds', 'health', 'insurance',
      'दवाई', 'दवा', 'डॉक्टर', 'अस्पताल', 'मेडिकल', 'जिम',
    ],
  },
  {
    category: 'Entertainment',
    keywords: [
      'movie', 'film', 'cinema', 'pvr', 'inox', 'bookmyshow', 'netflix', 'spotify', 'prime',
      'hotstar', 'youtube premium', 'game', 'gaming', 'concert', 'party', 'outing', 'club', 'bar',
      'मूवी', 'फिल्म', 'सिनेमा', 'पार्टी',
    ],
  },
  {
    category: 'Education',
    keywords: [
      'fees', 'fee', 'tuition', 'coaching', 'college', 'school', 'book', 'books', 'kitab',
      'notebook', 'course', 'udemy', 'coursera', 'exam', 'form', 'stationery', 'pen', 'xerox',
      'फीस', 'किताब', 'ट्यूशन', 'कॉलेज', 'स्कूल', 'कोर्स',
    ],
  },
  {
    category: 'EMI & Loans',
    keywords: [
      'emi', 'loan', 'installment', 'kist', 'kisht', 'credit card bill', 'card payment', 'repayment',
      'ईएमआई', 'लोन', 'किस्त',
    ],
  },
];

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1, जनवरी: 1,
  feb: 2, february: 2, फरवरी: 2,
  mar: 3, march: 3, मार्च: 3,
  apr: 4, april: 4, अप्रैल: 4,
  may: 5, मई: 5,
  jun: 6, june: 6, जून: 6,
  jul: 7, july: 7, जुलाई: 7,
  aug: 8, august: 8, अगस्त: 8,
  sep: 9, sept: 9, september: 9, सितंबर: 9,
  oct: 10, october: 10, अक्टूबर: 10,
  nov: 11, november: 11, नवंबर: 11,
  dec: 12, december: 12, दिसंबर: 12,
};

const WEEKDAY_MAP: Record<string, number> = {
  sunday: 0, sun: 0, ravivar: 0, raviwar: 0, itwaar: 0, रविवार: 0,
  monday: 1, mon: 1, somvar: 1, somwar: 1, सोमवार: 1,
  tuesday: 2, tue: 2, mangalvar: 2, mangalwar: 2, मंगलवार: 2,
  wednesday: 3, wed: 3, budhvar: 3, budhwar: 3, बुधवार: 3,
  thursday: 4, thu: 4, guruvar: 4, guruwar: 4, veervar: 4, गुरुवार: 4,
  friday: 5, fri: 5, shukravar: 5, shukrawar: 5, शुक्रवार: 5,
  saturday: 6, sat: 6, shanivar: 6, shaniwar: 6, शनिवार: 6,
};

const ACCOUNT_GENERIC_WORDS = new Set([
  'bank', 'account', 'my', 'primary', 'main', 'the', 'personal', 'wallet', 'money',
]);

function normalizeText(input: string): string {
  return input
    .trim()
    .replace(/[०-९]/g, (ch) => DEVANAGARI_DIGITS[ch] ?? ch)
    .replace(/\s+/g, ' ');
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function buildSafeIsoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function formatShortDateLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

interface DateDetectionResult {
  date: string;
  label: string;
  matched: boolean;
  maskedText: string;
}

function detectDate(normalized: string): DateDetectionResult {
  const todayIso = getTodayIso();
  const [todayY, todayM, todayD] = todayIso.split('-').map(Number);
  const todayObj = new Date(todayY, todayM - 1, todayD);

  // 1. Explicit numeric date: DD/MM/YYYY, DD-MM-YYYY, DD/MM
  const numericDateMatch = normalized.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (numericDateMatch) {
    const day = parseInt(numericDateMatch[1], 10);
    const month = parseInt(numericDateMatch[2], 10);
    let year = todayY;
    if (numericDateMatch[3]) {
      const rawYear = parseInt(numericDateMatch[3], 10);
      year = rawYear < 100 ? 2000 + rawYear : rawYear;
    }
    const iso = buildSafeIsoDate(year, month, day);
    if (iso) {
      return {
        date: iso,
        label: formatShortDateLabel(iso),
        matched: true,
        maskedText: normalized.replace(numericDateMatch[0], ' '),
      };
    }
  }

  // 2. Named month dates: "15 nov", "15 november 2026", "nov 15", "15 नवंबर"
  const monthNames = Object.keys(MONTH_MAP).join('|');
  const dayMonthRe = new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNames})(?:\\s+(\\d{4}))?(?=\\s|$|[.,])`, 'i');
  const dayMonthMatch = normalized.match(dayMonthRe);
  if (dayMonthMatch) {
    const day = parseInt(dayMonthMatch[1], 10);
    const month = MONTH_MAP[dayMonthMatch[2].toLowerCase()];
    const year = dayMonthMatch[3] ? parseInt(dayMonthMatch[3], 10) : todayY;
    const iso = buildSafeIsoDate(year, month, day);
    if (iso) {
      return {
        date: iso,
        label: formatShortDateLabel(iso),
        matched: true,
        maskedText: normalized.replace(dayMonthMatch[0], ' '),
      };
    }
  }

  const monthDayRe = new RegExp(`(${monthNames})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?(?=\\s|$|[.,])`, 'i');
  const monthDayMatch = normalized.match(monthDayRe);
  if (monthDayMatch) {
    const month = MONTH_MAP[monthDayMatch[1].toLowerCase()];
    const day = parseInt(monthDayMatch[2], 10);
    const year = monthDayMatch[3] ? parseInt(monthDayMatch[3], 10) : todayY;
    const iso = buildSafeIsoDate(year, month, day);
    if (iso) {
      return {
        date: iso,
        label: formatShortDateLabel(iso),
        matched: true,
        maskedText: normalized.replace(monthDayMatch[0], ' '),
      };
    }
  }

  // 3. Hindi day of month: "5 tarikh", "12 tareekh", "10 तारीख"
  const tarikhMatch = normalized.match(/(\d{1,2})\s*(?:tarikh|tareekh|taarikh|tarik|तारीख)(?:\s+ko)?/i);
  if (tarikhMatch) {
    const day = parseInt(tarikhMatch[1], 10);
    let targetY = todayY;
    let targetM = todayM;
    if (day > todayD) {
      targetM -= 1;
      if (targetM < 1) {
        targetM = 12;
        targetY -= 1;
      }
    }
    const iso = buildSafeIsoDate(targetY, targetM, day);
    if (iso) {
      return {
        date: iso,
        label: formatShortDateLabel(iso),
        matched: true,
        maskedText: normalized.replace(tarikhMatch[0], ' '),
      };
    }
  }

  // 4. Relative N days ago: "3 din pehle", "2 days ago", "4 दिन पहले"
  const daysAgoMatch = normalized.match(/(\d+)\s*(?:din\s+pehle|din\s+pahle|days?\s+ago|दिन\s+पहले)/i);
  if (daysAgoMatch) {
    const n = Math.min(90, Math.max(1, parseInt(daysAgoMatch[1], 10)));
    const iso = addDaysIso(todayIso, -n);
    return {
      date: iso,
      label: `${n} days ago`,
      matched: true,
      maskedText: normalized.replace(daysAgoMatch[0], ' '),
    };
  }

  // 5. Named relative days (Hinglish + Hindi + English)
  const lower = normalized.toLowerCase();

  const tarsonMatch = normalized.match(/(?:^|\s)(tarson|tarso|तरसों)(?=\s|$|[.,])/i);
  if (tarsonMatch) {
    const iso = addDaysIso(todayIso, -3);
    return {
      date: iso,
      label: '3 days ago (tarso)',
      matched: true,
      maskedText: normalized.replace(tarsonMatch[0], ' '),
    };
  }

  const parsoMatch = normalized.match(/(?:^|\s)(day before yesterday|parso|parson|परसों)(?=\s|$|[.,])/i);
  if (parsoMatch) {
    const iso = addDaysIso(todayIso, -2);
    return {
      date: iso,
      label: '2 days ago (parso)',
      matched: true,
      maskedText: normalized.replace(parsoMatch[0], ' '),
    };
  }

  const kalMatch = normalized.match(/(?:^|\s)(yesterday|beeta kal|kal|बीता कल|कल)(?=\s|$|[.,])/i);
  if (kalMatch) {
    const iso = addDaysIso(todayIso, -1);
    return {
      date: iso,
      label: 'Yesterday',
      matched: true,
      maskedText: normalized.replace(kalMatch[0], ' '),
    };
  }

  const lastWeekMatch = normalized.match(/(?:^|\s)(last week|pichle hafte|पिछले हफ्ते)(?=\s|$|[.,])/i);
  if (lastWeekMatch) {
    const iso = addDaysIso(todayIso, -7);
    return {
      date: iso,
      label: 'Last week',
      matched: true,
      maskedText: normalized.replace(lastWeekMatch[0], ' '),
    };
  }

  // 6. Last weekday: "last monday", "pichle somvar", "on friday"
  const weekdayNames = Object.keys(WEEKDAY_MAP).join('|');
  const weekdayRe = new RegExp(`(?:last|pichle|पिछले|on)\\s+(${weekdayNames})(?=\\s|$|[.,])`, 'i');
  const weekdayMatch = normalized.match(weekdayRe);
  if (weekdayMatch) {
    const targetDow = WEEKDAY_MAP[weekdayMatch[1].toLowerCase()];
    const currentDow = todayObj.getDay();
    let diff = (currentDow - targetDow + 7) % 7;
    if (diff === 0) diff = 7;
    const iso = addDaysIso(todayIso, -diff);
    return {
      date: iso,
      label: formatShortDateLabel(iso),
      matched: true,
      maskedText: normalized.replace(weekdayMatch[0], ' '),
    };
  }

  const aajMatch = normalized.match(/(?:^|\s)(today|aaj|आज)(?=\s|$|[.,])/i);
  if (aajMatch) {
    return {
      date: todayIso,
      label: 'Today',
      matched: true,
      maskedText: normalized.replace(aajMatch[0], ' '),
    };
  }

  // Fallback default: Today (not explicitly spoken)
  void lower;
  return {
    date: todayIso,
    label: 'Today',
    matched: false,
    maskedText: normalized,
  };
}

interface AccountMatchHit {
  account: Account;
  position: number;
  matchedText: string;
}

function findAccountHits(normalized: string, accounts: Account[]): AccountMatchHit[] {
  const active = accounts.filter((a) => !a.isArchived);
  const lower = normalized.toLowerCase();
  const hits: AccountMatchHit[] = [];
  const seenAccountIds = new Set<string>();

  // 1. Direct account name or distinctive token match
  for (const acc of active) {
    const fullLower = acc.name.toLowerCase().trim();
    if (fullLower.length >= 2) {
      const fullIdx = lower.indexOf(fullLower);
      if (fullIdx !== -1) {
        hits.push({ account: acc, position: fullIdx, matchedText: acc.name });
        seenAccountIds.add(acc.id);
        continue;
      }
    }

    const nameTokens = fullLower
      .split(/[\s\-_/]+/)
      .filter((t) => t.length >= 2 && !ACCOUNT_GENERIC_WORDS.has(t));

    for (const token of nameTokens) {
      const re = new RegExp(`(?:^|\\s)${escapeRegExp(token)}(?=\\s|$|[.,])`, 'i');
      const m = re.exec(lower);
      if (m) {
        hits.push({ account: acc, position: m.index, matchedText: token });
        seenAccountIds.add(acc.id);
        break;
      }
    }

    // Check last4 digits if present
    if (!seenAccountIds.has(acc.id) && acc.last4 && acc.last4.length === 4) {
      const last4Idx = lower.indexOf(acc.last4);
      if (last4Idx !== -1) {
        hits.push({ account: acc, position: last4Idx, matchedText: acc.last4 });
        seenAccountIds.add(acc.id);
      }
    }
  }

  // 2. Account type aliases (if not already matched by name)
  const typePatterns: Array<{ type: Account['type'] | 'bank_any'; re: RegExp }> = [
    { type: 'cash', re: /(?:^|\s)(cash|nagad|batua|pocket|कैश|नकद)(?=\s|$|[.,])/i },
    { type: 'wallet_upi', re: /(?:^|\s)(upi|paytm|phonepe|phone\s*pe|gpay|g\s*pay|google\s*pay|bhim|cred|amazon\s*pay|यूपीआई|पेटीएम|फोनपे)(?=\s|$|[.,])/i },
    { type: 'card', re: /(?:^|\s)(credit\s*card|debit\s*card|card|कार्ड)(?=\s|$|[.,])/i },
    { type: 'bank_any', re: /(?:^|\s)(bank|savings|बैंक)(?=\s|$|[.,])/i },
  ];

  for (const tp of typePatterns) {
    const m = tp.re.exec(lower);
    if (!m) continue;
    const candidate = active.find((a) => {
      if (seenAccountIds.has(a.id)) return false;
      if (tp.type === 'bank_any') return a.type === 'bank' || a.type === 'savings';
      return a.type === tp.type;
    });
    if (candidate) {
      hits.push({ account: candidate, position: m.index, matchedText: m[1] });
      seenAccountIds.add(candidate.id);
    }
  }

  return hits.sort((a, b) => a.position - b.position);
}

function parseSpokenNumberWords(text: string): number | null {
  const cleaned = text
    .toLowerCase()
    .replace(/[.,!?₹]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let total = 0;
  let current = 0;
  let pendingFraction: number | null = null;
  let found = false;

  for (let i = 0; i < cleaned.length; i++) {
    const tok = cleaned[i];

    if (tok in FRACTION_PREFIXES) {
      pendingFraction = FRACTION_PREFIXES[tok];
      continue;
    }

    if (tok in NUMBER_UNITS) {
      let val = NUMBER_UNITS[tok];
      if (pendingFraction !== null) {
        val += pendingFraction;
        pendingFraction = null;
      }
      current += val;
      found = true;
      continue;
    }

    // Numeric token followed by multiplier word handled below or here
    if (/^\d+(?:\.\d+)?$/.test(tok)) {
      const next = cleaned[i + 1];
      if (next && next in MULTIPLIERS) {
        let val = parseFloat(tok);
        if (pendingFraction !== null) {
          val += pendingFraction;
          pendingFraction = null;
        }
        current += val;
        found = true;
        continue;
      }
    }

    if (tok in MULTIPLIERS) {
      const mult = MULTIPLIERS[tok];
      if (pendingFraction !== null) {
        // e.g. "sava sau" => 1.25 * 100, "paune sau" => 0.75 * 100
        current = 1 + pendingFraction;
        pendingFraction = null;
      } else if (current === 0) {
        current = 1;
      }
      total += current * mult;
      current = 0;
      found = true;
    } else {
      pendingFraction = null;
    }
  }

  total += current;
  if (found && total > 0 && Number.isFinite(total)) {
    return Math.round(total * 100) / 100;
  }
  return null;
}

function extractAmount(maskedText: string): number | null {
  const lower = maskedText.toLowerCase();

  // 1. Numeric + multiplier: "50k", "2.5 hazaar", "1.5 lakh", "5 sau", "2 हजार", "3 सौ"
  const numWithMult = lower.match(
    /(\d+(?:,\d+)*(?:\.\d+)?)\s*(k|hazaar|hazar|hajaar|thousand|lakh|lac|crore|sau|hundred|सौ|हज़ार|हजार|लाख|करोड़)(?=\s|$|[.,])/i,
  );
  if (numWithMult) {
    const base = parseFloat(numWithMult[1].replace(/,/g, ''));
    const mult = MULTIPLIERS[numWithMult[2].toLowerCase()] ?? 1;
    if (Number.isFinite(base) && base > 0) {
      return Math.round(base * mult * 100) / 100;
    }
  }

  // 2. Currency-tagged numbers (highest precision when multiple numbers exist)
  const currencyPrefix = lower.match(
    /(?:₹|rs\.?|inr|rupees?)\s*(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d{1,2})?)/i,
  );
  if (currencyPrefix) {
    const val = parseFloat(currencyPrefix[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val > 0) return val;
  }

  const currencySuffix = lower.match(
    /(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d{1,2})?)\s*(?:₹|rs\.?|inr|rupaye?|rupees?|rupaiye?|रुपये|रुपए|रुपय|रु)(?=\s|$|[.,])/i,
  );
  if (currencySuffix) {
    const val = parseFloat(currencySuffix[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val > 0) return val;
  }

  // 3. Spoken Hindi / Devanagari / English word numbers (including "sava sau", "sadhe teen sau", "दो हज़ार")
  const wordVal = parseSpokenNumberWords(maskedText);
  if (wordVal !== null) return wordVal;

  // 4. Plain standalone numeric value
  const plainMatch = lower.match(/\b(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d{1,2})?)\b/);
  if (plainMatch) {
    const val = parseFloat(plainMatch[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val > 0) return val;
  }

  return null;
}

export function parseVoiceInput(rawTranscript: string, accounts: Account[]): ParsedVoiceTransaction {
  const normalized = normalizeText(rawTranscript);
  const activeAccounts = accounts.filter((a) => !a.isArchived);

  // Step 1: Detect Date & mask date tokens so day numbers (e.g., "15 nov", "5 tarikh", "2 din pehle") don't collide with amount
  const dateResult = detectDate(normalized);

  // Step 2: Detect Accounts (single or From -> To pair for transfers)
  const accountHits = findAccountHits(dateResult.maskedText, activeAccounts);

  // Mask matched account last4 digits (even if account also matched via name/type like "card 8899")
  let amountSearchText = dateResult.maskedText;
  for (const acc of activeAccounts) {
    if (acc.last4 && acc.last4.length === 4) {
      const hasLast4 = new RegExp(`\\b${escapeRegExp(acc.last4)}\\b`).test(amountSearchText);
      const isMatchedAccount = accountHits.some((h) => h.account.id === acc.id);
      if (hasLast4 && isMatchedAccount) {
        amountSearchText = amountSearchText.replace(new RegExp(`\\b${escapeRegExp(acc.last4)}\\b`, 'g'), ' ');
      }
    }
  }

  // Step 3: Extract Amount
  const amount = extractAmount(amountSearchText);

  // Step 4: Determine Transaction Type (transfer / income / expense)
  const lower = normalized.toLowerCase();
  const hasExplicitTransferWord = TRANSFER_KEYWORDS.some((kw) => lower.includes(kw));
  const hasFromToPattern =
    accountHits.length >= 2 &&
    (/(?:se|from)\s+.*?(?:me|mein|to|में)/i.test(lower) ||
      /(?:to|me|mein|में)\s+.*?(?:se|from)/i.test(lower));

  let type: TransactionType = 'expense';
  let typeMatched = false;

  if (hasExplicitTransferWord || hasFromToPattern) {
    type = 'transfer';
    typeMatched = true;
  } else if (INCOME_KEYWORDS.some((kw) => lower.includes(kw))) {
    type = 'income';
    typeMatched = true;
  }

  // Step 5: Resolve Primary Account & Transfer Destination Account
  const defaultAccount = activeAccounts.find((a) => a.isDefault) ?? activeAccounts[0];
  let accountId = defaultAccount?.id ?? '';
  let toAccountId = '';
  let accountMatched = false;
  let toAccountMatched = false;

  if (accountHits.length >= 1) {
    accountId = accountHits[0].account.id;
    accountMatched = true;
  }

  if (type === 'transfer') {
    if (accountHits.length >= 2) {
      // Check if user said "<dest> me <src> se" (reversed order)
      const firstName = escapeRegExp(accountHits[0].matchedText);
      const secondName = escapeRegExp(accountHits[1].matchedText);
      const reversed = new RegExp(
        `${firstName}\\s*(?:me|mein|में)\\b.*\\b${secondName}\\s*(?:se|से)`,
        'i',
      ).test(lower);

      if (reversed) {
        accountId = accountHits[1].account.id;
        toAccountId = accountHits[0].account.id;
      } else {
        accountId = accountHits[0].account.id;
        toAccountId = accountHits[1].account.id;
      }
      toAccountMatched = true;
    } else {
      const otherAcc = activeAccounts.find((a) => a.id !== accountId);
      toAccountId = otherAcc?.id ?? '';
    }
  }

  // Step 6: Categorize Expense / Income / Transfer
  let category = type === 'income' ? 'Other Income' : type === 'transfer' ? 'Transfer' : 'Other';
  let sourceType: IncomeSourceType | '' = '';
  let categoryMatched = false;

  if (type === 'transfer') {
    category = 'Transfer';
    categoryMatched = true;
  } else if (type === 'income') {
    if (/(?:freelance|client|project|gig|फ्रीलांस)/i.test(lower)) {
      category = 'Freelance';
      sourceType = 'freelance';
      categoryMatched = true;
    } else if (/(?:business|shop|dukaan|dukan|profit|sale|व्यापार|दुकान)/i.test(lower)) {
      category = 'Business';
      sourceType = 'business';
      categoryMatched = true;
    } else if (/(?:gift|cashback|reward|bonus|refund|गिफ्ट|कैशबैक|बोनस|रिफंड)/i.test(lower)) {
      category = 'Gift';
      sourceType = 'gift';
      categoryMatched = true;
    } else if (/(?:salary|tankhwah|tankhah|vetan|pagar|पगार|सैलरी|तनख्वाह)/i.test(lower)) {
      category = 'Salary';
      sourceType = 'salary';
      categoryMatched = true;
    } else {
      category = 'Other Income';
      sourceType = 'other';
    }
  } else {
    for (const rule of CATEGORY_RULES) {
      if (rule.keywords.some((kw) => lower.includes(kw))) {
        category = rule.category;
        categoryMatched = true;
        break;
      }
    }
  }

  // Step 7: Extract clean Merchant / Title
  let titleCandidate = dateResult.maskedText;

  // Strip matched account tokens from merchant title
  for (const hit of accountHits) {
    titleCandidate = titleCandidate.replace(
      new RegExp(`(?:^|\\s)${escapeRegExp(hit.matchedText)}(?=\\s|$|[.,])`, 'gi'),
      ' ',
    );
  }

  // Strip numeric amounts, multipliers, currency markers, and common Hinglish/Hindi connector words
  titleCandidate = titleCandidate
    .replace(/(?:₹|rs\.?|rupaye?|rupees?|rupaiye?|inr|रुपये|रुपए|रुपय|रु)/gi, ' ')
    .replace(/\d+(?:,\d+)*(?:\.\d+)?\s*(?:k|hazaar|hazar|hajaar|thousand|lakh|lac|crore|sau|hundred|सौ|हज़ार|हजार|लाख|करोड़)?/gi, ' ')
    .replace(
      /(?:^|\s)(aaj|kal|parso|today|yesterday|kharcha|kharch|expense|spent|paid|pay|kiya|kiye|diya|diye|liya|liye|hua|aaya|aaye|aayi|aya|mila|mili|mile|received|credited|credit|transfer|transferred|bheja|me|mein|se|ko|ka|ki|ke|pe|par|for|from|on|in|to|by|via|bank|account|cash|upi|card|wallet|में|से|को|का|की|के|पर|दिया|दिए|खर्च|हुआ|आया|आए|आई|मिला|मिली|ट्रांसफर)(?=\s|$|[.,])/gi,
      ' ',
    );

  // Strip spoken number words from merchant title
  const numberWordTokens = [
    ...Object.keys(NUMBER_UNITS),
    ...Object.keys(FRACTION_PREFIXES),
    ...Object.keys(MULTIPLIERS),
  ];
  const remainingWords = titleCandidate
    .split(/\s+/)
    .filter((w) => {
      const clean = w.toLowerCase().replace(/[.,!?]/g, '');
      return clean.length > 0 && !numberWordTokens.includes(clean);
    });

  const cleanTitle = remainingWords.join(' ').trim().slice(0, 60);

  let merchant = cleanTitle || category;
  if (type === 'transfer' && !cleanTitle) {
    const fromName = activeAccounts.find((a) => a.id === accountId)?.name;
    const toName = activeAccounts.find((a) => a.id === toAccountId)?.name;
    merchant = fromName && toName ? `${fromName} → ${toName}` : 'Self Transfer';
  }

  if (merchant.length > 0) {
    merchant = merchant.charAt(0).toUpperCase() + merchant.slice(1);
  }

  const confidence: 'high' | 'medium' | 'low' =
    amount && amount > 0 && (categoryMatched || accountMatched)
      ? 'high'
      : amount && amount > 0
        ? 'medium'
        : 'low';

  return {
    transcript: rawTranscript.trim(),
    amount,
    type,
    category,
    sourceType,
    merchant,
    accountId,
    toAccountId,
    date: dateResult.date,
    dateLabel: dateResult.label,
    note: rawTranscript.trim().slice(0, 200),
    confidence,
    matchedFields: {
      amount: amount !== null && amount > 0,
      category: categoryMatched,
      account: accountMatched,
      toAccount: toAccountMatched,
      date: dateResult.matched,
      type: typeMatched,
    },
  };
}

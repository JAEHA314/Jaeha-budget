import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

/* =========================================================
   기본 설정
========================================================= */

const cfg = window.JAEHA_BUDGET_CONFIG || {};
const root = document.querySelector('#app');

if (!cfg.supabaseUrl || !cfg.supabasePublishableKey) {
  root.innerHTML = 'Supabase config 오류';
  throw new Error('config');
}

const db = createClient(
  cfg.supabaseUrl,
  cfg.supabasePublishableKey,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true
    }
  }
);

let user = null;
let tx = [];

let settings = {
  custom_categories: [],
  savings_goals: []
};

let fxPayments = [];
let fxReady = true;
let fxFilter = '전체';

let month = new Date();
month.setHours(12, 0, 0, 0);

let view = '홈';

let historyMode = 'month';
let historyDate = new Date();
historyDate.setHours(12, 0, 0, 0);

let filter = '전체';
let categoryFilter = '전체';
let searchQuery = '';

let statKind = '지출';
let statMode = 'monthly';
let statDrillMonth = null;
let statMonthlyView = 'separate';

const hiddenStatCategories = new Set();

const kinds = [
  '수입',
  '지출',
  '저축',
  '투자'
];

const defaults = {
  수입: [
    '급여',
    '부업',
    '용돈',
    '캐시백',
    '이자',
    '기타'
  ],

  지출: [
    '식비',
    '데이트비',
    '구독서비스',
    '통신요금',
    '쇼핑',
    '교통비',
    '의료비',
    '여가생활비',
    '기타'
  ],

  저축: [
    '적금',
    '예금',
    '청약',
    '비상금',
    '기타'
  ],

  투자: [
    '매수',
    '매도',
    '배당금',
    '외화 구매',
    '외화 판매'
  ]
};

/* =========================================================
   기본 유틸
========================================================= */

const esc = value =>
  String(value ?? '').replace(
    /[&<>"']/g,
    char => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[char]
  );

const num = value =>
  new Intl.NumberFormat(
    'ko-KR'
  ).format(
    Math.round(
      Number(value || 0)
    )
  );

const won = value =>
  `₩${num(value)}`;

function localDateKey(d) {
  return [
    d.getFullYear(),
    String(
      d.getMonth() + 1
    ).padStart(2, '0'),
    String(
      d.getDate()
    ).padStart(2, '0')
  ].join('-');
}

function toDate(value) {
  if (value instanceof Date) {
    return new Date(
      value.getFullYear(),
      value.getMonth(),
      value.getDate(),
      12
    );
  }

  const raw =
    String(value || '');

  if (
    /^\d{4}-\d{2}-\d{2}$/.test(
      raw
    )
  ) {
    const [y, m, d] =
      raw
        .split('-')
        .map(Number);

    return new Date(
      y,
      m - 1,
      d,
      12
    );
  }

  const parsed =
    new Date(raw);

  return new Date(
    parsed.getFullYear(),
    parsed.getMonth(),
    parsed.getDate(),
    12
  );
}

function date(value) {
  return localDateKey(
    toDate(value)
  );
}

function makeISO(dateString) {
  const [y, m, d] =
    dateString
      .split('-')
      .map(Number);

  return new Date(
    y,
    m - 1,
    d,
    12
  ).toISOString();
}

function ym(d) {
  return (
    `${d.getFullYear()}-` +
    `${String(
      d.getMonth() + 1
    ).padStart(2, '0')}`
  );
}

function dateParts(value) {
  const d =
    toDate(value);

  const weekdays = [
    '일',
    '월',
    '화',
    '수',
    '목',
    '금',
    '토'
  ];

  return {
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    weekday:
      weekdays[d.getDay()]
  };
}

function shortDate(value) {
  const p =
    dateParts(value);

  return (
    `${p.month}/${p.day} ` +
    `${p.weekday}`
  );
}

/* =========================================================
   반복 날짜
========================================================= */

function addRepeatDate(
  anchorValue,
  frequency,
  step
) {
  const anchor =
    toDate(anchorValue);

  if (step === 0) {
    return new Date(
      anchor.getFullYear(),
      anchor.getMonth(),
      anchor.getDate(),
      12
    );
  }

  if (frequency === 'daily') {
    return new Date(
      anchor.getFullYear(),
      anchor.getMonth(),
      anchor.getDate() + step,
      12
    );
  }

  if (frequency === 'weekly') {
    return new Date(
      anchor.getFullYear(),
      anchor.getMonth(),
      anchor.getDate() +
        7 * step,
      12
    );
  }

  if (frequency === 'yearly') {
    const year =
      anchor.getFullYear() +
      step;

    const monthIndex =
      anchor.getMonth();

    const lastDay =
      new Date(
        year,
        monthIndex + 1,
        0,
        12
      ).getDate();

    return new Date(
      year,
      monthIndex,
      Math.min(
        anchor.getDate(),
        lastDay
      ),
      12
    );
  }

  const rawMonth =
    anchor.getMonth() +
    step;

  const year =
    anchor.getFullYear() +
    Math.floor(
      rawMonth / 12
    );

  const monthIndex =
    (
      rawMonth % 12 +
      12
    ) % 12;

  const lastDay =
    new Date(
      year,
      monthIndex + 1,
      0,
      12
    ).getDate();

  return new Date(
    year,
    monthIndex,
    Math.min(
      anchor.getDate(),
      lastDay
    ),
    12
  );
}

function frequencyLabel(
  frequency
) {
  return ({
    daily: '매일',
    weekly: '매주',
    monthly: '매월',
    yearly: '매년'
  })[frequency] || '반복';
}

/* =========================================================
   거래 방향 / 금액
========================================================= */

function inv(t) {
  if (t.kind !== '투자') {
    return null;
  }

  const category =
    String(
      t.category || ''
    );

  if (
    category.includes('매수') ||
    category.includes(
      '외화 구매'
    )
  ) {
    return 'buy';
  }

  if (
    category.includes('매도') ||
    category.includes('배당') ||
    category.includes(
      '외화 판매'
    )
  ) {
    return 'plus';
  }

  return 'other';
}

function sign(t) {
  if (t.kind === '수입') {
    return '+';
  }

  if (t.kind === '지출') {
    return '−';
  }

  if (t.kind === '투자') {
    if (inv(t) === 'plus') {
      return '+';
    }

    if (inv(t) === 'buy') {
      return '−';
    }
  }

  return '';
}

function money(t) {
  return (
    `${sign(t)}` +
    `${won(t.amount)}`
  );
}

function signedValue(t) {
  const amount =
    Number(t.amount || 0);

  if (t.kind === '수입') {
    return amount;
  }

  if (t.kind === '지출') {
    return -amount;
  }

  if (t.kind === '투자') {
    if (inv(t) === 'plus') {
      return amount;
    }

    if (inv(t) === 'buy') {
      return -amount;
    }
  }

  return 0;
}

function signedMoney(value) {
  const n =
    Number(value || 0);

  if (n > 0) {
    return `+${won(n)}`;
  }

  if (n < 0) {
    return (
      `−${won(
        Math.abs(n)
      )}`
    );
  }

  return won(0);
}

/* =========================================================
   금액 계산기
========================================================= */

function tokenizeExpression(
  input
) {
  const source =
    String(input)
      .replace(/,/g, '')
      .replace(/\s+/g, '')
      .replace(/×/g, '*')
      .replace(/÷/g, '/')
      .replace(/[−–]/g, '-');

  if (!source) {
    throw new Error(
      '금액을 입력해주세요.'
    );
  }

  if (
    !/^[0-9+\-*/().]+$/.test(
      source
    )
  ) {
    throw new Error(
      '금액을 확인해주세요.'
    );
  }

  const tokens = [];
  let number = '';

  for (
    let i = 0;
    i < source.length;
    i++
  ) {
    const ch =
      source[i];

    if (
      (
        ch >= '0' &&
        ch <= '9'
      ) ||
      ch === '.'
    ) {
      number += ch;
      continue;
    }

    if (number) {
      if (
        (
          number.match(/\./g) ||
          []
        ).length > 1
      ) {
        throw new Error(
          '금액을 확인해주세요.'
        );
      }

      tokens.push(
        Number(number)
      );

      number = '';
    }

    if (
      '+-*/()'.includes(ch)
    ) {
      tokens.push(ch);
    } else {
      throw new Error(
        '금액을 확인해주세요.'
      );
    }
  }

  if (number) {
    if (
      (
        number.match(/\./g) ||
        []
      ).length > 1
    ) {
      throw new Error(
        '금액을 확인해주세요.'
      );
    }

    tokens.push(
      Number(number)
    );
  }

  return tokens;
}

function calc(input, decimals = 0) {
  const tokens =
    tokenizeExpression(input);

  const output = [];
  const operators = [];

  const precedence = {
    '+': 1,
    '-': 1,
    '*': 2,
    '/': 2
  };

  let previous = null;

  tokens.forEach(token => {
    if (
      typeof token ===
      'number'
    ) {
      if (
        !Number.isFinite(token)
      ) {
        throw new Error(
          '금액을 확인해주세요.'
        );
      }

      output.push(token);
      previous = 'number';
      return;
    }

    if (token === '(') {
      operators.push(token);
      previous = '(';
      return;
    }

    if (token === ')') {
      while (
        operators.length &&
        operators.at(-1) !== '('
      ) {
        output.push(
          operators.pop()
        );
      }

      if (
        operators.pop() !== '('
      ) {
        throw new Error(
          '괄호를 확인해주세요.'
        );
      }

      previous = ')';
      return;
    }

    if (
      '+-*/'.includes(token)
    ) {
      if (
        (
          token === '+' ||
          token === '-'
        ) &&
        (
          previous === null ||
          previous ===
            'operator' ||
          previous === '('
        )
      ) {
        output.push(0);
      }

      while (
        operators.length &&
        operators.at(-1) !== '(' &&
        precedence[
          operators.at(-1)
        ] >=
          precedence[token]
      ) {
        output.push(
          operators.pop()
        );
      }

      operators.push(token);
      previous = 'operator';
    }
  });

  while (operators.length) {
    const op =
      operators.pop();

    if (
      op === '(' ||
      op === ')'
    ) {
      throw new Error(
        '괄호를 확인해주세요.'
      );
    }

    output.push(op);
  }

  const stack = [];

  output.forEach(token => {
    if (
      typeof token ===
      'number'
    ) {
      stack.push(token);
      return;
    }

    if (stack.length < 2) {
      throw new Error(
        '계산식을 확인해주세요.'
      );
    }

    const b = stack.pop();
    const a = stack.pop();

    if (token === '+') {
      stack.push(a + b);
    }

    if (token === '-') {
      stack.push(a - b);
    }

    if (token === '*') {
      stack.push(a * b);
    }

    if (token === '/') {
      if (b === 0) {
        throw new Error(
          '0으로 나눌 수 없습니다.'
        );
      }

      stack.push(a / b);
    }
  });

  if (stack.length !== 1) {
    throw new Error(
      '계산식을 확인해주세요.'
    );
  }

  const result =
    stack[0];

  if (
    !Number.isFinite(result) ||
    result < 0
  ) {
    throw new Error(
      '금액을 확인해주세요.'
    );
  }

  const scale = 10 ** decimals;

  return Math.round(result * scale) / scale;
}

/* =========================================================
   합계
========================================================= */

function sum(items) {
  const kindTotal =
    kind =>
      items
        .filter(
          t =>
            t.kind === kind
        )
        .reduce(
          (total, t) =>
            total +
            Number(
              t.amount || 0
            ),
          0
        );

  const plus =
    items
      .filter(
        t =>
          inv(t) === 'plus'
      )
      .reduce(
        (total, t) =>
          total +
          Number(
            t.amount || 0
          ),
        0
      );

  const buy =
    items
      .filter(
        t =>
          inv(t) === 'buy'
      )
      .reduce(
        (total, t) =>
          total +
          Number(
            t.amount || 0
          ),
        0
      );

  const income =
    kindTotal('수입');

  const expense =
    kindTotal('지출');

  const saving =
    kindTotal('저축');

  return {
    income,
    expense,
    saving,
    plus,
    buy,

    balance:
      income +
      plus -
      expense -
      buy
  };
}

function monthly(
  d = month
) {
  const key =
    ym(d);

  return tx.filter(
    t =>
      date(t.date)
        .startsWith(key)
  );
}

function yearly(
  year =
    month.getFullYear()
) {
  return tx.filter(
    t =>
      toDate(t.date)
        .getFullYear() ===
      year
  );
}

function daily(
  d = historyDate
) {
  const key =
    date(d);

  return tx.filter(
    t =>
      date(t.date) === key
  );
}

/* =========================================================
   카테고리
========================================================= */

function normalizedCategory(
  category
) {
  return (
    category === '배당'
      ? '배당금'
      : category
  );
}

function allCategoriesForKind(
  kind
) {
  const custom =
    (
      settings
        .custom_categories ||
      []
    )
      .filter(item => {
        const raw =
          item.kindRawValue ||
          item.kind ||
          item.type;

        return (
          !kind ||
          kind === '전체' ||
          raw === kind
        );
      })
      .map(
        item => item.name
      )
      .filter(Boolean)
      .map(
        normalizedCategory
      );

  if (
    kind &&
    kind !== '전체'
  ) {
    const fromTransactions =
      tx
        .filter(
          t => t.kind === kind
        )
        .map(
          t =>
            normalizedCategory(
              t.category
            )
        )
        .filter(Boolean);

    return [
      ...new Set([
        ...(defaults[kind] || []),
        ...custom,
        ...fromTransactions
      ])
    ];
  }

  return [
    ...new Set([
      ...Object
        .values(defaults)
        .flat(),

      ...custom,

      ...tx
        .map(
          t =>
            normalizedCategory(
              t.category
            )
        )
        .filter(Boolean)
    ])
  ];
}

function categorySetting(
  kind,
  name
) {
  return (
    settings
      .custom_categories ||
    []
  ).find(item => {
    const itemKind =
      item.kindRawValue ||
      item.kind ||
      item.type;

    return (
      itemKind === kind &&
      normalizedCategory(
        item.name
      ) ===
        normalizedCategory(name)
    );
  });
}

function categoryColor(
  kind,
  name
) {
  return (
    categorySetting(
      kind,
      name
    )?.color ||
    ''
  );
}

async function saveCategorySettings(
  next
) {
  const { error } =
    await db
      .from('settings')
      .upsert({
        user_id: user.id,
        custom_categories: next,
        monthly_budgets:
          settings.monthly_budgets ||
          [],
        savings_goals:
          settings.savings_goals ||
          [],
        updated_at:
          new Date()
            .toISOString()
      });

  if (error) {
    throw error;
  }

  settings.custom_categories =
    next;
}

function cats(kind) {
  return allCategoriesForKind(
    kind
  );
}

/* =========================================================
   SVG
========================================================= */

function svgIcon(name) {
  const start = `
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
  `;

  const icons = {
    money: `
      <rect x="3" y="6" width="18" height="12" rx="2"/>
      <circle cx="12" cy="12" r="2.5"/>
      <path d="M6 9h.01M18 15h.01"/>
    `,

    briefcase: `
      <rect x="3" y="7" width="18" height="12" rx="2"/>
      <path d="M9 7V5h6v2"/>
      <path d="M3 11.5c5.5 3 12.5 3 18 0"/>
    `,

    coin: `
      <circle cx="12" cy="12" r="8"/>
      <path d="M12 7.5v9"/>
    `,

    percent: `
      <circle cx="7" cy="7" r="2"/>
      <circle cx="17" cy="17" r="2"/>
      <path d="M18 6L6 18"/>
    `,

    plusCircle: `
      <circle cx="12" cy="12" r="8"/>
      <path d="M12 8v8M8 12h8"/>
    `,

    food: `
      <path d="M7 3v7M4.5 3v4.5A2.5 2.5 0 0 0 7 10v11"/>
      <path d="M16 3c2.5 2.5 2.5 7 0 9v9"/>
    `,

    heart: `
      <path d="M20.8 5.8a5 5 0 0 0-7.1 0L12 7.5l-1.7-1.7a5 5 0 1 0-7.1 7.1L12 21l8.8-8.1a5 5 0 0 0 0-7.1z"/>
    `,

    subscription: `
      <rect x="4" y="5" width="16" height="14" rx="3"/>
      <path d="M8 9h8M8 13h5"/>
    `,

    phone: `
      <rect x="7" y="2.5" width="10" height="19" rx="2"/>
    `,

    bag: `
      <path d="M5 8h14l1 13H4L5 8z"/>
      <path d="M9 8V6a3 3 0 0 1 6 0v2"/>
    `,

    bus: `
      <rect x="5" y="3" width="14" height="16" rx="3"/>
      <path d="M7 8h10"/>
    `,

    medical: `
      <rect x="4" y="7" width="16" height="13" rx="2"/>
      <path d="M12 10v6M9 13h6"/>
    `,

    ticket: `
      <path d="M4 7h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4V7z"/>
    `,

    bank: `
      <path d="M3 9l9-5 9 5"/>
      <path d="M5 10h14M5 19h14"/>
      <path d="M7 10v9M11 10v9M15 10v9M19 10v9"/>
    `,

    tag: `
      <path d="M3 12V5a2 2 0 0 1 2-2h7l9 9-9 9-9-9z"/>
      <circle cx="8" cy="8" r="1.2"/>
    `,

    house: `
      <path d="M3 11l9-8 9 8"/>
      <path d="M5 10v11h14V10"/>
    `,

    shield: `
      <path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3z"/>
    `,

    buy: `
      <circle cx="12" cy="12" r="8"/>
      <path d="M12 7v10M8 13l4 4 4-4"/>
    `,

    sell: `
      <circle cx="12" cy="12" r="8"/>
      <path d="M12 17V7M8 11l4-4 4 4"/>
    `,

    dividend: `
      <rect x="3" y="6" width="18" height="12" rx="2"/>
      <path d="M6 10h12M7 14h4"/>
      <circle cx="16" cy="14" r="2"/>
    `,

    exchange: `
      <circle cx="12" cy="12" r="8"/>
      <path d="M7.5 10h9"/>
      <path d="M14 7.5l2.5 2.5-2.5 2.5"/>
      <path d="M16.5 14h-9"/>
    `
  };

  return (
    start +
    (
      icons[name] ||
      icons.plusCircle
    ) +
    '</svg>'
  );
}

function categoryIcon(t) {
  const category =
    String(
      t.category || ''
    );

  if (
    category.includes('급여')
  ) {
    return svgIcon('money');
  }

  if (
    category.includes('부업')
  ) {
    return svgIcon(
      'briefcase'
    );
  }

  if (
    category.includes('용돈')
  ) {
    return svgIcon('money');
  }

  if (
    category.includes('캐시백')
  ) {
    return svgIcon('coin');
  }

  if (
    category.includes('이자')
  ) {
    return svgIcon(
      'percent'
    );
  }

  if (
    category.includes('식비')
  ) {
    return svgIcon('food');
  }

  if (
    category.includes('데이트')
  ) {
    return svgIcon('heart');
  }

  if (
    category.includes('구독')
  ) {
    return svgIcon(
      'subscription'
    );
  }

  if (
    category.includes('통신')
  ) {
    return svgIcon('phone');
  }

  if (
    category.includes('쇼핑')
  ) {
    return svgIcon('bag');
  }

  if (
    category.includes('교통')
  ) {
    return svgIcon('bus');
  }

  if (
    category.includes('의료')
  ) {
    return svgIcon(
      'medical'
    );
  }

  if (
    category.includes('여가')
  ) {
    return svgIcon('ticket');
  }

  if (
    category.includes('적금')
  ) {
    return svgIcon('bank');
  }

  if (
    category.includes('예금')
  ) {
    return svgIcon('tag');
  }

  if (
    category.includes('청약')
  ) {
    return svgIcon('house');
  }

  if (
    category.includes('비상금')
  ) {
    return svgIcon('shield');
  }

  if (
    category.includes(
      '외화 구매'
    ) ||
    category.includes(
      '외화 판매'
    ) ||
    category.includes(
      '외화 결제'
    )
  ) {
    return svgIcon(
      'exchange'
    );
  }

  if (
    category.includes('매수')
  ) {
    return svgIcon('buy');
  }

  if (
    category.includes('매도')
  ) {
    return svgIcon('sell');
  }

  if (
    category.includes('배당')
  ) {
    return svgIcon(
      'dividend'
    );
  }

  return svgIcon(
    'plusCircle'
  );
}

/* =========================================================
   데이터 로드
========================================================= */

async function load() {
  const [
    transactionResult,
    settingResult,
    fxResult
  ] = await Promise.all([
    db
      .from('transactions')
      .select('*')
      .order(
        'date',
        {
          ascending: false
        }
      ),

    db
      .from('settings')
      .select('*')
      .eq(
        'user_id',
        user.id
      )
      .maybeSingle(),

    db
      .from('fx_payments')
      .select('*')
      .order(
        'date',
        {
          ascending: false
        }
      )
  ]);

  if (
    transactionResult.error
  ) {
    throw (
      transactionResult.error
    );
  }

  if (settingResult.error) {
    throw settingResult.error;
  }

  tx =
    transactionResult.data ||
    [];

  settings =
    settingResult.data ||
    settings;

  /* fx_payments 테이블이 아직 없어도 기존 기능은 그대로 동작 */
  fxReady = !fxResult.error;

  fxPayments =
    fxReady
      ? fxResult.data || []
      : [];

  render();
}

/* =========================================================
   로그인
========================================================= */

function auth(msg = '') {
  root.innerHTML = `
    <main class="auth">

      <h1>재하 가계부</h1>

      <form
        id="login"
        class="panel"
      >

        <label>이메일</label>

        <input
          name="email"
          type="email"
          required
        >

        <label>비밀번호</label>

        <input
          name="password"
          type="password"
          required
        >

        <div class="actions">

          <button>
            로그인
          </button>

          <button
            type="button"
            class="soft"
            id="signup"
          >
            첫 계정 만들기
          </button>

        </div>

        <p>${esc(msg)}</p>

      </form>

    </main>
  `;

  const form =
    root.querySelector(
      '#login'
    );

  form.onsubmit =
    async e => {
      e.preventDefault();

      const data =
        new FormData(form);

      const { error } =
        await db.auth
          .signInWithPassword({
            email:
              data.get('email'),

            password:
              data.get(
                'password'
              )
          });

      if (error) {
        auth(error.message);
      }
    };

  root
    .querySelector(
      '#signup'
    )
    .onclick =
    async () => {
      const data =
        new FormData(form);

      const { error } =
        await db.auth
          .signUp({
            email:
              data.get('email'),

            password:
              data.get(
                'password'
              )
          });

      auth(
        error
          ? error.message
          : '이메일 인증 후 로그인하세요.'
      );
    };
}

/* =========================================================
   상단 메뉴
========================================================= */

function nav() {
  return `
    <header class="nav">

      <div class="nav-capsule">

        ${[
          '홈',
          '내역',
          '캘린더',
          '통계',
          '외화',
          '설정'
        ].map(item => `
          <button
            data-view="${item}"
            class="${
              view === item
                ? 'on'
                : ''
            }"
          >
            ${item}
          </button>
        `).join('')}

      </div>

      <button
        id="add"
        class="add"
        aria-label="거래 추가"
      >
        ＋
      </button>

    </header>
  `;
}

/* =========================================================
   월 이동
========================================================= */

function monthbar() {
  return `
    <div class="month">

      <button id="prev">
        ‹
      </button>

      <div>

        <b>
          ${month.getFullYear()}년
          ${month.getMonth() + 1}월
        </b>

        <button id="today">
          오늘
        </button>

      </div>

      <button id="next">
        ›
      </button>

    </div>
  `;
}

/* =========================================================
   홈
========================================================= */

function cards(s) {
  return `
    <section
      class="cards home-summary"
    >

      <article
        class="
          summary-card
          summary-income
        "
      >
        <div class="summary-label">
          수입
        </div>

        <b>
          +${won(s.income)}
        </b>
      </article>

      <article
        class="
          summary-card
          summary-expense
        "
      >
        <div class="summary-label">
          지출
        </div>

        <b>
          −${won(s.expense)}
        </b>
      </article>

      <article
        class="
          summary-card
          summary-saving
        "
      >
        <div class="summary-label">
          저축
        </div>

        <b>
          ${won(s.saving)}
        </b>
      </article>

      <article
        class="
          summary-card
          summary-investment
        "
      >

        <div class="summary-label">
          투자
        </div>

        <div
          class="investment-part"
        >
          <span>
            매도·배당금·외화 판매
          </span>

          <b>
            +${won(s.plus)}
          </b>
        </div>

        <div
          class="investment-divider"
        ></div>

        <div
          class="investment-part"
        >
          <span>
            매수·외화 구매
          </span>

          <b>
            −${won(s.buy)}
          </b>
        </div>

      </article>

    </section>
  `;
}

function home() {
  const items =
    monthly();

  const s =
    sum(items);

  return `
    ${monthbar()}

    <section class="balance">

      <span>
        이번 달 생활수지
      </span>

      <b>
        ${signedMoney(
          s.balance
        )}
      </b>

    </section>

    ${cards(s)}

    ${fxHomeSummary()}
  `;
}

/* =========================================================
   거래 목록
========================================================= */

function rows(items) {
  if (!items.length) {
    return `
      <div class="empty">
        거래가 없어요.
      </div>
    `;
  }

  return `
    <div class="rows">

      ${items.map(t => `
        <div
          class="row"
          data-id="${t.id}"
        >

          <div class="row-icon">
            ${categoryIcon(t)}
          </div>

          <div class="row-copy">

            <b class="row-title">
              ${esc(t.title)}
            </b>

            <small class="row-meta">

              ${esc(
                normalizedCategory(
                  t.category
                )
              )}

              ${
                !t._fx &&
                Number(t.fx_amount) > 0
                  ? `
                    <span
                      class="row-divider"
                    >
                      ·
                    </span>

                    ${fxFormat(
                      t.fx_currency,
                      t.fx_amount
                    )}
                  `
                  : ''
              }

              <span
                class="row-divider"
              >
                ·
              </span>

              ${shortDate(t.date)}

              ${
                t.repeat_series_id
                  ? `
                    <span
                      class="repeat-mark"
                    >
                      ↻
                    </span>
                  `
                  : ''
              }

            </small>

            ${
              String(
                t.note || ''
              ).trim()
                ? `
                  <small
                    class="row-note"
                  >
                    ${esc(t.note)}
                  </small>
                `
                : ''
            }

            ${
              t._fx &&
              t.balanceAfter != null
                ? `
                  <small
                    class="fx-balance-after"
                  >
                    외화 잔액 ${fxFormat(
                      t.fx_currency,
                      t.balanceAfter
                    )}
                  </small>
                `
                : ''
            }

          </div>

          <strong
            class="row-amount"
          >
            ${
              t._fx
                ? fxFormat(
                    t.fx_currency,
                    -t.fx_amount
                  )
                : money(t)
            }
          </strong>

        </div>
      `).join('')}

    </div>
  `;
}

/* =========================================================
   내역
========================================================= */

function historyPeriodItems() {
  if (historyMode === 'day') {
    return daily(
      historyDate
    );
  }

  if (
    historyMode === 'year'
  ) {
    return yearly(
      historyDate
        .getFullYear()
    );
  }

  const key =
    ym(historyDate);

  return tx.filter(
    t =>
      date(t.date)
        .startsWith(key)
  );
}

function historyInPeriod(t) {
  if (historyMode === 'day') {
    return (
      date(t.date) ===
      date(historyDate)
    );
  }

  if (historyMode === 'year') {
    return (
      toDate(t.date)
        .getFullYear() ===
      historyDate.getFullYear()
    );
  }

  return date(t.date)
    .startsWith(
      ym(historyDate)
    );
}

/* 외화 결제: 지출 쪽에 함께 보여주되 금액은 외화 기준, 원화 합계에는 넣지 않음 */
function fxHistoryItems() {
  if (!fxPayments.length) {
    return [];
  }

  const balanceById = {};

  fxLedger().events.forEach(e => {
    if (e.source === 'pay') {
      balanceById[e.id] =
        e.balanceAfter;
    }
  });

  return fxPayments
    .map(p => ({
      _fx: true,
      id: `fx:${p.id}`,
      kind: '지출',
      category: '외화 결제',
      title: p.title,
      note: p.note || '',
      date: p.date,
      created_at: p.created_at,
      amount: 0,
      fx_currency: p.currency,
      fx_amount: Number(p.fx_amount),
      balanceAfter:
        balanceById[p.id]
    }))
    .filter(historyInPeriod);
}

function historyBaseItems() {
  let items =
    historyPeriodItems();

  const fxItems =
    fxHistoryItems();

  if (fxItems.length) {
    items =
      [...items, ...fxItems]
        .sort((a, b) =>
          date(b.date)
            .localeCompare(
              date(a.date)
            )
        );
  }

  if (filter !== '전체') {
    items =
      items.filter(
        t =>
          t.kind === filter
      );
  }

  if (
    categoryFilter !==
    '전체'
  ) {
    items =
      items.filter(
        t =>
          normalizedCategory(
            t.category
          ) ===
          categoryFilter
      );
  }

  if (searchQuery.trim()) {
    const q =
      searchQuery
        .trim()
        .toLowerCase();

    items =
      items.filter(t =>
        [
          t.title,
          normalizedCategory(
            t.category
          ),
          t.note
        ]
          .join(' ')
          .toLowerCase()
          .includes(q)
      );
  }

  return items;
}

function historySummary(items) {
  const krw =
    items.filter(t => !t._fx);

  const fx =
    items.filter(t => t._fx);

  if (!fx.length) {
    return krwHistorySummary(krw);
  }

  const totals = {};

  fx.forEach(t => {
    totals[t.fx_currency] =
      (totals[t.fx_currency] || 0) +
      t.fx_amount;
  });

  const fxText =
    `외화 결제 ${fx.length}건　` +
    Object.entries(totals)
      .map(([code, value]) =>
        fxFormat(code, -value)
      )
      .join(', ');

  return krw.length
    ? `${krwHistorySummary(krw)}　${fxText}`
    : fxText;
}

function krwHistorySummary(items) {
  const count =
    items.length;

  if (!items.length) {
    return '0건';
  }

  if (filter === '저축') {
    const total =
      items.reduce(
        (s, t) =>
          s +
          Number(
            t.amount || 0
          ),
        0
      );

    return (
      `${count}건　총 ` +
      `${won(total)}`
    );
  }

  if (filter === '수입') {
    const total =
      items.reduce(
        (s, t) =>
          s +
          Number(
            t.amount || 0
          ),
        0
      );

    return (
      `${count}건　총 ` +
      `+${won(total)}`
    );
  }

  if (filter === '지출') {
    const total =
      items.reduce(
        (s, t) =>
          s +
          Number(
            t.amount || 0
          ),
        0
      );

    return (
      `${count}건　총 ` +
      `−${won(total)}`
    );
  }

  const total =
    items.reduce(
      (s, t) =>
        s +
        signedValue(t),
      0
    );

  return (
    `${count}건　총 ` +
    `${signedMoney(total)}`
  );
}

function historyPeriodTitle() {
  const y =
    historyDate
      .getFullYear();

  const m =
    historyDate
      .getMonth() + 1;

  const d =
    historyDate
      .getDate();

  if (
    historyMode === 'year'
  ) {
    return `${y}년`;
  }

  if (
    historyMode === 'day'
  ) {
    return (
      `${y}년 ${m}월 ` +
      `${d}일`
    );
  }

  return `${y}년 ${m}월`;
}

function history() {
  const items =
    historyBaseItems();

  const categories = [
    ...allCategoriesForKind(
      filter
    )
  ];

  if (
    fxPayments.length &&
    (
      filter === '전체' ||
      filter === '지출'
    ) &&
    !categories.includes(
      '외화 결제'
    )
  ) {
    categories.push(
      '외화 결제'
    );
  }

  return `
    <section
      class="history-toolbar"
    >

      <div
        class="history-top-row"
      >

        <div
          class="
            history-period-toggle
          "
        >

          ${[
            ['month', '월'],
            ['year', '연'],
            ['day', '일']
          ].map(
            ([mode, label]) => `
              <button
                data-history-mode="${mode}"
                class="${
                  historyMode ===
                  mode
                    ? 'on'
                    : ''
                }"
              >
                ${label}
              </button>
            `
          ).join('')}

        </div>

        <div
          class="
            history-search-wrap
          "
        >
          <input
            id="search"
            value="${
              esc(searchQuery)
            }"
            placeholder="이름, 카테고리, 메모 검색"
          >
        </div>

        <div
          class="
            history-period-nav
          "
        >

          <button id="prev">
            ‹
          </button>

          <b>
            ${
              historyPeriodTitle()
            }
          </b>

          <button
            id="today"
            class="history-today"
          >
            오늘
          </button>

          <button id="next">
            ›
          </button>

        </div>

      </div>

      <div
        class="history-bottom-row"
      >

        <div
          class="history-spacer"
        ></div>

        <div
          class="
            history-filter-row
          "
        >

          <div class="tabs">

            ${[
              '전체',
              ...kinds
            ].map(item => `
              <button
                data-filter="${item}"
                class="${
                  filter === item
                    ? 'on'
                    : ''
                }"
              >
                ${item}
              </button>
            `).join('')}

          </div>

        </div>

        <div
          class="
            category-filter-wrap
          "
        >

          <button
            id="categoryButton"
            class="category-button"
          >

            <span
              class="
                category-button-icon
              "
            >
              ${svgIcon('tag')}
            </span>

            <span>
              ${
                categoryFilter ===
                '전체'
                  ? '카테고리'
                  : esc(
                      categoryFilter
                    )
              }
            </span>

            <span
              class="
                category-chevron
              "
            >
              ⌄
            </span>

          </button>

          <div
            id="categoryMenu"
            class="category-menu"
            hidden
          >

            <button
              data-category="전체"
              class="${
                categoryFilter ===
                '전체'
                  ? 'on'
                  : ''
              }"
            >
              <span
                class="menu-icon"
              >
                ${
                  svgIcon(
                    'plusCircle'
                  )
                }
              </span>

              전체 카테고리
            </button>

            ${categories.map(
              category => `
                <button
                  data-category="${
                    esc(category)
                  }"
                  class="${
                    categoryFilter ===
                    category
                      ? 'on'
                      : ''
                  }"
                >
                  <span
                    class="menu-icon"
                  >
                    ${categoryIcon({
                      kind:
                        filter ===
                        '전체'
                          ? ''
                          : filter,
                      category
                    })}
                  </span>

                  ${esc(category)}
                </button>
              `
            ).join('')}

          </div>

        </div>

      </div>

      <div
        class="
          history-result-summary
        "
      >
        ${historySummary(items)}
      </div>

    </section>

    <div id="result">
      ${rows(items)}
    </div>
  `;
}

/* =========================================================
   캘린더
========================================================= */

function calendarCardClass(t) {
  return ({
    수입: 'income',
    지출: 'expense',
    저축: 'saving',
    투자: 'investment'
  })[t.kind] || '';
}

function dailyCashflow(items) {
  return items.reduce(
    (total, t) =>
      total +
      signedValue(t),
    0
  );
}

function cashflowText(value) {
  if (value > 0) {
    return {
      className:
        'positive',
      text:
        num(value)
    };
  }

  if (value < 0) {
    return {
      className:
        'negative',
      text:
        num(
          Math.abs(value)
        )
    };
  }

  return {
    className: 'zero',
    text: '0'
  };
}

function calendar() {
  const year =
    month.getFullYear();

  const monthIndex =
    month.getMonth();

  const firstDay =
    new Date(
      year,
      monthIndex,
      1,
      12
    ).getDay();

  const currentMonthDays =
    new Date(
      year,
      monthIndex + 1,
      0,
      12
    ).getDate();

  const previousMonthDays =
    new Date(
      year,
      monthIndex,
      0,
      12
    ).getDate();

  const todayKey =
    date(new Date());

  let cells = '';

  for (
    let i = 0;
    i < 42;
    i++
  ) {
    const dayNumber =
      i - firstDay + 1;

    let d;

    if (dayNumber < 1) {
      d =
        new Date(
          year,
          monthIndex - 1,
          previousMonthDays +
            dayNumber,
          12
        );
    } else if (
      dayNumber >
      currentMonthDays
    ) {
      d =
        new Date(
          year,
          monthIndex + 1,
          dayNumber -
            currentMonthDays,
          12
        );
    } else {
      d =
        new Date(
          year,
          monthIndex,
          dayNumber,
          12
        );
    }

    const key =
      date(d);

    const items =
      tx
        .filter(
          t =>
            date(t.date) === key
        )
        .sort(
          (a, b) =>
            new Date(
              a.created_at ||
              a.date
            ) -
            new Date(
              b.created_at ||
              b.date
            )
        );

    const flowInfo =
      cashflowText(
        dailyCashflow(items)
      );

    const isOther =
      d.getMonth() !==
      monthIndex;

    const isToday =
      key === todayKey;

    const visibleCount = 3;

    cells += `
      <div
        class="
          day
          ${isOther ? 'other' : ''}
          ${
            isToday
              ? 'today-cell'
              : ''
          }
        "
      >

        <div class="day-head">

          <button
            class="day-number"
            data-open-date="${key}"
          >
            ${d.getDate()}
          </button>

          ${
            items.length
              ? `
                <button
                  class="
                    day-flow
                    ${flowInfo.className}
                  "
                  data-open-date="${key}"
                >
                  ${flowInfo.text}
                </button>
              `
              : `
                <span
                  class="
                    day-flow-spacer
                  "
                ></span>
              `
          }

          <button
            class="day-add"
            data-add-date="${key}"
          >
            ＋
          </button>

        </div>

        <div
          class="calendar-items"
        >

          ${items
            .slice(
              0,
              visibleCount
            )
            .map(t => `
              <button
                class="
                  calendar-item
                  ${
                    calendarCardClass(
                      t
                    )
                  }
                "
                data-id="${t.id}"
              >

                <b>
                  ${esc(t.title)}
                </b>

                <strong>
                  ${money(t)}
                </strong>

                <small>
                  ${esc(
                    normalizedCategory(
                      t.category
                    )
                  )}
                </small>

              </button>
            `)
            .join('')}

        </div>

        ${
          items.length >
          visibleCount
            ? `
              <button
                class="more-count"
                data-open-date="${key}"
              >
                +${
                  items.length -
                  visibleCount
                }건
              </button>
            `
            : ''
        }

      </div>
    `;
  }

  return `
    ${monthbar()}

    <div class="week">

      ${[
        '일',
        '월',
        '화',
        '수',
        '목',
        '금',
        '토'
      ].map(day => `
        <span>
          ${day}
        </span>
      `).join('')}

    </div>

    <div class="calendar">
      ${cells}
    </div>
  `;
}

/* =========================================================
   통계
========================================================= */

function transactionsForStatKind(
  items,
  kind
) {
  if (kind === '생활수지') {
    return items.filter(
      t =>
        t.kind === '수입' ||
        t.kind === '지출' ||
        t.kind === '투자'
    );
  }

  return items.filter(
    t => t.kind === kind
  );
}

function normalizedStatCategory(
  t
) {
  const category =
    normalizedCategory(
      String(
        t.category || '기타'
      )
    );

  if (
    statKind === '생활수지'
  ) {
    if (t.kind === '수입') {
      return '수입';
    }

    if (t.kind === '지출') {
      return '지출';
    }

    return category;
  }

  return category;
}

function statCategoryValue(t) {
  const amount =
    Number(t.amount || 0);

  if (
    statKind === '생활수지'
  ) {
    return signedValue(t);
  }

  if (statKind === '투자') {
    return (
      inv(t) === 'buy'
        ? -amount
        : amount
    );
  }

  return amount;
}

function categoryTotalsForYear(
  year,
  kind = statKind
) {
  const items =
    transactionsForStatKind(
      yearly(year),
      kind
    );

  const totals = {};

  items.forEach(t => {
    let category =
      normalizedCategory(
        t.category || '기타'
      );

    if (
      kind === '생활수지'
    ) {
      if (t.kind === '수입') {
        category = '수입';
      } else if (
        t.kind === '지출'
      ) {
        category = '지출';
      }
    }

    let value =
      Number(t.amount || 0);

    if (
      kind === '생활수지'
    ) {
      value =
        signedValue(t);
    } else if (
      kind === '투자' &&
      inv(t) === 'buy'
    ) {
      value = -value;
    }

    totals[category] =
      (
        totals[category] ||
        0
      ) +
      value;
  });

  return totals;
}

const STAT_COLOR_COUNT = 24;

function statColorMap(
  categories
) {
  const map = new Map();

  const preferred = new Map([
    ['데이트비', 24],
    ['통신요금', 25],
    ['여가생활비', 26]
  ]);

  const reserved =
    new Set(preferred.values());

  let nextColor = 0;

  [
    ...new Set(categories)
  ].forEach(category => {
    if (preferred.has(category)) {
      map.set(
        category,
        preferred.get(category)
      );
      return;
    }

    while (reserved.has(nextColor)) {
      nextColor++;
    }

    map.set(
      category,
      nextColor % STAT_COLOR_COUNT
    );

    nextColor++;
  });

  return map;
}

function statColorOverrides(
  colors,
  kind = statKind
) {
  const rules = [];

  colors.forEach(
    (index, category) => {
      const color =
        categoryColor(
          kind,
          category
        );

      if (
        /^#[0-9a-f]{6}$/i
          .test(color)
      ) {
        rules.push(`
          .stat-color-${index},
          .stat-color-${index}::before,
          .stat-color-${index}::after {
            background:${color} !important;
            border-color:${color} !important;
          }
        `);
      }
    }
  );

  return rules.length
    ? `<style>${rules.join('')}</style>`
    : '';
}

function compactStatMoney(value) {
  const n = Math.abs(
    Number(value || 0)
  );

  if (n >= 100000000) {
    const eok = n / 100000000;
    return `${
      eok >= 10
        ? Math.round(eok)
        : eok
            .toFixed(1)
            .replace(/\.0$/, '')
    }억`;
  }

  if (n >= 10000) {
    const man = n / 10000;
    return `${
      man >= 100
        ? Math.round(man)
        : man
            .toFixed(1)
            .replace(/\.0$/, '')
    }만`;
  }

  return num(n);
}

function statCategoryUniverse(
  kind = statKind
) {
  if (kind === '생활수지') {
    return [];
  }

  return allCategoriesForKind(
    kind
  );
}

function statLegend(
  categories,
  colors
) {
  if (!categories.length) {
    return '';
  }

  return `
    <div class="stat-legend-wrap">

      <div class="stat-legend-actions">
        <button
          type="button"
          data-stat-toggle-all
        >
          ${
            categories.every(
              category =>
                hiddenStatCategories.has(category)
            )
              ? '전체 선택'
              : '전체 해제'
          }
        </button>
      </div>

      <div
        class="
          stat-legend
          stat-filter-legend
        "
      >
        ${categories.map(
          category => `
            <button
              type="button"
              data-stat-category="${
                esc(category)
              }"
              class="${
                hiddenStatCategories
                  .has(category)
                  ? 'off'
                  : ''
              }"
            >
              <i
                class="
                  stat-color-${
                    colors.get(
                      category
                    )
                  }
                "
              ></i>

              <span>
                ${esc(category)}
              </span>
            </button>
          `
        ).join('')}
      </div>

    </div>
  `;
}

function monthlyStats(year) {
  const universe =
    statCategoryUniverse(statKind);

  const colors =
    statColorMap(universe);

  const monthData =
    Array.from(
      { length: 12 },
      () => ({})
    );

  for (let m = 0; m < 12; m++) {
    const items =
      tx.filter(t => {
        const d = toDate(t.date);

        return (
          d.getFullYear() === year &&
          d.getMonth() === m
        );
      });

    transactionsForStatKind(
      items,
      statKind
    ).forEach(t => {
      const category =
        normalizedStatCategory(t);

      monthData[m][category] =
        (
          monthData[m][category] || 0
        ) + statCategoryValue(t);
    });
  }

  const categories =
    universe.filter(category =>
      monthData.some(data =>
        Math.abs(
          data[category] || 0
        ) > 0
      )
    );

  const activeCategories =
    categories.filter(category =>
      !hiddenStatCategories.has(
        category
      )
    );

  const maxValue =
    Math.max(
      1,
      ...monthData.flatMap(data =>
        activeCategories.map(
          category =>
            Math.abs(
              data[category] || 0
            )
        )
      )
    );

  const maxVisiblePerMonth =
    Math.max(
      1,
      ...monthData.map(data =>
        activeCategories.filter(
          category =>
            Math.abs(
              data[category] || 0
            ) > 0
        ).length
      )
    );

  const investment =
    statKind === '투자';

  const showMonthlyMode =
    statKind === '수입' ||
    statKind === '지출' ||
    statKind === '저축';

  if (
    showMonthlyMode &&
    statMonthlyView === 'stacked'
  ) {
    return stackedMonthlyStats(
      year,
      monthData,
      categories,
      activeCategories,
      colors
    );
  }

  return `
    <section class="stat-section">

      ${statColorOverrides(colors)}

      <div class="stat-title-row">
        <h2>
          월별 ${statKind}
        </h2>

        ${
          showMonthlyMode
            ? `
              <div class="stat-month-view-tabs">
                <button
                  type="button"
                  data-stat-month-view="separate"
                  class="${
                    statMonthlyView === 'separate'
                      ? 'on'
                      : ''
                  }"
                >
                  항목별 막대
                </button>
                <button
                  type="button"
                  data-stat-month-view="stacked"
                >
                  누적 막대
                </button>
              </div>
            `
            : ''
        }
      </div>

      ${
        investment
          ? investmentAnnualSummary(year)
          : ''
      }

      <div
        class="
          stat-month-chart
          stat-density-${
            Math.min(
              9,
              maxVisiblePerMonth
            )
          }
          ${
            investment
              ? 'investment-month-chart'
              : ''
          }
        "
        style="
          --stat-category-count:${
            maxVisiblePerMonth
          }
        "
      >

        ${monthData.map(
          (data, monthIndex) => {
            const monthCategories =
              activeCategories.filter(
                category =>
                  Math.abs(
                    data[category] || 0
                  ) > 0
              );

            const monthTotal =
              Object.values(data)
                .reduce(
                  (sum, value) =>
                    sum +
                    Math.abs(
                      Number(value || 0)
                    ),
                  0
                );

            return `
              <button
                type="button"
                class="stat-month-group"
                data-stat-month="${
                  monthIndex
                }"
              >
                <span
                  class="stat-month-label"
                >
                  <b>${monthIndex + 1}월</b>
                  ${
                    showMonthlyMode
                      ? `
                        <small>
                          ${
                            monthTotal
                              ? compactStatMoney(
                                  monthTotal
                                )
                              : ''
                          }
                        </small>
                      `
                      : ''
                  }
                </span>

                <span
                  class="stat-month-bars"
                >
                  ${
                    monthCategories.length
                      ? monthCategories
                          .map(category => {
                            const value =
                              data[category];

                            const absolute =
                              Math.abs(value);

                            const width =
                              Math.max(
                                1.5,
                                (
                                  absolute /
                                  maxValue
                                ) * (
                                  investment
                                    ? 50
                                    : 82
                                )
                              );

                            const amount =
                              `${
                                investment &&
                                value < 0
                                  ? '−'
                                  : ''
                              }${
                                compactStatMoney(
                                  absolute
                                )
                              }`;

                            if (investment) {
                              return `
                                <span
                                  class="
                                    stat-month-bar-line
                                    bipolar
                                    ${
                                      value < 0
                                        ? 'negative'
                                        : 'positive'
                                    }
                                  "
                                >
                                  <span
                                    class="
                                      stat-month-bar-space
                                      bipolar-space
                                    "
                                  >
                                    <i class="stat-month-zero"></i>

                                    <span
                                      class="
                                        stat-bipolar-side
                                        negative-side
                                      "
                                    >
                                      ${
                                        value < 0
                                          ? `
                                            <span
                                              class="
                                                stat-bipolar-bar-wrap
                                              "
                                              style="
                                                width:${
                                                  Math.min(
                                                    64,
                                                    width * 2
                                                  )
                                                }%
                                              "
                                            >
                                              <i
                                                class="
                                                  stat-month-bar
                                                  stat-color-${
                                                    colors.get(
                                                      category
                                                    )
                                                  }
                                                "
                                              ></i>
                                              <small>
                                                ${amount}
                                              </small>
                                            </span>
                                          `
                                          : ''
                                      }
                                    </span>

                                    <span
                                      class="
                                        stat-bipolar-side
                                        positive-side
                                      "
                                    >
                                      ${
                                        value > 0
                                          ? `
                                            <span
                                              class="
                                                stat-bipolar-bar-wrap
                                              "
                                              style="
                                                width:${
                                                  Math.min(
                                                    64,
                                                    width * 2
                                                  )
                                                }%
                                              "
                                            >
                                              <i
                                                class="
                                                  stat-month-bar
                                                  stat-color-${
                                                    colors.get(
                                                      category
                                                    )
                                                  }
                                                "
                                              ></i>
                                              <small>
                                                ${amount}
                                              </small>
                                            </span>
                                          `
                                          : ''
                                      }
                                    </span>
                                  </span>
                                </span>
                              `;
                            }

                            return `
                              <span
                                class="stat-month-bar-line"
                              >
                                <span
                                  class="stat-month-bar-space"
                                >
                                  <span
                                    class="stat-standard-bar-wrap"
                                    style="width:${width}%"
                                  >
                                    <i
                                      class="
                                        stat-month-bar
                                        stat-color-${
                                          colors.get(
                                            category
                                          )
                                        }
                                      "
                                    ></i>
                                    <small>
                                      ${amount}
                                    </small>
                                  </span>
                                </span>
                              </span>
                            `;
                          })
                          .join('')
                      : `
                        <span class="stat-month-empty"></span>
                      `
                  }
                </span>
              </button>
            `;
          }
        ).join('')}

      </div>

      ${statLegend(
        categories,
        colors
      )}

    </section>
  `;
}

function stackedMonthlyStats(
  year,
  monthData,
  categories,
  activeCategories,
  colors
) {
  const totals =
    monthData.map(data =>
      activeCategories.reduce(
        (sum, category) =>
          sum +
          Math.abs(
            Number(
              data[category] || 0
            )
          ),
        0
      )
    );

  const maxTotal =
    Math.max(
      1,
      ...totals
    );

  return `
    <section class="
      stat-section
      stacked-stat-section
    ">

      ${statColorOverrides(colors)}

      <div class="stat-title-row">
        <h2>
          월별 ${statKind}
        </h2>

        <div class="stat-month-view-tabs">
          <button
            type="button"
            data-stat-month-view="separate"
          >
            항목별 막대
          </button>
          <button
            type="button"
            data-stat-month-view="stacked"
            class="on"
          >
            누적 막대
          </button>
        </div>
      </div>

      <div class="stacked-month-chart">
        ${monthData.map(
          (data, monthIndex) => {
            const total =
              totals[monthIndex];

            const overallWidth =
              total
                ? Math.max(
                    1.5,
                    (
                      total /
                      maxTotal
                    ) * 86
                  )
                : 0;

            return `
              <button
                type="button"
                class="stacked-month-row"
                data-stat-month="${
                  monthIndex
                }"
              >
                <span class="stacked-month-label">
                  <b>${monthIndex + 1}월</b></span>

                <span class="stacked-month-space">
                  ${
                    total
                      ? `
                        <span
                          class="stacked-bar-with-total"
                          style="width:${overallWidth}%"
                        >
                          <span class="stacked-month-bar">
                          ${activeCategories
                            .filter(
                              category =>
                                Math.abs(
                                  data[category] || 0
                                ) > 0
                            )
                            .map(category => `
                              <i
                                class="
                                  stat-color-${
                                    colors.get(
                                      category
                                    )
                                  }
                                "
                                style="
                                  width:${
                                    (
                                      Math.abs(
                                        data[category]
                                      ) /
                                      total
                                    ) * 100
                                  }%
                                "
                              ></i>
                            `)
                            .join('')}
                          </span>
                          <small class="stacked-total">${compactStatMoney(total)}</small>
                        </span>
                      `
                      : ''
                  }
                </span>
              </button>
            `;
          }
        ).join('')}
      </div>

      ${statLegend(
        categories,
        colors
      )}
    </section>
  `;
}

function investmentAnnualSummary(year) {
  const items = yearly(year).filter(t => t.kind === '투자');
  let expense = 0;
  let income = 0;

  items.forEach(t => {
    const value = Math.abs(Number(t.amount || 0));
    const direction = inv(t);

    if (direction === 'buy') expense += value;
    if (direction === 'plus') income += value;
  });

  const net = income - expense;

  return `
    <div class="investment-annual-summary">
      <div><span>총 지출</span><b class="negative">−${won(expense)}</b></div>
      <div><span>총 수익</span><b class="positive">+${won(income)}</b></div>
      <div class="net"><span>합계</span><b class="${net >= 0 ? 'positive' : 'negative'}">${signedMoney(net)}</b></div>
    </div>
  `;
}

function monthlyDetailStats(
  year,
  monthIndex
) {
  const universe =
    statCategoryUniverse(
      statKind
    );

  const colors =
    statColorMap(universe);

  const items =
    tx.filter(t => {
      const d =
        toDate(t.date);

      return (
        d.getFullYear() ===
          year &&
        d.getMonth() ===
          monthIndex
      );
    });

  const relevant =
    transactionsForStatKind(
      items,
      statKind
    );

  const totals = {};

  relevant.forEach(t => {
    const category =
      normalizedStatCategory(t);

    totals[category] =
      (
        totals[category] ||
        0
      ) +
      statCategoryValue(t);
  });

  const categories =
    universe.filter(
      category =>
        Math.abs(
          totals[category] || 0
        ) > 0
    );

  const visibleEntries =
    categories
      .filter(
        category =>
          !hiddenStatCategories
            .has(category)
      )
      .map(
        category => [
          category,
          totals[category] || 0
        ]
      )
      .sort(
        (a, b) =>
          Math.abs(b[1]) -
          Math.abs(a[1])
      );

  const maxValue =
    Math.max(
      1,
      ...visibleEntries.map(
        ([, value]) =>
          Math.abs(value)
      )
    );

  const total =
    relevant.reduce(
      (
        result,
        item
      ) =>
        result +
        statCategoryValue(item),
      0
    );

  return `
    <section
      class="
        stat-section
        stat-drill-section
      "
    >
      <div class="stat-drill-head">
        <button
          type="button"
          class="stat-drill-back"
          data-stat-drill-back
        >
          ‹
        </button>

        <h2>
          ${year}년 ${
            monthIndex + 1
          }월 ${statKind}
        </h2>
      </div>

      <div class="stat-drill-summary">
        <span>
          이 달 총${statKind}
        </span>

        <strong>
          ${
            statKind === '투자'
              ? signedMoney(total)
              : won(total)
          }
        </strong>
      </div>

      ${
        visibleEntries.length
          ? `
            <div class="stat-drill-list">
              ${visibleEntries.map(
                ([
                  category,
                  value
                ]) => {
                  const absolute =
                    Math.abs(value);

                  const width =
                    (
                      absolute /
                      maxValue
                    ) * 100;

                  return `
                    <button
                      type="button"
                      class="
                        stat-drill-row
                      "
                      data-stat-history-category="${
                        esc(category)
                      }"
                    >
                      <span
                        class="
                          stat-drill-row-head
                        "
                      >
                        <span>
                          <i
                            class="
                              category-dot
                              stat-color-${
                                colors.get(
                                  category
                                )
                              }
                            "
                          ></i>

                          <b>
                            ${esc(category)}
                          </b>
                        </span>

                        <strong>
                          ${
                            statKind ===
                              '투자'
                              ? signedMoney(
                                  value
                                )
                              : won(value)
                          }
                        </strong>
                      </span>

                      <span
                        class="
                          stat-drill-track
                        "
                      >
                        <i
                          class="
                            stat-color-${
                              colors.get(
                                category
                              )
                            }
                          "
                          style="
                            width:${width}%
                          "
                        ></i>
                      </span>
                    </button>
                  `;
                }
              ).join('')}
            </div>
          `
          : `
            <div class="empty">
              ${
                categories.length
                  ? '표시할 카테고리를 선택하세요.'
                  : '통계 데이터가 없어요.'
              }
            </div>
          `
      }

      ${statLegend(
        categories,
        colors
      )}

    </section>
  `;
}

function categoryStats(year) {
  const totals =
    categoryTotalsForYear(
      year,
      statKind
    );

  const universe =
    statCategoryUniverse(
      statKind
    );

  const colors =
    statColorMap(universe);

  const entries =
    universe
      .filter(category =>
        Math.abs(
          totals[category] || 0
        ) > 0
      )
      .map(category => [
        category,
        totals[category] || 0
      ])
      .sort(
        (a, b) =>
          Math.abs(b[1]) -
          Math.abs(a[1])
      );

  const totalAbsolute =
    entries.reduce(
      (total, [, value]) =>
        total + Math.abs(value),
      0
    );

  if (!entries.length) {
    return `
      <section class="stat-section">\n\n      ${statColorOverrides(colors)}
        <h2>
          항목별 ${statKind}
        </h2>

        <div class="empty">
          통계 데이터가 없어요.
        </div>
      </section>
    `;
  }

  return `
    <section class="stat-section">

      ${statColorOverrides(colors)}

      <h2>
        항목별 ${statKind}
      </h2>

      <div class="category-stat-list">

        ${entries.map(
          ([category, value]) => {
            const customColor = categoryColor(statKind, category);
            const colorStyle = /^#[0-9a-f]{6}$/i.test(customColor)
              ? `background:${customColor} !important; border-color:${customColor} !important;`
              : '';

            const ratio =
              totalAbsolute
                ? (
                    Math.abs(value) /
                    totalAbsolute
                  ) * 100
                : 0;

            return `
              <button
                type="button"
                class="
                  category-stat-row
                  category-stat-link
                "
                data-stat-year-category="${
                  esc(category)
                }"
              >
                <span
                  class="
                    category-stat-head
                  "
                >
                  <span>
                    <i
                      class="
                        category-dot
                        stat-color-${
                          colors.get(
                            category
                          )
                        }
                      "
                      style="${colorStyle}"
                    ></i>

                    <b>
                      ${esc(category)}
                    </b>
                  </span>

                  <strong>
                    ${
                      statKind ===
                        '투자'
                        ? signedMoney(
                            value
                          )
                        : won(value)
                    }
                  </strong>
                </span>

                <span
                  class="
                    category-stat-track
                  "
                >
                  <i
                    class="
                      category-stat-fill
                      stat-color-${
                        colors.get(
                          category
                        )
                      }
                    "
                    style="width:${ratio}%; ${colorStyle}"
                  ></i>
                </span>

                <small>
                  ${ratio.toFixed(1)}%
                </small>
              </button>
            `;
          }
        ).join('')}

      </div>

    </section>
  `;
}

function lifestyleMonthlyStats(
  year
) {
  const values =
    Array.from(
      { length: 12 },
      (_, monthIndex) => {
        const items =
          tx.filter(t => {
            const d =
              toDate(t.date);

            return (
              d.getFullYear() ===
                year &&
              d.getMonth() ===
                monthIndex
            );
          });

        return items.reduce(
          (
            total,
            item
          ) =>
            total +
            signedValue(item),
          0
        );
      }
    );

  const maxAbs =
    Math.max(
      1,
      ...values.map(
        value =>
          Math.abs(value)
      )
    );

  const annual =
    values.reduce(
      (
        total,
        value
      ) =>
        total + value,
      0
    );

  return `
    <section class="stat-section lifestyle-stat-section">

      <h2>
        월별 생활수지
      </h2>


      <div
        class="
          annual-cashflow-summary
        "
      >
        <span>
          연간 생활수지
        </span>

        <strong
          class="${
            annual > 0
              ? 'positive'
              : annual < 0
                ? 'negative'
                : 'zero'
          }"
        >
          ${signedMoney(annual)}
        </strong>
      </div>

      <div class="cashflow-chart">

        ${values.map(
          (
            value,
            monthIndex
          ) => {
            const width =
              (
                Math.abs(value) /
                maxAbs
              ) * 50;

            return `
              <div
                class="
                  cashflow-month-row
                "
              >
                <span
                  class="
                    cashflow-month-label
                  "
                >
                  ${monthIndex + 1}월
                </span>

                <div
                  class="
                    cashflow-track
                  "
                >
                  <i
                    class="
                      cashflow-zero
                    "
                  ></i>

                  ${
                    value
                      ? `
                        <i
                          class="
                            cashflow-bar
                            ${
                              value > 0
                                ? 'positive'
                                : 'negative'
                            }
                          "
                          style="
                            width:${width}%
                          "
                        ></i>
                      `
                      : ''
                  }
                </div>

                <strong
                  class="
                    cashflow-value
                    ${
                      value > 0
                        ? 'positive'
                        : value < 0
                          ? 'negative'
                          : 'zero'
                    }
                  "
                >
                  ${signedMoney(value)}
                </strong>
              </div>
            `;
          }
        ).join('')}

      </div>


    </section>
  `;
}

function stats() {
  const year =
    month.getFullYear();

  const isLifestyle =
    statKind === '생활수지';

  return `
    <section class="stats-page">

      <div class="statTabs">

        ${[
          '수입',
          '지출',
          '저축',
          '투자',
          '생활수지'
        ].map(item => `
          <button
            data-stat="${item}"
            class="${
              statKind === item
                ? 'on'
                : ''
            }"
          >
            ${item}
          </button>
        `).join('')}

      </div>

      ${
        !isLifestyle
          ? `
            <div
              class="stat-mode-tabs"
            >
              <button
                data-stat-mode="monthly"
                class="${
                  statMode === 'monthly'
                    ? 'on'
                    : ''
                }"
              >
                월별
              </button>

              <button
                data-stat-mode="category"
                class="${
                  statMode === 'category'
                    ? 'on'
                    : ''
                }"
              >
                항목별
              </button>
            </div>
          `
          : ''
      }

      <div class="year">

        <button id="py">
          ‹
        </button>

        <b>
          ${year}년
        </b>

        <button id="ny">
          ›
        </button>

      </div>

      ${
        isLifestyle
          ? lifestyleMonthlyStats(
              year
            )
          : statMode ===
              'monthly' &&
            statDrillMonth !==
              null
            ? monthlyDetailStats(
                year,
                statDrillMonth
              )
            : statMode ===
                'monthly'
              ? monthlyStats(year)
              : categoryStats(year)
      }

    </section>
  `;
}

/* =========================================================
   외화 자산
========================================================= */

const fxCurrencies = {
  USD: { name: '미국 달러', symbol: '$', decimals: 2, unit: 1 },
  JPY: { name: '일본 엔', symbol: '¥', decimals: 0, unit: 100 },
  EUR: { name: '유로', symbol: '€', decimals: 2, unit: 1 },
  GBP: { name: '영국 파운드', symbol: '£', decimals: 2, unit: 1 },
  CNY: { name: '중국 위안', symbol: 'CN¥', decimals: 2, unit: 1 },
  AUD: { name: '호주 달러', symbol: 'A$', decimals: 2, unit: 1 },
  CAD: { name: '캐나다 달러', symbol: 'C$', decimals: 2, unit: 1 },
  CHF: { name: '스위스 프랑', symbol: 'CHF ', decimals: 2, unit: 1 },
  SGD: { name: '싱가포르 달러', symbol: 'S$', decimals: 2, unit: 1 },
  HKD: { name: '홍콩 달러', symbol: 'HK$', decimals: 2, unit: 1 },
  THB: { name: '태국 바트', symbol: '฿', decimals: 2, unit: 1 }
};

const FX_EPS = 1e-6;

const fxTypeLabel = {
  buy: '외화 구매',
  sell: '외화 판매',
  pay: '외화 결제'
};

function fxInfo(code) {
  return (
    fxCurrencies[code] || {
      name: code || '',
      symbol: `${code || ''} `,
      decimals: 2,
      unit: 1
    }
  );
}

function fxNumber(value, digits = 2) {
  return new Intl.NumberFormat('ko-KR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  }).format(value);
}

function fxFormat(code, value, signed = false) {
  const info = fxInfo(code);
  const scale = 10 ** info.decimals;
  const n = Math.round(Number(value || 0) * scale) / scale;
  const body = `${info.symbol}${fxNumber(Math.abs(n), info.decimals)}`;

  if (n < 0) {
    return `−${body}`;
  }

  if (n > 0 && signed) {
    return `+${body}`;
  }

  return body;
}

/* 1 단위(JPY는 100엔)당 원화 환율 표기 */
function fxRateText(code, krwPerOne) {
  const info = fxInfo(code);

  return `₩${fxNumber(krwPerOne * info.unit, 2)}`;
}

function fxUnitLabel(code) {
  const info = fxInfo(code);

  return `${info.symbol.trim()}${info.unit}`;
}

function fxTone(value) {
  if (value > 0.5) {
    return 'fx-up';
  }

  if (value < -0.5) {
    return 'fx-down';
  }

  return '';
}

/*
  통화별 이동평균 원가법
  - 구매: 잔액 +외화, 원가 +원화
  - 결제: 잔액 −외화, 원가 −(평균환율 × 외화)  → 원화 지출로는 잡지 않음
  - 판매: 잔액 −외화, 원가 −(평균환율 × 외화), 실현손익 = 받은 원화 − 차감 원가
*/
function fxLedger() {
  const events = [];
  const missing = [];

  tx.forEach(t => {
    const category = String(t.category || '');

    const isBuy = category.includes('외화 구매');
    const isSell = category.includes('외화 판매');

    if (t.kind !== '투자' || (!isBuy && !isSell)) {
      return;
    }

    const amount = Number(t.fx_amount || 0);

    if (!t.fx_currency || !(amount > 0)) {
      missing.push(t);
      return;
    }

    events.push({
      type: isBuy ? 'buy' : 'sell',
      source: 'tx',
      id: t.id,
      currency: t.fx_currency,
      date: t.date,
      created: t.created_at || '',
      title: t.title,
      note: t.note || '',
      fx: amount,
      krw: Number(t.amount || 0)
    });
  });

  fxPayments.forEach(p => {
    events.push({
      type: 'pay',
      source: 'pay',
      id: p.id,
      currency: p.currency,
      date: p.date,
      created: p.created_at || '',
      title: p.title,
      note: p.note || '',
      fx: Number(p.fx_amount || 0),
      krw: 0
    });
  });

  const order = { buy: 0, pay: 1, sell: 2 };

  events.forEach(e => {
    e.day = date(e.date);
  });

  events.sort(
    (a, b) =>
      a.day.localeCompare(b.day) ||
      order[a.type] - order[b.type] ||
      String(a.created).localeCompare(String(b.created))
  );

  const byCode = {};

  events.forEach(e => {
    const c =
      (byCode[e.currency] ||= {
        code: e.currency,
        balance: 0,
        cost: 0,
        realized: 0,
        bought: 0,
        boughtKrw: 0,
        sold: 0,
        spent: 0,
        shortage: false,
        events: []
      });

    const avg = c.balance > FX_EPS ? c.cost / c.balance : 0;

    if (e.type === 'buy') {
      c.balance += e.fx;
      c.cost += e.krw;
      c.bought += e.fx;
      c.boughtKrw += e.krw;
    } else {
      const out = avg * e.fx;

      e.avgKrw = out;

      if (e.type === 'sell') {
        e.realized = e.krw - out;
        c.realized += e.realized;
        c.sold += e.fx;
      } else {
        c.spent += e.fx;
      }

      if (e.fx > c.balance + FX_EPS) {
        e.shortage = true;
        c.shortage = true;
      }

      c.balance -= e.fx;
      c.cost -= out;

      if (c.balance <= FX_EPS) {
        c.balance = 0;
        c.cost = 0;
      }

      c.cost = Math.max(0, c.cost);
    }

    e.balanceAfter = c.balance;
    c.events.push(e);
  });

  return {
    list: Object.values(byCode),
    byCode,
    events,
    missing
  };
}

function fxEventRow(e) {
  const info = fxInfo(e.currency);

  const sign = e.type === 'buy' ? 1 : -1;

  let sub = '';

  if (e.type === 'buy') {
    sub = `
      <small>−${won(e.krw)}</small>
      <small>${fxRateText(e.currency, e.krw / e.fx)}</small>
    `;
  }

  if (e.type === 'sell') {
    sub = `
      <small>+${won(e.krw)}</small>
      <small>
        실현
        <span class="${fxTone(e.realized)}">
          ${signedMoney(e.realized)}
        </span>
      </small>
    `;
  }

  const attr =
    e.source === 'tx'
      ? `data-id="${e.id}"`
      : `data-fx-payment="${e.id}"`;

  return `
    <div class="row fx-row" ${attr}>

      <div class="row-icon fx-icon">
        ${esc(e.currency)}
      </div>

      <div class="row-copy">

        <b class="row-title">
          ${esc(e.title)}
        </b>

        <small class="row-meta">
          ${fxTypeLabel[e.type]}
          <span class="row-divider">·</span>
          ${shortDate(e.date)}
        </small>

        <small class="fx-balance-after">
          잔액 ${fxFormat(e.currency, e.balanceAfter)}
        </small>

        ${
          e.shortage
            ? `
              <small class="fx-warn-inline">
                보유 잔액보다 많아요. 구매 내역을 확인해주세요.
              </small>
            `
            : ''
        }

        ${
          String(e.note || '').trim()
            ? `
              <small class="row-note">
                ${esc(e.note)}
              </small>
            `
            : ''
        }

      </div>

      <div class="fx-row-amount">
        <strong class="row-amount">
          ${fxFormat(e.currency, sign * e.fx, true)}
        </strong>

        ${sub}
      </div>

    </div>
  `;
}

function fxCard(c) {
  const info = fxInfo(c.code);

  const avgRate =
    c.balance > FX_EPS
      ? c.cost / c.balance
      : 0;

  return `
    <article class="fx-card">

      <header class="fx-card-head">
        <div>
          <b>${esc(c.code)}</b>
          <small>${esc(info.name)}</small>
        </div>

        <strong>
          ${fxFormat(c.code, c.balance)}
        </strong>
      </header>

      <dl class="fx-stats">

        <div>
          <dt>평균 매입환율</dt>
          <dd>
            ${
              avgRate
                ? `${fxRateText(c.code, avgRate)} / ${fxUnitLabel(c.code)}`
                : '-'
            }
          </dd>
        </div>

        <div>
          <dt>보유분 매입 원금</dt>
          <dd>${won(c.cost)}</dd>
        </div>

        <div>
          <dt>실현손익 (판매)</dt>
          <dd class="${fxTone(c.realized)}">
            ${signedMoney(c.realized)}
          </dd>
        </div>

      </dl>

      ${
        c.shortage
          ? `
            <p class="fx-warn">
              보유 잔액보다 많이 결제·판매한 내역이 있어요.
              빠진 구매 내역이 없는지 확인해주세요.
            </p>
          `
          : ''
      }

    </article>
  `;
}

function assets() {
  const ledger = fxLedger();

  const holdings = ledger.list
    .filter(c => c.events.length)
    .sort(
      (a, b) =>
        b.cost - a.cost ||
        a.code.localeCompare(b.code)
    );

  const filter =
    fxFilter === '전체' || ledger.byCode[fxFilter]
      ? fxFilter
      : '전체';

  const history = ledger.events
    .filter(e => filter === '전체' || e.currency === filter)
    .slice()
    .reverse();

  return `
    <section class="fx-page">

      <h1 class="fx-page-title">외화</h1>

      ${
        fxReady
          ? ''
          : `
            <p class="fx-warn fx-warn-block">
              외화 결제 테이블이 아직 없어요.
              Supabase → SQL Editor에서
              <b>migrations/2026-12-18-foreign-currency.sql</b>
              을 실행해주세요.
            </p>
          `
      }

      <div class="fx-actions">
        <button type="button" data-fx-action="buy">
          외화 구매
        </button>

        <button type="button" data-fx-action="sell">
          외화 판매
        </button>

        <button type="button" data-fx-action="pay">
          외화 결제
        </button>
      </div>

      ${
        holdings.length
          ? `
            <div class="fx-cards">
              ${holdings.map(fxCard).join('')}
            </div>
          `
          : `
            <div class="empty">
              아직 외화 내역이 없어요.
              ‘외화 구매’로 시작해보세요.
            </div>
          `
      }

      ${
        ledger.missing.length
          ? `
            <details class="fx-missing">

              <summary>
                외화 금액이 없는 내역 ${ledger.missing.length}건
                <small>눌러서 확인하고 보정하세요</small>
              </summary>

              <div class="rows">
                ${ledger.missing
                  .slice()
                  .sort((a, b) =>
                    date(b.date).localeCompare(date(a.date))
                  )
                  .map(t => `
                    <div class="row" data-id="${t.id}">

                      <div class="row-icon fx-icon">?</div>

                      <div class="row-copy">
                        <b class="row-title">
                          ${esc(t.title)}
                        </b>

                        <small class="row-meta">
                          ${esc(t.category)}
                          <span class="row-divider">·</span>
                          ${date(t.date)}
                        </small>
                      </div>

                      <strong class="row-amount">
                        ${money(t)}
                      </strong>

                    </div>
                  `).join('')}
              </div>

            </details>
          `
          : ''
      }

      ${
        ledger.events.length
          ? `
            <section class="fx-history">

              <h2>외화 내역</h2>

              <div class="fx-chips">
                ${['전체', ...ledger.list.map(c => c.code)]
                  .map(code => `
                    <button
                      type="button"
                      data-fx-filter="${esc(code)}"
                      class="${code === filter ? 'on' : ''}"
                    >
                      ${esc(code)}
                    </button>
                  `).join('')}
              </div>

              <div class="rows">
                ${history.map(fxEventRow).join('')}
              </div>

            </section>
          `
          : ''
      }

    </section>
  `;
}

/* 홈: 보유 중인 외화 종목별 요약 */
function fxHomeSummary() {
  const ledger = fxLedger();

  if (!ledger.events.length) {
    return '';
  }

  const held = ledger.list
    .filter(c => c.balance > FX_EPS)
    .sort(
      (a, b) =>
        b.cost - a.cost ||
        a.code.localeCompare(b.code)
    );

  return `
    <section class="home-fx">

      <h2 class="home-fx-title">외화</h2>

      ${
        held.length
          ? `
            <div class="home-fx-list">
              ${held.map(c => `
                <article
                  class="home-fx-card"
                  data-view="외화"
                >

                  <div class="home-fx-head">
                    <b>${esc(c.code)}</b>

                    <strong>
                      ${fxFormat(c.code, c.balance)}
                    </strong>
                  </div>

                  <div class="home-fx-row">
                    <span>평균 매입환율</span>
                    <em>
                      ${fxRateText(c.code, c.cost / c.balance)}
                      / ${esc(fxUnitLabel(c.code))}
                    </em>
                  </div>

                  <div class="home-fx-row">
                    <span>보유분 매입 원금</span>
                    <em>${won(c.cost)}</em>
                  </div>

                </article>
              `).join('')}
            </div>
          `
          : `
            <div class="home-fx-empty">
              보유 중인 외화가 없어요.
            </div>
          `
      }

    </section>
  `;
}

function bindAssets() {
  root
    .querySelectorAll('[data-fx-action]')
    .forEach(button => {
      button.onclick = () => {
        const action = button.dataset.fxAction;

        const currency =
          fxFilter !== '전체' ? fxFilter : null;

        if (action === 'pay') {
          fxPaymentSheet(null, currency);
          return;
        }

        sheet(null, null, {
          kind: '투자',
          category:
            action === 'buy' ? '외화 구매' : '외화 판매',
          currency
        });
      };
    });

  root
    .querySelectorAll('[data-fx-filter]')
    .forEach(button => {
      button.onclick = () => {
        fxFilter = button.dataset.fxFilter;
        render();
      };
    });

  root
    .querySelectorAll('[data-fx-payment]')
    .forEach(row => {
      row.onclick = e => {
        e.stopPropagation();

        const payment = fxPayments.find(
          p => String(p.id) === String(row.dataset.fxPayment)
        );

        if (payment) {
          fxPaymentSheet(payment);
        }
      };
    });

}

/*
  숫자 키패드(iOS/Android)에는 + − × ÷ 가 없으므로
  입력칸 아래에 기호 버튼을 둔다. 버튼을 눌러도 키보드가 내려가지 않는다.
*/
function calcKeysHTML() {
  return `
    <div class="calc-keys">
      ${['+', '−', '×', '÷', '(', ')', '=']
        .map(
          key => `
            <button
              type="button"
              data-calc-key="${key}"
              class="${key === '=' ? 'eq' : ''}"
              aria-label="${
                ({
                  '+': '더하기',
                  '−': '빼기',
                  '×': '곱하기',
                  '÷': '나누기',
                  '(': '여는 괄호',
                  ')': '닫는 괄호',
                  '=': '계산'
                })[key]
              }"
            >${key}</button>
          `
        )
        .join('')}
    </div>
  `;
}

function bindCalcKeys(keys, input, preview, decimalsOf, format) {
  /* 버튼을 눌러도 입력칸의 포커스(키보드)를 유지 */
  keys.addEventListener('pointerdown', e => e.preventDefault());
  keys.addEventListener('mousedown', e => e.preventDefault());

  keys.querySelectorAll('[data-calc-key]').forEach(button => {
    button.onclick = () => {
      const key = button.dataset.calcKey;

      if (key === '=') {
        try {
          const value = calc(input.value, decimalsOf());

          input.value = format(value);
          preview.textContent = '';
        } catch (error) {
          preview.textContent = error.message;
        }

        return;
      }

      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;

      input.setRangeText(key, start, end, 'end');

      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    };
  });

  /* 입력칸을 누르면 기호 줄이 키보드에 가리지 않게 */
  input.addEventListener('focus', () => {
    setTimeout(() => {
      keys.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 350);
  });
}

/* 소수점·계산식을 허용하는 금액 입력 */
function bindDecimalInput(input, preview, decimalsOf) {
  const format = value =>
    new Intl.NumberFormat('ko-KR', {
      maximumFractionDigits: decimalsOf()
    }).format(value);

  input.addEventListener('input', () => {
    const raw = input.value.replace(/,/g, '');
    const plain = raw.match(/^(\d*)(\.\d*)?$/);

    if (plain) {
      const whole =
        plain[1] === ''
          ? plain[2]
            ? '0'
            : ''
          : num(plain[1]);

      input.value = whole + (plain[2] || '');
      preview.textContent = '';
      return;
    }

    try {
      preview.textContent = /[+\-*/()×÷−]/.test(raw)
        ? `= ${format(calc(raw, decimalsOf()))}`
        : '';
    } catch {
      preview.textContent = '';
    }
  });

  input.addEventListener('blur', () => {
    try {
      if (/[+\-*/()×÷−]/.test(input.value)) {
        input.value = format(calc(input.value, decimalsOf()));
        preview.textContent = '';
      }
    } catch {
      /* 저장 시 표시 */
    }
  });
}

function fxCurrencyOptions(selected) {
  return Object.keys(fxCurrencies)
    .map(
      code => `
        <option
          value="${code}"
          ${code === selected ? 'selected' : ''}
        >
          ${code} · ${esc(fxCurrencies[code].name)}
        </option>
      `
    )
    .join('');
}

function fxPaymentSheet(p = null, presetCurrency = null) {
  const editing = Boolean(p?.id);

  const ledger = fxLedger();

  const heldCode =
    ledger.list.find(c => c.balance > FX_EPS)?.code || 'USD';

  const initialCurrency =
    p?.currency || presetCurrency || heldCode;

  const el = document.createElement('div');

  el.className = 'modal';

  el.innerHTML = `
    <form class="sheet">

      <h2>${editing ? '외화 결제 수정' : '외화 결제 추가'}</h2>

      <label>날짜</label>

      <input
        name="date"
        type="date"
        value="${p ? date(p.date) : date(new Date())}"
        required
      >

      <label>통화</label>

      <select name="currency">
        ${fxCurrencyOptions(initialCurrency)}
      </select>

      <small id="fxbalance"></small>

      <label>결제 금액 (외화)</label>

      <input
        name="fx_amount"
        inputmode="decimal"
        autocomplete="off"
        value="${
          p
            ? esc(
                new Intl.NumberFormat('ko-KR', {
                  maximumFractionDigits: 4
                }).format(Number(p.fx_amount))
              )
            : ''
        }"
        required
      >

      <small id="fxpreview"></small>

      ${calcKeysHTML()}

      <label>이름</label>

      <input
        name="title"
        value="${esc(p?.title || '')}"
        required
      >

      <label>메모</label>

      <textarea name="note">${esc(p?.note || '')}</textarea>

      <p id="msg"></p>

      <div class="actions">

        ${
          editing
            ? `
              <button type="button" class="soft delete">
                삭제
              </button>
            `
            : ''
        }

        <button type="button" class="soft cancel">
          취소
        </button>

        <button type="submit">저장</button>

      </div>

    </form>
  `;

  document.body.append(el);

  const form = el.querySelector('form');
  const currencySelect = form.elements.currency;
  const balanceHint = el.querySelector('#fxbalance');

  function showBalance() {
    const code = currencySelect.value;
    const c = ledger.byCode[code];

    balanceHint.textContent = `현재 보유 ${fxFormat(
      code,
      c ? c.balance : 0
    )}`;
  }

  currencySelect.onchange = showBalance;
  showBalance();

  bindDecimalInput(
    form.elements.fx_amount,
    el.querySelector('#fxpreview'),
    () => fxInfo(currencySelect.value).decimals
  );

  bindCalcKeys(
    el.querySelector('.calc-keys'),
    form.elements.fx_amount,
    el.querySelector('#fxpreview'),
    () => fxInfo(currencySelect.value).decimals,
    value =>
      new Intl.NumberFormat('ko-KR', {
        maximumFractionDigits: fxInfo(currencySelect.value).decimals
      }).format(value)
  );

  el.querySelector('.cancel').onclick = () => el.remove();

  el.onclick = e => {
    if (e.target === el) {
      el.remove();
    }
  };

  const del = el.querySelector('.delete');

  if (del) {
    del.onclick = async () => {
      if (!confirm('이 외화 결제를 삭제할까요?')) {
        return;
      }

      try {
        const { error } = await db
          .from('fx_payments')
          .delete()
          .eq('id', p.id);

        if (error) {
          throw error;
        }

        el.remove();
        await load();
      } catch (error) {
        el.querySelector('#msg').textContent = error.message;
      }
    };
  }

  form.onsubmit = async e => {
    e.preventDefault();

    try {
      const data = new FormData(form);
      const code = String(data.get('currency'));

      const fxAmount = calc(
        data.get('fx_amount'),
        fxInfo(code).decimals
      );

      if (!(fxAmount > 0)) {
        throw new Error('결제 금액을 확인해주세요.');
      }

      const payload = {
        user_id: user.id,
        title: String(data.get('title')).trim(),
        date: makeISO(data.get('date')),
        currency: code,
        fx_amount: fxAmount,
        note: String(data.get('note')).trim()
      };

      const result = editing
        ? await db
            .from('fx_payments')
            .update(payload)
            .eq('id', p.id)
        : await db
            .from('fx_payments')
            .insert(payload);

      if (result.error) {
        throw result.error;
      }

      el.remove();
      await load();
    } catch (error) {
      el.querySelector('#msg').textContent = error.message;
    }
  };
}

/* =========================================================
   렌더
========================================================= */

function settingsHTML() {
  return `
    <section class="settings-page">
      <h1>설정</h1>

      <section class="settings-group">
        <h2>데이터 백업</h2>
        <p class="settings-help">
          거래내역과 가계부 설정을 JSON 파일로 저장하거나 복원합니다.
        </p>

        <div class="settings-actions">
          <button type="button" id="export">
            백업 파일 저장
          </button>

          <label class="settings-file-button">
            백업 파일 불러오기
            <input
              id="import"
              type="file"
              accept="application/json,.json"
            >
          </label>
        </div>

        <p id="datamsg" class="settings-message"></p>
      </section>


      <section class="settings-group category-settings-group">
        <h2>카테고리 관리</h2>
        <p class="settings-help">
          카테고리를 추가하고 통계 그래프 색상을 직접 지정할 수 있습니다.
        </p>

        ${kinds.map(kind => {
          const names =
            allCategoriesForKind(kind);

          return `
            <div class="category-settings-kind">
              <h3>${kind}</h3>

              <div class="category-settings-list">
                ${names.map(name => {
                  const saved =
                    categorySetting(
                      kind,
                      name
                    );

                  const color =
                    saved?.color ||
                    '#8e8e93';

                  return `
                    <div class="category-setting-row">
                      <input
                        type="color"
                        value="${color}"
                        data-category-color
                        data-kind="${esc(kind)}"
                        data-category-name="${esc(name)}"
                        aria-label="${esc(name)} 색상"
                      >

                      <span>
                        ${esc(name)}
                      </span>
                    </div>
                  `;
                }).join('')}
              </div>

              <form
                class="category-add-form"
                data-category-add-form
                data-kind="${esc(kind)}"
              >
                <input
                  type="text"
                  name="categoryName"
                  placeholder="새 카테고리"
                  autocomplete="off"
                >

                <input
                  type="color"
                  name="categoryColor"
                  value="#8e8e93"
                  aria-label="새 카테고리 색상"
                >

                <button type="submit">
                  추가
                </button>
              </form>
            </div>
          `;
        }).join('')}

        <p
          id="categorymsg"
          class="settings-message"
        ></p>
      </section>

      <section class="settings-group">
        <h2>계정</h2>
        <p class="settings-account">
          ${user?.email ? esc(user.email) : ''}
        </p>

        <button
          type="button"
          id="logout"
          class="settings-danger"
        >
          로그아웃
        </button>
      </section>
    </section>
  `;
}

function render() {
  let content = '';

  if (view === '홈') {
    content = home();
  }

  if (view === '내역') {
    content = history();
  }

  if (view === '캘린더') {
    content = calendar();
  }

  if (view === '통계') {
    content = stats();
  }

  if (view === '외화') {
    content = assets();
  }

  if (view === '설정') {
    content =
      settingsHTML();
  }

  root.innerHTML = `
    <div class="shell">

      ${nav()}

      <main>
        ${content}
      </main>

    </div>
  `;

  bind();
}

/* =========================================================
   내역 기간 이동
========================================================= */

function moveHistory(
  direction
) {
  if (
    historyMode === 'day'
  ) {
    historyDate =
      new Date(
        historyDate
          .getFullYear(),

        historyDate
          .getMonth(),

        historyDate
          .getDate() +
          direction,

        12
      );

    return;
  }

  if (
    historyMode === 'year'
  ) {
    historyDate =
      new Date(
        historyDate
          .getFullYear() +
          direction,

        historyDate
          .getMonth(),

        1,
        12
      );

    return;
  }

  historyDate =
    new Date(
      historyDate
        .getFullYear(),

      historyDate
        .getMonth() +
        direction,

      1,
      12
    );
}

/* =========================================================
   이벤트
========================================================= */

function bind() {
  root
    .querySelectorAll(
      '[data-view]'
    )
    .forEach(button => {
      button.onclick = () => {
        view =
          button.dataset.view;

        render();
      };
    });

  root
    .querySelector('#add')
    ?.addEventListener(
      'click',
      () => sheet()
    );

  if (
    view === '홈' ||
    view === '캘린더'
  ) {
    root
      .querySelector('#prev')
      ?.addEventListener(
        'click',
        () => {
          month =
            new Date(
              month.getFullYear(),
              month.getMonth() - 1,
              1,
              12
            );

          render();
        }
      );

    root
      .querySelector('#next')
      ?.addEventListener(
        'click',
        () => {
          month =
            new Date(
              month.getFullYear(),
              month.getMonth() + 1,
              1,
              12
            );

          render();
        }
      );

    root
      .querySelector('#today')
      ?.addEventListener(
        'click',
        () => {
          month =
            new Date();

          month.setHours(
            12,
            0,
            0,
            0
          );

          render();
        }
      );
  }

  if (view === '내역') {
    root
      .querySelector('#prev')
      ?.addEventListener(
        'click',
        () => {
          moveHistory(-1);
          render();
        }
      );

    root
      .querySelector('#next')
      ?.addEventListener(
        'click',
        () => {
          moveHistory(1);
          render();
        }
      );

    root
      .querySelector('#today')
      ?.addEventListener(
        'click',
        () => {
          historyDate =
            new Date();

          historyDate.setHours(
            12,
            0,
            0,
            0
          );

          render();
        }
      );
  }

  bindRows();

  root
    .querySelectorAll(
      '[data-add-date]'
    )
    .forEach(button => {
      button.onclick = e => {
        e.stopPropagation();

        sheet(
          null,
          button.dataset.addDate
        );
      };
    });

  root
    .querySelectorAll(
      '[data-open-date]'
    )
    .forEach(button => {
      button.onclick = e => {
        e.stopPropagation();

        historyDate =
          toDate(
            button.dataset
              .openDate
          );

        historyMode = 'day';
        filter = '전체';
        categoryFilter =
          '전체';
        searchQuery = '';
        view = '내역';

        render();
      };
    });

  root
    .querySelectorAll(
      '[data-history-mode]'
    )
    .forEach(button => {
      button.onclick = () => {
        historyMode =
          button.dataset
            .historyMode;

        render();
      };
    });

  root
    .querySelectorAll(
      '[data-filter]'
    )
    .forEach(button => {
      button.onclick = () => {
        filter =
          button.dataset.filter;

        categoryFilter =
          '전체';

        render();
      };
    });

  bindCategoryMenu();
  bindSearch();

  root
    .querySelectorAll(
      '[data-stat]'
    )
    .forEach(button => {
      button.onclick = () => {
        statKind =
          button.dataset.stat;

        statDrillMonth = null;
        statMonthlyView = 'separate';

        if (
          statKind ===
          '생활수지'
        ) {
          statMode = 'monthly';
        }

        hiddenStatCategories
          .clear();

        render();
      };
    });

  root
    .querySelectorAll(
      '[data-stat-mode]'
    )
    .forEach(button => {
      button.onclick = () => {
        statMode =
          button.dataset
            .statMode;

        statDrillMonth = null;

        render();
      };
    });

  root
    .querySelectorAll(
      '[data-stat-month-view]'
    )
    .forEach(button => {
      button.onclick = () => {
        statMonthlyView =
          button.dataset
            .statMonthView;

        statDrillMonth = null;
        render();
      };
    });

  root
    .querySelectorAll(
      '[data-stat-category]'
    )
    .forEach(button => {
      button.onclick = () => {
        const category =
          button.dataset
            .statCategory;

        if (
          hiddenStatCategories
            .has(category)
        ) {
          hiddenStatCategories
            .delete(category);
        } else {
          hiddenStatCategories
            .add(category);
        }

        render();
      };
    });

  root
    .querySelector(
      '[data-stat-toggle-all]'
    )
    ?.addEventListener(
      'click',
      () => {
        const categories =
          statCategoryUniverse(
            statKind
          ).filter(category =>
            tx.some(t => {
              const d =
                toDate(t.date);

              return (
                d.getFullYear() ===
                  month.getFullYear() &&
                transactionsForStatKind(
                  [t],
                  statKind
                ).length > 0 &&
                normalizedStatCategory(
                  t
                ) === category
              );
            })
          );

        const allHidden =
          categories.length > 0 &&
          categories.every(
            category =>
              hiddenStatCategories
                .has(category)
          );

        if (allHidden) {
          categories.forEach(
            category =>
              hiddenStatCategories
                .delete(category)
          );
        } else {
          categories.forEach(
            category =>
              hiddenStatCategories
                .add(category)
          );
        }

        render();
      }
    );

  root
    .querySelectorAll(
      '[data-stat-month]'
    )
    .forEach(button => {
      button.onclick = () => {
        statDrillMonth =
          Number(
            button.dataset
              .statMonth
          );

        render();
      };
    });

  root
    .querySelector(
      '[data-stat-drill-back]'
    )
    ?.addEventListener(
      'click',
      () => {
        statDrillMonth = null;
        render();
      }
    );

  root
    .querySelectorAll(
      '[data-stat-history-category]'
    )
    .forEach(button => {
      button.onclick = () => {
        historyMode = 'month';

        historyDate =
          new Date(
            month.getFullYear(),
            statDrillMonth,
            1,
            12
          );

        filter = statKind;

        categoryFilter =
          button.dataset
            .statHistoryCategory;

        searchQuery = '';
        view = '내역';

        render();
      };
    });

  root
    .querySelectorAll(
      '[data-stat-year-category]'
    )
    .forEach(button => {
      button.onclick = () => {
        historyMode = 'year';

        historyDate =
          new Date(
            month.getFullYear(),
            0,
            1,
            12
          );

        filter = statKind;

        categoryFilter =
          button.dataset
            .statYearCategory;

        searchQuery = '';
        view = '내역';

        render();
      };
    });

  root
    .querySelector('#py')
    ?.addEventListener(
      'click',
      () => {
        month =
          new Date(
            month.getFullYear() - 1,
            month.getMonth(),
            1,
            12
          );

        statDrillMonth = null;

        hiddenStatCategories
          .clear();

        render();
      }
    );

  root
    .querySelector('#ny')
    ?.addEventListener(
      'click',
      () => {
        month =
          new Date(
            month.getFullYear() + 1,
            month.getMonth(),
            1,
            12
          );

        statDrillMonth = null;

        hiddenStatCategories
          .clear();

        render();
      }
    );

  if (view === '외화') {
    bindAssets();
  }

  if (view === '설정') {
    bindSettings();
  }
}

function bindRows(
  container = root
) {
  container
    .querySelectorAll(
      '[data-id]'
    )
    .forEach(row => {
      row.onclick = e => {
        e.stopPropagation();

        const rawId =
          String(
            row.dataset.id
          );

        if (
          rawId.startsWith('fx:')
        ) {
          const payment =
            fxPayments.find(
              p =>
                String(p.id) ===
                rawId.slice(3)
            );

          if (payment) {
            fxPaymentSheet(
              payment
            );
          }

          return;
        }

        const item =
          tx.find(
            t =>
              String(t.id) ===
              String(
                row.dataset.id
              )
          );

        if (item) {
          sheet(item);
        }
      };
    });
}

/* =========================================================
   카테고리 메뉴
========================================================= */

function bindCategoryMenu() {
  const button =
    root.querySelector(
      '#categoryButton'
    );

  const menu =
    root.querySelector(
      '#categoryMenu'
    );

  if (!button || !menu) {
    return;
  }

  button.onclick = e => {
    e.stopPropagation();

    menu.hidden =
      !menu.hidden;
  };

  menu
    .querySelectorAll(
      '[data-category]'
    )
    .forEach(item => {
      item.onclick = e => {
        e.stopPropagation();

        categoryFilter =
          item.dataset.category;

        render();
      };
    });

  document.onclick = () => {
    menu.hidden = true;
  };
}

/* =========================================================
   검색
========================================================= */

function bindSearch() {
  const input =
    root.querySelector(
      '#search'
    );

  if (!input) {
    return;
  }

  input.oninput = () => {
    searchQuery =
      input.value;

    const items =
      historyBaseItems();

    const result =
      root.querySelector(
        '#result'
      );

    if (result) {
      result.innerHTML =
        rows(items);

      bindRows(result);
    }

    const summary =
      root.querySelector(
        '.history-result-summary'
      );

    if (summary) {
      summary.textContent =
        historySummary(items);
    }
  };
}

/* =========================================================
   반복 거래 도우미
========================================================= */

function repeatSequence(t) {
  const n =
    Number(
      t.repeat_sequence
    );

  return Number.isFinite(n)
    ? n
    : 0;
}

function seriesFrom(t) {
  if (!t.repeat_series_id) {
    return [];
  }

  return tx
    .filter(
      item =>
        item.repeat_series_id ===
        t.repeat_series_id
    )
    .sort(
      (a, b) =>
        (
          repeatSequence(a) -
          repeatSequence(b)
        ) ||
        (
          toDate(a.date) -
          toDate(b.date)
        )
    );
}

function seriesFutureFrom(t) {
  const sequence =
    repeatSequence(t);

  return seriesFrom(t)
    .filter(
      item =>
        repeatSequence(item) >=
        sequence
    );
}

function choiceModal({
  title,
  text,
  choices
}) {
  return new Promise(
    resolve => {
      const modal =
        document
          .createElement('div');

      modal.className =
        'modal choice-modal';

      modal.innerHTML = `
        <div
          class="
            sheet
            choice-sheet
          "
        >

          <h2>
            ${esc(title)}
          </h2>

          ${
            text
              ? `
                <p
                  class="
                    repeat-description
                  "
                >
                  ${esc(text)}
                </p>
              `
              : ''
          }

          <div
            class="
              actions
              choice-actions
            "
          >

            ${choices.map(
              (
                choice,
                index
              ) => `
                <button
                  type="button"
                  class="${
                    choice.soft
                      ? 'soft'
                      : ''
                  }"
                  data-choice="${index}"
                >
                  ${
                    esc(
                      choice.label
                    )
                  }
                </button>
              `
            ).join('')}

          </div>

        </div>
      `;

      document.body
        .append(modal);

      const done =
        value => {
          modal.remove();
          resolve(value);
        };

      modal
        .querySelectorAll(
          '[data-choice]'
        )
        .forEach(button => {
          button.onclick =
            () => {
              const choice =
                choices[
                  Number(
                    button.dataset
                      .choice
                  )
                ];

              done(
                choice.value
              );
            };
        });

      modal.onclick =
        e => {
          if (
            e.target === modal
          ) {
            done(null);
          }
        };
    }
  );
}

async function updateFutureSeries(
  t,
  payload
) {
  const future =
    seriesFutureFrom(t);

  if (!future.length) {
    return;
  }

  const dateChanged =
    date(payload.date) !==
    date(t.date);

  const newBase =
    toDate(payload.date);

  const oldSequence =
    repeatSequence(t);

  const frequency =
    t.repeat_frequency ||
    'monthly';

  for (
    const item of future
  ) {
    const offset =
      repeatSequence(item) -
      oldSequence;

    const newDate =
      dateChanged
        ? addRepeatDate(
            newBase,
            frequency,
            offset
          ).toISOString()
        : item.date;

    const { error } =
      await db
        .from(
          'transactions'
        )
        .update({
          title:
            payload.title,

          kind:
            payload.kind,

          category:
            payload.category,

          amount:
            payload.amount,

          note:
            payload.note,

          date:
            newDate
        })
        .eq(
          'id',
          item.id
        );

    if (error) {
      throw error;
    }
  }
}

async function deleteFutureSeries(
  t
) {
  const ids =
    seriesFutureFrom(t)
      .map(
        item => item.id
      );

  if (!ids.length) {
    return;
  }

  const { error } =
    await db
      .from('transactions')
      .delete()
      .in(
        'id',
        ids
      );

  if (error) {
    throw error;
  }
}

/* =========================================================
   거래 추가 / 수정
========================================================= */

function sheet(
  t = null,
  preset = null,
  fxPreset = null
) {
  const editing =
    Boolean(t?.id);

  const initialKind =
    t?.kind ||
    fxPreset?.kind ||
    '지출';

  const el =
    document
      .createElement('div');

  el.className = 'modal';

  el.innerHTML = `
    <form class="sheet">

      <h2>
        ${
          editing
            ? '거래 수정'
            : '거래 추가'
        }
      </h2>

      <label>날짜</label>

      <input
        name="date"
        type="date"
        value="${
          preset ||
          (
            t
              ? date(t.date)
              : date(
                  new Date()
                )
          )
        }"
        required
      >

      <label>구분</label>

      <div class="kind">

        ${kinds.map(item => `
          <button
            type="button"
            data-kind="${item}"
            class="${
              item ===
              initialKind
                ? 'on'
                : ''
            }"
          >
            ${item}
          </button>
        `).join('')}

      </div>

      <input
        name="kind"
        type="hidden"
        value="${initialKind}"
      >

      <label>카테고리</label>

      <select
        name="category"
      ></select>

      <label id="amountlabel">금액</label>

      <input
        name="amount"
        inputmode="decimal"
        autocomplete="off"
        value="${
          t
            ? num(t.amount)
            : ''
        }"
        required
      >

      <small id="preview"></small>

      ${calcKeysHTML()}

      <div id="fxbox" hidden>

        <label>통화</label>

        <select name="fx_currency">
          ${fxCurrencyOptions(
            t?.fx_currency ||
              fxPreset?.currency ||
              'USD'
          )}
        </select>

        <label>외화 금액</label>

        <input
          name="fx_amount"
          inputmode="decimal"
          autocomplete="off"
          value="${
            Number(t?.fx_amount) > 0
              ? esc(
                  new Intl.NumberFormat(
                    'ko-KR',
                    { maximumFractionDigits: 4 }
                  ).format(Number(t.fx_amount))
                )
              : ''
          }"
        >

        <small id="fxexpr"></small>

        <small id="fxpreview"></small>

        ${calcKeysHTML()}

      </div>

      <label>이름</label>

      <input
        name="title"
        value="${
          esc(
            t?.title || ''
          )
        }"
        required
      >

      <label>메모</label>

      <textarea
        name="note"
      >${
        esc(
          t?.note || ''
        )
      }</textarea>

      ${
        editing &&
        t.repeat_series_id
          ? `
            <p
              class="repeat-help"
            >
              반복 거래 · ${
                frequencyLabel(
                  t.repeat_frequency
                )
              }
            </p>
          `
          : ''
      }

      <p id="msg"></p>

      <div class="actions">

        ${
          editing
            ? `
              <button
                type="button"
                class="soft copy"
              >
                복사
              </button>

              <button
                type="button"
                class="soft repeat"
              >
                ${
                  t.repeat_series_id
                    ? '반복 수정'
                    : '반복'
                }
              </button>

              <button
                type="button"
                class="soft delete"
              >
                삭제
              </button>
            `
            : ''
        }

        <button
          type="button"
          class="soft cancel"
        >
          취소
        </button>

        <button type="submit">
          저장
        </button>

      </div>

    </form>
  `;

  document.body
    .append(el);

  const form =
    el.querySelector('form');

  const kindInput =
    form.elements.kind;

  const categorySelect =
    form.elements.category;

  const amountInput =
    form.elements.amount;

  const preview =
    el.querySelector(
      '#preview'
    );

  const fxBox =
    el.querySelector('#fxbox');

  const fxCurrencySelect =
    form.elements.fx_currency;

  const fxAmountInput =
    form.elements.fx_amount;

  const fxPreview =
    el.querySelector('#fxpreview');

  const amountLabel =
    el.querySelector('#amountlabel');

  function isFxSelection() {
    return (
      kindInput.value === '투자' &&
      /외화 (구매|판매)/.test(
        categorySelect.value
      )
    );
  }

  function updateFxPreview() {
    fxPreview.textContent = '';

    if (!isFxSelection()) {
      return;
    }

    try {
      const info =
        fxInfo(fxCurrencySelect.value);

      const krw =
        calc(amountInput.value);

      const fx =
        calc(
          fxAmountInput.value,
          info.decimals
        );

      if (krw > 0 && fx > 0) {
        fxPreview.textContent =
          `환율 ${fxRateText(
            fxCurrencySelect.value,
            krw / fx
          )} / ${fxUnitLabel(
            fxCurrencySelect.value
          )}`;
      }
    } catch {
      /* 입력 중에는 표시하지 않음 */
    }
  }

  function syncFx() {
    const on = isFxSelection();

    fxBox.hidden = !on;

    amountLabel.textContent =
      on ? '원화 금액' : '금액';

    updateFxPreview();
  }

  function fillCategories() {
    const list =
      cats(
        kindInput.value
      );

    const selected =
      normalizedCategory(
        t?.category ||
          fxPreset?.category
      );

    categorySelect.innerHTML =
      list.map(
        category => `
          <option
            value="${
              esc(category)
            }"
            ${
              category ===
              selected
                ? 'selected'
                : ''
            }
          >
            ${esc(category)}
          </option>
        `
      ).join('');

    syncFx();
  }

  fillCategories();

  categorySelect.onchange =
    syncFx;

  fxCurrencySelect.onchange =
    updateFxPreview;

  bindDecimalInput(
    fxAmountInput,
    el.querySelector('#fxexpr'),
    () =>
      fxInfo(
        fxCurrencySelect.value
      ).decimals
  );

  fxAmountInput
    .addEventListener(
      'input',
      updateFxPreview
    );

  amountInput
    .addEventListener(
      'input',
      updateFxPreview
    );

  el
    .querySelectorAll(
      '[data-kind]'
    )
    .forEach(button => {
      button.onclick = () => {
        el
          .querySelectorAll(
            '[data-kind]'
          )
          .forEach(item =>
            item.classList
              .remove('on')
          );

        button.classList
          .add('on');

        kindInput.value =
          button.dataset.kind;

        fillCategories();
      };
    });

  amountInput.oninput =
    () => {
      const raw =
        amountInput.value
          .replace(/,/g, '');

      if (
        /^\d+$/.test(raw)
      ) {
        amountInput.value =
          num(raw);

        preview.textContent =
          '';

        return;
      }

      try {
        if (
          /[+\-*/()×÷−]/.test(
            raw
          )
        ) {
          preview.textContent =
            `= ${num(
              calc(raw)
            )}`;
        } else {
          preview.textContent =
            '';
        }
      } catch {
        preview.textContent =
          '';
      }
    };

  amountInput.onblur =
    () => {
      try {
        const raw =
          amountInput.value;

        if (
          /[+\-*/()×÷−]/.test(
            raw
          )
        ) {
          amountInput.value =
            num(
              calc(raw)
            );

          preview.textContent =
            '';
        }
      } catch {
        /* 저장 시 표시 */
      }
    };

  bindCalcKeys(
    el.querySelector('.calc-keys'),
    amountInput,
    preview,
    () => 0,
    value => num(value)
  );

  bindCalcKeys(
    el.querySelector('#fxbox .calc-keys'),
    fxAmountInput,
    el.querySelector('#fxexpr'),
    () => fxInfo(fxCurrencySelect.value).decimals,
    value =>
      new Intl.NumberFormat('ko-KR', {
        maximumFractionDigits: fxInfo(fxCurrencySelect.value).decimals
      }).format(value)
  );

  el
    .querySelector(
      '.cancel'
    )
    .onclick =
    () => el.remove();

  el.onclick = e => {
    if (e.target === el) {
      el.remove();
    }
  };

  form.onsubmit =
    async e => {
      e.preventDefault();

      try {
        const data =
          new FormData(form);

        const payload = {
          user_id:
            user.id,

          title:
            String(
              data.get('title')
            ).trim(),

          date:
            makeISO(
              data.get('date')
            ),

          kind:
            data.get('kind'),

          category:
            data.get(
              'category'
            ),

          amount:
            calc(
              data.get('amount')
            ),

          note:
            String(
              data.get('note')
            ).trim()
        };

        if (
          payload.kind === '투자' &&
          /외화 (구매|판매)/.test(
            payload.category
          )
        ) {
          const code =
            String(
              data.get(
                'fx_currency'
              )
            );

          const raw =
            String(
              data.get(
                'fx_amount'
              ) || ''
            ).trim();

          if (raw) {
            const fxAmount =
              calc(
                raw,
                fxInfo(code)
                  .decimals
              );

            if (!(fxAmount > 0)) {
              throw new Error(
                '외화 금액을 확인해주세요.'
              );
            }

            payload.fx_currency =
              code;

            payload.fx_amount =
              fxAmount;
          } else if (
            !editing ||
            Number(t.fx_amount) > 0
          ) {
            throw new Error(
              '외화 금액을 입력해주세요.'
            );
          }
        } else if (
          editing &&
          (
            t.fx_currency ||
            t.fx_amount
          )
        ) {
          payload.fx_currency =
            null;

          payload.fx_amount =
            null;
        }

        if (
          editing &&
          t.repeat_series_id
        ) {
          const scope =
            await choiceModal({
              title:
                '반복 거래 수정',

              text:
                '수정 내용을 어디까지 적용할까요?',

              choices: [
                {
                  label:
                    '이번만 수정',
                  value: 'one',
                  soft: true
                },
                {
                  label:
                    '이후 반복 모두 수정',
                  value: 'future'
                },
                {
                  label: '취소',
                  value: null,
                  soft: true
                }
              ]
            });

          if (!scope) {
            return;
          }

          if (
            scope === 'future'
          ) {
            await updateFutureSeries(
              t,
              payload
            );
          } else {
            const { error } =
              await db
                .from(
                  'transactions'
                )
                .update(payload)
                .eq(
                  'id',
                  t.id
                );

            if (error) {
              throw error;
            }
          }
        } else {
          const result =
            editing
              ? await db
                  .from(
                    'transactions'
                  )
                  .update(payload)
                  .eq(
                    'id',
                    t.id
                  )

              : await db
                  .from(
                    'transactions'
                  )
                  .insert(payload);

          if (result.error) {
            throw result.error;
          }
        }

        el.remove();
        await load();

      } catch (error) {
        el
          .querySelector(
            '#msg'
          )
          .textContent =
          error.message;
      }
    };

  if (!editing) {
    return;
  }

  el
    .querySelector(
      '.delete'
    )
    .onclick =
    async () => {
      try {
        if (
          t.repeat_series_id
        ) {
          const scope =
            await choiceModal({
              title:
                '반복 거래 삭제',

              text:
                '삭제 범위를 선택해주세요.',

              choices: [
                {
                  label:
                    '이번만 삭제',
                  value: 'one',
                  soft: true
                },
                {
                  label:
                    '이후 반복 모두 삭제',
                  value: 'future'
                },
                {
                  label: '취소',
                  value: null,
                  soft: true
                }
              ]
            });

          if (!scope) {
            return;
          }

          if (
            scope === 'future'
          ) {
            await deleteFutureSeries(
              t
            );
          } else {
            const { error } =
              await db
                .from(
                  'transactions'
                )
                .delete()
                .eq(
                  'id',
                  t.id
                );

            if (error) {
              throw error;
            }
          }
        } else {
          if (
            !confirm(
              '이 거래를 삭제할까요?'
            )
          ) {
            return;
          }

          const { error } =
            await db
              .from(
                'transactions'
              )
              .delete()
              .eq(
                'id',
                t.id
              );

          if (error) {
            throw error;
          }
        }

        el.remove();
        await load();

      } catch (error) {
        alert(error.message);
      }
    };

  el
    .querySelector(
      '.copy'
    )
    .onclick =
    () => {
      const copy = {
        ...t,

        id: null,

        date:
          new Date()
            .toISOString(),

        repeat_series_id:
          null,

        repeat_frequency:
          null,

        repeat_sequence:
          0,

        repeat_anchor_date:
          null
      };

      el.remove();
      sheet(copy);
    };

  el
    .querySelector(
      '.repeat'
    )
    .onclick =
    () => {
      openRepeatSheet(
        t,
        el
      );
    };
}

/* =========================================================
   반복 생성 / 수정
========================================================= */

function openRepeatSheet(
  transaction,
  parentModal
) {
  const existing =
    Boolean(
      transaction
        .repeat_series_id
    );

  const currentSeries =
    existing
      ? seriesFutureFrom(
          transaction
        )
      : [];

  const currentFrequency =
    transaction
      .repeat_frequency ||
    'monthly';

  /*
    기존 반복 수정 시:
    현재 선택 거래는 포함하지 않고
    이후 반복 횟수만 표시.
  */
  const currentCount =
    existing
      ? Math.max(
          0,
          currentSeries.length - 1
        )
      : 12;

  const modal =
    document
      .createElement('div');

  modal.className =
    'modal repeat-modal';

  modal.innerHTML = `
    <form
      class="
        sheet
        repeat-sheet
      "
    >

      <h2>
        ${
          existing
            ? '반복 수정'
            : '반복 설정'
        }
      </h2>

      <p
        class="
          repeat-description
        "
      >
        ${esc(
          transaction.title
        )}
      </p>

      <label>
        반복 주기
      </label>

      <select
        name="frequency"
      >

        ${[
          ['daily', '매일'],
          ['weekly', '매주'],
          ['monthly', '매월'],
          ['yearly', '매년']
        ].map(
          ([
            value,
            label
          ]) => `
            <option
              value="${value}"
              ${
                value ===
                currentFrequency
                  ? 'selected'
                  : ''
              }
            >
              ${label}
            </option>
          `
        ).join('')}

      </select>

      <label>
        ${
          existing
            ? '이 거래 이후 반복 횟수'
            : '반복 횟수'
        }
      </label>

      <input
        name="count"
        type="number"
        min="0"
        max="120"
        value="${currentCount}"
        required
      >

      <p class="repeat-help">
        ${
          existing
            ? '선택한 거래 이전 기록은 그대로 두고, 이후 반복 일정만 다시 만듭니다.'
            : '현재 거래 다음 회차부터 생성합니다.'
        }
      </p>

      <p id="repeatMsg"></p>

      <div class="actions">

        <button
          type="button"
          class="
            soft
            cancel-repeat
          "
        >
          취소
        </button>

        <button type="submit">
          ${
            existing
              ? '반복 수정'
              : '반복 생성'
          }
        </button>

      </div>

    </form>
  `;

  document.body
    .append(modal);

  modal
    .querySelector(
      '.cancel-repeat'
    )
    .onclick =
    () => modal.remove();

  modal.onclick = e => {
    if (
      e.target === modal
    ) {
      modal.remove();
    }
  };

  modal
    .querySelector('form')
    .onsubmit =
    async e => {
      e.preventDefault();

      const formData =
        new FormData(
          e.currentTarget
        );

      const frequency =
        formData.get(
          'frequency'
        );

      const count =
        Math.max(
          0,
          Math.min(
            120,
            Number(
              formData.get(
                'count'
              )
            ) || 0
          )
        );

      try {
        if (existing) {
          const future =
            seriesFutureFrom(
              transaction
            );

          const laterIds =
            future
              .filter(
                item =>
                  String(item.id) !==
                  String(
                    transaction.id
                  )
              )
              .map(
                item => item.id
              );

          if (
            laterIds.length
          ) {
            const { error } =
              await db
                .from(
                  'transactions'
                )
                .delete()
                .in(
                  'id',
                  laterIds
                );

            if (error) {
              throw error;
            }
          }

          const start =
            toDate(
              transaction.date
            );

          const startSequence =
            repeatSequence(
              transaction
            );

          const seriesID =
            transaction
              .repeat_series_id;

          const {
            error:
              currentError
          } =
            await db
              .from(
                'transactions'
              )
              .update({
                repeat_frequency:
                  frequency,

                repeat_interval:
                  1,

                repeat_sequence:
                  startSequence,

                repeat_anchor_date:
                  start
                    .toISOString()
              })
              .eq(
                'id',
                transaction.id
              );

          if (currentError) {
            throw currentError;
          }

          const newRows = [];

          for (
            let i = 1;
            i <= count;
            i++
          ) {
            const next =
              addRepeatDate(
                start,
                frequency,
                i
              );

            newRows.push({
              user_id:
                user.id,

              title:
                transaction.title,

              date:
                next
                  .toISOString(),

              kind:
                transaction.kind,

              category:
                normalizedCategory(
                  transaction.category
                ),

              amount:
                Number(
                  transaction.amount
                ),

              note:
                transaction.note ||
                '',

              repeat_series_id:
                seriesID,

              repeat_frequency:
                frequency,

              repeat_interval:
                1,

              repeat_sequence:
                startSequence + i,

              repeat_anchor_date:
                start
                  .toISOString()
            });
          }

          if (newRows.length) {
            const { error } =
              await db
                .from(
                  'transactions'
                )
                .insert(
                  newRows
                );

            if (error) {
              throw error;
            }
          }

        } else {
          const seriesID =
            crypto.randomUUID();

          const anchor =
            toDate(
              transaction.date
            );

          const rowsToInsert =
            [];

          for (
            let i = 1;
            i <= count;
            i++
          ) {
            const next =
              addRepeatDate(
                anchor,
                frequency,
                i
              );

            rowsToInsert.push({
              user_id:
                user.id,

              title:
                transaction.title,

              date:
                next
                  .toISOString(),

              kind:
                transaction.kind,

              category:
                normalizedCategory(
                  transaction.category
                ),

              amount:
                Number(
                  transaction.amount
                ),

              note:
                transaction.note ||
                '',

              repeat_series_id:
                seriesID,

              repeat_frequency:
                frequency,

              repeat_interval:
                1,

              repeat_sequence:
                i,

              repeat_anchor_date:
                anchor
                  .toISOString()
            });
          }

          const {
            error:
              currentError
          } =
            await db
              .from(
                'transactions'
              )
              .update({
                repeat_series_id:
                  seriesID,

                repeat_frequency:
                  frequency,

                repeat_interval:
                  1,

                repeat_sequence:
                  0,

                repeat_anchor_date:
                  anchor
                    .toISOString()
              })
              .eq(
                'id',
                transaction.id
              );

          if (currentError) {
            throw currentError;
          }

          if (
            rowsToInsert.length
          ) {
            const { error } =
              await db
                .from(
                  'transactions'
                )
                .insert(
                  rowsToInsert
                );

            if (error) {
              throw error;
            }
          }
        }

        modal.remove();

        parentModal
          ?.remove();

        await load();

      } catch (error) {
        modal
          .querySelector(
            '#repeatMsg'
          )
          .textContent =
          error.message;
      }
    };
}

/* =========================================================
   설정 데이터
========================================================= */

function bindSettings() {
  root
    .querySelectorAll(
      '[data-category-color]'
    )
    .forEach(input => {
      input.onchange =
        async () => {
          const kind =
            input.dataset.kind;

          const name =
            normalizedCategory(
              input.dataset
                .categoryName
            );

          const next =
            [
              ...(
                settings
                  .custom_categories ||
                []
              )
            ];

          const index =
            next.findIndex(item => {
              const itemKind =
                item.kindRawValue ||
                item.kind ||
                item.type;

              return (
                itemKind === kind &&
                normalizedCategory(
                  item.name
                ) === name
              );
            });

          const base =
            index >= 0
              ? next[index]
              : {
                  kind,
                  name,
                  custom:
                    !(
                      defaults[kind] ||
                      []
                    ).includes(name)
                };

          const updated = {
            ...base,
            kind,
            name,
            color:
              input.value
          };

          if (index >= 0) {
            next[index] =
              updated;
          } else {
            next.push(updated);
          }

          try {
            await saveCategorySettings(
              next
            );
          } catch (error) {
            const msg =
              root.querySelector(
                '#categorymsg'
              );

            if (msg) {
              msg.textContent =
                `저장 실패: ${error.message}`;
            }
          }
        };
    });

  root
    .querySelectorAll(
      '[data-category-add-form]'
    )
    .forEach(form => {
      form.onsubmit =
        async event => {
          event.preventDefault();

          const kind =
            form.dataset.kind;

          const name =
            normalizedCategory(
              form.categoryName
                .value
                .trim()
            );

          if (!name) return;

          if (
            allCategoriesForKind(
              kind
            ).includes(name)
          ) {
            const msg =
              root.querySelector(
                '#categorymsg'
              );

            if (msg) {
              msg.textContent =
                '이미 있는 카테고리입니다.';
            }
            return;
          }

          const next = [
            ...(
              settings
                .custom_categories ||
              []
            ),
            {
              kind,
              name,
              color:
                form.categoryColor
                  .value,
              custom: true
            }
          ];

          try {
            await saveCategorySettings(
              next
            );

            render();
          } catch (error) {
            const msg =
              root.querySelector(
                '#categorymsg'
              );

            if (msg) {
              msg.textContent =
                `추가 실패: ${error.message}`;
            }
          }
        };
    });

  root
    .querySelector('#logout')
    ?.addEventListener(
      'click',
      async () => {
        await db.auth.signOut();
      }
    );

  const imp =
    root.querySelector('#import');

  if (imp) {
    imp.onchange =
      async () => {
        const file =
          imp.files?.[0];

        if (!file) return;

        if (
          !confirm(
            '현재 데이터를 지우고 이 JSON으로 덮어쓸까요?'
          )
        ) {
          imp.value = '';
          return;
        }

        const msg =
          root.querySelector('#datamsg');

        try {
          const snap =
            JSON.parse(
              await file.text()
            );

          if (
            !Array.isArray(
              snap.transactions
            )
          ) {
            throw new Error(
              '지원하지 않는 백업 파일입니다.'
            );
          }

          const removeResult =
            await db
              .from('transactions')
              .delete()
              .eq(
                'user_id',
                user.id
              );

          if (removeResult.error) {
            throw removeResult.error;
          }

          const items =
            snap.transactions.map(
              t => ({
                user_id: user.id,
                title: t.title,
                date: t.date,
                kind:
                  t.kindRawValue ||
                  t.kind,
                category:
                  normalizedCategory(
                    t.category
                  ),
                amount:
                  Number(t.amount || 0),
                note: t.note || '',
                created_at:
                  t.createdAt ||
                  new Date()
                    .toISOString(),
                repeat_series_id:
                  t.repeatSeriesID ||
                  null,
                repeat_frequency:
                  t.repeatFrequencyRawValue ||
                  null,
                repeat_interval:
                  t.repeatInterval ||
                  1,
                repeat_sequence:
                  t.repeatSequence ||
                  0,
                repeat_anchor_date:
                  t.repeatAnchorDate ||
                  null,

                /* 외화 정보가 있는 백업만 해당 컬럼을 보냄 */
                ...(
                  t.fxCurrency &&
                  Number(t.fxAmount) > 0
                    ? {
                        fx_currency:
                          t.fxCurrency,
                        fx_amount:
                          Number(
                            t.fxAmount
                          )
                      }
                    : {}
                )
              })
            );

          for (
            let i = 0;
            i < items.length;
            i += 200
          ) {
            const { error } =
              await db
                .from('transactions')
                .insert(
                  items.slice(
                    i,
                    i + 200
                  )
                );

            if (error) throw error;
          }

          const importedPayments =
            Array.isArray(
              snap.fxPayments
            )
              ? snap.fxPayments
              : [];

          /* 백업에 외화 결제가 들어 있을 때만 기존 외화 결제를 덮어씀 */
          if (
            fxReady &&
            Array.isArray(
              snap.fxPayments
            )
          ) {
            const removePayments =
              await db
                .from('fx_payments')
                .delete()
                .eq(
                  'user_id',
                  user.id
                );

            if (
              removePayments.error
            ) {
              throw removePayments.error;
            }
          }

          if (
            importedPayments.length
          ) {
            const { error } =
              await db
                .from('fx_payments')
                .insert(
                  importedPayments.map(
                    p => ({
                      user_id:
                        user.id,
                      title:
                        p.title,
                      date:
                        p.date,
                      currency:
                        p.currency,
                      fx_amount:
                        Number(
                          p.fxAmount
                        ),
                      note:
                        p.note ||
                        '',
                      created_at:
                        p.createdAt ||
                        new Date()
                          .toISOString()
                    })
                  )
                );

            if (error) throw error;
          }

          const { error } =
            await db
              .from('settings')
              .upsert({
                user_id: user.id,
                custom_categories:
                  snap.customCategories ||
                  [],
                monthly_budgets:
                  snap.monthlyBudgets ||
                  [],
                savings_goals:
                  snap.savingsGoals ||
                  [],
                updated_at:
                  new Date()
                    .toISOString()
              });

          if (error) throw error;

          if (msg) {
            msg.textContent =
              `복원 완료: ${items.length}건`;
          }

          imp.value = '';
          await load();

        } catch (error) {
          if (msg) {
            msg.textContent =
              `복원 실패: ${error.message}`;
          }
        }
      };
  }

  root
    .querySelector('#export')
    ?.addEventListener(
      'click',
      () => {
        const snap = {
          formatVersion: 3,
          exportedAt:
            new Date()
              .toISOString(),

          transactions:
            tx.map(t => ({
              title: t.title,
              date: t.date,
              kindRawValue: t.kind,
              category:
                normalizedCategory(
                  t.category
                ),
              amount:
                Number(t.amount),
              note: t.note || '',
              createdAt:
                t.created_at,
              repeatSeriesID:
                t.repeat_series_id,
              repeatFrequencyRawValue:
                t.repeat_frequency,
              repeatInterval:
                t.repeat_interval,
              repeatSequence:
                t.repeat_sequence,
              repeatAnchorDate:
                t.repeat_anchor_date,
              fxCurrency:
                t.fx_currency ||
                null,
              fxAmount:
                t.fx_amount ==
                null
                  ? null
                  : Number(
                      t.fx_amount
                    )
            })),

          fxPayments:
            fxPayments.map(p => ({
              title: p.title,
              date: p.date,
              currency:
                p.currency,
              fxAmount:
                Number(
                  p.fx_amount
                ),
              note:
                p.note || '',
              createdAt:
                p.created_at
            })),

          customCategories:
            settings
              .custom_categories ||
            [],

          monthlyBudgets:
            settings
              .monthly_budgets ||
            [],

          savingsGoals:
            settings
              .savings_goals ||
            []
        };

        const blob =
          new Blob(
            [
              JSON.stringify(
                snap,
                null,
                2
              )
            ],
            {
              type:
                'application/json'
            }
          );

        const url =
          URL.createObjectURL(blob);

        const a =
          document.createElement('a');

        a.href = url;
        a.download =
          `jaeha-budget-backup-${
            new Date()
              .toISOString()
              .slice(0, 10)
          }.json`;

        document.body
          .appendChild(a);

        a.click();
        a.remove();

        setTimeout(
          () =>
            URL.revokeObjectURL(url),
          0
        );

        const msg =
          root.querySelector('#datamsg');

        if (msg) {
          msg.textContent =
            '백업 파일을 저장했습니다.';
        }
      }
    );
}

/* =========================================================
   인증
========================================================= */

db.auth.onAuthStateChange(
  async (_, session) => {
    user =
      session?.user ||
      null;

    if (user) {
      try {
        await load();
      } catch (error) {
        root.innerHTML =
          `DB 오류: ${
            esc(
              error.message
            )
          }`;
      }
    } else {
      auth();
    }
  }
);

const {
  data: {
    session
  }
} =
  await db.auth
    .getSession();

user =
  session?.user ||
  null;

if (user) {
  try {
    await load();
  } catch (error) {
    root.innerHTML =
      `DB 오류: ${
        esc(error.message)
      }`;
  }
} else {
  auth();
}

/* =========================================================
   Service Worker
========================================================= */

if (
  'serviceWorker' in navigator
) {
  navigator
    .serviceWorker
    .register('./sw.js')
    .catch(() => {});
}

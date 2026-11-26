/** Pure state machine of the calculator facade (a plain working calculator). */
export type CalcKey =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '.'
  | '+'
  | '-'
  | '*'
  | '/'
  | '='
  | 'C'
  | 'DEL'
  | '%'
  | 'NEG';

export type CalcState = {
  /** The number being typed (or the last result), as text. */
  entry: string;
  /** Pending left operand and operator. */
  acc: number | null;
  op: '+' | '-' | '*' | '/' | null;
  /** The next digit starts a fresh entry. */
  fresh: boolean;
  /** Set when the last result was an error (division by zero). */
  error: boolean;
};

export const CALC_INITIAL: CalcState = {
  entry: '0',
  acc: null,
  op: null,
  fresh: true,
  error: false,
};

const MAX_DIGITS = 12;

function apply(a: number, op: CalcState['op'], b: number): number {
  switch (op) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '*':
      return a * b;
    case '/':
      return b === 0 ? Number.NaN : a / b;
    default:
      return b;
  }
}

export function formatCalc(n: number): string {
  if (!Number.isFinite(n)) {
    return 'Error';
  }
  const rounded = Number.parseFloat(n.toPrecision(12));
  const text = String(rounded);
  return text.includes('e') ? rounded.toExponential(6) : text;
}

export function pressCalc(state: CalcState, key: CalcKey): CalcState {
  if (key === 'C') {
    return CALC_INITIAL;
  }
  if (state.error) {
    // Anything but C starts over, like a real calculator.
    return pressCalc(CALC_INITIAL, key);
  }
  if (/^[0-9]$/.test(key)) {
    if (state.fresh) {
      return { ...state, entry: key, fresh: false };
    }
    const digits = state.entry.replace(/[^0-9]/g, '').length;
    if (digits >= MAX_DIGITS) {
      return state;
    }
    return { ...state, entry: state.entry === '0' ? key : state.entry + key };
  }
  if (key === '.') {
    if (state.fresh) {
      return { ...state, entry: '0.', fresh: false };
    }
    return state.entry.includes('.') ? state : { ...state, entry: `${state.entry}.` };
  }
  if (key === 'DEL') {
    if (state.fresh) {
      return state;
    }
    const next = state.entry.slice(0, -1);
    return { ...state, entry: next === '' || next === '-' ? '0' : next };
  }
  if (key === 'NEG') {
    if (state.entry === '0') {
      return state;
    }
    return {
      ...state,
      entry: state.entry.startsWith('-') ? state.entry.slice(1) : `-${state.entry}`,
    };
  }
  if (key === '%') {
    return { ...state, entry: formatCalc(Number(state.entry) / 100), fresh: true };
  }
  const current = Number(state.entry);
  if (key === '=') {
    if (state.op == null || state.acc == null) {
      return { ...state, fresh: true };
    }
    const result = apply(state.acc, state.op, current);
    return Number.isNaN(result)
      ? { ...CALC_INITIAL, entry: 'Error', error: true }
      : { entry: formatCalc(result), acc: null, op: null, fresh: true, error: false };
  }
  // + - * /
  const opKey = key as NonNullable<CalcState['op']>;
  if (state.op != null && state.acc != null && !state.fresh) {
    const result = apply(state.acc, state.op, current);
    if (Number.isNaN(result)) {
      return { ...CALC_INITIAL, entry: 'Error', error: true };
    }
    return { entry: formatCalc(result), acc: result, op: opKey, fresh: true, error: false };
  }
  return { ...state, acc: current, op: opKey, fresh: true };
}

/** What is on screen right now (operator hint included). */
export function calcDisplay(state: CalcState): string {
  return state.entry;
}

/**
 * The PIN-shaped entry: the digits typed so far when NO operator is pending
 * and the entry is exactly four plain digits. Only such an entry may be
 * offered to the real lock check on "=" (any other expression is plain
 * arithmetic and never touches the lock).
 */
export function pinCandidate(state: CalcState): string | null {
  if (state.op != null || state.acc != null || state.fresh || state.error) {
    return null;
  }
  return /^[0-9]{4}$/.test(state.entry) ? state.entry : null;
}

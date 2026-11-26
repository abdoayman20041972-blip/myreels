import {
  CALC_INITIAL,
  pinCandidate,
  pressCalc,
  type CalcKey,
  type CalcState,
} from '../domain/facadeCalc';

function run(keys: CalcKey[], from: CalcState = CALC_INITIAL): CalcState {
  return keys.reduce(pressCalc, from);
}

describe('facade calculator', () => {
  it('does arithmetic', () => {
    expect(run(['1', '2', '+', '3', '=']).entry).toBe('15');
    expect(run(['9', '-', '4', '*', '2', '=']).entry).toBe('10'); // left to right
    expect(run(['8', '/', '4', '=']).entry).toBe('2');
    expect(run(['0', '.', '1', '+', '0', '.', '2', '=']).entry).toBe('0.3');
    expect(run(['5', '0', '%']).entry).toBe('0.5');
    expect(run(['7', 'NEG']).entry).toBe('-7');
  });
  it('divides by zero into an error that any key clears', () => {
    const e = run(['5', '/', '0', '=']);
    expect(e.error).toBe(true);
    expect(run(['3'], e).entry).toBe('3');
  });
  it('edits with delete and clear', () => {
    expect(run(['1', '2', '3', 'DEL']).entry).toBe('12');
    expect(run(['1', 'C']).entry).toBe('0');
  });
  it('caps the digits', () => {
    expect(run(Array(20).fill('1') as CalcKey[]).entry).toHaveLength(12);
  });
  it('offers only a bare four-digit entry as a PIN candidate', () => {
    expect(pinCandidate(run(['1', '2', '3', '4']))).toBe('1234');
    expect(pinCandidate(run(['1', '2', '3']))).toBeNull();
    expect(pinCandidate(run(['1', '2', '3', '4', '5']))).toBeNull();
    expect(pinCandidate(run(['1', '+', '1', '2', '3', '4']))).toBeNull();
    expect(pinCandidate(run(['1', '.', '2', '3']))).toBeNull();
    expect(pinCandidate(run(['1', '2', '3', '4', '=']))).toBeNull(); // result, not typed
  });
});

/**
 * 8.0.3 DIAGNOSTIC build only: formats the numbers the sheet debug overlay
 * shows. Pure, so it is unit tested. All heights in dp.
 */
export type SheetDiagInput = {
  label: string;
  screenH: number;
  windowH: number;
  inset: number;
  /** measureInWindow of the sheet's container (inline root / Modal root), or null. */
  container: { y: number; h: number } | null;
  /** measureInWindow of the panel (after any translate), or null. */
  panel: { y: number; h: number } | null;
  /** Value of useSheetGap (inline only; Modal sheets are not measured by the fix). */
  gapUsed: number;
  /** RN Keyboard height from the screen bottom as reported by metrics(), 0 when closed. */
  kbRn: number;
  /** keyboard-controller shared values, or null when unavailable. */
  kbc: { height: number; progress: number } | null;
  /** Number of panel samples taken (shows the overlay is alive). */
  samples: number;
};

const r = (n: number): string => (Number.isFinite(n) ? String(Math.round(n * 10) / 10) : 'NaN');

export function formatSheetDiag(d: SheetDiagInput): string[] {
  const cBottom = d.container ? d.container.y + d.container.h : null;
  const pBottom = d.panel ? d.panel.y + d.panel.h : null;
  const rest = pBottom != null ? d.screenH - pBottom : null;
  const kbTop = d.kbRn > 0 ? d.screenH - d.kbRn : null;
  const realGap = kbTop != null && pBottom != null ? kbTop - pBottom : null;
  return [
    `DIAG 8.0.3 [${d.label}] #${d.samples}`,
    `screenH ${r(d.screenH)}  windowH ${r(d.windowH)}  inset ${r(d.inset)}`,
    d.container
      ? `container y ${r(d.container.y)} h ${r(d.container.h)} bottom ${r(cBottom ?? NaN)} below ${r(d.screenH - (cBottom ?? NaN))}`
      : 'container: n/a',
    d.panel
      ? `panel y ${r(d.panel.y)} h ${r(d.panel.h)} bottom ${r(pBottom ?? NaN)} below ${r(rest ?? NaN)}`
      : 'panel: n/a',
    `gapUsed ${r(d.gapUsed)}`,
    `kbRN ${r(d.kbRn)}  kbc ${d.kbc ? `h ${r(d.kbc.height)} p ${r(d.kbc.progress)}` : 'n/a'}`,
    realGap != null ? `REAL GAP kbTop ${r(kbTop ?? NaN)} - panelBottom = ${r(realGap)}` : 'REAL GAP: keyboard closed',
  ];
}

/**
 * The name the engine gives the bug report's zip in its Content-Disposition,
 * offered to the picker before the engine has answered.
 */
export function diagnosticsName(now = new Date()): string {
  return `arrowloop-diagnostics-${now.toISOString().slice(0, 10)}.zip`;
}

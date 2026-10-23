/** Presentation only. Never use these strings as calculation inputs. */
export const MEASUREMENT_DISPLAY_NOTE = 'Presentation only: values are rounded to two decimal places (scientific notation below 0.01 or at or above 1,000,000). Original records retain full values. Display rounding does not establish instrument precision or measurement uncertainty.';

export function formatScientificMeasurement(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return 'Not recorded';
  const magnitude = Math.abs(value);
  if (magnitude > 0 && (magnitude < 0.01 || magnitude >= 1_000_000)) return value.toExponential(2);
  return (Object.is(value, -0) ? 0 : value).toFixed(2);
}

export function formatScientificTimestamp(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Time unavailable';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
    fractionalSecondDigits: 3, hourCycle: 'h23', timeZone: 'UTC', timeZoneName: 'short',
  }).format(date);
}

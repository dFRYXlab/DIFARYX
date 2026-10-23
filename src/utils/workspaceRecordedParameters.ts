/** Readable, exact recorded values. These rows never become processing input. */
export function workspaceRecordedParameterRows(record: Record<string, unknown>, prefix = ''): Array<{ label: string; value: string }> {
  return Object.entries(record).flatMap(([key, value]) => {
    const name = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replaceAll('_', ' ').toLowerCase();
    const label = `${prefix}${name}`;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return workspaceRecordedParameterRows(value as Record<string, unknown>, `${label}: `);
    }
    return [{ label: label.charAt(0).toUpperCase() + label.slice(1),
      value: value === undefined || value === null || (typeof value === 'number' && !Number.isFinite(value))
        ? 'Not recorded' : Array.isArray(value) ? value.length ? value.join(', ') : 'None recorded' : String(value) }];
  });
}

// The backend stores LocalDate / LocalDateTime: a wall-clock value with no zone, in the school's
// own time (Vietnam). `toISOString()` is UTC, so sending it saves a clock time seven hours early,
// and before 07:00 it names yesterday's date. Use these whenever a date or timestamp is sent to
// the API or put in a query string.

const pad2 = (n: number) => String(n).padStart(2, "0");

/** yyyy-MM-dd of the calendar day in the browser's own timezone. */
export function localDay(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** yyyy-MM-ddTHH:mm:ss wall-clock time with no zone suffix — what a LocalDateTime parses. */
export function localDateTime(d: Date = new Date()): string {
  return `${localDay(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

const ISO_LOCALE = 'en-CA'; // formatToParts gives clean year/month/day fields

function zonedDateParts(instant, timeZone) {
  const dtf = new Intl.DateTimeFormat(ISO_LOCALE, {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const lookup = Object.fromEntries(dtf.formatToParts(instant).map((p) => [p.type, p.value]));
  return { year: Number(lookup.year), month: Number(lookup.month), day: Number(lookup.day) };
}

function isoWeekdayOf(year, month, day) {
  const jsDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // Sun=0..Sat=6
  return jsDay === 0 ? 7 : jsDay; // Mon=1..Sun=7
}

function isoWeek1Monday(isoYear) {
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4Weekday = jan4.getUTCDay() === 0 ? 7 : jan4.getUTCDay();
  return new Date(Date.UTC(isoYear, 0, 4 - jan4Weekday + 1));
}

function isoWeekInfo(year, month, day) {
  const weekday = isoWeekdayOf(year, month, day);
  const thursday = new Date(Date.UTC(year, month - 1, day));
  thursday.setUTCDate(thursday.getUTCDate() - weekday + 4);
  const isoYear = thursday.getUTCFullYear();
  const week1Monday = isoWeek1Monday(isoYear);
  const diffDays = Math.round((thursday - week1Monday) / 86400000);
  const isoWeek = Math.floor(diffDays / 7) + 1;
  return { isoYear, isoWeek };
}

function formatDateUTC(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Resolve the trading-calendar coordinates (local trading date, ISO week/weekday)
 * of an instant, evaluated in the given IANA time zone.
 */
export function getTradingDateInfo(isoInstant, timeZone) {
  const instant = isoInstant instanceof Date ? isoInstant : new Date(isoInstant);
  if (Number.isNaN(instant.getTime())) {
    throw new Error(`Ungültiger Zeitstempel: ${isoInstant}`);
  }
  const { year, month, day } = zonedDateParts(instant, timeZone);
  const weekday = isoWeekdayOf(year, month, day);
  const { isoYear, isoWeek } = isoWeekInfo(year, month, day);
  const week1Monday = isoWeek1Monday(isoYear);
  const weekStartDate = new Date(week1Monday.getTime() + (isoWeek - 1) * 7 * 86400000);
  return {
    tradingDate: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    weekday, // 1 = Montag ... 7 = Sonntag
    isoYear,
    isoWeek,
    weekStart: formatDateUTC(weekStartDate),
  };
}

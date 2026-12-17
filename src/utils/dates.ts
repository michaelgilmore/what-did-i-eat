const pad = (n: number) => String(n).padStart(2, '0');

/** YYYY-MM-DD in the phone's time zone. */
export const localDate = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** HH:MM, 24-hour, in the phone's time zone. */
export const localTime = (d: Date): string =>
  `${pad(d.getHours())}:${pad(d.getMinutes())}`;

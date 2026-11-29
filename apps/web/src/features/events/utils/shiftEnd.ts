import dayjs from "dayjs";
import type { Dayjs } from "dayjs";
import type { EventFormState } from "@features/events/types";

/** A wall-clock date and time as a number, free of the browser's own zone. */
const wallClock = (date: Dayjs, time: Dayjs) => {
  const moment = new Date(0);
  moment.setUTCFullYear(date.year(), date.month(), date.date());
  moment.setUTCHours(time.hour(), time.minute(), 0, 0);
  return moment.getTime();
};

/**
 * Moves the end along when the start moves, so the event keeps its length, as
 * calendars do. Leaves `next` alone when any of the four boxes is empty or the
 * end did not follow the start to begin with.
 */
export function shiftEnd(
  previous: EventFormState,
  next: EventFormState,
): EventFormState {
  const { startDate, startTime, endDate, endTime } = previous;
  if (!startDate?.isValid() || !startTime?.isValid()) return next;
  if (!endDate?.isValid() || !endTime?.isValid()) return next;
  if (!next.startDate?.isValid() || !next.startTime?.isValid()) return next;

  const length = wallClock(endDate, endTime) - wallClock(startDate, startTime);
  if (length <= 0) return next;

  const end = new Date(
    wallClock(next.startDate, next.startTime) + length,
  ).toISOString();
  return {
    ...next,
    endDate: dayjs(end.slice(0, 10)),
    endTime: dayjs(`2000-01-01T${end.slice(11, 16)}`),
  };
}

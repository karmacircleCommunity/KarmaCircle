import type { EventFormErrors, EventFormState } from "@features/events/types";

/** The other boxes a date or time message depends on. */
const RELATED: Partial<Record<keyof EventFormState, (keyof EventFormState)[]>> =
  {
    startTime: ["startDate", "timezone"],
    endTime: ["startDate", "startTime", "endDate", "timezone"],
  };

/**
 * The errors still worth showing: one goes away as soon as its box (or a box it
 * depends on) is changed from what was checked, and comes back at the next check
 * if it is still wrong.
 */
export function currentErrors(
  errors: EventFormErrors,
  checked: EventFormState,
  form: EventFormState,
): EventFormErrors {
  return Object.fromEntries(
    (Object.keys(errors) as (keyof EventFormState)[])
      .filter((field) =>
        [field, ...(RELATED[field] ?? [])].every(
          (key) => checked[key] === form[key],
        ),
      )
      .map((field) => [field, errors[field]]),
  );
}

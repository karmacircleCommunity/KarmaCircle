import type { ReactNode } from "react";
import type { EventMode } from "@features/events/types";

/**
 * The small building blocks the event form is made of, shared by the main form
 * (`CreateEvents.tsx`) and the optional-details section
 * (`EventDetailsSection.tsx`).
 */

export const inputClasses =
  "min-h-12 w-full rounded-lg border border-brand-secondary/15 bg-white px-4 py-3 font-outfit text-base text-ink outline-none transition focus:border-brand/55 focus:ring-2 focus:ring-brand/15 sm:text-body";

export type FieldProps = {
  id: string;
  label: string;
  children: ReactNode;
  error?: string;
  hint?: string;
  count?: { value: number; max: number };
  /** Marks the label with the red asterisk: publishing needs this field. */
  required?: boolean;
};

/** The red asterisk beside a required label. The control itself carries
 * `aria-required` where it can, so the mark is decoration to a screen reader. */
export const RequiredMark = () => (
  <span aria-hidden="true" className="ml-0.5 align-top text-sm text-error">
    *
  </span>
);

export const Field = ({
  id,
  label,
  children,
  error,
  hint,
  count,
  required,
}: FieldProps) => (
  <div className="min-w-0">
    <div className="mb-1.5 flex items-center justify-between gap-4">
      <span>
        <label
          htmlFor={id}
          className="font-outfit text-body font-medium text-ink/75"
        >
          {label}
        </label>
        {required && <RequiredMark />}
      </span>
      {count && (
        <span className="shrink-0 font-poppins text-xs text-ink/65 tabular-nums">
          {count.value} / {count.max}
        </span>
      )}
    </div>
    {children}
    {error && (
      <p role="alert" className="mt-1.5 font-poppins text-sm text-error">
        {error}
      </p>
    )}
    {hint && !error && (
      <p className="mt-1.5 font-poppins text-sm leading-5 text-ink/65">
        {hint}
      </p>
    )}
  </div>
);

/** Where people go or how they join, as publishing asks for it. */
const PUBLISH_PLACE: Record<EventMode, string> = {
  Offline: "the full venue (street address, city, state or region and country)",
  Online: "a video platform and meeting link",
  Hybrid: "the full venue plus a video platform and meeting link",
};

/**
 * Says in plain words, next to the two save buttons, how much a draft needs and
 * how much more publishing needs. Both buttons point at it with
 * `aria-describedby`. The rules themselves live in `utils/validateEvent.ts`.
 */
export const SaveRequirements = ({
  id,
  mode,
  includeAddress,
}: {
  id: string;
  mode: EventMode;
  /** The page address is only chosen when the event is created. */
  includeAddress: boolean;
}) => (
  <div id={id} className="font-poppins text-sm leading-6 text-ink/65">
    <p className="m-0">
      <strong className="font-semibold text-brand-secondary">
        A draft needs
      </strong>{" "}
      only an event name{includeAddress ? ", a page address" : ""}, a format,
      and a start and end date and time.
    </p>
    <p className="mt-1 mb-0">
      <strong className="font-semibold text-brand-secondary">
        Publishing also needs
      </strong>{" "}
      a description of at least 20 characters, a cover image, the kind of event
      and {PUBLISH_PLACE[mode]}.
    </p>
    <p className="mt-1 mb-0">
      Anything else you fill in is checked either way.
    </p>
  </div>
);

type FormSectionProps = {
  title: string;
  description?: string;
  children: ReactNode;
  sectionKey?: string;
  hidden?: boolean;
  /** Set when the section is a tab panel (the edit form), so it is announced as
   * one and labelled by its tab (see `EditSectionTabs`). */
  asTabPanel?: boolean;
};

/** The DOM id of the tab for a section, and of its panel. */
export const sectionTabId = (key: string) => `event-section-tab-${key}`;
export const sectionPanelId = (key: string) => `event-section-panel-${key}`;
/** The DOM id of a section's heading, which the create stepper moves focus to. */
export const sectionHeadingId = (key: string) => `event-section-heading-${key}`;

export const FormSection = ({
  title,
  description,
  children,
  sectionKey,
  hidden,
  asTabPanel,
}: FormSectionProps) => (
  <section
    data-event-form-section={sectionKey}
    hidden={hidden}
    {...(asTabPanel && sectionKey
      ? {
          id: sectionPanelId(sectionKey),
          role: "tabpanel",
          "aria-labelledby": sectionTabId(sectionKey),
        }
      : {})}
    className="min-w-0 sm:rounded-2xl sm:border sm:border-brand-secondary/10 sm:bg-white sm:p-6"
  >
    <div className="mb-4">
      <h2
        id={sectionKey ? sectionHeadingId(sectionKey) : undefined}
        tabIndex={-1}
        className="m-0 font-outfit text-xl font-semibold tracking-tight text-brand-secondary outline-none"
      >
        {title}
      </h2>
      {description && (
        <p className="mt-1 mb-0 font-poppins text-sm leading-5 text-ink/65">
          {description}
        </p>
      )}
    </div>
    {children}
  </section>
);

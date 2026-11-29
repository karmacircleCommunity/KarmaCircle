import { FiCheck } from "react-icons/fi";

export interface EventStep {
  key: string;
  label: string;
}

interface EventStepperProps {
  steps: readonly EventStep[];
  /** Index of the open step. */
  current: number;
  /** Whether a step has been visited and nothing in it is missing. */
  isComplete: (index: number) => boolean;
  /** Whether a step is flagged as missing something. */
  hasError: (index: number) => boolean;
  onSelect: (index: number) => void;
}

/**
 * Where the organizer is in the create flow: one horizontal row above the form.
 * Numbered steps with their names from `md` up; below that, one line naming the
 * open step over a bar per step. Every step can be pressed; only the form's
 * "Next" button waits for the open step to be complete.
 */
const EventStepper = ({
  steps,
  current,
  isComplete,
  hasError,
  onSelect,
}: EventStepperProps) => (
  <nav aria-label="Event steps" className="min-w-0">
    <p
      aria-hidden="true"
      className="m-0 font-outfit text-sm font-medium text-ink/65 md:hidden"
    >
      Step {current + 1} of {steps.length}
      <span className="text-brand-secondary"> · {steps[current].label}</span>
    </p>
    <ol className="m-0 flex list-none items-center gap-2 p-0">
      {steps.map((step, index) => {
        const active = index === current;
        const failed = hasError(index);
        const done = !active && !failed && isComplete(index);
        const last = index === steps.length - 1;
        return (
          <li
            key={step.key}
            className={`flex min-w-0 flex-1 items-center gap-2 ${last ? "md:flex-none" : ""}`}
          >
            <button
              type="button"
              onClick={() => onSelect(index)}
              aria-current={active ? "step" : undefined}
              className="group flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent p-0 text-left outline-none focus-visible:ring-2 focus-visible:ring-brand/30 md:w-auto md:shrink-0"
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-full rounded-full transition-colors md:hidden ${failed ? "bg-error" : active ? "bg-brand" : done ? "bg-brand/45" : "bg-brand-secondary/15"}`}
              />
              <span
                aria-hidden="true"
                className={`hidden size-8 shrink-0 items-center justify-center rounded-full border font-outfit text-sm font-semibold transition-colors md:flex ${failed ? "border-error bg-error/10 text-error" : active ? "border-brand bg-brand text-white" : done ? "border-brand/45 bg-brand/10 text-brand" : "border-brand-secondary/20 bg-white text-ink/65 group-hover:border-brand/45"}`}
              >
                {done ? <FiCheck className="size-4" /> : index + 1}
              </span>
              <span
                className={`sr-only font-outfit text-sm font-semibold whitespace-nowrap md:not-sr-only ${failed ? "text-error" : active ? "text-brand-secondary" : "text-ink/65 group-hover:text-brand-secondary"}`}
              >
                {step.label}
              </span>
              {failed && <span className="sr-only">, needs attention</span>}
              {done && <span className="sr-only">, done</span>}
            </button>
            {!last && (
              <span
                aria-hidden="true"
                className={`hidden h-px min-w-3 flex-1 md:block ${done ? "bg-brand/45" : "bg-brand-secondary/15"}`}
              />
            )}
          </li>
        );
      })}
    </ol>
  </nav>
);

export default EventStepper;

import { type ReactNode, useId } from "react";

interface ChoiceProps<T extends string> {
  label: string;
  /** Over it, where the page has more than this one. */
  title?: string;
  hint?: string;
  value: T;
  options: readonly T[];
  nameOf(value: T): string;
  onChange(value: T): void;
  children(value: T, hintId: string): ReactNode;
}

/** One of several, each with a line about what it means. */
export function Choice<T extends string>({ label, title, hint, value, options, nameOf, onChange, children }: ChoiceProps<T>) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      {title ? (
        <p aria-hidden="true" className="text-small font-medium text-soft-foreground">
          {title}
        </p>
      ) : null}
      <div role="radiogroup" aria-label={label} className="divide-y rounded-xl border bg-card text-small">
        {options.map((one) => (
          <label
            key={one}
            className="relative flex cursor-pointer items-start gap-3 px-4 py-3 first:rounded-t-xl last:rounded-b-xl has-focus-visible:outline-2 has-focus-visible:outline-ring"
          >
            {children(one, `${id}-${one}`)}
            <input
              type="radio"
              name={id}
              value={one}
              aria-label={nameOf(one)}
              aria-describedby={`${id}-${one}`}
              checked={one === value}
              onChange={() => onChange(one)}
              className="size-5 shrink-0 cursor-pointer appearance-none self-center rounded-full border border-input outline-none checked:border-6 checked:border-primary"
            />
          </label>
        ))}
      </div>
      {hint ? <p className="text-small text-pretty text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

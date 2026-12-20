import { useEffect, useRef } from 'react';

export interface SummaryError {
  message: string;
  /** id of the field the message is about. */
  field: string;
}

/** Thrown by a form handler when one or more fields are wrong, so the screen can show a summary. */
export class FormProblem extends Error {
  readonly items: SummaryError[];

  constructor(items: SummaryError[]) {
    super(items.map((item) => item.message).join(' '));
    this.name = 'FormProblem';
    this.items = items;
  }
}

interface ErrorSummaryProps {
  errors: SummaryError[];
  /** Heading level, so the summary fits under whatever heading the form sits in. */
  level?: 2 | 3 | 4;
}

/**
 * Lists what went wrong with a form, with a link to each field. It takes focus when it appears or its text
 * changes, so a keyboard or screen reader user lands on it, and it puts "Error: " in front of the page title
 * while it is shown.
 */
export function ErrorSummary({ errors, level = 2 }: ErrorSummaryProps) {
  const box = useRef<HTMLDivElement>(null);
  const text = errors.map((error) => `${error.field}:${error.message}`).join('|');
  const Heading = `h${level}` as 'h2';

  useEffect(() => { box.current?.focus(); }, [text]);
  useEffect(() => {
    const original = document.title;
    document.title = original.startsWith('Error: ') ? original : `Error: ${original}`;
    return () => { document.title = original; };
  }, []);

  if (errors.length === 0) return null;
  return (
    <div className="error-summary" role="alert" tabIndex={-1} ref={box} aria-labelledby="error-summary-title">
      <Heading id="error-summary-title">There is a problem</Heading>
      <ul>
        {errors.map((error) => (
          <li key={`${error.field}-${error.message}`}>
            <a
              href={`#${error.field}`}
              onClick={(event) => {
                // A hash link would change the address; move focus to the field directly instead.
                const field = document.getElementById(error.field);
                if (field) {
                  event.preventDefault();
                  // A field inside a collapsed <details> cannot take focus until that section is open.
                  for (let parent = field.parentElement; parent; parent = parent.parentElement) {
                    if (parent instanceof HTMLDetailsElement) parent.open = true;
                  }
                  field.focus();
                }
              }}
            >
              {error.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

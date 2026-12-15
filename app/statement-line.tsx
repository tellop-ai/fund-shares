import type { ReactNode } from 'react';

/**
 * One ruled line of the register: what it is on the left, its figure on the
 * right and a dotted leader between them (`globals.css`, "The Fund Shares
 * page"). Put lines inside a `<dl className="statement-lines">`.
 */
export function StatementLine(props: {
  readonly label: string;
  /** Shown when the pointer rests on the figure, for a shortened address. */
  readonly title?: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="statement-line">
      <dt>{props.label}</dt>
      <dd title={props.title}>{props.children}</dd>
    </div>
  );
}

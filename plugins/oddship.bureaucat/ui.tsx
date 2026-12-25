import styles from './ui.module.css';
import { Button as Action, type ButtonProps } from '@earendil-works/elanor-react';
import type { ComponentProps, ReactNode } from 'react';

export { Input, TextArea } from '@earendil-works/elanor-react';

export function Button(props: ButtonProps) {
  return <Action hierarchy="secondary" {...props} type="button" density="compact" />;
}

export function NumberInput(props: Omit<ComponentProps<'input'>, 'type'>) {
  // ui-audit: control — Elanor Input lacks numeric range validation.
  return <input type="number" className={styles.number} {...props} />;
}

export function Pane({ children }: { children: ReactNode }) {
  return <section className={styles.pane}>
    <div className={styles.body}>{children}</div>
  </section>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className={styles.field}>{label}{children}</label>;
}

export function Actions({ children }: { children: ReactNode }) {
  return <div className={styles.actions}>{children}</div>;
}

export function Output({ children }: { children: string }) {
  return <pre className={styles.output}>{children}</pre>;
}

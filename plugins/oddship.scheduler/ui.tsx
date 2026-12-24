import { Button as ElanorButton, type ButtonProps } from "@earendil-works/elanor-react";
export { Input, TextArea, Collapsible } from "@earendil-works/elanor-react";
export function Button(props: Omit<ButtonProps, "density">) {
  return <ElanorButton density="compact" hierarchy="secondary" type="button" {...props} />;
}

// Elanor Input only accepts text-like types. Keep the browser's accessible calendar and time picker.
export function LocalDate({
  name,
  value,
  change,
}: {
  name: string;
  value: string;
  change: (v: string) => void;
}) {
  return (
    // ui-audit: control — Elanor Input has no datetime-local picker
    <input
      type="datetime-local"
      name={name}
      required
      value={value}
      onChange={(e) => change(e.target.value)}
    />
  );
}

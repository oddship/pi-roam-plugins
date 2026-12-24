import {
  Button as ElanorButton,
  IconButton as ElanorIconButton,
  Search as ElanorSearch,
} from "@earendil-works/elanor-react";
import type { ComponentProps } from "react";

export { Input, Link, Tabs } from "@earendil-works/elanor-react";

export function Button(props: ComponentProps<typeof ElanorButton>) {
  return <ElanorButton density="compact" hierarchy="secondary" {...props} />;
}

export function IconButton(props: ComponentProps<typeof ElanorIconButton>) {
  return <ElanorIconButton density="compact" hierarchy="tertiary" {...props} />;
}

export function Search(props: ComponentProps<typeof ElanorSearch>) {
  return <ElanorSearch density="compact" {...props} />;
}

// SPDX-License-Identifier: MIT
import { Button as Action, type ButtonProps } from '@earendil-works/elanor-react';
export function Button(props: ButtonProps) {
  return <Action hierarchy="secondary" {...props} type="button" density="compact" />;
}

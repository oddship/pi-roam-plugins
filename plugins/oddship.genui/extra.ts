// SPDX-License-Identifier: MIT
import type { ReactNode } from "react";
import type { UiNode, UiState } from "./core/types.ts";
export interface ExtraProps {
	node: UiNode;
	controls: { change: (patch: UiState) => void; insert?: (text: string) => void };
	render: (nodes: readonly UiNode[]) => ReactNode;
}

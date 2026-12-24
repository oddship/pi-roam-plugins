// SPDX-License-Identifier: MIT
import css from "./gallery.module.css";
import {
	Button as ElanorButton,
	type ButtonProps,
	Dropdown,
	Skeleton,
	SkeletonText,
	Stack as ElanorStack,
	type StackProps,
} from "@earendil-works/elanor-react";
export {
	Tabs,
	Menu,
	Radio,
	Card,
	SegmentedControl,
	CopyButton,
	Grid,
	type GridColumns,
	IconButton,
	Input,
	Modal,
	Separator,
	Switch,
	TextArea,
} from "@earendil-works/elanor-react";

export function Button(props: Omit<ButtonProps, "density">) {
	return <ElanorButton type="button" hierarchy="secondary" {...props} density="compact" />;
}
export function Stack(props: StackProps) {
	return <ElanorStack gap="small" {...props} />;
}

export function Picker({
	label,
	labels,
	index,
	choose,
}: {
	label: string;
	labels: string[];
	index: number;
	choose: (i: number) => void;
}) {
	const items = labels.map((label, i) => ({ value: String(i), label }));
	return (
		<Dropdown.Root<string>
			items={items}
			value={items[index]?.value ?? null}
			onValueChange={(v) => {
				if (v !== null) choose(Number(v));
			}}
		>
			<Dropdown.Trigger density="compact" aria-label={label}>
				<Dropdown.Value placeholder="Choose…" />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{items.map((item) => (
								<Dropdown.Item key={item.value} value={item.value}>
									<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}

export function LoadingPreview({ diagram = false }: { diagram?: boolean }) {
	const label = diagram ? "Drawing diagram" : "Building preview";
	return (
		<span className={css.loadingPreview} role="status" aria-label={label}>
			{diagram ? (
				<span className={css.diagramSkeleton} aria-hidden="true">
					<Skeleton className={css.placeholderNode} />
					<Skeleton className={css.placeholderNode} />
					<Skeleton className={css.placeholderNode} />
				</span>
			) : <SkeletonText lines={3} aria-hidden="true" />}
		</span>
	);
}

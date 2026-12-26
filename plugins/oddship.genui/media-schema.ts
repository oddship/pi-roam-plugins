// SPDX-License-Identifier: MIT
import { obj, oneOf, opt, str } from "@earendil-works/pi-roam/v1";

export const mediaSchema = obj({
	source: oneOf("working", "uploads"),
	path: str({ min: 1, max: 1024 }),
	alt: opt(str({ min: 1, max: 240 })),
});

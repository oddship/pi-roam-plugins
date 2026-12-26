// SPDX-License-Identifier: MIT
import { arr, obj, str } from "@earendil-works/pi-roam/v1";

const name = str({ min: 1, max: 32 });
export const analysisSchema = obj({
	title: str({ min: 1, max: 100 }),
	dimensions: arr(name, { min: 1, max: 5 }),
	measure: name,
	currency: str({ min: 3, max: 3 }),
	rows: arr(arr(str({ min: 1, max: 60 }), { min: 2, max: 6 }), { min: 1, max: 200 }),
});

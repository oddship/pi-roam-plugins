// SPDX-License-Identifier: MIT
import type { Input } from './types.ts';

export function number(item: Input['item']) {
  if (typeof item !== 'string' || !/^[1-9]\d{0,9}$/.test(item) || Number(item) > 2147483647) {
    throw Error('Expected a positive item number');
  }
  return item;
}

export function fields(data: unknown, keys: string[]) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Expected an object');
  const result: Record<string, string | number | boolean> = {};
  for (const key of keys) {
    if (!Object.hasOwn(data, key)) continue;
    const value = (data as Record<string, unknown>)[key];
    if (typeof value === 'string') result[key] = value.slice(0, 4000);
    else if (typeof value === 'boolean' || (typeof value === 'number' && Number.isSafeInteger(value)))
      result[key] = value;
  }
  return result;
}

export function list(keys: string[]) {
  return (data: unknown) => {
    if (!Array.isArray(data)) throw Error('Expected a list');
    return data.slice(0, 10).map((row) => fields(row, keys));
  };
}

// Keep the approval preview literal; reject directional overrides and invisible controls.
export function comment(text: string | undefined) {
  if (
    typeof text !== 'string' ||
    !text.trim() ||
    text.length > 4000 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(text)
  )
    throw Error('Expected comment text (1–4000 characters)');
  return text;
}

export function paging(page = 1, sizeKey: 'per_page' | 'limit' = 'per_page') {
  if (!Number.isInteger(page) || page < 1 || page > 1000) throw Error('Expected page 1–1000');
  return `page=${page}&${sizeKey}=10`;
}

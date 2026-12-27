// SPDX-License-Identifier: MIT
export interface Input {
  operation: string;
  item?: string;
  text?: string;
  page?: number;
}
export interface Provider {
  name: string;
  resource: string;
  fixedOrigin?: string;
  valid(scope: string): boolean;
  auth(token: string): Record<string, string>;
  identity: { path: string; parse(data: unknown): string };
  operations: Record<
    string,
    {
      description: string;
      write?: boolean;
      sensitive?: boolean;
      // Increment when request semantics change without a description or flag change.
      authorityVersion?: number;
      request(scope: string, input: Input): { path: string; body?: unknown; project(data: unknown): unknown };
    }
  >;
}

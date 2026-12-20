import type { Request } from 'express';
import { HttpError } from '../../../shared/http-error.js';

// Checks run before any service code, and reject bad input instead of quietly cleaning it up.

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

export function expectObject(value: unknown, what = 'Request body'): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, `${what} must be a JSON object.`);
  }
  return value as Record<string, unknown>;
}

export function rejectUnknownKeys(value: Record<string, unknown>, allowed: readonly string[], what = 'Request body'): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new HttpError(400, `${what} has an unexpected field "${key.slice(0, 40)}". Allowed fields: ${allowed.join(', ')}.`);
    }
  }
}

interface StringRules {
  max: number;
  /** Message used when the value is missing or empty. */
  required?: string;
}

function checkString(value: unknown, name: string, rules: StringRules): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new HttpError(400, rules.required ?? `${name} is required and must be a non-empty string.`);
  }
  if (value.length > rules.max) throw new HttpError(400, `${name} must be at most ${rules.max} characters.`);
  if (CONTROL_CHARACTERS.test(value)) throw new HttpError(400, `${name} must not contain control characters.`);
  return value;
}

export function requireString(body: Record<string, unknown>, name: string, rules: StringRules): string {
  return checkString(body[name], name, rules);
}

export function optionalString(body: Record<string, unknown>, name: string, rules: StringRules): string | undefined {
  return body[name] === undefined ? undefined : checkString(body[name], name, rules);
}

export function optionalPositiveInteger(body: Record<string, unknown>, name: string, max: number): number | undefined {
  const value = body[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0 || value > max) {
    throw new HttpError(400, `${name} must be a positive whole number of at most ${max}.`);
  }
  return value;
}

const MAX_METADATA_BYTES = 4096;
const MAX_METADATA_DEPTH = 4;
const MAX_METADATA_KEYS = 50;

function depthOf(value: unknown, depth = 1): number {
  if (value === null || typeof value !== 'object') return depth;
  let deepest = depth;
  for (const child of Object.values(value)) deepest = Math.max(deepest, depthOf(child, depth + 1));
  return deepest;
}

export function optionalMetadata(body: Record<string, unknown>, name = 'metadata'): Record<string, unknown> | undefined {
  const value = body[name];
  if (value === undefined) return undefined;
  const metadata = expectObject(value, name);
  if (Object.keys(metadata).length > MAX_METADATA_KEYS) throw new HttpError(400, `${name} must have at most ${MAX_METADATA_KEYS} keys.`);
  if (depthOf(metadata) > MAX_METADATA_DEPTH) throw new HttpError(400, `${name} must be nested at most ${MAX_METADATA_DEPTH - 1} levels deep.`);
  if (JSON.stringify(metadata).length > MAX_METADATA_BYTES) throw new HttpError(400, `${name} must be at most ${MAX_METADATA_BYTES} characters when written as JSON.`);
  return metadata;
}

/** Routes that take no query string reject one, so a typo in a parameter name is not ignored. */
export function rejectQuery(req: Request): void {
  const keys = Object.keys(req.query);
  if (keys.length > 0) {
    throw new HttpError(400, `This route takes no query parameters. Remove "${keys[0].slice(0, 40)}" from the URL.`);
  }
}

const ID_PARAM = /^[A-Za-z0-9_.:-]{1,100}$/;

export function idParam(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== 'string' || !ID_PARAM.test(value)) {
    throw new HttpError(400, `${name} must be 1 to 100 letters, digits, dots, colons, dashes or underscores.`);
  }
  return value;
}

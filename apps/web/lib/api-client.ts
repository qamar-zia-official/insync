import "server-only";

import type { z } from "zod";
import { ApiError, parseErrorBody } from "./api-error";

function apiBaseUrl(): string {
  const base = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "";
  if (!base) {
    throw new Error(
      "API_URL (or NEXT_PUBLIC_API_URL) must be set for the dashboard to reach the API.",
    );
  }
  return base;
}

function bearerHeaders(): HeadersInit {
  const token = process.env.OPERATOR_API_TOKEN;
  return token
    ? { authorization: `Bearer ${token}` }
    : {};
}

async function request<T>(
  path: string,
  init: RequestInit,
  schema: z.ZodType<T>,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(new URL(path, apiBaseUrl()), {
      ...init,
      headers: {
        accept: "application/json",
        ...bearerHeaders(),
        ...init.headers,
      },
      cache: "no-store",
    });
  } catch {
    throw new ApiError({
      code: "network",
      status: 0,
      message: "Could not reach the API.",
      requestId: null,
    });
  }

  if (!response.ok) {
    throw await parseErrorBody(response);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ApiError({
      code: "internal",
      status: response.status,
      message: "The API returned an unreadable response.",
      requestId: null,
    });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError({
      code: "internal",
      status: response.status,
      message: "The API response did not match its contract.",
      requestId: null,
    });
  }
  return parsed.data;
}

export function apiGet<T>(
  path: string,
  schema: z.ZodType<T>,
  query?: Readonly<Record<string, string | undefined>>,
): Promise<T> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) search.set(key, value);
  }
  const suffix = search.size > 0 ? `?${search.toString()}` : "";
  return request<T>(`${path}${suffix}`, { method: "GET" }, schema);
}

export function apiPost<T>(
  path: string,
  body: unknown,
  schema: z.ZodType<T>,
): Promise<T> {
  return request<T>(
    path,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
    schema,
  );
}

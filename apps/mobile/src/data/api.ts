import { supabase } from '../lib/supabase';

const apiUrl = process.env.EXPO_PUBLIC_API_URL;

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export async function getAccessToken(): Promise<string> {
  if (!supabase) {
    throw new Error('Supabase authentication is not configured.');
  }

  const { data, error } = await supabase.auth.getSession();
  if (error) {
    throw error;
  }
  if (!data.session) {
    throw new Error('Your session has expired. Sign in again.');
  }
  return data.session.access_token;
}

export async function requestApi(
  path: string,
  options: ApiRequestOptions = {},
): Promise<unknown | null> {
  if (!apiUrl) {
    throw new Error('Set EXPO_PUBLIC_API_URL in apps/mobile/.env.');
  }

  const accessToken = await getAccessToken();
  const baseUrl = apiUrl.endsWith('/') ? apiUrl : `${apiUrl}/`;
  const url = new URL(path.replace(/^\//, ''), baseUrl);
  const response = await fetch(url, {
    method: options.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(options.body === undefined
        ? {}
        : { 'Content-Type': 'application/json' }),
      ...options.headers,
    },
    body:
      options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  });

  if (response.status === 204) {
    if (!response.ok) {
      throw new Error(`Request failed (${response.status}).`);
    }
    return null;
  }

  const responseText = await response.text();
  let responseBody: unknown;
  try {
    responseBody = JSON.parse(responseText);
  } catch (error) {
    throw new Error('The API returned an invalid response.', { cause: error });
  }

  if (!response.ok) {
    const message =
      typeof responseBody === 'object' &&
      responseBody !== null &&
      'message' in responseBody &&
      typeof responseBody.message === 'string'
        ? responseBody.message
        : `Request failed (${response.status}).`;
    throw new Error(message);
  }

  return responseBody;
}

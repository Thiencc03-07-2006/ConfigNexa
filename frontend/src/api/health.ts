export type ApiHealthState = 'checking' | 'UP' | 'DOWN' | 'UNAVAILABLE';

export interface ApiHealthResult {
  state: Exclude<ApiHealthState, 'checking'>;
  httpStatus: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function fetchApiHealth(signal?: AbortSignal): Promise<ApiHealthResult> {
  try {
    const response = await fetch('/actuator/health', {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
      },
      signal,
    });

    const payload: unknown = await response.json();
    if (!isRecord(payload) || typeof payload.status !== 'string') {
      return { state: 'UNAVAILABLE', httpStatus: response.status };
    }

    if (response.ok && payload.status === 'UP') {
      return { state: 'UP', httpStatus: response.status };
    }

    if (payload.status === 'DOWN' || payload.status === 'OUT_OF_SERVICE') {
      return { state: 'DOWN', httpStatus: response.status };
    }

    return { state: 'UNAVAILABLE', httpStatus: response.status };
  } catch {
    return { state: 'UNAVAILABLE', httpStatus: null };
  }
}

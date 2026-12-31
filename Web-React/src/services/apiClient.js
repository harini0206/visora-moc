import {
  MAX_GET_RETRIES,
  REQUEST_TIMEOUT_MS,
  buildApiUrl,
} from '../config/apiConfig.js';

export class ApiError extends Error {
  constructor(message, { statusCode = null, retryable = false } = {}) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.retryable = retryable;
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function parseErrorMessage(response) {
  try {
    const data = await response.json();
    if (data?.error) return data.error;
  } catch {
    // Fallback to status map
  }
  if (response.status === 400) return 'Invalid request data. Please check your inputs.';
  if (response.status === 401) return 'Invalid email or password. Please check your credentials.';
  if (response.status === 403) return 'Access denied. Your role does not have permission for this action.';
  if (response.status === 404) return 'Requested visitor record or route was not found.';
  if (response.status === 503) return 'Backend database is disconnected (503).';
  return `Server returned an unexpected error (${response.status}).`;
}

export async function requestWithRetry(
  path,
  {
    method = 'GET',
    body,
    query,
    token,
    timeoutMs = REQUEST_TIMEOUT_MS,
    maxRetries = method === 'GET' ? MAX_GET_RETRIES : 0,
    fetchImpl = globalThis.fetch,
  } = {},
) {
  const url = buildApiUrl(path, query);
  let attempt = 0;

  while (true) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const response = await fetchImpl(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (response.ok) {
        return await response.json();
      }

      const retryable = response.status === 503 || response.status >= 500;
      if (retryable && attempt < maxRetries) {
        attempt += 1;
        await delay(300 * attempt);
        continue;
      }

      const message = await parseErrorMessage(response);
      throw new ApiError(message, { statusCode: response.status, retryable });
    } catch (err) {
      clearTimeout(timer);

      if (err instanceof ApiError) {
        throw err;
      }

      const isTimeout = err?.name === 'AbortError';
      if (attempt < maxRetries) {
        attempt += 1;
        await delay(300 * attempt);
        continue;
      }

      if (isTimeout) {
        throw new ApiError(
          `Request timed out after ${timeoutMs} ms. Ensure the backend server is running.`,
          { retryable: true },
        );
      }

      throw new ApiError(
        'Cannot reach the backend server. Check the configured Base URL and network connection.',
        { retryable: true },
      );
    }
  }
}

export async function testBackendConnection(options = {}) {
  const started = Date.now();
  try {
    const data = await requestWithRetry('/health', {
      method: 'GET',
      maxRetries: 1,
      ...options,
    });
    const latencyMs = Date.now() - started;
    const dbConnected = data?.database?.connected === true;
    return {
      ok: data?.status === 'ok' && dbConnected,
      latencyMs,
      databaseConnected: dbConnected,
      message: dbConnected
        ? `Backend & MongoDB connected (${latencyMs} ms)`
        : 'Backend responded, but MongoDB is disconnected.',
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: null,
      databaseConnected: false,
      message: err.message || 'Connection test failed.',
    };
  }
}

export const visoraApi = {
  testConnection: testBackendConnection,
  getDashboardSummary: (options = {}) =>
    requestWithRetry('/api/dashboard/summary', { method: 'GET', ...options }),
  getVisitorReport: ({ period = 'daily', q = '' } = {}, options = {}) =>
    requestWithRetry('/api/reports/visitors', {
      method: 'GET',
      query: { period, q, format: 'json' },
      ...options,
    }),
  getVisitorReportCsvUrl: ({ period = 'daily', q = '' } = {}) =>
    buildApiUrl('/api/reports/visitors', { period, q, format: 'csv' }),
  listNotifications: (options = {}) =>
    requestWithRetry('/api/notifications', { method: 'GET', ...options }),
  markNotificationRead: (id, options = {}) =>
    requestWithRetry(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
      maxRetries: 1,
      ...options,
    }),
  listVisitors: (query = {}, options = {}) =>
    requestWithRetry('/api/visitors', { method: 'GET', query, ...options }),
  createVisitor: async (payload, options = {}) => {
    const data = await requestWithRetry('/api/visitors', {
      method: 'POST',
      body: payload,
      maxRetries: 0,
      ...options,
    });
    if (data?.confirmed !== true || !data?.visitor?.id) {
      throw new ApiError('Database did not confirm visitor entry creation.');
    }
    return data;
  },
  approveVisitor: async (id, remarks = '', options = {}) => {
    const data = await requestWithRetry(`/api/visitors/${encodeURIComponent(id)}/approve`, {
      method: 'PATCH',
      body: { remarks },
      maxRetries: 1,
      ...options,
    });
    if (data?.confirmed !== true || !data?.visitor?.id) {
      throw new ApiError('Database did not confirm visitor approval.');
    }
    return data;
  },
  rejectVisitor: async (id, remarks = '', options = {}) => {
    const data = await requestWithRetry(`/api/visitors/${encodeURIComponent(id)}/reject`, {
      method: 'PATCH',
      body: { remarks },
      maxRetries: 1,
      ...options,
    });
    if (data?.confirmed !== true || !data?.visitor?.id) {
      throw new ApiError('Database did not confirm visitor rejection.');
    }
    return data;
  },
  verifyQrPass: async (qrToken, options = {}) => {
    const data = await requestWithRetry('/api/visitors/verify-qr', {
      method: 'POST',
      body: { qrToken },
      maxRetries: 0,
      ...options,
    });
    if (data?.confirmed !== true || !data?.visitor?.id) {
      throw new ApiError('Unable to verify QR pass.');
    }
    return data;
  },
  checkInVisitor: async (id, options = {}) => {
    const data = await requestWithRetry(`/api/visitors/${encodeURIComponent(id)}/check-in`, {
      method: 'PATCH',
      maxRetries: 1,
      ...options,
    });
    if (data?.confirmed !== true || !data?.visitor?.id) {
      throw new ApiError('Database did not confirm visitor check-in.');
    }
    return data;
  },
  checkOutVisitor: async (id, options = {}) => {
    const data = await requestWithRetry(`/api/visitors/${encodeURIComponent(id)}/check-out`, {
      method: 'PATCH',
      maxRetries: 1,
      ...options,
    });
    if (data?.confirmed !== true || !data?.visitor?.id) {
      throw new ApiError('Database did not confirm visitor check-out.');
    }
    return data;
  },
  deleteVisitor: (id, options = {}) =>
    requestWithRetry(`/api/visitors/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      maxRetries: 1,
      ...options,
    }),
  listAdminUsers: (token, options = {}) =>
    requestWithRetry('/api/admin/users', {
      method: 'GET',
      token,
      maxRetries: 1,
      ...options,
    }),
  listSecurityLogs: (token, options = {}) =>
    requestWithRetry('/api/security/logs', {
      method: 'GET',
      token,
      maxRetries: 1,
      ...options,
    }),
  verifyVisitorGate: (payload, token, options = {}) =>
    requestWithRetry('/api/security/verify', {
      method: 'POST',
      body: payload,
      token,
      maxRetries: 0,
      ...options,
    }),
  listSuspiciousReports: (token, options = {}) =>
    requestWithRetry('/api/security/suspicious', {
      method: 'GET',
      token,
      maxRetries: 1,
      ...options,
    }),
  reportSuspiciousActivity: async (payload, token, options = {}) => {
    const data = await requestWithRetry('/api/security/suspicious', {
      method: 'POST',
      body: payload,
      token,
      maxRetries: 0,
      ...options,
    });
    if (data?.confirmed !== true || !data?.report?.id) {
      throw new ApiError('Database did not confirm suspicious activity report.');
    }
    return data;
  },
  listFeedback: (options = {}) =>
    requestWithRetry('/api/feedback', { method: 'GET', ...options }),
  submitFeedback: async (payload, token, options = {}) => {
    const data = await requestWithRetry('/api/feedback', {
      method: 'POST',
      body: payload,
      token,
      maxRetries: 0,
      ...options,
    });
    if (data?.confirmed !== true || !data?.feedback?.id) {
      throw new ApiError('Database did not confirm feedback submission.');
    }
    return data;
  },
  respondToFeedback: async (id, payload, token, options = {}) => {
    const data = await requestWithRetry(`/api/feedback/${encodeURIComponent(id)}/respond`, {
      method: 'PATCH',
      body: payload,
      token,
      maxRetries: 1,
      ...options,
    });
    if (data?.confirmed !== true || !data?.feedback?.id) {
      throw new ApiError('Database did not confirm feedback update.');
    }
    return data;
  },
  listSosAlerts: (options = {}) =>
    requestWithRetry('/api/sos', { method: 'GET', ...options }),
  triggerSosAlert: async (payload, token, options = {}) => {
    if (payload?.confirmedByUser !== true) {
      throw new ApiError('Explicit confirmation is required to send an SOS alert.');
    }
    const data = await requestWithRetry('/api/sos', {
      method: 'POST',
      body: payload,
      token,
      maxRetries: 0,
      ...options,
    });
    if (data?.confirmed !== true || !data?.alert?.id) {
      throw new ApiError('Database did not confirm SOS alert submission.');
    }
    return data;
  },
  updateSosStatus: async (id, payload, token, options = {}) => {
    const data = await requestWithRetry(`/api/sos/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: payload,
      token,
      maxRetries: 1,
      ...options,
    });
    if (data?.confirmed !== true || !data?.alert?.id) {
      throw new ApiError('Database did not confirm SOS status update.');
    }
    return data;
  },
  listParkingSlots: (options = {}) =>
    requestWithRetry('/api/parking', { method: 'GET', ...options }),
  updateParkingSlot: async (slotId, payload, token, options = {}) => {
    const data = await requestWithRetry(`/api/parking/${encodeURIComponent(slotId)}`, {
      method: 'PATCH',
      body: payload,
      token,
      maxRetries: 1,
      ...options,
    });
    if (data?.confirmed !== true || !data?.slot?.slotId) {
      throw new ApiError('Database did not confirm parking slot update.');
    }
    return data;
  },
  registerAccount: async (payload, options = {}) => {
    const data = await requestWithRetry('/api/auth/register', {
      method: 'POST',
      body: payload,
      maxRetries: 0,
      ...options,
    });
    if (data?.confirmed !== true || !data?.user?.id) {
      throw new ApiError('Database did not confirm account creation. Please try again.');
    }
    return data;
  },
  loginAccount: async (payload, options = {}) => {
    const data = await requestWithRetry('/api/auth/login', {
      method: 'POST',
      body: payload,
      maxRetries: 0,
      ...options,
    });
    if (data?.confirmed !== true || !data?.token || !data?.user?.id) {
      throw new ApiError('Authentication failed. Missing valid session token.');
    }
    return data;
  },
  getCurrentUser: (token, options = {}) =>
    requestWithRetry('/api/auth/me', {
      method: 'GET',
      maxRetries: 1,
      fetchImpl: (url, init) =>
        (options.fetchImpl || globalThis.fetch)(url, {
          ...init,
          headers: {
            ...(init?.headers || {}),
            Authorization: `Bearer ${token}`,
          },
        }),
      ...options,
    }),
  requestPasswordReset: async (email, options = {}) => {
    const data = await requestWithRetry('/api/auth/forgot-password', {
      method: 'POST',
      body: { email },
      maxRetries: 0,
      ...options,
    });
    if (data?.confirmed !== true) {
      throw new ApiError('Unable to confirm password reset request.');
    }
    return data;
  },
  resetPassword: async (payload, options = {}) => {
    const data = await requestWithRetry('/api/auth/reset-password', {
      method: 'POST',
      body: payload,
      maxRetries: 0,
      ...options,
    });
    if (data?.confirmed !== true) {
      throw new ApiError('Database did not confirm password reset.');
    }
    return data;
  },
};

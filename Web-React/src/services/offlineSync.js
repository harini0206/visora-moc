const QUEUE_KEY = 'visora_react_pending_sync_v1';

export function loadPendingQueue() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePendingQueue(queue) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // Ignore storage errors
  }
}

export function enqueuePendingAction(type, payload) {
  const queue = loadPendingQueue();
  const next = [
    ...queue,
    {
      id: `sync-${Date.now()}-${queue.length}`,
      type,
      payload,
      createdAt: new Date().toISOString(),
    },
  ];
  savePendingQueue(next);
  return next;
}

export async function flushPendingQueue(api) {
  const queue = loadPendingQueue();
  if (queue.length === 0) {
    return { synced: 0, remaining: 0, error: null };
  }

  let synced = 0;
  const remaining = [...queue];

  while (remaining.length > 0) {
    const item = remaining[0];
    try {
      if (item.type === 'createVisitor') {
        await api.createVisitor(item.payload.body, { token: item.payload.token });
      } else if (item.type === 'updateParkingSlot') {
        await api.updateParkingSlot(
          item.payload.slotId,
          item.payload.body,
          item.payload.token,
        );
      }
      remaining.shift();
      synced += 1;
      savePendingQueue(remaining);
    } catch (err) {
      if (err?.retryable || err?.statusCode === 503) {
        return { synced, remaining: remaining.length, error: err.message };
      }
      // Drop non-retryable validation/conflict error
      remaining.shift();
      savePendingQueue(remaining);
    }
  }

  return { synced, remaining: 0, error: null };
}

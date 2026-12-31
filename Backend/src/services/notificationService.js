import crypto from 'node:crypto';

export class NotificationService {
  constructor(dbManager, { dispatcher, logger = console } = {}) {
    this.dbManager = dbManager;
    this.dispatcher = dispatcher;
    this.logger = logger;
  }

  #collection() {
    return this.dbManager.getCollection('notifications');
  }

  async notify({ type, title, message, visitorId = '', flatNumber = '' }) {
    const nowIso = new Date().toISOString();
    let status = 'delivered';
    let error = null;

    if (typeof this.dispatcher === 'function') {
      try {
        await this.dispatcher({ type, title, message, visitorId, flatNumber });
      } catch (err) {
        status = 'failed';
        error = err?.message || 'Notification delivery failed.';
        this.logger.error(`[NotificationService] Delivery failed: ${error}`);
      }
    }

    const doc = {
      id: crypto.randomUUID(),
      type,
      title,
      message,
      visitorId,
      flatNumber,
      status,
      error,
      read: false,
      createdAt: nowIso,
    };

    try {
      if (this.dbManager.isConnected()) {
        await this.#collection().insertOne({ ...doc });
      }
    } catch (dbErr) {
      this.logger.error(`[NotificationService] Failed to persist notification: ${dbErr.message}`);
    }

    return doc;
  }

  async list({ unreadOnly = false } = {}) {
    const filter = unreadOnly ? { read: false } : {};
    return this.#collection()
      .find(filter, { projection: { _id: 0 } })
      .sort({ createdAt: -1 })
      .toArray();
  }

  async markRead(id) {
    const updated = await this.#collection().findOneAndUpdate(
      { id },
      { $set: { read: true } },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
    return updated || null;
  }
}

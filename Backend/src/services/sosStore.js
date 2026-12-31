import crypto from 'node:crypto';

const VALID_SOS_TYPES = new Set(['medical', 'fire', 'security', 'other']);
const VALID_SOS_STATUSES = new Set(['active', 'acknowledged', 'resolved']);

export const EMERGENCY_CONTACTS = [
  { name: 'Visora Main Gate Security', phone: 'Ext 100 / +91-90000-10000', available: '24/7' },
  { name: 'Emergency Ambulance', phone: '108', available: '24/7' },
  { name: 'Fire & Rescue', phone: '101', available: '24/7' },
  { name: 'Local Police Control', phone: '100', available: '24/7' },
];

export class MongoSosStore {
  constructor(dbManager) {
    this.dbManager = dbManager;
  }

  #collection() {
    return this.dbManager.getCollection('sos_alerts');
  }

  async list() {
    return this.#collection()
      .find({}, { projection: { _id: 0 } })
      .sort({ createdAt: -1 })
      .toArray();
  }

  async trigger({
    type = 'security',
    message = '',
    flatNumber = '',
    confirmedByUser = false,
    triggeredBy = 'resident',
    triggeredByRole = 'resident',
  }) {
    if (confirmedByUser !== true) {
      const err = new Error('Explicit user confirmation is required to trigger an SOS alert.');
      err.statusCode = 400;
      throw err;
    }

    const cleanType = typeof type === 'string' ? type.trim().toLowerCase() : '';
    if (!VALID_SOS_TYPES.has(cleanType)) {
      const err = new Error('type must be medical, fire, security, or other');
      err.statusCode = 400;
      throw err;
    }

    const nowIso = new Date().toISOString();
    const doc = {
      id: crypto.randomUUID(),
      type: cleanType,
      message: typeof message === 'string' ? message.trim() : '',
      flatNumber: typeof flatNumber === 'string' ? flatNumber.trim().toUpperCase() : '',
      status: 'active',
      triggeredBy,
      triggeredByRole,
      responderNotes: '',
      respondedBy: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const res = await this.#collection().insertOne({ ...doc });
    if (!res?.acknowledged || !res?.insertedId) {
      const err = new Error('Database did not confirm SOS alert submission.');
      err.statusCode = 500;
      throw err;
    }
    return doc;
  }

  async updateStatus(id, { status, responderNotes = '', respondedBy = 'guard' }) {
    const cleanStatus = typeof status === 'string' ? status.trim().toLowerCase() : '';
    if (!VALID_SOS_STATUSES.has(cleanStatus)) {
      const err = new Error('status must be active, acknowledged, or resolved');
      err.statusCode = 400;
      throw err;
    }

    const nowIso = new Date().toISOString();
    const updated = await this.#collection().findOneAndUpdate(
      { id },
      {
        $set: {
          status: cleanStatus,
          responderNotes: typeof responderNotes === 'string' ? responderNotes.trim() : '',
          respondedBy,
          updatedAt: nowIso,
        },
      },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
    return updated || null;
  }
}

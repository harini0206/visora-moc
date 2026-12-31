import crypto from 'node:crypto';

const VALID_CATEGORIES = new Set(['complaint', 'suggestion', 'feedback']);
const VALID_STATUSES = new Set(['open', 'in_progress', 'resolved', 'closed']);

export class MongoFeedbackStore {
  constructor(dbManager) {
    this.dbManager = dbManager;
  }

  #collection() {
    return this.dbManager.getCollection('feedback');
  }

  async list({ status, category } = {}) {
    const filter = {};
    if (status && VALID_STATUSES.has(status)) filter.status = status;
    if (category && VALID_CATEGORIES.has(category)) filter.category = category;
    return this.#collection()
      .find(filter, { projection: { _id: 0 } })
      .sort({ createdAt: -1 })
      .toArray();
  }

  async create({
    category = 'complaint',
    title,
    description,
    flatNumber = '',
    submittedBy = 'resident',
    submittedByRole = 'resident',
  }) {
    const cleanCategory = typeof category === 'string' ? category.trim().toLowerCase() : '';
    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    const cleanDesc = typeof description === 'string' ? description.trim() : '';
    const cleanFlat = typeof flatNumber === 'string' ? flatNumber.trim().toUpperCase() : '';

    const errors = [];
    if (!VALID_CATEGORIES.has(cleanCategory)) {
      errors.push('category must be complaint, suggestion, or feedback');
    }
    if (cleanTitle.length < 3) errors.push('title must be at least 3 characters');
    if (cleanDesc.length < 5) errors.push('description must be at least 5 characters');

    if (errors.length > 0) {
      const err = new Error(errors.join('; '));
      err.statusCode = 400;
      throw err;
    }

    const nowIso = new Date().toISOString();
    const doc = {
      id: crypto.randomUUID(),
      category: cleanCategory,
      title: cleanTitle,
      description: cleanDesc,
      flatNumber: cleanFlat,
      status: 'open',
      submittedBy,
      submittedByRole,
      adminResponse: '',
      respondedBy: '',
      respondedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const res = await this.#collection().insertOne({ ...doc });
    if (!res?.acknowledged || !res?.insertedId) {
      const err = new Error('Database did not confirm complaint/feedback submission.');
      err.statusCode = 500;
      throw err;
    }
    return doc;
  }

  async respond(id, { status, adminResponse, respondedBy = 'admin' }) {
    const cleanStatus = typeof status === 'string' ? status.trim().toLowerCase() : '';
    const cleanResponse = typeof adminResponse === 'string' ? adminResponse.trim() : '';

    if (!VALID_STATUSES.has(cleanStatus)) {
      const err = new Error('status must be open, in_progress, resolved, or closed');
      err.statusCode = 400;
      throw err;
    }
    if (cleanResponse.length < 2) {
      const err = new Error('adminResponse is required when updating progress.');
      err.statusCode = 400;
      throw err;
    }

    const nowIso = new Date().toISOString();
    const updated = await this.#collection().findOneAndUpdate(
      { id },
      {
        $set: {
          status: cleanStatus,
          adminResponse: cleanResponse,
          respondedBy,
          respondedAt: nowIso,
          updatedAt: nowIso,
        },
      },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
    return updated || null;
  }
}

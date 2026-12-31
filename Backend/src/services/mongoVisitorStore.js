import crypto from 'node:crypto';

const VALID_PURPOSES = new Set(['guest', 'delivery', 'service', 'cab']);
const VALID_STATUSES = new Set(['expected', 'checkedIn', 'checkedOut']);

export class MongoVisitorStore {
  constructor(dbManager) {
    this.dbManager = dbManager;
  }

  #collection() {
    return this.dbManager.getCollection('visitors');
  }

  async list({ status, q } = {}) {
    const filter = {};
    if (status && VALID_STATUSES.has(status)) {
      filter.status = status;
    }
    if (q && q.trim()) {
      const escaped = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [
        { visitorName: regex },
        { flatNumber: regex },
        { phone: regex },
        { passCode: regex },
      ];
    }
    return this.#collection()
      .find(filter, { projection: { _id: 0 } })
      .sort({ createdAt: -1 })
      .toArray();
  }

  async findById(id) {
    return this.#collection().findOne({ id }, { projection: { _id: 0 } });
  }

  async create(payload) {
    const visitorName = typeof payload.visitorName === 'string' ? payload.visitorName.trim() : '';
    const phone = typeof payload.phone === 'string' ? payload.phone.trim() : '';
    const flatNumber = typeof payload.flatNumber === 'string'
      ? payload.flatNumber.trim().toUpperCase()
      : '';
    const purpose = typeof payload.purpose === 'string' && VALID_PURPOSES.has(payload.purpose)
      ? payload.purpose
      : 'guest';
    const checkInNow = payload.checkInNow !== false;
    const vehicleNumber = typeof payload.vehicleNumber === 'string'
      ? payload.vehicleNumber.trim().toUpperCase()
      : '';

    const errors = [];
    if (!visitorName) errors.push('visitorName is required');
    if (phone.length < 7) errors.push('phone must be at least 7 characters');
    if (!flatNumber) errors.push('flatNumber is required');

    if (errors.length > 0) {
      const err = new Error(errors.join('; '));
      err.statusCode = 400;
      throw err;
    }

    const nowIso = new Date().toISOString();
    const entry = {
      id: crypto.randomUUID(),
      visitorName,
      phone,
      flatNumber,
      purpose,
      status: checkInNow ? 'checkedIn' : 'expected',
      passCode: `VIS-${crypto.randomInt(1000, 10000)}`,
      vehicleNumber,
      createdAt: nowIso,
      checkInTime: checkInNow ? nowIso : null,
      checkOutTime: null,
    };

    await this.#collection().insertOne({ ...entry });
    return entry;
  }

  async checkIn(id) {
    const nowIso = new Date().toISOString();
    const result = await this.#collection().findOneAndUpdate(
      { id },
      { $set: { status: 'checkedIn', checkInTime: nowIso } },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
    return result || null;
  }

  async checkOut(id) {
    const nowIso = new Date().toISOString();
    const result = await this.#collection().findOneAndUpdate(
      { id },
      { $set: { status: 'checkedOut', checkOutTime: nowIso } },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
    return result || null;
  }

  async remove(id) {
    const result = await this.#collection().deleteOne({ id });
    return result.deletedCount > 0;
  }

  async getDashboardSummary() {
    const all = await this.list();
    const currentlyInside = all.filter((v) => v.status === 'checkedIn');
    const checkedOut = all.filter((v) => v.status === 'checkedOut');
    const pendingApprovals = all.filter((v) => v.status === 'expected');

    return {
      totalVisitors: all.length,
      currentlyInside: currentlyInside.length,
      checkedOut: checkedOut.length,
      pendingApprovals: pendingApprovals.length,
      recentInside: currentlyInside.slice(0, 5),
      pendingVisitors: pendingApprovals.slice(0, 5),
      updatedAt: new Date().toISOString(),
    };
  }
}

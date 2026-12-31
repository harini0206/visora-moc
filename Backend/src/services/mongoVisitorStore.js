import crypto from 'node:crypto';

const VALID_PURPOSES = new Set(['guest', 'delivery', 'service', 'cab']);
const VALID_STATUSES = new Set(['expected', 'approved', 'rejected', 'checkedIn', 'checkedOut']);

export class MongoVisitorStore {
  constructor(dbManager) {
    this.dbManager = dbManager;
  }

  #collection() {
    return this.dbManager.getCollection('visitors');
  }

  async list({ status, q, fromDate, toDate } = {}) {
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
        { residentName: regex },
        { phone: regex },
        { passCode: regex },
        { purpose: regex },
        { notes: regex },
      ];
    }

    const docs = await this.#collection()
      .find(filter, { projection: { _id: 0 } })
      .sort({ createdAt: -1 })
      .toArray();

    if (!fromDate && !toDate) {
      return docs;
    }

    const fromMs = fromDate ? Date.parse(`${String(fromDate).slice(0, 10)}T00:00:00.000Z`) : null;
    const toMs = toDate ? Date.parse(`${String(toDate).slice(0, 10)}T23:59:59.999Z`) : null;

    return docs.filter((v) => {
      const targetMs = Date.parse(v.entryDate || v.createdAt || '');
      if (Number.isNaN(targetMs)) return false;
      if (fromMs !== null && !Number.isNaN(fromMs) && targetMs < fromMs) return false;
      if (toMs !== null && !Number.isNaN(toMs) && targetMs > toMs) return false;
      return true;
    });
  }

  async findById(id) {
    return this.#collection().findOne({ id }, { projection: { _id: 0 } });
  }

  async create(payload) {
    const visitorName = typeof payload?.visitorName === 'string' ? payload.visitorName.trim() : '';
    const phoneRaw = typeof payload?.phone === 'string' ? payload.phone : '';
    const phone = phoneRaw.replace(/[\s\-()+]/g, '').trim();
    const flatNumber = typeof payload?.flatNumber === 'string'
      ? payload.flatNumber.trim().toUpperCase()
      : '';
    const residentName = typeof payload?.residentName === 'string'
      ? payload.residentName.trim()
      : '';
    const purposeRaw = typeof payload?.purpose === 'string'
      ? payload.purpose.trim().toLowerCase()
      : '';
    const purpose = VALID_PURPOSES.has(purposeRaw) ? purposeRaw : null;
    const checkInNow = payload?.checkInNow !== false;
    const vehicleNumber = typeof payload?.vehicleNumber === 'string'
      ? payload.vehicleNumber.trim().toUpperCase()
      : '';
    const notes = typeof payload?.notes === 'string' ? payload.notes.trim() : '';

    let entryDateIso = new Date().toISOString();
    let entryDateValid = true;
    if (payload?.entryDate !== undefined && payload?.entryDate !== null && String(payload.entryDate).trim() !== '') {
      const parsedMs = Date.parse(String(payload.entryDate));
      if (Number.isNaN(parsedMs)) {
        entryDateValid = false;
      } else {
        entryDateIso = new Date(parsedMs).toISOString();
      }
    }

    const errors = [];
    if (visitorName.length < 2) errors.push('visitorName must be at least 2 characters');
    if (!/^\d{10,15}$/.test(phone)) errors.push('phone must be 10 to 15 digits');
    if (!flatNumber) errors.push('flatNumber is required');
    if (residentName.length < 2) errors.push('residentName must be at least 2 characters');
    if (!purpose) errors.push('purpose must be one of: guest, delivery, service, cab');
    if (!entryDateValid) errors.push('entryDate must be a valid date');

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
      residentName,
      purpose,
      status: checkInNow ? 'checkedIn' : 'expected',
      passCode: `VIS-${crypto.randomInt(1000, 10000)}`,
      vehicleNumber,
      notes,
      entryDate: entryDateIso,
      createdAt: nowIso,
      checkInTime: checkInNow ? nowIso : null,
      checkOutTime: null,
    };

    const insertResult = await this.#collection().insertOne({ ...entry });
    if (!insertResult?.acknowledged || !insertResult?.insertedId) {
      const err = new Error('Database did not confirm that the visitor record was saved.');
      err.statusCode = 500;
      throw err;
    }
    return entry;
  }

  async checkIn(id) {
    const existing = await this.findById(id);
    if (!existing) return null;
    if (existing.status === 'checkedIn') {
      const err = new Error('Visitor is already checked in. Duplicate check-in is not allowed.');
      err.statusCode = 409;
      throw err;
    }
    if (existing.status === 'checkedOut') {
      const err = new Error('Visitor has already checked out. Create a new entry for a new visit.');
      err.statusCode = 400;
      throw err;
    }
    if (existing.status === 'rejected') {
      const err = new Error('Rejected visitor requests cannot be checked in.');
      err.statusCode = 400;
      throw err;
    }
    const nowIso = new Date().toISOString();
    const result = await this.#collection().findOneAndUpdate(
      { id },
      { $set: { status: 'checkedIn', checkInTime: nowIso } },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
    return result || null;
  }

  async approve(id, { remarks = '', decidedBy = '' } = {}) {
    const existing = await this.findById(id);
    if (!existing) return null;
    if (existing.status !== 'expected') {
      const err = new Error(`Cannot approve visitor in "${existing.status}" status.`);
      err.statusCode = 400;
      throw err;
    }
    const nowIso = new Date().toISOString();
    const result = await this.#collection().findOneAndUpdate(
      { id },
      {
        $set: {
          status: 'approved',
          approvalRemarks: typeof remarks === 'string' ? remarks.trim() : '',
          decidedBy,
          decidedAt: nowIso,
        },
      },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
    return result || null;
  }

  async reject(id, { remarks = '', decidedBy = '' } = {}) {
    const existing = await this.findById(id);
    if (!existing) return null;
    if (existing.status !== 'expected') {
      const err = new Error(`Cannot reject visitor in "${existing.status}" status.`);
      err.statusCode = 400;
      throw err;
    }
    const nowIso = new Date().toISOString();
    const result = await this.#collection().findOneAndUpdate(
      { id },
      {
        $set: {
          status: 'rejected',
          approvalRemarks: typeof remarks === 'string' ? remarks.trim() : '',
          decidedBy,
          decidedAt: nowIso,
        },
      },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
    return result || null;
  }

  async checkOut(id) {
    const existing = await this.findById(id);
    if (!existing) return null;
    if (existing.status === 'checkedOut') {
      const err = new Error('Visitor has already checked out.');
      err.statusCode = 400;
      throw err;
    }
    if (existing.status !== 'checkedIn' || !existing.checkInTime) {
      const err = new Error('Cannot check out a visitor who has not checked in yet.');
      err.statusCode = 400;
      throw err;
    }
    const nowIso = new Date().toISOString();
    const checkInMs = Date.parse(existing.checkInTime);
    const checkOutMs = Date.parse(nowIso);
    const durationMs = Number.isNaN(checkInMs) ? 0 : Math.max(0, checkOutMs - checkInMs);
    const visitDurationSeconds = Math.round(durationMs / 1000);
    const visitDurationMinutes = Math.max(0, Math.round(durationMs / 60000));

    const result = await this.#collection().findOneAndUpdate(
      { id },
      {
        $set: {
          status: 'checkedOut',
          checkOutTime: nowIso,
          visitDurationSeconds,
          visitDurationMinutes,
        },
      },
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

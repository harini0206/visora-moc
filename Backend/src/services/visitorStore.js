import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const VALID_PURPOSES = new Set(['guest', 'delivery', 'service', 'cab']);
const VALID_STATUSES = new Set(['expected', 'checkedIn', 'checkedOut']);

function defaultSeedVisitors() {
  const now = Date.now();
  return [
    {
      id: 'seed-1',
      visitorName: 'Aarav Sharma',
      phone: '9876543210',
      flatNumber: 'A-204',
      purpose: 'guest',
      status: 'checkedIn',
      passCode: 'VIS-4821',
      vehicleNumber: 'TN 37 AB 4412',
      createdAt: new Date(now - 2 * 3600 * 1000).toISOString(),
      checkInTime: new Date(now - 105 * 60 * 1000).toISOString(),
      checkOutTime: null,
    },
    {
      id: 'seed-2',
      visitorName: 'Priya Nair',
      phone: '9845011223',
      flatNumber: 'B-102',
      purpose: 'delivery',
      status: 'expected',
      passCode: 'VIS-7390',
      vehicleNumber: '',
      createdAt: new Date(now - 35 * 60 * 1000).toISOString(),
      checkInTime: null,
      checkOutTime: null,
    },
  ];
}

export class VisitorStore {
  constructor(dataFile) {
    this.dataFile = dataFile;
    this.visitors = [];
    this.initialized = false;
  }

  async init() {
    await fs.mkdir(path.dirname(this.dataFile), { recursive: true });
    try {
      const raw = await fs.readFile(this.dataFile, 'utf8');
      const parsed = JSON.parse(raw);
      this.visitors = Array.isArray(parsed) ? parsed : defaultSeedVisitors();
    } catch {
      this.visitors = defaultSeedVisitors();
      await this.#persist();
    }
    this.initialized = true;
  }

  async #persist() {
    await fs.mkdir(path.dirname(this.dataFile), { recursive: true });
    await fs.writeFile(this.dataFile, JSON.stringify(this.visitors, null, 2), 'utf8');
  }

  list({ status, q } = {}) {
    return this.visitors.filter((v) => {
      if (status && VALID_STATUSES.has(status) && v.status !== status) return false;
      if (q) {
        const needle = q.toLowerCase();
        const hay = `${v.visitorName} ${v.flatNumber} ${v.phone} ${v.passCode}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }

  findById(id) {
    return this.visitors.find((v) => v.id === id) || null;
  }

  async create(payload) {
    const visitorName = typeof payload.visitorName === 'string' ? payload.visitorName.trim() : '';
    const phone = typeof payload.phone === 'string' ? payload.phone.trim() : '';
    const flatNumber = typeof payload.flatNumber === 'string' ? payload.flatNumber.trim().toUpperCase() : '';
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
    const passDigits = crypto.randomInt(1000, 10000);
    const entry = {
      id: crypto.randomUUID(),
      visitorName,
      phone,
      flatNumber,
      purpose,
      status: checkInNow ? 'checkedIn' : 'expected',
      passCode: `VIS-${passDigits}`,
      vehicleNumber,
      createdAt: nowIso,
      checkInTime: checkInNow ? nowIso : null,
      checkOutTime: null,
    };

    this.visitors.unshift(entry);
    await this.#persist();
    return entry;
  }

  async checkIn(id) {
    const entry = this.findById(id);
    if (!entry) return null;
    entry.status = 'checkedIn';
    entry.checkInTime = new Date().toISOString();
    await this.#persist();
    return entry;
  }

  async checkOut(id) {
    const entry = this.findById(id);
    if (!entry) return null;
    entry.status = 'checkedOut';
    entry.checkOutTime = new Date().toISOString();
    await this.#persist();
    return entry;
  }

  async remove(id) {
    const index = this.visitors.findIndex((v) => v.id === id);
    if (index === -1) return false;
    this.visitors.splice(index, 1);
    await this.#persist();
    return true;
  }
}

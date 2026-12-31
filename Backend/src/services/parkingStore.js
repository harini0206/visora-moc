const VALID_PARKING_STATUSES = new Set(['available', 'occupied', 'reserved']);

function defaultSeedSlots() {
  const nowIso = new Date().toISOString();
  return [
    {
      slotId: 'P-A1',
      zone: 'Block A',
      status: 'available',
      vehicleNumber: '',
      assignedFlat: '',
      notes: '',
      updatedBy: 'system',
      updatedAt: nowIso,
    },
    {
      slotId: 'P-A2',
      zone: 'Block A',
      status: 'occupied',
      vehicleNumber: 'TN 37 AB 4412',
      assignedFlat: 'A-204',
      notes: 'Resident guest vehicle',
      updatedBy: 'system',
      updatedAt: nowIso,
    },
    {
      slotId: 'P-B1',
      zone: 'Block B',
      status: 'reserved',
      vehicleNumber: '',
      assignedFlat: 'B-102',
      notes: 'Reserved for evening visitor',
      updatedBy: 'system',
      updatedAt: nowIso,
    },
    {
      slotId: 'P-V1',
      zone: 'Visitor Bay',
      status: 'available',
      vehicleNumber: '',
      assignedFlat: '',
      notes: '',
      updatedBy: 'system',
      updatedAt: nowIso,
    },
  ];
}

export class MongoParkingStore {
  constructor(dbManager) {
    this.dbManager = dbManager;
  }

  #collection() {
    return this.dbManager.getCollection('parking_slots');
  }

  async #ensureSeeded() {
    const col = this.#collection();
    const existing = await col.find({}, { projection: { _id: 0 } }).toArray();
    if (existing.length > 0) return existing;

    const seeded = defaultSeedSlots();
    for (const slot of seeded) {
      await col.insertOne({ ...slot });
    }
    return seeded;
  }

  async list({ status } = {}) {
    const all = await this.#ensureSeeded();
    const summary = {
      total: all.length,
      available: all.filter((s) => s.status === 'available').length,
      occupied: all.filter((s) => s.status === 'occupied').length,
      reserved: all.filter((s) => s.status === 'reserved').length,
    };

    const slots = status && VALID_PARKING_STATUSES.has(status)
      ? all.filter((s) => s.status === status)
      : all;

    return { summary, slots };
  }

  async updateSlot(
    slotId,
    { status, vehicleNumber = '', assignedFlat = '', notes = '', updatedBy = 'user' },
  ) {
    await this.#ensureSeeded();
    const cleanSlotId = typeof slotId === 'string' ? slotId.trim().toUpperCase() : '';
    const cleanStatus = typeof status === 'string' ? status.trim().toLowerCase() : '';
    if (!VALID_PARKING_STATUSES.has(cleanStatus)) {
      const err = new Error('status must be available, occupied, or reserved');
      err.statusCode = 400;
      throw err;
    }

    const cleanVehicle =
      cleanStatus === 'available'
        ? ''
        : (typeof vehicleNumber === 'string' ? vehicleNumber.trim().toUpperCase() : '');
    const cleanFlat =
      cleanStatus === 'available'
        ? ''
        : (typeof assignedFlat === 'string' ? assignedFlat.trim().toUpperCase() : '');
    const cleanNotes = typeof notes === 'string' ? notes.trim() : '';

    const updated = await this.#collection().findOneAndUpdate(
      { slotId: cleanSlotId },
      {
        $set: {
          status: cleanStatus,
          vehicleNumber: cleanVehicle,
          assignedFlat: cleanFlat,
          notes: cleanNotes,
          updatedBy,
          updatedAt: new Date().toISOString(),
        },
      },
      { returnDocument: 'after', projection: { _id: 0 } },
    );

    return updated || null;
  }
}

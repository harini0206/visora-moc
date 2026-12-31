import crypto from 'node:crypto';

const VALID_SEVERITIES = new Set(['low', 'medium', 'high']);

export class SecurityLogStore {
  constructor(dbManager) {
    this.dbManager = dbManager;
  }

  #logsCollection() {
    return this.dbManager.getCollection('security_logs');
  }

  #reportsCollection() {
    return this.dbManager.getCollection('suspicious_reports');
  }

  async recordAction({
    action,
    visitorId = '',
    visitorName = '',
    flatNumber = '',
    details = '',
    performedBy = 'system',
    performedByRole = 'security_guard',
  }) {
    const entry = {
      id: crypto.randomUUID(),
      action,
      visitorId,
      visitorName,
      flatNumber,
      details,
      performedBy,
      performedByRole,
      timestamp: new Date().toISOString(),
    };

    const res = await this.#logsCollection().insertOne({ ...entry });
    if (!res?.acknowledged || !res?.insertedId) {
      const err = new Error('Database did not confirm security audit log.');
      err.statusCode = 500;
      throw err;
    }
    return entry;
  }

  async listLogs() {
    return this.#logsCollection()
      .find({}, { projection: { _id: 0 } })
      .sort({ timestamp: -1 })
      .toArray();
  }

  async reportSuspicious({
    title,
    description,
    severity = 'medium',
    flatNumber = '',
    visitorId = '',
    reportedBy = 'unknown',
    reportedByRole = 'security_guard',
  }) {
    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    const cleanDesc = typeof description === 'string' ? description.trim() : '';
    const cleanSeverity = typeof severity === 'string' ? severity.trim().toLowerCase() : '';
    const cleanFlat = typeof flatNumber === 'string' ? flatNumber.trim().toUpperCase() : '';

    const errors = [];
    if (cleanTitle.length < 3) errors.push('title must be at least 3 characters');
    if (cleanDesc.length < 5) errors.push('description must be at least 5 characters');
    if (!VALID_SEVERITIES.has(cleanSeverity)) errors.push('severity must be low, medium, or high');

    if (errors.length > 0) {
      const err = new Error(errors.join('; '));
      err.statusCode = 400;
      throw err;
    }

    const nowIso = new Date().toISOString();
    const report = {
      id: crypto.randomUUID(),
      title: cleanTitle,
      description: cleanDesc,
      severity: cleanSeverity,
      flatNumber: cleanFlat,
      visitorId,
      reportedBy,
      reportedByRole,
      status: 'open',
      createdAt: nowIso,
    };

    const res = await this.#reportsCollection().insertOne({ ...report });
    if (!res?.acknowledged || !res?.insertedId) {
      const err = new Error('Database did not confirm suspicious activity report.');
      err.statusCode = 500;
      throw err;
    }

    await this.recordAction({
      action: 'suspicious_report',
      visitorId,
      flatNumber: cleanFlat,
      details: `[${cleanSeverity.toUpperCase()}] ${cleanTitle}`,
      performedBy: reportedBy,
      performedByRole: reportedByRole,
    });

    return report;
  }

  async listSuspiciousReports() {
    return this.#reportsCollection()
      .find({}, { projection: { _id: 0 } })
      .sort({ createdAt: -1 })
      .toArray();
  }
}

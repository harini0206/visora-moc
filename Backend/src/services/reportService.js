const VALID_PERIODS = new Set(['daily', 'weekly', 'monthly']);

function csvCell(value) {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function getBucketKey(date, period) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  if (period === 'daily') {
    return `${y}-${m}-${d}`;
  }
  if (period === 'monthly') {
    return `${y}-${m}`;
  }
  // weekly: ISO Monday start
  const day = date.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(Date.UTC(y, date.getUTCMonth(), date.getUTCDate() + diffToMonday));
  const wy = monday.getUTCFullYear();
  const wm = String(monday.getUTCMonth() + 1).padStart(2, '0');
  const wd = String(monday.getUTCDate()).padStart(2, '0');
  return `Wk ${wy}-${wm}-${wd}`;
}

export function buildVisitorReport(records, { period = 'daily', q = '' } = {}) {
  const cleanPeriod = VALID_PERIODS.has(period) ? period : 'daily';
  const query = typeof q === 'string' ? q.trim().toLowerCase() : '';

  const filtered = query
    ? records.filter((v) => {
        const hay = `${v.visitorName || ''} ${v.flatNumber || ''} ${v.residentName || ''} ${v.phone || ''} ${v.passCode || ''} ${v.purpose || ''}`.toLowerCase();
        return hay.includes(query);
      })
    : [...records];

  const byStatus = {
    expected: 0,
    approved: 0,
    rejected: 0,
    checkedIn: 0,
    checkedOut: 0,
  };
  const byPurpose = {
    guest: 0,
    delivery: 0,
    service: 0,
    cab: 0,
  };

  let durationSum = 0;
  let durationCount = 0;
  const bucketMap = new Map();

  for (const v of filtered) {
    if (v.status && v.status in byStatus) {
      byStatus[v.status] += 1;
    }
    if (v.purpose && v.purpose in byPurpose) {
      byPurpose[v.purpose] += 1;
    }
    if (typeof v.visitDurationMinutes === 'number' && !Number.isNaN(v.visitDurationMinutes)) {
      durationSum += v.visitDurationMinutes;
      durationCount += 1;
    }

    const dt = new Date(v.entryDate || v.createdAt || Date.now());
    if (!Number.isNaN(dt.getTime())) {
      const key = getBucketKey(dt, cleanPeriod);
      bucketMap.set(key, (bucketMap.get(key) || 0) + 1);
    }
  }

  const series = Array.from(bucketMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, count]) => ({ label, count }));

  return {
    period: cleanPeriod,
    query: q.trim(),
    generatedAt: new Date().toISOString(),
    summary: {
      totalVisitors: filtered.length,
      currentlyInside: byStatus.checkedIn,
      checkedOut: byStatus.checkedOut,
      approved: byStatus.approved,
      rejected: byStatus.rejected,
      pending: byStatus.expected,
      averageDurationMinutes: durationCount > 0 ? Math.round(durationSum / durationCount) : 0,
    },
    byPurpose,
    series,
    records: filtered,
  };
}

export function formatVisitorReportCsv(report) {
  const headers = [
    'Pass Code',
    'Visitor Name',
    'Phone',
    'Resident Name',
    'Flat',
    'Purpose',
    'Status',
    'Entry Date',
    'Check In',
    'Check Out',
    'Duration (min)',
  ];
  const rows = [headers.map(csvCell).join(',')];

  for (const v of report.records) {
    rows.push(
      [
        v.passCode || '',
        v.visitorName || '',
        v.phone || '',
        v.residentName || '',
        v.flatNumber || '',
        v.purpose || '',
        v.status || '',
        v.entryDate || v.createdAt || '',
        v.checkInTime || '',
        v.checkOutTime || '',
        v.visitDurationMinutes ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return rows.join('\n');
}

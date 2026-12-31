import 'visitor_entry.dart';

enum ReportPeriod {
  daily('daily', 'Daily'),
  weekly('weekly', 'Weekly'),
  monthly('monthly', 'Monthly');

  const ReportPeriod(this.apiValue, this.label);
  final String apiValue;
  final String label;
}

class ReportBucket {
  const ReportBucket({required this.label, required this.count});

  final String label;
  final int count;

  factory ReportBucket.fromJson(Map<String, dynamic> json) {
    return ReportBucket(
      label: json['label'] as String? ?? '',
      count: (json['count'] as num?)?.toInt() ?? 0,
    );
  }
}

class VisitorReport {
  const VisitorReport({
    required this.period,
    required this.totalVisitors,
    required this.currentlyInside,
    required this.checkedOut,
    required this.approved,
    required this.rejected,
    required this.pending,
    required this.averageDurationMinutes,
    required this.byPurpose,
    required this.series,
    required this.records,
  });

  final ReportPeriod period;
  final int totalVisitors;
  final int currentlyInside;
  final int checkedOut;
  final int approved;
  final int rejected;
  final int pending;
  final int averageDurationMinutes;
  final Map<String, int> byPurpose;
  final List<ReportBucket> series;
  final List<VisitorEntry> records;

  static String _bucketKey(DateTime dt, ReportPeriod period) {
    final y = dt.year.toString().padLeft(4, '0');
    final m = dt.month.toString().padLeft(2, '0');
    final d = dt.day.toString().padLeft(2, '0');
    switch (period) {
      case ReportPeriod.daily:
        return '$y-$m-$d';
      case ReportPeriod.monthly:
        return '$y-$m';
      case ReportPeriod.weekly:
        final diff = dt.weekday - 1;
        final monday = DateTime(dt.year, dt.month, dt.day).subtract(Duration(days: diff));
        final wy = monday.year.toString().padLeft(4, '0');
        final wm = monday.month.toString().padLeft(2, '0');
        final wd = monday.day.toString().padLeft(2, '0');
        return 'Wk $wy-$wm-$wd';
    }
  }

  factory VisitorReport.fromEntries(
    List<VisitorEntry> all, {
    required ReportPeriod period,
    String query = '',
  }) {
    final q = query.trim().toLowerCase();
    final filtered = q.isEmpty
        ? List<VisitorEntry>.from(all)
        : all.where((v) {
            return v.visitorName.toLowerCase().contains(q) ||
                v.flatNumber.toLowerCase().contains(q) ||
                v.residentName.toLowerCase().contains(q) ||
                v.phone.toLowerCase().contains(q) ||
                v.passCode.toLowerCase().contains(q) ||
                v.purpose.label.toLowerCase().contains(q);
          }).toList();

    int inside = 0;
    int out = 0;
    int approved = 0;
    int rejected = 0;
    int pending = 0;
    int durationSum = 0;
    int durationCount = 0;
    final purposeCounts = <String, int>{
      'guest': 0,
      'delivery': 0,
      'service': 0,
      'cab': 0,
    };
    final buckets = <String, int>{};

    for (final v in filtered) {
      switch (v.status) {
        case VisitorStatus.checkedIn:
          inside += 1;
        case VisitorStatus.checkedOut:
          out += 1;
        case VisitorStatus.approved:
          approved += 1;
        case VisitorStatus.rejected:
          rejected += 1;
        case VisitorStatus.expected:
          pending += 1;
      }
      purposeCounts[v.purpose.name] = (purposeCounts[v.purpose.name] ?? 0) + 1;
      if (v.visitDurationMinutes != null) {
        durationSum += v.visitDurationMinutes!;
        durationCount += 1;
      }
      final key = _bucketKey(v.entryDate ?? v.createdAt, period);
      buckets[key] = (buckets[key] ?? 0) + 1;
    }

    final sortedKeys = buckets.keys.toList()..sort();
    final series = sortedKeys.map((k) => ReportBucket(label: k, count: buckets[k]!)).toList();

    return VisitorReport(
      period: period,
      totalVisitors: filtered.length,
      currentlyInside: inside,
      checkedOut: out,
      approved: approved,
      rejected: rejected,
      pending: pending,
      averageDurationMinutes: durationCount > 0 ? (durationSum / durationCount).round() : 0,
      byPurpose: purposeCounts,
      series: series,
      records: filtered,
    );
  }

  String toCsv() {
    String esc(Object? raw) {
      final s = '${raw ?? ''}';
      if (s.contains(',') || s.contains('"') || s.contains('\n')) {
        return '"${s.replaceAll('"', '""')}"';
      }
      return s;
    }

    final lines = <String>[
      'Pass Code,Visitor Name,Phone,Resident Name,Flat,Purpose,Status,Duration (min)',
      ...records.map(
        (v) => [
          v.passCode,
          v.visitorName,
          v.phone,
          v.residentName,
          v.flatNumber,
          v.purpose.label,
          v.status.label,
          v.visitDurationMinutes ?? '',
        ].map(esc).join(','),
      ),
    ];
    return lines.join('\n');
  }
}

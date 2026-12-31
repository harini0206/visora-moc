enum FeedbackCategory {
  complaint('complaint', 'Complaint'),
  suggestion('suggestion', 'Suggestion'),
  feedback('feedback', 'Feedback');

  const FeedbackCategory(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static FeedbackCategory fromApi(String? value) {
    return FeedbackCategory.values.firstWhere(
      (c) => c.apiValue == value,
      orElse: () => FeedbackCategory.complaint,
    );
  }
}

enum FeedbackStatus {
  open('open', 'Open'),
  inProgress('in_progress', 'In Progress'),
  resolved('resolved', 'Resolved'),
  closed('closed', 'Closed');

  const FeedbackStatus(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static FeedbackStatus fromApi(String? value) {
    return FeedbackStatus.values.firstWhere(
      (s) => s.apiValue == value,
      orElse: () => FeedbackStatus.open,
    );
  }
}

class FeedbackEntry {
  const FeedbackEntry({
    required this.id,
    required this.category,
    required this.title,
    required this.description,
    required this.status,
    required this.submittedBy,
    required this.createdAt,
    this.flatNumber = '',
    this.adminResponse = '',
    this.respondedBy = '',
    this.respondedAt,
  });

  final String id;
  final FeedbackCategory category;
  final String title;
  final String description;
  final FeedbackStatus status;
  final String submittedBy;
  final DateTime createdAt;
  final String flatNumber;
  final String adminResponse;
  final String respondedBy;
  final DateTime? respondedAt;

  FeedbackEntry copyWith({
    FeedbackStatus? status,
    String? adminResponse,
    String? respondedBy,
    DateTime? respondedAt,
  }) {
    return FeedbackEntry(
      id: id,
      category: category,
      title: title,
      description: description,
      status: status ?? this.status,
      submittedBy: submittedBy,
      createdAt: createdAt,
      flatNumber: flatNumber,
      adminResponse: adminResponse ?? this.adminResponse,
      respondedBy: respondedBy ?? this.respondedBy,
      respondedAt: respondedAt ?? this.respondedAt,
    );
  }

  factory FeedbackEntry.fromJson(Map<String, dynamic> json) {
    return FeedbackEntry(
      id: json['id'] as String? ?? '',
      category: FeedbackCategory.fromApi(json['category'] as String?),
      title: json['title'] as String? ?? '',
      description: json['description'] as String? ?? '',
      status: FeedbackStatus.fromApi(json['status'] as String?),
      submittedBy: json['submittedBy'] as String? ?? 'resident',
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ?? DateTime.now(),
      flatNumber: json['flatNumber'] as String? ?? '',
      adminResponse: json['adminResponse'] as String? ?? '',
      respondedBy: json['respondedBy'] as String? ?? '',
      respondedAt: json['respondedAt'] != null
          ? DateTime.tryParse(json['respondedAt'] as String)
          : null,
    );
  }
}

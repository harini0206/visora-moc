enum UserRole {
  resident('resident', 'Resident'),
  securityGuard('security_guard', 'Security Guard'),
  admin('admin', 'Admin');

  const UserRole(this.apiValue, this.label);

  final String apiValue;
  final String label;

  bool get canCheckInOut => this == UserRole.securityGuard || this == UserRole.admin;
  bool get canApproveOrReject => this == UserRole.resident || this == UserRole.admin;
  bool get canDeleteVisitors => this == UserRole.admin;
  bool get canAccessAdminPanel => this == UserRole.admin;

  static UserRole fromApi(String? value) {
    return UserRole.values.firstWhere(
      (r) => r.apiValue == value,
      orElse: () => UserRole.resident,
    );
  }
}

class UserSession {
  const UserSession({
    required this.token,
    required this.id,
    required this.name,
    required this.email,
    required this.role,
    this.phone = '',
  });

  final String token;
  final String id;
  final String name;
  final String email;
  final UserRole role;
  final String phone;

  factory UserSession.fromLoginResponse(Map<String, dynamic> data) {
    final user = data['user'] as Map<String, dynamic>;
    return UserSession(
      token: data['token'] as String,
      id: user['id'] as String? ?? '',
      name: user['name'] as String? ?? 'User',
      email: user['email'] as String? ?? '',
      phone: user['phone'] as String? ?? '',
      role: UserRole.fromApi(user['role'] as String?),
    );
  }
}

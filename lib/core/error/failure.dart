/// Application-level failure. Infrastructure errors are mapped to one of
/// these in repositories so the UI never sees raw exceptions.
sealed class Failure {
  const Failure(this.message);

  /// Human-readable message that is safe to show in the UI.
  final String message;

  @override
  String toString() => '$runtimeType($message)';
}

class NetworkFailure extends Failure {
  const NetworkFailure(super.message);
}

class StorageFailure extends Failure {
  const StorageFailure(super.message, {this.reason});

  /// Machine-readable reason from a database function, for example
  /// `invitation_expired` or `invitation_used`. Null for plain errors.
  final String? reason;
}

class ValidationFailure extends Failure {
  const ValidationFailure(super.message);
}

/// A request uses a secret variable that has no value on this device.
class MissingSecretFailure extends ValidationFailure {
  const MissingSecretFailure(super.message);
}

class ResourceLimitFailure extends Failure {
  const ResourceLimitFailure(super.message);
}

class AuthFailure extends Failure {
  const AuthFailure(super.message);
}

/// The user's role does not allow the action (or access was removed).
/// [code] is the machine-readable reason from the database when there is one,
/// for example `permission_denied`, `invitation_expired` or `owner_protected`.
class PermissionFailure extends Failure {
  const PermissionFailure(
    super.message, {
    this.code = 'permission_denied',
  });

  final String code;
}

/// Someone else changed the row first (its `version` no longer matches).
class ConflictFailure extends Failure {
  const ConflictFailure([
    super.message = 'This item was changed by someone else.',
  ]);
}

class UnexpectedFailure extends Failure {
  const UnexpectedFailure([super.message = 'Something went wrong.']);
}

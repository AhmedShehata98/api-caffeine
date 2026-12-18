import 'package:freezed_annotation/freezed_annotation.dart';

part 'invitation.freezed.dart';

/// What `create_invitation` returns. [token] is shown once; only its hash is
/// stored on the server.
@freezed
abstract class CreatedInvitation with _$CreatedInvitation {
  const CreatedInvitation._();

  const factory CreatedInvitation({
    required String id,
    required String token,
    required DateTime expiresAt,
  }) = _CreatedInvitation;

  /// The link that opens the app on the invitation (`app_links` handles it).
  String get link => 'api-caffeine://invite/$token';
}

/// What `preview_invitation` returns before the user accepts.
@freezed
abstract class InvitationPreview with _$InvitationPreview {
  const factory InvitationPreview({
    required String organizationName,
    String? projectName,
    String? teamName,
    required String role,
    required DateTime expiresAt,

    /// `valid`, `expired` or `used`.
    required String status,
  }) = _InvitationPreview;
}

/// What `accept_invitation` returns.
@freezed
abstract class AcceptedInvitation with _$AcceptedInvitation {
  const factory AcceptedInvitation({
    required String organizationId,
    String? projectId,
    String? teamId,
    required String role,
  }) = _AcceptedInvitation;
}

import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/utils/names.dart';
import 'package:api_caffeine/modules/organization/models/invitation.dart';
import 'package:api_caffeine/modules/organization/models/organization.dart';
import 'package:api_caffeine/modules/organization/repositories/organization_repository.dart';
import 'package:api_caffeine/modules/organization/services/invite_link.dart';

/// Organization rules on top of the repository: name checks, invitation token
/// parsing and the messages the spec asks for.
class OrganizationService {
  OrganizationService(this._repository);

  final OrganizationRepository _repository;

  Future<Result<Organization>> create(String name) {
    final valid = validateName(name, label: 'Organization name');
    if (valid.failure != null) {
      return Future.value(Result.failure(valid.failure!));
    }
    return _repository.create(valid.name!);
  }

  Future<Result<Organization>> convertToCompany(String id, String name) {
    final valid = validateName(name, label: 'Organization name');
    if (valid.failure != null) {
      return Future.value(Result.failure(valid.failure!));
    }
    return _repository.convertToCompany(id, valid.name!);
  }

  /// The user must type the organization's exact name first.
  Future<Result<void>> softDelete(Organization org, String typedName) {
    if (typedName.trim() != org.name) {
      return Future.value(
        const Result.failure(
          ValidationFailure('Type the organization name exactly to confirm.'),
        ),
      );
    }
    return _repository.softDelete(org.id, typedName.trim());
  }

  Future<Result<InvitationPreview>> preview(String input) async {
    final token = parseInviteToken(input);
    if (token == null) {
      return const Result.failure(
        ValidationFailure('Paste the invitation link you were sent.'),
      );
    }
    return _repository.previewInvitation(token);
  }

  Future<Result<AcceptedInvitation>> accept(String input) async {
    final token = parseInviteToken(input);
    if (token == null) {
      return const Result.failure(
        ValidationFailure('Paste the invitation link you were sent.'),
      );
    }
    return _repository.acceptInvitation(token);
  }
}

/// The text to show for a failed preview or accept: the server's own text for
/// an expired or used link is replaced by the same short messages the preview
/// uses, so the user sees one wording whichever step failed.
String invitationFailureMessage(Failure failure) {
  final code = switch (failure) {
    StorageFailure(:final reason) => reason,
    PermissionFailure(:final code) => code,
    _ => null,
  };
  return switch (code) {
    'invitation_expired' => 'Invitation expired',
    'invitation_used' => 'Invitation already used',
    _ => failure.message,
  };
}

/// Message for an invitation that cannot be accepted, or null if it can.
String? invitationProblem(InvitationPreview preview) =>
    switch (preview.status) {
      'expired' => 'Invitation expired',
      'used' => 'Invitation already used',
      _ => null,
    };

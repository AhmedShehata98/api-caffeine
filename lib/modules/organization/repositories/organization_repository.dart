import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/organization/models/invitation.dart';
import 'package:api_caffeine/modules/organization/models/organization.dart';
import 'package:api_caffeine/modules/organization/models/organization_member.dart';

abstract interface class OrganizationRepository {
  /// Organizations the user belongs to (soft-deleted ones are hidden by RLS).
  Future<Result<List<OrganizationMembership>>> listMine();

  Future<Result<List<OrganizationMember>>> members(String organizationId);

  Future<Result<Organization>> create(String name);

  /// One-way: a personal organization becomes a company and can invite.
  Future<Result<Organization>> convertToCompany(
    String organizationId,
    String name,
  );

  /// Owner only; [confirmName] must equal the organization name.
  Future<Result<void>> softDelete(String organizationId, String confirmName);

  Future<Result<Organization>> restore(String organizationId);

  /// Soft-deleted organizations the user owns that can still be restored.
  Future<Result<List<Organization>>> listDeleted();

  Future<Result<void>> removeMember(String organizationId, String userId);

  Future<Result<void>> changeMemberRole(
    String organizationId,
    String userId,
    OrganizationRole role,
  );

  Future<Result<void>> transferOwnership(
    String organizationId,
    String newOwnerId,
  );

  /// Exactly one of [projectId] or [teamId], or neither for an organization
  /// invitation (role `member`).
  Future<Result<CreatedInvitation>> createInvitation({
    required String organizationId,
    String? projectId,
    String? teamId,
    required String role,
    int validDays = 7,
  });

  Future<Result<InvitationPreview>> previewInvitation(String token);

  Future<Result<AcceptedInvitation>> acceptInvitation(String token);
}

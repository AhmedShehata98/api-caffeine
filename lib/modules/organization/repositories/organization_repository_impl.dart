import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:api_caffeine/core/database/supabase_failure_mapper.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/organization/models/invitation.dart';
import 'package:api_caffeine/modules/organization/models/organization.dart';
import 'package:api_caffeine/modules/organization/models/organization_member.dart';
import 'package:api_caffeine/modules/organization/repositories/organization_repository.dart';

const _requestTimeout = Duration(seconds: 20);

class OrganizationRepositoryImpl implements OrganizationRepository {
  OrganizationRepositoryImpl(this._client);

  final SupabaseClient _client;

  @override
  Future<Result<List<OrganizationMembership>>> listMine() async {
    try {
      final userId = _client.auth.currentUser?.id;
      if (userId == null) {
        return const Result.failure(AuthFailure('No active session.'));
      }
      final rows = await _client
          .from('organization_members')
          .select('role, organizations!inner(*)')
          .eq('user_id', userId)
          .isFilter('organizations.deleted_at', null)
          .timeout(_requestTimeout);
      final memberships = [
        for (final row in rows)
          OrganizationMembership(
            organization: Organization.fromJson(
              row['organizations'] as Map<String, dynamic>,
            ),
            role: OrganizationRole.values.byName(row['role'] as String),
          ),
      ]..sort(_oldestFirst);
      return Result.success(memberships);
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  static int _oldestFirst(OrganizationMembership a, OrganizationMembership b) {
    final x = a.organization.createdAt;
    final y = b.organization.createdAt;
    if (x == null || y == null) return 0;
    return x.compareTo(y);
  }

  @override
  Future<Result<List<OrganizationMember>>> members(
    String organizationId,
  ) async {
    try {
      final rows = await _client
          .from('organization_members')
          .select('user_id, role, users(name:full_name, email, avatar_url)')
          .eq('organization_id', organizationId)
          .order('created_at');
      return Result.success([
        for (final row in rows)
          OrganizationMember.fromJson({
            'user_id': row['user_id'],
            'role': row['role'],
            ...?(row['users'] as Map<String, dynamic>?),
          }),
      ]);
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  Future<Result<T>> _rpc<T>(
    String fn,
    Map<String, dynamic> params,
    T Function(dynamic data) parse,
  ) async {
    try {
      final data = await _client
          .rpc<dynamic>(fn, params: params)
          .timeout(_requestTimeout);
      return Result.success(parse(data));
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  static Map<String, dynamic> _row(dynamic data) =>
      (data is List ? data.first : data) as Map<String, dynamic>;

  @override
  Future<Result<Organization>> create(String name) => _rpc(
    'create_organization',
    {'org_name': name},
    (d) => Organization.fromJson(_row(d)),
  );

  @override
  Future<Result<Organization>> convertToCompany(
    String organizationId,
    String name,
  ) => _rpc('convert_personal_to_company', {
    'org_id': organizationId,
    'org_name': name,
  }, (d) => Organization.fromJson(_row(d)));

  @override
  Future<Result<void>> softDelete(String organizationId, String confirmName) =>
      _rpc('soft_delete_organization', {
        'org_id': organizationId,
        'confirm_name': confirmName,
      }, (_) {});

  @override
  Future<Result<Organization>> restore(String organizationId) => _rpc(
    'restore_organization',
    {'org_id': organizationId},
    (d) => Organization.fromJson(_row(d)),
  );

  @override
  Future<Result<List<Organization>>> listDeleted() => _rpc(
    'list_deleted_organizations',
    const {},
    (d) => [
      for (final row in (d as List))
        Organization.fromJson(row as Map<String, dynamic>),
    ],
  );

  @override
  Future<Result<void>> removeMember(String organizationId, String userId) =>
      _rpc('remove_member', {
        'org_id': organizationId,
        'member_id': userId,
      }, (_) {});

  @override
  Future<Result<void>> changeMemberRole(
    String organizationId,
    String userId,
    OrganizationRole role,
  ) => _rpc('change_member_role', {
    'org_id': organizationId,
    'member_id': userId,
    'new_role': role.name,
  }, (_) {});

  @override
  Future<Result<void>> transferOwnership(
    String organizationId,
    String newOwnerId,
  ) => _rpc('transfer_ownership', {
    'org_id': organizationId,
    'new_owner_id': newOwnerId,
  }, (_) {});

  @override
  Future<Result<CreatedInvitation>> createInvitation({
    required String organizationId,
    String? projectId,
    String? teamId,
    required String role,
    int validDays = 7,
  }) => _rpc(
    'create_invitation',
    {
      'org_id': organizationId,
      'project_id': projectId,
      'team_id': teamId,
      'role': role,
      'valid_days': validDays,
    },
    (d) {
      final row = _row(d);
      return CreatedInvitation(
        id: row['invitation_id'] as String,
        token: row['token'] as String,
        expiresAt: DateTime.parse(row['expires_at'] as String),
      );
    },
  );

  @override
  Future<Result<InvitationPreview>> previewInvitation(String token) =>
      _rpc('preview_invitation', {'invite_token': token}, (d) {
        final row = _row(d);
        return InvitationPreview(
          organizationName: row['organization_name'] as String,
          projectName: row['project_name'] as String?,
          teamName: row['team_name'] as String?,
          role: row['role'] as String,
          expiresAt: DateTime.parse(row['expires_at'] as String),
          status: row['status'] as String,
        );
      });

  @override
  Future<Result<AcceptedInvitation>> acceptInvitation(String token) =>
      _rpc('accept_invitation', {'invite_token': token}, (d) {
        final row = _row(d);
        return AcceptedInvitation(
          organizationId: row['organization_id'] as String,
          projectId: row['project_id'] as String?,
          teamId: row['team_id'] as String?,
          role: row['role'] as String,
        );
      });
}

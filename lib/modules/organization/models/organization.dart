import 'package:freezed_annotation/freezed_annotation.dart';

part 'organization.freezed.dart';
part 'organization.g.dart';

/// `personal` is the guest's own organization (one project, no members);
/// `company` can have members, teams and several projects.
enum OrganizationType {
  personal,
  company;

  bool get isPersonal => this == personal;
}

/// Role of the user in an organization.
enum OrganizationRole {
  owner,
  admin,
  member;

  bool get isAdmin => this == owner || this == admin;
}

@freezed
abstract class Organization with _$Organization {
  const factory Organization({
    required String id,
    required String name,
    @Default(OrganizationType.personal) OrganizationType type,
    String? ownerId,
    String? logoUrl,
    DateTime? deletedAt,
    DateTime? createdAt,
  }) = _Organization;

  factory Organization.fromJson(Map<String, dynamic> json) =>
      _$OrganizationFromJson(json);
}

/// An organization together with the signed-in user's role in it.
@freezed
abstract class OrganizationMembership with _$OrganizationMembership {
  const factory OrganizationMembership({
    required Organization organization,
    required OrganizationRole role,
  }) = _OrganizationMembership;
}

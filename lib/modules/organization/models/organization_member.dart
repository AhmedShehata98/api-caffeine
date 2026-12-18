import 'package:freezed_annotation/freezed_annotation.dart';
import 'package:api_caffeine/modules/organization/models/organization.dart';

part 'organization_member.freezed.dart';
part 'organization_member.g.dart';

@freezed
abstract class OrganizationMember with _$OrganizationMember {
  const OrganizationMember._();

  const factory OrganizationMember({
    required String userId,
    required OrganizationRole role,
    String? name,
    String? email,
    String? avatarUrl,
  }) = _OrganizationMember;

  factory OrganizationMember.fromJson(Map<String, dynamic> json) =>
      _$OrganizationMemberFromJson(json);

  /// Name, else email, else a short id; never empty.
  String get displayName {
    for (final value in [name, email]) {
      if (value != null && value.isNotEmpty) return value;
    }
    return userId.length > 8 ? userId.substring(0, 8) : userId;
  }
}

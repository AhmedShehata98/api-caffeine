// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'organization_member.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

_OrganizationMember _$OrganizationMemberFromJson(Map<String, dynamic> json) =>
    _OrganizationMember(
      userId: json['user_id'] as String,
      role: $enumDecode(_$OrganizationRoleEnumMap, json['role']),
      name: json['name'] as String?,
      email: json['email'] as String?,
      avatarUrl: json['avatar_url'] as String?,
    );

Map<String, dynamic> _$OrganizationMemberToJson(_OrganizationMember instance) =>
    <String, dynamic>{
      'user_id': instance.userId,
      'role': _$OrganizationRoleEnumMap[instance.role]!,
      'name': instance.name,
      'email': instance.email,
      'avatar_url': instance.avatarUrl,
    };

const _$OrganizationRoleEnumMap = {
  OrganizationRole.owner: 'owner',
  OrganizationRole.admin: 'admin',
  OrganizationRole.member: 'member',
};

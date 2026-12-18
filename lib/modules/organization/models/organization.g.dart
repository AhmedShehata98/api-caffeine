// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'organization.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

_Organization _$OrganizationFromJson(Map<String, dynamic> json) =>
    _Organization(
      id: json['id'] as String,
      name: json['name'] as String,
      type:
          $enumDecodeNullable(_$OrganizationTypeEnumMap, json['type']) ??
          OrganizationType.personal,
      ownerId: json['owner_id'] as String?,
      logoUrl: json['logo_url'] as String?,
      deletedAt: json['deleted_at'] == null
          ? null
          : DateTime.parse(json['deleted_at'] as String),
      createdAt: json['created_at'] == null
          ? null
          : DateTime.parse(json['created_at'] as String),
    );

Map<String, dynamic> _$OrganizationToJson(_Organization instance) =>
    <String, dynamic>{
      'id': instance.id,
      'name': instance.name,
      'type': _$OrganizationTypeEnumMap[instance.type]!,
      'owner_id': instance.ownerId,
      'logo_url': instance.logoUrl,
      'deleted_at': instance.deletedAt?.toIso8601String(),
      'created_at': instance.createdAt?.toIso8601String(),
    };

const _$OrganizationTypeEnumMap = {
  OrganizationType.personal: 'personal',
  OrganizationType.company: 'company',
};

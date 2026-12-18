// GENERATED CODE - DO NOT MODIFY BY HAND
// coverage:ignore-file
// ignore_for_file: type=lint, type=warning, deprecated_member_use, deprecated_member_use_from_same_package
// ignore_for_file: unused_element, deprecated_member_use, deprecated_member_use_from_same_package, use_function_type_syntax_for_parameters, unnecessary_const, avoid_init_to_null, invalid_override_different_default_values_named, prefer_expression_function_bodies, annotate_overrides, invalid_annotation_target, unnecessary_question_mark

part of 'invitation.dart';

// **************************************************************************
// FreezedGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// dart format off
T _$identity<T>(T value) => value;
/// @nodoc
mixin _$CreatedInvitation {

 String get id; String get token; DateTime get expiresAt;
/// Create a copy of CreatedInvitation
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$CreatedInvitationCopyWith<CreatedInvitation> get copyWith => _$CreatedInvitationCopyWithImpl<CreatedInvitation>(this as CreatedInvitation, _$identity);



@override
bool operator ==(Object other) {
  final _this = this as CreatedInvitation;
  return identical(this, other) || (other.runtimeType == runtimeType&&other is CreatedInvitation&&(identical(other.id, _this.id) || other.id == _this.id)&&(identical(other.token, _this.token) || other.token == _this.token)&&(identical(other.expiresAt, _this.expiresAt) || other.expiresAt == _this.expiresAt));
}


@override
int get hashCode {
  final _this = this as CreatedInvitation;
  return Object.hash(runtimeType,_this.id,_this.token,_this.expiresAt);
}

@override
String toString() {
  final _this = this as CreatedInvitation;
  return 'CreatedInvitation(id: ${_this.id}, token: ${_this.token}, expiresAt: ${_this.expiresAt})';
}


}

/// @nodoc
abstract mixin class $CreatedInvitationCopyWith<$Res>  {
  factory $CreatedInvitationCopyWith(CreatedInvitation value, $Res Function(CreatedInvitation) _then) = _$CreatedInvitationCopyWithImpl;
@useResult
$Res call({
 String id, String token, DateTime expiresAt
});




}
/// @nodoc
class _$CreatedInvitationCopyWithImpl<$Res>
    implements $CreatedInvitationCopyWith<$Res> {
  _$CreatedInvitationCopyWithImpl(this._self, this._then);

  final CreatedInvitation _self;
  final $Res Function(CreatedInvitation) _then;

/// Create a copy of CreatedInvitation
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? id = null,Object? token = null,Object? expiresAt = null,}) {
  return _then(CreatedInvitation(
id: null == id ? _self.id : id // ignore: cast_nullable_to_non_nullable
as String,token: null == token ? _self.token : token // ignore: cast_nullable_to_non_nullable
as String,expiresAt: null == expiresAt ? _self.expiresAt : expiresAt // ignore: cast_nullable_to_non_nullable
as DateTime,
  ));
}

}


/// Adds pattern-matching-related methods to [CreatedInvitation].
extension CreatedInvitationPatterns on CreatedInvitation {
/// A variant of `map` that fallback to returning `orElse`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _CreatedInvitation value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _CreatedInvitation() when $default != null:
return $default(_that);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// Callbacks receives the raw object, upcasted.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case final Subclass2 value:
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _CreatedInvitation value)  $default,){
final _that = this;
switch (_that) {
case _CreatedInvitation():
return $default(_that);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `map` that fallback to returning `null`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _CreatedInvitation value)?  $default,){
final _that = this;
switch (_that) {
case _CreatedInvitation() when $default != null:
return $default(_that);case _:
  return null;

}
}
/// A variant of `when` that fallback to an `orElse` callback.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String id,  String token,  DateTime expiresAt)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _CreatedInvitation() when $default != null:
return $default(_that.id,_that.token,_that.expiresAt);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// As opposed to `map`, this offers destructuring.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case Subclass2(:final field2):
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String id,  String token,  DateTime expiresAt)  $default,) {final _that = this;
switch (_that) {
case _CreatedInvitation():
return $default(_that.id,_that.token,_that.expiresAt);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `when` that fallback to returning `null`
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String id,  String token,  DateTime expiresAt)?  $default,) {final _that = this;
switch (_that) {
case _CreatedInvitation() when $default != null:
return $default(_that.id,_that.token,_that.expiresAt);case _:
  return null;

}
}

}

/// @nodoc


class _CreatedInvitation extends CreatedInvitation {
  const _CreatedInvitation({required this.id, required this.token, required this.expiresAt}): super._();
  

@override final  String id;
@override final  String token;
@override final  DateTime expiresAt;

/// Create a copy of CreatedInvitation
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$CreatedInvitationCopyWith<_CreatedInvitation> get copyWith => __$CreatedInvitationCopyWithImpl<_CreatedInvitation>(this, _$identity);



@override
bool operator ==(Object other) {
    return identical(this, other) || (other.runtimeType == runtimeType&&other is _CreatedInvitation&&(identical(other.id, id) || other.id == id)&&(identical(other.token, token) || other.token == token)&&(identical(other.expiresAt, expiresAt) || other.expiresAt == expiresAt));
}


@override
int get hashCode {
    return Object.hash(runtimeType,id,token,expiresAt);
}

@override
String toString() {
    return 'CreatedInvitation(id: $id, token: $token, expiresAt: $expiresAt)';
}


}

/// @nodoc
abstract mixin class _$CreatedInvitationCopyWith<$Res> implements $CreatedInvitationCopyWith<$Res> {
  factory _$CreatedInvitationCopyWith(_CreatedInvitation value, $Res Function(_CreatedInvitation) _then) = __$CreatedInvitationCopyWithImpl;
@override @useResult
$Res call({
 String id, String token, DateTime expiresAt
});




}
/// @nodoc
class __$CreatedInvitationCopyWithImpl<$Res>
    implements _$CreatedInvitationCopyWith<$Res> {
  __$CreatedInvitationCopyWithImpl(this._self, this._then);

  final _CreatedInvitation _self;
  final $Res Function(_CreatedInvitation) _then;

/// Create a copy of CreatedInvitation
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? id = null,Object? token = null,Object? expiresAt = null,}) {
  return _then(_CreatedInvitation(
id: null == id ? _self.id : id // ignore: cast_nullable_to_non_nullable
as String,token: null == token ? _self.token : token // ignore: cast_nullable_to_non_nullable
as String,expiresAt: null == expiresAt ? _self.expiresAt : expiresAt // ignore: cast_nullable_to_non_nullable
as DateTime,
  ));
}


}

/// @nodoc
mixin _$InvitationPreview {

 String get organizationName; String? get projectName; String? get teamName; String get role; DateTime get expiresAt;/// `pending`, `expired` or `used`.
 String get status;
/// Create a copy of InvitationPreview
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$InvitationPreviewCopyWith<InvitationPreview> get copyWith => _$InvitationPreviewCopyWithImpl<InvitationPreview>(this as InvitationPreview, _$identity);



@override
bool operator ==(Object other) {
  final _this = this as InvitationPreview;
  return identical(this, other) || (other.runtimeType == runtimeType&&other is InvitationPreview&&(identical(other.organizationName, _this.organizationName) || other.organizationName == _this.organizationName)&&(identical(other.projectName, _this.projectName) || other.projectName == _this.projectName)&&(identical(other.teamName, _this.teamName) || other.teamName == _this.teamName)&&(identical(other.role, _this.role) || other.role == _this.role)&&(identical(other.expiresAt, _this.expiresAt) || other.expiresAt == _this.expiresAt)&&(identical(other.status, _this.status) || other.status == _this.status));
}


@override
int get hashCode {
  final _this = this as InvitationPreview;
  return Object.hash(runtimeType,_this.organizationName,_this.projectName,_this.teamName,_this.role,_this.expiresAt,_this.status);
}

@override
String toString() {
  final _this = this as InvitationPreview;
  return 'InvitationPreview(organizationName: ${_this.organizationName}, projectName: ${_this.projectName}, teamName: ${_this.teamName}, role: ${_this.role}, expiresAt: ${_this.expiresAt}, status: ${_this.status})';
}


}

/// @nodoc
abstract mixin class $InvitationPreviewCopyWith<$Res>  {
  factory $InvitationPreviewCopyWith(InvitationPreview value, $Res Function(InvitationPreview) _then) = _$InvitationPreviewCopyWithImpl;
@useResult
$Res call({
 String organizationName, String? projectName, String? teamName, String role, DateTime expiresAt, String status
});




}
/// @nodoc
class _$InvitationPreviewCopyWithImpl<$Res>
    implements $InvitationPreviewCopyWith<$Res> {
  _$InvitationPreviewCopyWithImpl(this._self, this._then);

  final InvitationPreview _self;
  final $Res Function(InvitationPreview) _then;

/// Create a copy of InvitationPreview
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? organizationName = null,Object? projectName = freezed,Object? teamName = freezed,Object? role = null,Object? expiresAt = null,Object? status = null,}) {
  return _then(InvitationPreview(
organizationName: null == organizationName ? _self.organizationName : organizationName // ignore: cast_nullable_to_non_nullable
as String,projectName: freezed == projectName ? _self.projectName : projectName // ignore: cast_nullable_to_non_nullable
as String?,teamName: freezed == teamName ? _self.teamName : teamName // ignore: cast_nullable_to_non_nullable
as String?,role: null == role ? _self.role : role // ignore: cast_nullable_to_non_nullable
as String,expiresAt: null == expiresAt ? _self.expiresAt : expiresAt // ignore: cast_nullable_to_non_nullable
as DateTime,status: null == status ? _self.status : status // ignore: cast_nullable_to_non_nullable
as String,
  ));
}

}


/// Adds pattern-matching-related methods to [InvitationPreview].
extension InvitationPreviewPatterns on InvitationPreview {
/// A variant of `map` that fallback to returning `orElse`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _InvitationPreview value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _InvitationPreview() when $default != null:
return $default(_that);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// Callbacks receives the raw object, upcasted.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case final Subclass2 value:
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _InvitationPreview value)  $default,){
final _that = this;
switch (_that) {
case _InvitationPreview():
return $default(_that);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `map` that fallback to returning `null`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _InvitationPreview value)?  $default,){
final _that = this;
switch (_that) {
case _InvitationPreview() when $default != null:
return $default(_that);case _:
  return null;

}
}
/// A variant of `when` that fallback to an `orElse` callback.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String organizationName,  String? projectName,  String? teamName,  String role,  DateTime expiresAt,  String status)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _InvitationPreview() when $default != null:
return $default(_that.organizationName,_that.projectName,_that.teamName,_that.role,_that.expiresAt,_that.status);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// As opposed to `map`, this offers destructuring.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case Subclass2(:final field2):
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String organizationName,  String? projectName,  String? teamName,  String role,  DateTime expiresAt,  String status)  $default,) {final _that = this;
switch (_that) {
case _InvitationPreview():
return $default(_that.organizationName,_that.projectName,_that.teamName,_that.role,_that.expiresAt,_that.status);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `when` that fallback to returning `null`
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String organizationName,  String? projectName,  String? teamName,  String role,  DateTime expiresAt,  String status)?  $default,) {final _that = this;
switch (_that) {
case _InvitationPreview() when $default != null:
return $default(_that.organizationName,_that.projectName,_that.teamName,_that.role,_that.expiresAt,_that.status);case _:
  return null;

}
}

}

/// @nodoc


class _InvitationPreview implements InvitationPreview {
  const _InvitationPreview({required this.organizationName, this.projectName, this.teamName, required this.role, required this.expiresAt, required this.status});
  

@override final  String organizationName;
@override final  String? projectName;
@override final  String? teamName;
@override final  String role;
@override final  DateTime expiresAt;
/// `pending`, `expired` or `used`.
@override final  String status;

/// Create a copy of InvitationPreview
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$InvitationPreviewCopyWith<_InvitationPreview> get copyWith => __$InvitationPreviewCopyWithImpl<_InvitationPreview>(this, _$identity);



@override
bool operator ==(Object other) {
    return identical(this, other) || (other.runtimeType == runtimeType&&other is _InvitationPreview&&(identical(other.organizationName, organizationName) || other.organizationName == organizationName)&&(identical(other.projectName, projectName) || other.projectName == projectName)&&(identical(other.teamName, teamName) || other.teamName == teamName)&&(identical(other.role, role) || other.role == role)&&(identical(other.expiresAt, expiresAt) || other.expiresAt == expiresAt)&&(identical(other.status, status) || other.status == status));
}


@override
int get hashCode {
    return Object.hash(runtimeType,organizationName,projectName,teamName,role,expiresAt,status);
}

@override
String toString() {
    return 'InvitationPreview(organizationName: $organizationName, projectName: $projectName, teamName: $teamName, role: $role, expiresAt: $expiresAt, status: $status)';
}


}

/// @nodoc
abstract mixin class _$InvitationPreviewCopyWith<$Res> implements $InvitationPreviewCopyWith<$Res> {
  factory _$InvitationPreviewCopyWith(_InvitationPreview value, $Res Function(_InvitationPreview) _then) = __$InvitationPreviewCopyWithImpl;
@override @useResult
$Res call({
 String organizationName, String? projectName, String? teamName, String role, DateTime expiresAt, String status
});




}
/// @nodoc
class __$InvitationPreviewCopyWithImpl<$Res>
    implements _$InvitationPreviewCopyWith<$Res> {
  __$InvitationPreviewCopyWithImpl(this._self, this._then);

  final _InvitationPreview _self;
  final $Res Function(_InvitationPreview) _then;

/// Create a copy of InvitationPreview
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? organizationName = null,Object? projectName = freezed,Object? teamName = freezed,Object? role = null,Object? expiresAt = null,Object? status = null,}) {
  return _then(_InvitationPreview(
organizationName: null == organizationName ? _self.organizationName : organizationName // ignore: cast_nullable_to_non_nullable
as String,projectName: freezed == projectName ? _self.projectName : projectName // ignore: cast_nullable_to_non_nullable
as String?,teamName: freezed == teamName ? _self.teamName : teamName // ignore: cast_nullable_to_non_nullable
as String?,role: null == role ? _self.role : role // ignore: cast_nullable_to_non_nullable
as String,expiresAt: null == expiresAt ? _self.expiresAt : expiresAt // ignore: cast_nullable_to_non_nullable
as DateTime,status: null == status ? _self.status : status // ignore: cast_nullable_to_non_nullable
as String,
  ));
}


}

/// @nodoc
mixin _$AcceptedInvitation {

 String get organizationId; String? get projectId; String? get teamId; String get role;
/// Create a copy of AcceptedInvitation
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$AcceptedInvitationCopyWith<AcceptedInvitation> get copyWith => _$AcceptedInvitationCopyWithImpl<AcceptedInvitation>(this as AcceptedInvitation, _$identity);



@override
bool operator ==(Object other) {
  final _this = this as AcceptedInvitation;
  return identical(this, other) || (other.runtimeType == runtimeType&&other is AcceptedInvitation&&(identical(other.organizationId, _this.organizationId) || other.organizationId == _this.organizationId)&&(identical(other.projectId, _this.projectId) || other.projectId == _this.projectId)&&(identical(other.teamId, _this.teamId) || other.teamId == _this.teamId)&&(identical(other.role, _this.role) || other.role == _this.role));
}


@override
int get hashCode {
  final _this = this as AcceptedInvitation;
  return Object.hash(runtimeType,_this.organizationId,_this.projectId,_this.teamId,_this.role);
}

@override
String toString() {
  final _this = this as AcceptedInvitation;
  return 'AcceptedInvitation(organizationId: ${_this.organizationId}, projectId: ${_this.projectId}, teamId: ${_this.teamId}, role: ${_this.role})';
}


}

/// @nodoc
abstract mixin class $AcceptedInvitationCopyWith<$Res>  {
  factory $AcceptedInvitationCopyWith(AcceptedInvitation value, $Res Function(AcceptedInvitation) _then) = _$AcceptedInvitationCopyWithImpl;
@useResult
$Res call({
 String organizationId, String? projectId, String? teamId, String role
});




}
/// @nodoc
class _$AcceptedInvitationCopyWithImpl<$Res>
    implements $AcceptedInvitationCopyWith<$Res> {
  _$AcceptedInvitationCopyWithImpl(this._self, this._then);

  final AcceptedInvitation _self;
  final $Res Function(AcceptedInvitation) _then;

/// Create a copy of AcceptedInvitation
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? organizationId = null,Object? projectId = freezed,Object? teamId = freezed,Object? role = null,}) {
  return _then(AcceptedInvitation(
organizationId: null == organizationId ? _self.organizationId : organizationId // ignore: cast_nullable_to_non_nullable
as String,projectId: freezed == projectId ? _self.projectId : projectId // ignore: cast_nullable_to_non_nullable
as String?,teamId: freezed == teamId ? _self.teamId : teamId // ignore: cast_nullable_to_non_nullable
as String?,role: null == role ? _self.role : role // ignore: cast_nullable_to_non_nullable
as String,
  ));
}

}


/// Adds pattern-matching-related methods to [AcceptedInvitation].
extension AcceptedInvitationPatterns on AcceptedInvitation {
/// A variant of `map` that fallback to returning `orElse`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _AcceptedInvitation value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _AcceptedInvitation() when $default != null:
return $default(_that);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// Callbacks receives the raw object, upcasted.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case final Subclass2 value:
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _AcceptedInvitation value)  $default,){
final _that = this;
switch (_that) {
case _AcceptedInvitation():
return $default(_that);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `map` that fallback to returning `null`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _AcceptedInvitation value)?  $default,){
final _that = this;
switch (_that) {
case _AcceptedInvitation() when $default != null:
return $default(_that);case _:
  return null;

}
}
/// A variant of `when` that fallback to an `orElse` callback.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String organizationId,  String? projectId,  String? teamId,  String role)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _AcceptedInvitation() when $default != null:
return $default(_that.organizationId,_that.projectId,_that.teamId,_that.role);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// As opposed to `map`, this offers destructuring.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case Subclass2(:final field2):
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String organizationId,  String? projectId,  String? teamId,  String role)  $default,) {final _that = this;
switch (_that) {
case _AcceptedInvitation():
return $default(_that.organizationId,_that.projectId,_that.teamId,_that.role);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `when` that fallback to returning `null`
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String organizationId,  String? projectId,  String? teamId,  String role)?  $default,) {final _that = this;
switch (_that) {
case _AcceptedInvitation() when $default != null:
return $default(_that.organizationId,_that.projectId,_that.teamId,_that.role);case _:
  return null;

}
}

}

/// @nodoc


class _AcceptedInvitation implements AcceptedInvitation {
  const _AcceptedInvitation({required this.organizationId, this.projectId, this.teamId, required this.role});
  

@override final  String organizationId;
@override final  String? projectId;
@override final  String? teamId;
@override final  String role;

/// Create a copy of AcceptedInvitation
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$AcceptedInvitationCopyWith<_AcceptedInvitation> get copyWith => __$AcceptedInvitationCopyWithImpl<_AcceptedInvitation>(this, _$identity);



@override
bool operator ==(Object other) {
    return identical(this, other) || (other.runtimeType == runtimeType&&other is _AcceptedInvitation&&(identical(other.organizationId, organizationId) || other.organizationId == organizationId)&&(identical(other.projectId, projectId) || other.projectId == projectId)&&(identical(other.teamId, teamId) || other.teamId == teamId)&&(identical(other.role, role) || other.role == role));
}


@override
int get hashCode {
    return Object.hash(runtimeType,organizationId,projectId,teamId,role);
}

@override
String toString() {
    return 'AcceptedInvitation(organizationId: $organizationId, projectId: $projectId, teamId: $teamId, role: $role)';
}


}

/// @nodoc
abstract mixin class _$AcceptedInvitationCopyWith<$Res> implements $AcceptedInvitationCopyWith<$Res> {
  factory _$AcceptedInvitationCopyWith(_AcceptedInvitation value, $Res Function(_AcceptedInvitation) _then) = __$AcceptedInvitationCopyWithImpl;
@override @useResult
$Res call({
 String organizationId, String? projectId, String? teamId, String role
});




}
/// @nodoc
class __$AcceptedInvitationCopyWithImpl<$Res>
    implements _$AcceptedInvitationCopyWith<$Res> {
  __$AcceptedInvitationCopyWithImpl(this._self, this._then);

  final _AcceptedInvitation _self;
  final $Res Function(_AcceptedInvitation) _then;

/// Create a copy of AcceptedInvitation
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? organizationId = null,Object? projectId = freezed,Object? teamId = freezed,Object? role = null,}) {
  return _then(_AcceptedInvitation(
organizationId: null == organizationId ? _self.organizationId : organizationId // ignore: cast_nullable_to_non_nullable
as String,projectId: freezed == projectId ? _self.projectId : projectId // ignore: cast_nullable_to_non_nullable
as String?,teamId: freezed == teamId ? _self.teamId : teamId // ignore: cast_nullable_to_non_nullable
as String?,role: null == role ? _self.role : role // ignore: cast_nullable_to_non_nullable
as String,
  ));
}


}

// dart format on

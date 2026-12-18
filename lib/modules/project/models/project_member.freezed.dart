// GENERATED CODE - DO NOT MODIFY BY HAND
// coverage:ignore-file
// ignore_for_file: type=lint, type=warning, deprecated_member_use, deprecated_member_use_from_same_package
// ignore_for_file: unused_element, deprecated_member_use, deprecated_member_use_from_same_package, use_function_type_syntax_for_parameters, unnecessary_const, avoid_init_to_null, invalid_override_different_default_values_named, prefer_expression_function_bodies, annotate_overrides, invalid_annotation_target, unnecessary_question_mark

part of 'project_member.dart';

// **************************************************************************
// FreezedGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// dart format off
T _$identity<T>(T value) => value;
/// @nodoc
mixin _$ProjectMember {

 String get userId; ProjectRole get role; String? get name; String? get email; String? get avatarUrl;
/// Create a copy of ProjectMember
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$ProjectMemberCopyWith<ProjectMember> get copyWith => _$ProjectMemberCopyWithImpl<ProjectMember>(this as ProjectMember, _$identity);



@override
bool operator ==(Object other) {
  final _this = this as ProjectMember;
  return identical(this, other) || (other.runtimeType == runtimeType&&other is ProjectMember&&(identical(other.userId, _this.userId) || other.userId == _this.userId)&&(identical(other.role, _this.role) || other.role == _this.role)&&(identical(other.name, _this.name) || other.name == _this.name)&&(identical(other.email, _this.email) || other.email == _this.email)&&(identical(other.avatarUrl, _this.avatarUrl) || other.avatarUrl == _this.avatarUrl));
}


@override
int get hashCode {
  final _this = this as ProjectMember;
  return Object.hash(runtimeType,_this.userId,_this.role,_this.name,_this.email,_this.avatarUrl);
}

@override
String toString() {
  final _this = this as ProjectMember;
  return 'ProjectMember(userId: ${_this.userId}, role: ${_this.role}, name: ${_this.name}, email: ${_this.email}, avatarUrl: ${_this.avatarUrl})';
}


}

/// @nodoc
abstract mixin class $ProjectMemberCopyWith<$Res>  {
  factory $ProjectMemberCopyWith(ProjectMember value, $Res Function(ProjectMember) _then) = _$ProjectMemberCopyWithImpl;
@useResult
$Res call({
 String userId, ProjectRole role, String? name, String? email, String? avatarUrl
});




}
/// @nodoc
class _$ProjectMemberCopyWithImpl<$Res>
    implements $ProjectMemberCopyWith<$Res> {
  _$ProjectMemberCopyWithImpl(this._self, this._then);

  final ProjectMember _self;
  final $Res Function(ProjectMember) _then;

/// Create a copy of ProjectMember
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? userId = null,Object? role = null,Object? name = freezed,Object? email = freezed,Object? avatarUrl = freezed,}) {
  return _then(ProjectMember(
userId: null == userId ? _self.userId : userId // ignore: cast_nullable_to_non_nullable
as String,role: null == role ? _self.role : role // ignore: cast_nullable_to_non_nullable
as ProjectRole,name: freezed == name ? _self.name : name // ignore: cast_nullable_to_non_nullable
as String?,email: freezed == email ? _self.email : email // ignore: cast_nullable_to_non_nullable
as String?,avatarUrl: freezed == avatarUrl ? _self.avatarUrl : avatarUrl // ignore: cast_nullable_to_non_nullable
as String?,
  ));
}

}


/// Adds pattern-matching-related methods to [ProjectMember].
extension ProjectMemberPatterns on ProjectMember {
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

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _ProjectMember value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _ProjectMember() when $default != null:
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

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _ProjectMember value)  $default,){
final _that = this;
switch (_that) {
case _ProjectMember():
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

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _ProjectMember value)?  $default,){
final _that = this;
switch (_that) {
case _ProjectMember() when $default != null:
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

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String userId,  ProjectRole role,  String? name,  String? email,  String? avatarUrl)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _ProjectMember() when $default != null:
return $default(_that.userId,_that.role,_that.name,_that.email,_that.avatarUrl);case _:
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

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String userId,  ProjectRole role,  String? name,  String? email,  String? avatarUrl)  $default,) {final _that = this;
switch (_that) {
case _ProjectMember():
return $default(_that.userId,_that.role,_that.name,_that.email,_that.avatarUrl);case _:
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

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String userId,  ProjectRole role,  String? name,  String? email,  String? avatarUrl)?  $default,) {final _that = this;
switch (_that) {
case _ProjectMember() when $default != null:
return $default(_that.userId,_that.role,_that.name,_that.email,_that.avatarUrl);case _:
  return null;

}
}

}

/// @nodoc


class _ProjectMember implements ProjectMember {
  const _ProjectMember({required this.userId, required this.role, this.name, this.email, this.avatarUrl});
  

@override final  String userId;
@override final  ProjectRole role;
@override final  String? name;
@override final  String? email;
@override final  String? avatarUrl;

/// Create a copy of ProjectMember
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$ProjectMemberCopyWith<_ProjectMember> get copyWith => __$ProjectMemberCopyWithImpl<_ProjectMember>(this, _$identity);



@override
bool operator ==(Object other) {
    return identical(this, other) || (other.runtimeType == runtimeType&&other is _ProjectMember&&(identical(other.userId, userId) || other.userId == userId)&&(identical(other.role, role) || other.role == role)&&(identical(other.name, name) || other.name == name)&&(identical(other.email, email) || other.email == email)&&(identical(other.avatarUrl, avatarUrl) || other.avatarUrl == avatarUrl));
}


@override
int get hashCode {
    return Object.hash(runtimeType,userId,role,name,email,avatarUrl);
}

@override
String toString() {
    return 'ProjectMember(userId: $userId, role: $role, name: $name, email: $email, avatarUrl: $avatarUrl)';
}


}

/// @nodoc
abstract mixin class _$ProjectMemberCopyWith<$Res> implements $ProjectMemberCopyWith<$Res> {
  factory _$ProjectMemberCopyWith(_ProjectMember value, $Res Function(_ProjectMember) _then) = __$ProjectMemberCopyWithImpl;
@override @useResult
$Res call({
 String userId, ProjectRole role, String? name, String? email, String? avatarUrl
});




}
/// @nodoc
class __$ProjectMemberCopyWithImpl<$Res>
    implements _$ProjectMemberCopyWith<$Res> {
  __$ProjectMemberCopyWithImpl(this._self, this._then);

  final _ProjectMember _self;
  final $Res Function(_ProjectMember) _then;

/// Create a copy of ProjectMember
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? userId = null,Object? role = null,Object? name = freezed,Object? email = freezed,Object? avatarUrl = freezed,}) {
  return _then(_ProjectMember(
userId: null == userId ? _self.userId : userId // ignore: cast_nullable_to_non_nullable
as String,role: null == role ? _self.role : role // ignore: cast_nullable_to_non_nullable
as ProjectRole,name: freezed == name ? _self.name : name // ignore: cast_nullable_to_non_nullable
as String?,email: freezed == email ? _self.email : email // ignore: cast_nullable_to_non_nullable
as String?,avatarUrl: freezed == avatarUrl ? _self.avatarUrl : avatarUrl // ignore: cast_nullable_to_non_nullable
as String?,
  ));
}


}

/// @nodoc
mixin _$ProjectTeamAccess {

 String get teamId; String get teamName; ProjectRole get role;
/// Create a copy of ProjectTeamAccess
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$ProjectTeamAccessCopyWith<ProjectTeamAccess> get copyWith => _$ProjectTeamAccessCopyWithImpl<ProjectTeamAccess>(this as ProjectTeamAccess, _$identity);



@override
bool operator ==(Object other) {
  final _this = this as ProjectTeamAccess;
  return identical(this, other) || (other.runtimeType == runtimeType&&other is ProjectTeamAccess&&(identical(other.teamId, _this.teamId) || other.teamId == _this.teamId)&&(identical(other.teamName, _this.teamName) || other.teamName == _this.teamName)&&(identical(other.role, _this.role) || other.role == _this.role));
}


@override
int get hashCode {
  final _this = this as ProjectTeamAccess;
  return Object.hash(runtimeType,_this.teamId,_this.teamName,_this.role);
}

@override
String toString() {
  final _this = this as ProjectTeamAccess;
  return 'ProjectTeamAccess(teamId: ${_this.teamId}, teamName: ${_this.teamName}, role: ${_this.role})';
}


}

/// @nodoc
abstract mixin class $ProjectTeamAccessCopyWith<$Res>  {
  factory $ProjectTeamAccessCopyWith(ProjectTeamAccess value, $Res Function(ProjectTeamAccess) _then) = _$ProjectTeamAccessCopyWithImpl;
@useResult
$Res call({
 String teamId, String teamName, ProjectRole role
});




}
/// @nodoc
class _$ProjectTeamAccessCopyWithImpl<$Res>
    implements $ProjectTeamAccessCopyWith<$Res> {
  _$ProjectTeamAccessCopyWithImpl(this._self, this._then);

  final ProjectTeamAccess _self;
  final $Res Function(ProjectTeamAccess) _then;

/// Create a copy of ProjectTeamAccess
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? teamId = null,Object? teamName = null,Object? role = null,}) {
  return _then(ProjectTeamAccess(
teamId: null == teamId ? _self.teamId : teamId // ignore: cast_nullable_to_non_nullable
as String,teamName: null == teamName ? _self.teamName : teamName // ignore: cast_nullable_to_non_nullable
as String,role: null == role ? _self.role : role // ignore: cast_nullable_to_non_nullable
as ProjectRole,
  ));
}

}


/// Adds pattern-matching-related methods to [ProjectTeamAccess].
extension ProjectTeamAccessPatterns on ProjectTeamAccess {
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

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _ProjectTeamAccess value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _ProjectTeamAccess() when $default != null:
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

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _ProjectTeamAccess value)  $default,){
final _that = this;
switch (_that) {
case _ProjectTeamAccess():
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

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _ProjectTeamAccess value)?  $default,){
final _that = this;
switch (_that) {
case _ProjectTeamAccess() when $default != null:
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

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String teamId,  String teamName,  ProjectRole role)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _ProjectTeamAccess() when $default != null:
return $default(_that.teamId,_that.teamName,_that.role);case _:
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

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String teamId,  String teamName,  ProjectRole role)  $default,) {final _that = this;
switch (_that) {
case _ProjectTeamAccess():
return $default(_that.teamId,_that.teamName,_that.role);case _:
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

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String teamId,  String teamName,  ProjectRole role)?  $default,) {final _that = this;
switch (_that) {
case _ProjectTeamAccess() when $default != null:
return $default(_that.teamId,_that.teamName,_that.role);case _:
  return null;

}
}

}

/// @nodoc


class _ProjectTeamAccess implements ProjectTeamAccess {
  const _ProjectTeamAccess({required this.teamId, required this.teamName, required this.role});
  

@override final  String teamId;
@override final  String teamName;
@override final  ProjectRole role;

/// Create a copy of ProjectTeamAccess
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$ProjectTeamAccessCopyWith<_ProjectTeamAccess> get copyWith => __$ProjectTeamAccessCopyWithImpl<_ProjectTeamAccess>(this, _$identity);



@override
bool operator ==(Object other) {
    return identical(this, other) || (other.runtimeType == runtimeType&&other is _ProjectTeamAccess&&(identical(other.teamId, teamId) || other.teamId == teamId)&&(identical(other.teamName, teamName) || other.teamName == teamName)&&(identical(other.role, role) || other.role == role));
}


@override
int get hashCode {
    return Object.hash(runtimeType,teamId,teamName,role);
}

@override
String toString() {
    return 'ProjectTeamAccess(teamId: $teamId, teamName: $teamName, role: $role)';
}


}

/// @nodoc
abstract mixin class _$ProjectTeamAccessCopyWith<$Res> implements $ProjectTeamAccessCopyWith<$Res> {
  factory _$ProjectTeamAccessCopyWith(_ProjectTeamAccess value, $Res Function(_ProjectTeamAccess) _then) = __$ProjectTeamAccessCopyWithImpl;
@override @useResult
$Res call({
 String teamId, String teamName, ProjectRole role
});




}
/// @nodoc
class __$ProjectTeamAccessCopyWithImpl<$Res>
    implements _$ProjectTeamAccessCopyWith<$Res> {
  __$ProjectTeamAccessCopyWithImpl(this._self, this._then);

  final _ProjectTeamAccess _self;
  final $Res Function(_ProjectTeamAccess) _then;

/// Create a copy of ProjectTeamAccess
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? teamId = null,Object? teamName = null,Object? role = null,}) {
  return _then(_ProjectTeamAccess(
teamId: null == teamId ? _self.teamId : teamId // ignore: cast_nullable_to_non_nullable
as String,teamName: null == teamName ? _self.teamName : teamName // ignore: cast_nullable_to_non_nullable
as String,role: null == role ? _self.role : role // ignore: cast_nullable_to_non_nullable
as ProjectRole,
  ));
}


}

// dart format on

// GENERATED CODE - DO NOT MODIFY BY HAND
// coverage:ignore-file
// ignore_for_file: type=lint, type=warning, deprecated_member_use, deprecated_member_use_from_same_package
// ignore_for_file: unused_element, deprecated_member_use, deprecated_member_use_from_same_package, use_function_type_syntax_for_parameters, unnecessary_const, avoid_init_to_null, invalid_override_different_default_values_named, prefer_expression_function_bodies, annotate_overrides, invalid_annotation_target, unnecessary_question_mark

part of 'environment_variable.dart';

// **************************************************************************
// FreezedGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// dart format off
T _$identity<T>(T value) => value;

/// @nodoc
mixin _$EnvironmentVariable {

/// `env_vars.id`; null for a row that was not saved yet.
 String? get id; String get key; String get value; bool get secret; bool get enabled;/// True for a secret row whose value is not stored on this device (for
/// example it was set on another computer). Never synced.
@JsonKey(includeFromJson: false, includeToJson: false) bool get missingOnDevice;
/// Create a copy of EnvironmentVariable
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$EnvironmentVariableCopyWith<EnvironmentVariable> get copyWith => _$EnvironmentVariableCopyWithImpl<EnvironmentVariable>(this as EnvironmentVariable, _$identity);

  /// Serializes this EnvironmentVariable to a JSON map.
  Map<String, dynamic> toJson();


@override
bool operator ==(Object other) {
  final _this = this as EnvironmentVariable;
  return identical(this, other) || (other.runtimeType == runtimeType&&other is EnvironmentVariable&&(identical(other.id, _this.id) || other.id == _this.id)&&(identical(other.key, _this.key) || other.key == _this.key)&&(identical(other.value, _this.value) || other.value == _this.value)&&(identical(other.secret, _this.secret) || other.secret == _this.secret)&&(identical(other.enabled, _this.enabled) || other.enabled == _this.enabled)&&(identical(other.missingOnDevice, _this.missingOnDevice) || other.missingOnDevice == _this.missingOnDevice));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode {
  final _this = this as EnvironmentVariable;
  return Object.hash(runtimeType,_this.id,_this.key,_this.value,_this.secret,_this.enabled,_this.missingOnDevice);
}

@override
String toString() {
  final _this = this as EnvironmentVariable;
  return 'EnvironmentVariable(id: ${_this.id}, key: ${_this.key}, value: ${_this.value}, secret: ${_this.secret}, enabled: ${_this.enabled}, missingOnDevice: ${_this.missingOnDevice})';
}


}

/// @nodoc
abstract mixin class $EnvironmentVariableCopyWith<$Res>  {
  factory $EnvironmentVariableCopyWith(EnvironmentVariable value, $Res Function(EnvironmentVariable) _then) = _$EnvironmentVariableCopyWithImpl;
@useResult
$Res call({
 String? id, String key, String value, bool secret, bool enabled,@JsonKey(includeFromJson: false, includeToJson: false) bool missingOnDevice
});




}
/// @nodoc
class _$EnvironmentVariableCopyWithImpl<$Res>
    implements $EnvironmentVariableCopyWith<$Res> {
  _$EnvironmentVariableCopyWithImpl(this._self, this._then);

  final EnvironmentVariable _self;
  final $Res Function(EnvironmentVariable) _then;

/// Create a copy of EnvironmentVariable
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? id = freezed,Object? key = null,Object? value = null,Object? secret = null,Object? enabled = null,Object? missingOnDevice = null,}) {
  return _then(EnvironmentVariable(
id: freezed == id ? _self.id : id // ignore: cast_nullable_to_non_nullable
as String?,key: null == key ? _self.key : key // ignore: cast_nullable_to_non_nullable
as String,value: null == value ? _self.value : value // ignore: cast_nullable_to_non_nullable
as String,secret: null == secret ? _self.secret : secret // ignore: cast_nullable_to_non_nullable
as bool,enabled: null == enabled ? _self.enabled : enabled // ignore: cast_nullable_to_non_nullable
as bool,missingOnDevice: null == missingOnDevice ? _self.missingOnDevice : missingOnDevice // ignore: cast_nullable_to_non_nullable
as bool,
  ));
}

}


/// Adds pattern-matching-related methods to [EnvironmentVariable].
extension EnvironmentVariablePatterns on EnvironmentVariable {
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

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _EnvironmentVariable value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _EnvironmentVariable() when $default != null:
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

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _EnvironmentVariable value)  $default,){
final _that = this;
switch (_that) {
case _EnvironmentVariable():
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

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _EnvironmentVariable value)?  $default,){
final _that = this;
switch (_that) {
case _EnvironmentVariable() when $default != null:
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

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String? id,  String key,  String value,  bool secret,  bool enabled, @JsonKey(includeFromJson: false, includeToJson: false)  bool missingOnDevice)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _EnvironmentVariable() when $default != null:
return $default(_that.id,_that.key,_that.value,_that.secret,_that.enabled,_that.missingOnDevice);case _:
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

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String? id,  String key,  String value,  bool secret,  bool enabled, @JsonKey(includeFromJson: false, includeToJson: false)  bool missingOnDevice)  $default,) {final _that = this;
switch (_that) {
case _EnvironmentVariable():
return $default(_that.id,_that.key,_that.value,_that.secret,_that.enabled,_that.missingOnDevice);case _:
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

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String? id,  String key,  String value,  bool secret,  bool enabled, @JsonKey(includeFromJson: false, includeToJson: false)  bool missingOnDevice)?  $default,) {final _that = this;
switch (_that) {
case _EnvironmentVariable() when $default != null:
return $default(_that.id,_that.key,_that.value,_that.secret,_that.enabled,_that.missingOnDevice);case _:
  return null;

}
}

}

/// @nodoc
@JsonSerializable()

class _EnvironmentVariable implements EnvironmentVariable {
  const _EnvironmentVariable({this.id, this.key = '', this.value = '', this.secret = false, this.enabled = true, @JsonKey(includeFromJson: false, includeToJson: false) this.missingOnDevice = false});
  factory _EnvironmentVariable.fromJson(Map<String, dynamic> json) => _$EnvironmentVariableFromJson(json);

/// `env_vars.id`; null for a row that was not saved yet.
@override final  String? id;
@override@JsonKey() final  String key;
@override@JsonKey() final  String value;
@override@JsonKey() final  bool secret;
@override@JsonKey() final  bool enabled;
/// True for a secret row whose value is not stored on this device (for
/// example it was set on another computer). Never synced.
@override@JsonKey(includeFromJson: false, includeToJson: false) final  bool missingOnDevice;

/// Create a copy of EnvironmentVariable
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$EnvironmentVariableCopyWith<_EnvironmentVariable> get copyWith => __$EnvironmentVariableCopyWithImpl<_EnvironmentVariable>(this, _$identity);

@override
Map<String, dynamic> toJson() {
  return _$EnvironmentVariableToJson(this, );
}

@override
bool operator ==(Object other) {
    return identical(this, other) || (other.runtimeType == runtimeType&&other is _EnvironmentVariable&&(identical(other.id, id) || other.id == id)&&(identical(other.key, key) || other.key == key)&&(identical(other.value, value) || other.value == value)&&(identical(other.secret, secret) || other.secret == secret)&&(identical(other.enabled, enabled) || other.enabled == enabled)&&(identical(other.missingOnDevice, missingOnDevice) || other.missingOnDevice == missingOnDevice));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode {
    return Object.hash(runtimeType,id,key,value,secret,enabled,missingOnDevice);
}

@override
String toString() {
    return 'EnvironmentVariable(id: $id, key: $key, value: $value, secret: $secret, enabled: $enabled, missingOnDevice: $missingOnDevice)';
}


}

/// @nodoc
abstract mixin class _$EnvironmentVariableCopyWith<$Res> implements $EnvironmentVariableCopyWith<$Res> {
  factory _$EnvironmentVariableCopyWith(_EnvironmentVariable value, $Res Function(_EnvironmentVariable) _then) = __$EnvironmentVariableCopyWithImpl;
@override @useResult
$Res call({
 String? id, String key, String value, bool secret, bool enabled,@JsonKey(includeFromJson: false, includeToJson: false) bool missingOnDevice
});




}
/// @nodoc
class __$EnvironmentVariableCopyWithImpl<$Res>
    implements _$EnvironmentVariableCopyWith<$Res> {
  __$EnvironmentVariableCopyWithImpl(this._self, this._then);

  final _EnvironmentVariable _self;
  final $Res Function(_EnvironmentVariable) _then;

/// Create a copy of EnvironmentVariable
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? id = freezed,Object? key = null,Object? value = null,Object? secret = null,Object? enabled = null,Object? missingOnDevice = null,}) {
  return _then(_EnvironmentVariable(
id: freezed == id ? _self.id : id // ignore: cast_nullable_to_non_nullable
as String?,key: null == key ? _self.key : key // ignore: cast_nullable_to_non_nullable
as String,value: null == value ? _self.value : value // ignore: cast_nullable_to_non_nullable
as String,secret: null == secret ? _self.secret : secret // ignore: cast_nullable_to_non_nullable
as bool,enabled: null == enabled ? _self.enabled : enabled // ignore: cast_nullable_to_non_nullable
as bool,missingOnDevice: null == missingOnDevice ? _self.missingOnDevice : missingOnDevice // ignore: cast_nullable_to_non_nullable
as bool,
  ));
}


}

// dart format on

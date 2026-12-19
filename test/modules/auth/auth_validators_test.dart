import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/auth/services/auth_validators.dart';

AvatarImage _image(String extension, [int size = 10]) =>
    AvatarImage(bytes: Uint8List(size), extension: extension);

void main() {
  test('full name is required and fits the column', () {
    expect(validateFullName('  ')?.message, 'Enter your full name.');
    expect(validateFullName('x' * 256), isNotNull);
    expect(validateFullName('Ada Lovelace'), isNull);
  });

  test('email needs a name, an @ and a domain', () {
    for (final bad in ['', 'ada', 'ada@', 'ada@host', 'a da@host.dev']) {
      expect(validateEmail(bad), isNotNull, reason: bad);
    }
    expect(validateEmail(' ada@host.dev '), isNull);
  });

  test('a new password has at least 8 characters', () {
    expect(validateNewPassword('1234567'), isNotNull);
    expect(validateNewPassword('12345678'), isNull);
  });

  test('the code is 6 digits', () {
    for (final bad in ['', '12345', '1234567', '12345a']) {
      expect(validateEmailCode(bad), isNotNull, reason: bad);
    }
    expect(validateEmailCode('012345'), isNull);
  });

  test('a picture is a PNG, JPEG or WebP up to 2 MB', () {
    expect(validateAvatar(_image('gif')), isNotNull);
    expect(validateAvatar(_image('png', maxAvatarBytes + 1)), isNotNull);
    for (final type in ['png', 'jpg', 'jpeg', 'webp']) {
      expect(validateAvatar(_image(type, maxAvatarBytes)), isNull);
    }
    expect(_image('jpg').mimeType, 'image/jpeg');
    expect(_image('webp').mimeType, 'image/webp');
  });
}

import 'dart:typed_data';

/// A profile picture chosen on this device, not uploaded yet.
class AvatarImage {
  const AvatarImage({required this.bytes, required this.extension});

  final Uint8List bytes;

  /// Lowercase file extension without the dot: png, jpg, jpeg or webp.
  final String extension;

  String get mimeType => switch (extension) {
    'png' => 'image/png',
    'webp' => 'image/webp',
    _ => 'image/jpeg',
  };
}

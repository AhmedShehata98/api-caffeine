import 'package:flutter/material.dart';

/// A round avatar with a tinted background and the person's initial.
/// The tint is derived from [seed] so one person keeps one color.
class PersonAvatar extends StatelessWidget {
  const PersonAvatar({
    required this.name,
    this.seed,
    this.imageUrl,
    this.radius = 18,
    super.key,
  });

  final String name;
  final String? seed;
  final String? imageUrl;
  final double radius;

  static const _tints = [
    Color(0xFFFF6A00),
    Color(0xFFF5A524),
    Color(0xFF34C759),
    Color(0xFF4C9AFF),
    Color(0xFFA78BFA),
    Color(0xFFF8716D),
  ];

  static Color tintFor(String seed) =>
      _tints[seed.codeUnits.fold<int>(0, (a, b) => a + b) % _tints.length];

  @override
  Widget build(BuildContext context) {
    final tint = tintFor(seed ?? name);
    final initial = name.trim().isEmpty ? '?' : name.trim()[0].toUpperCase();
    return CircleAvatar(
      radius: radius,
      backgroundColor: tint.withValues(alpha: 0.22),
      foregroundImage: imageUrl == null ? null : NetworkImage(imageUrl!),
      // Offline or deleted picture: the initial below stays visible.
      onForegroundImageError: imageUrl == null ? null : (_, _) {},
      child: Text(
        initial,
        style: TextStyle(
          color: tint,
          fontWeight: FontWeight.w600,
          fontSize: radius * 0.8,
        ),
      ),
    );
  }
}

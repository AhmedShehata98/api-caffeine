import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_fonts.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/theme/http_colors.dart';

/// Uniform-width pill showing an HTTP method, colored by method.
class MethodPill extends StatelessWidget {
  const MethodPill({required this.method, super.key});

  static const double width = 52;

  final String method;

  @override
  Widget build(BuildContext context) {
    final color = context.httpColors.methodColor(method);
    return Container(
      width: width * MediaQuery.textScalerOf(context).scale(11) / 11,
      padding: const EdgeInsets.symmetric(vertical: 2),
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: chipBackground(Theme.of(context).colorScheme, color),
        borderRadius: BorderRadius.circular(AppRadius.tag),
      ),
      child: Text(
        method.toUpperCase(),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(
          fontFamily: AppFonts.mono,
          fontSize: 11,
          fontWeight: FontWeight.w700,
          color: color,
        ),
      ),
    );
  }
}

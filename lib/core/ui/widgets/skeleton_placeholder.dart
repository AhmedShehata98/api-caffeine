import 'package:flutter/material.dart';

/// Static bars keep loading regions idle while waiting for I/O.
class SkeletonPlaceholder extends StatelessWidget {
  const SkeletonPlaceholder({required this.label, super.key});
  final String label;

  @override
  Widget build(BuildContext context) => Semantics(
    container: true,
    label: label,
    liveRegion: true,
    child: SizedBox(
      width: 240,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          for (final width in const [0.7, 1.0, 0.85])
            FractionallySizedBox(
              widthFactor: width,
              child: Container(
                height: 10,
                margin: const EdgeInsets.symmetric(vertical: 5),
                decoration: BoxDecoration(
                  color: Theme.of(context).colorScheme.surfaceContainerHighest,
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
            ),
        ],
      ),
    ),
  );
}

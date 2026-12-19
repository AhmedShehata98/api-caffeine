import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/modules/auth/models/avatar_image.dart';
import 'package:api_caffeine/modules/auth/widgets/auth_form_fields.dart';

/// Optional profile picture on the sign-up form.
class AvatarPicker extends StatelessWidget {
  const AvatarPicker({
    required this.image,
    required this.error,
    required this.onPick,
    required this.onRemove,
    super.key,
  });

  final AvatarImage? image;
  final String? error;
  final VoidCallback? onPick;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final image = this.image;
    return Row(
      children: [
        CircleAvatar(
          radius: 32,
          backgroundColor: scheme.surfaceContainerHigh,
          foregroundImage: image == null ? null : MemoryImage(image.bytes),
          // A file that is not really a picture leaves the icon in place.
          onForegroundImageError: image == null ? null : (_, _) {},
          child: Icon(Icons.person_outline, color: scheme.onSurfaceVariant),
        ),
        const SizedBox(width: AppSpacing.md),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  AuthLink(
                    label: image == null ? 'Add a picture' : 'Change picture',
                    onPressed: onPick,
                  ),
                  if (image != null)
                    AuthLink(label: 'Remove', onPressed: onRemove),
                ],
              ),
              Padding(
                padding: const EdgeInsets.only(left: AppSpacing.xs),
                child: Semantics(
                  liveRegion: error != null,
                  child: Text(
                    error ?? 'Optional. PNG, JPEG or WebP, up to 2 MB',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 12,
                      color: error == null
                          ? scheme.onSurfaceVariant
                          : scheme.error,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

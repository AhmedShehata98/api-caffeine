import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/app/shell/layout_toggle_button.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/settings/settings.dart';

/// 28 px status bar: state and active environment on the left, proxy state
/// on the right.
class ShellStatusBar extends ConsumerWidget {
  const ShellStatusBar({super.key});

  static const double height = 28;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final scheme = Theme.of(context).colorScheme;
    final style = TextStyle(fontSize: 12, color: scheme.onSurfaceVariant);
    final environment = ref.watch(activeEnvironmentProvider);
    final baseUrl = ref.watch(activeBaseUrlProvider);
    final environmentText = environment == null
        ? 'No environment'
        : baseUrl == null
        ? environment.name
        : '${environment.name} · $baseUrl';

    final proxy = ref.watch(settingsProvider.select((s) => s.proxyUrl));
    final proxyHost = proxy == null ? null : Uri.tryParse(proxy.trim())?.host;
    final proxyText = proxy == null
        ? 'Proxy: Off'
        : 'Proxy: ${proxyHost == null || proxyHost.isEmpty ? 'On' : proxyHost}';

    return Container(
      height: (MediaQuery.textScalerOf(context).scale(12) * 1.5).clamp(
        height,
        double.infinity,
      ),
      color: scheme.surfaceContainer,
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
      child: Row(
        children: [
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(
              color: scheme.primary,
              shape: BoxShape.circle,
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          Text('Ready', style: style, maxLines: 1),
          const SizedBox(width: AppSpacing.md),
          // Takes the free space so the proxy state stays on the right edge.
          Expanded(
            child: Text(
              environmentText,
              style: style,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ),
          const SizedBox(width: AppSpacing.lg),
          ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: MediaQuery.sizeOf(context).width * 0.35,
            ),
            child: Tooltip(
              message: proxyText,
              excludeFromSemantics: true,
              child: Text(
                proxyText,
                style: style,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ),
          const SizedBox(width: AppSpacing.xs),
          const LayoutToggleButton(size: 16),
        ],
      ),
    );
  }
}

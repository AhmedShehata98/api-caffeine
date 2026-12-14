import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/app/router/app_router.dart';
import 'package:api_caffeine/core/ui/theme/app_theme.dart';
import 'package:api_caffeine/modules/settings/settings.dart';
import 'package:api_caffeine/modules/mcp_lab/mcp_lab.dart';

class App extends ConsumerWidget {
  const App({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.watch(mcpLifecycleProvider);
    final reduced = AppMotion.reduceMotionOf(context);
    return MaterialApp.router(
      themeAnimationDuration: reduced ? Duration.zero : kThemeAnimationDuration,
      title: 'API Caffeine',
      debugShowCheckedModeBanner: false,
      themeMode: ref.watch(themeModeProvider),
      theme: reduced ? AppTheme.reducedLight : AppTheme.light,
      darkTheme: reduced ? AppTheme.reducedDark : AppTheme.dark,
      routerConfig: ref.watch(appRouterProvider),
    );
  }
}

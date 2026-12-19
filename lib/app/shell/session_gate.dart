import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:api_caffeine/app/services/invite_link_listener.dart';
import 'package:api_caffeine/app/shell/load_error.dart';
import 'package:api_caffeine/core/ui/widgets/motion_reveal.dart';
import 'package:api_caffeine/core/ui/widgets/skeleton_placeholder.dart';
import 'package:api_caffeine/modules/auth/auth.dart';

/// Shows [child] to a signed-in user and the sign-in screen to everyone else,
/// including guest sessions stored by older versions.
///
/// The link listeners sit above both, so an invitation or a failed GitHub
/// redirect that arrives while signed out is not lost.
class SessionGate extends ConsumerWidget {
  const SessionGate({required this.child, super.key});

  final Widget child;

  static bool _signedIn(AsyncValue<AuthUser?>? session) =>
      session?.value?.isAnonymous == false;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.listen(sessionProvider, (previous, next) {
      if (next is! AsyncData || !_signedIn(previous) || _signedIn(next)) return;
      // Signed out, maybe from elsewhere: close what belonged to that user.
      Navigator.of(
        context,
        rootNavigator: true,
      ).popUntil((route) => route.isFirst);
      context.go('/collections');
    });

    return InviteLinkListener(
      child: AuthCallbackErrorListener(
        child: ref
            .watch(sessionProvider)
            .when(
              data: (user) =>
                  user == null || user.isAnonymous ? const AuthScreen() : child,
              loading: () => const Scaffold(
                body: Center(
                  child: SkeletonPlaceholder(label: 'Loading account'),
                ),
              ),
              error: (error, _) => Scaffold(
                body: MotionReveal(
                  child: LoadError(
                    error: error,
                    onRetry: () => ref.invalidate(sessionProvider),
                  ),
                ),
              ),
            ),
      ),
    );
  }
}

import 'dart:async';

import 'package:app_links/app_links.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/organization/organization.dart';

/// Links the OS hands to the app (`api-caffeine://...`). Overridden in tests,
/// where no platform plugin exists.
final appLinksProvider = Provider<Stream<Uri>>((ref) {
  final links = AppLinks();
  return links.uriLinkStream;
});

/// Link the app was launched with, if any.
final initialAppLinkProvider = FutureProvider<Uri?>(
  (ref) => AppLinks().getInitialLink(),
);

/// Opens the "Join with invitation link" dialog when the app receives an
/// `api-caffeine://invite/<token>` link. Other links (sign-in callbacks) are
/// left to the auth module. A link that arrives while signed out waits until
/// the user has signed in.
class InviteLinkListener extends ConsumerStatefulWidget {
  const InviteLinkListener({required this.child, super.key});

  final Widget child;

  @override
  ConsumerState<InviteLinkListener> createState() => _InviteLinkListenerState();
}

class _InviteLinkListenerState extends ConsumerState<InviteLinkListener> {
  StreamSubscription<Uri>? _subscription;
  Uri? _waiting;

  @override
  void initState() {
    super.initState();
    _subscription = ref.read(appLinksProvider).listen(_open);
    ref.read(initialAppLinkProvider.future).then((uri) {
      if (uri != null && mounted) _open(uri);
    }, onError: (_) {});
  }

  void _open(Uri uri) {
    if (inviteTokenFromUri(uri) == null || !mounted) return;
    if (!_signedIn(ref.read(sessionProvider))) {
      _waiting = uri;
      return;
    }
    _waiting = null;
    showJoinInvitationDialog(context, initialLink: uri.toString());
  }

  bool _signedIn(AsyncValue<AuthUser?> session) =>
      session.value?.isAnonymous == false;

  @override
  void dispose() {
    _subscription?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(sessionProvider, (_, next) {
      final waiting = _waiting;
      if (waiting != null && _signedIn(next)) _open(waiting);
    });
    return widget.child;
  }
}

/// Scheme and host of invitation links: `api-caffeine://invite/<token>`.
const inviteScheme = 'api-caffeine';
const inviteHost = 'invite';

/// The token in [input]: a pasted invitation link or the bare token.
/// Null when nothing usable was pasted.
String? parseInviteToken(String input) {
  final text = input.trim();
  if (text.isEmpty) return null;
  final uri = Uri.tryParse(text);
  if (uri != null && uri.scheme == inviteScheme && uri.host == inviteHost) {
    final segments = uri.pathSegments.where((s) => s.isNotEmpty).toList();
    return segments.length == 1 ? segments.single : null;
  }
  // A bare token is base64url: no spaces, slashes or colons.
  return RegExp(r'^[A-Za-z0-9_\-]{16,}$').hasMatch(text) ? text : null;
}

/// The token of an app link, or null if [uri] is not an invitation link.
String? inviteTokenFromUri(Uri uri) =>
    uri.scheme == inviteScheme && uri.host == inviteHost
    ? parseInviteToken(uri.toString())
    : null;

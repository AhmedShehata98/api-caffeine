import 'package:api_caffeine/core/error/failure.dart';

/// Linking GitHub to the guest failed because that GitHub account already has
/// an API Caffeine account. The sign-in screen offers to sign in to it instead.
class GitHubAccountExistsFailure extends AuthFailure {
  const GitHubAccountExistsFailure()
    : super('This GitHub account already has an API Caffeine account.');
}

import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/modules/organization/organization.dart';
import 'package:api_caffeine/modules/organization/services/organization_service.dart';

void main() {
  const token = 'abcDEF123_-abcDEF123_-abcDEF123_-abcDEF1234';

  test('reads the token from an invitation link', () {
    expect(parseInviteToken('api-caffeine://invite/$token'), token);
    expect(parseInviteToken('  api-caffeine://invite/$token \n'), token);
  });

  test('accepts a bare token', () {
    expect(parseInviteToken(token), token);
  });

  test('rejects other links and junk', () {
    expect(parseInviteToken(''), isNull);
    expect(parseInviteToken('hello world'), isNull);
    expect(parseInviteToken('api-caffeine://auth-callback?code=1'), isNull);
    expect(parseInviteToken('https://example.com/invite/$token'), isNull);
    expect(parseInviteToken('api-caffeine://invite/a/b'), isNull);
  });

  test('inviteTokenFromUri only matches invitation links', () {
    expect(
      inviteTokenFromUri(Uri.parse('api-caffeine://invite/$token')),
      token,
    );
    expect(
      inviteTokenFromUri(Uri.parse('api-caffeine://auth-callback')),
      isNull,
    );
  });

  test('preview status maps to the messages the spec asks for', () {
    InvitationPreview preview(String status) => InvitationPreview(
      organizationName: 'Acme',
      role: 'member',
      expiresAt: DateTime(2030),
      status: status,
    );
    expect(invitationProblem(preview('expired')), 'Invitation expired');
    expect(invitationProblem(preview('used')), 'Invitation already used');
    expect(invitationProblem(preview('valid')), isNull);
  });

  test('server errors for a bad link use the same short messages', () {
    expect(
      invitationFailureMessage(
        const StorageFailure(
          'This invitation has expired.',
          reason: 'invitation_expired',
        ),
      ),
      'Invitation expired',
    );
    expect(
      invitationFailureMessage(
        const StorageFailure(
          'This invitation was already used.',
          reason: 'invitation_used',
        ),
      ),
      'Invitation already used',
    );
    expect(
      invitationFailureMessage(const StorageFailure('Something else')),
      'Something else',
    );
  });
}

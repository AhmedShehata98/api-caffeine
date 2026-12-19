import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/ui/theme/app_fonts.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/widgets/motion_reveal.dart';
import 'package:api_caffeine/core/ui/widgets/notice_banner.dart';
import 'package:api_caffeine/modules/auth/models/avatar_image.dart';
import 'package:api_caffeine/modules/auth/models/email_code_purpose.dart';
import 'package:api_caffeine/modules/auth/models/email_not_confirmed_failure.dart';
import 'package:api_caffeine/modules/auth/models/github_account_exists_failure.dart';
import 'package:api_caffeine/modules/auth/providers/auth_providers.dart';
import 'package:api_caffeine/modules/auth/services/auth_validators.dart';
import 'package:api_caffeine/modules/auth/widgets/auth_brand_panel.dart';
import 'package:api_caffeine/modules/auth/widgets/auth_form_fields.dart';
import 'package:api_caffeine/modules/auth/widgets/avatar_picker.dart';
import 'package:api_caffeine/modules/auth/widgets/guest_data_warning_dialog.dart';

enum _Step { logIn, signUp, confirmEmail, forgotPassword, newPassword, gitHub }

/// Full-screen log in and sign up. It has no "done" callback: a successful
/// step changes `sessionProvider`, and the app then replaces this screen.
class AuthScreen extends ConsumerStatefulWidget {
  const AuthScreen({super.key});

  /// Below this width only the form is shown.
  static const double _twoPaneWidth = 900;

  @override
  ConsumerState<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends ConsumerState<AuthScreen> {
  // Text stays here so an email typed in one step is kept in the next.
  // Passwords only live in memory while this screen is open.
  final _fullName = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _code = TextEditingController();

  late final SessionNotifier _session;
  late _Step _step;
  var _formKey = GlobalKey<FormState>();

  /// Where Back and Cancel return to: log in or sign up.
  _Step _origin = _Step.logIn;
  EmailCodePurpose _codePurpose = EmailCodePurpose.signUp;
  AvatarImage? _avatar;
  String? _avatarError;

  bool _busy = false;
  bool _gitHubCancelled = false;
  String? _error;
  String? _notice;

  bool get _isGuest => ref.read(sessionProvider).value?.isAnonymous ?? false;

  bool get _emailEnabled => ref.read(emailSignInEnabledProvider);

  String get _emailText => _email.text.trim();

  @override
  void initState() {
    super.initState();
    _session = ref.read(sessionProvider.notifier);
    // A guest has no account yet, and signing up keeps their work.
    _step = _isGuest ? _Step.signUp : _Step.logIn;
  }

  @override
  void dispose() {
    if (_step == _Step.gitHub) _session.cancelGitHub();
    for (final controller in [_fullName, _email, _password, _code]) {
      controller.dispose();
    }
    super.dispose();
  }

  void _go(_Step step, {bool clearPassword = false}) => setState(() {
    _step = step;
    _formKey = GlobalKey<FormState>();
    _code.clear();
    if (clearPassword) _password.clear();
    _busy = false;
    _error = null;
    _notice = null;
  });

  void _begin() => setState(() {
    _busy = true;
    _error = null;
    _notice = null;
  });

  void _end(Failure? failure) => setState(() {
    _busy = false;
    _error = failure?.message;
  });

  /// Runs one step with the button busy. Returns its result, or null when the
  /// screen is gone: the session started and the app took over.
  Future<Result<T>?> _run<T>(Future<Result<T>> Function() call) async {
    _begin();
    final result = await call();
    if (!mounted) return null;
    _end(result.failureOrNull);
    return result;
  }

  bool _canSubmit() => !_busy && _formKey.currentState!.validate();

  /// Entering another account leaves a guest's work behind, so ask first.
  /// If the app cannot tell whether there is any, it asks too.
  Future<bool> _mayLeaveGuest() async {
    if (!_isGuest) return true;
    _begin();
    bool hasData;
    try {
      hasData = await ref
          .read(guestHasDataProvider.future)
          .timeout(const Duration(seconds: 10));
    } on Object {
      hasData = true;
    }
    if (!mounted) return false;
    _end(null);
    return !hasData || await showGuestDataWarningDialog(context);
  }

  Future<void> _logIn() async {
    if (!_canSubmit() || !await _mayLeaveGuest() || !mounted) return;
    final result = await _run(
      () => _session.signInWithPassword(
        email: _emailText,
        password: _password.text,
      ),
    );
    if (result?.failureOrNull is! EmailNotConfirmedFailure) return;

    // The account exists but its email was never confirmed: send a new code.
    final sent = await _run(
      () => _session.resendEmailCode(
        email: _emailText,
        purpose: EmailCodePurpose.signUp,
      ),
    );
    if (sent == null || !sent.isSuccess) return;
    _avatar = null;
    _origin = _Step.logIn;
    _codePurpose = EmailCodePurpose.signUp;
    _go(_Step.confirmEmail);
  }

  Future<void> _signUp() async {
    if (!_canSubmit()) return;
    final purpose = _session.signUpCodePurpose;
    final result = await _run(
      () => _session.signUp(
        fullName: _fullName.text.trim(),
        email: _emailText,
        password: _password.text,
      ),
    );
    if (result == null || !result.isSuccess) return;
    _origin = _Step.signUp;
    _codePurpose = purpose;
    _go(_Step.confirmEmail);
  }

  Future<void> _confirmEmail() async {
    if (!_canSubmit()) return;
    // This screen is replaced on success, so take these first.
    final messenger = ScaffoldMessenger.of(context);
    final motion = AppMotion.snackBarStyle(context);
    _begin();
    final result = await _session.completeSignUp(
      email: _emailText,
      code: _code.text,
      password: _password.text,
      purpose: _codePurpose,
      avatar: _avatar,
    );
    if (result case Success(value: Failure())) {
      messenger.showSnackBar(
        const SnackBar(
          content: Text(
            'Your account is ready, but the picture could not be saved.',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
        ),
        snackBarAnimationStyle: motion,
      );
    }
    if (mounted) _end(result.failureOrNull);
  }

  Future<void> _sendReset() async {
    if (!_canSubmit()) return;
    final result = await _run(() => _session.sendPasswordReset(_emailText));
    if (result == null || !result.isSuccess) return;
    _codePurpose = EmailCodePurpose.passwordReset;
    _go(_Step.newPassword, clearPassword: true);
  }

  Future<void> _resetPassword() async {
    if (!_canSubmit() || !await _mayLeaveGuest() || !mounted) return;
    await _run(
      () => _session.resetPassword(
        email: _emailText,
        code: _code.text,
        password: _password.text,
      ),
    );
  }

  Future<void> _resendCode() async {
    final result = await _run(
      () => _session.resendEmailCode(email: _emailText, purpose: _codePurpose),
    );
    if (result == null || !result.isSuccess) return;
    setState(() => _notice = 'We sent you a new code.');
  }

  Future<void> _leaveCode(_Step to) async {
    _begin();
    await _session.abandonCode();
    if (mounted) _go(to);
  }

  Future<void> _pickAvatar() async {
    final picked = await ref.read(pickAvatarProvider)();
    if (picked == null || !mounted) return;
    final failure = validateAvatar(picked);
    setState(() {
      _avatarError = failure?.message;
      if (failure == null) _avatar = picked;
    });
  }

  /// From sign up a guest is linked in place, which keeps their work. From log
  /// in, or when that GitHub account is already registered, the app switches
  /// to the account instead.
  Future<void> _continueWithGitHub() async {
    final origin = _step;
    if (_isGuest && origin == _Step.signUp) {
      final failure = await _waitForGitHub(origin, _session.linkGitHub);
      if (failure is! GitHubAccountExistsFailure || !mounted) return;
    }
    if (!await _mayLeaveGuest() || !mounted) return;
    await _waitForGitHub(origin, _session.signInWithGitHub);
  }

  /// Shows the waiting step until the browser returns. Returns the failure, or
  /// null when the user signed in or cancelled.
  Future<Failure?> _waitForGitHub(
    _Step origin,
    Future<Result<Object>> Function() call,
  ) async {
    _origin = origin;
    _gitHubCancelled = false;
    _go(_Step.gitHub);
    final result = await call();
    if (!mounted || _gitHubCancelled) return null;
    _go(origin); // nothing left to cancel on dispose
    _end(result.failureOrNull);
    return result.failureOrNull;
  }

  void _cancelGitHub() {
    _gitHubCancelled = true;
    _session.cancelGitHub();
    _go(_origin);
  }

  @override
  Widget build(BuildContext context) {
    final form = MotionReveal(
      key: ValueKey(_step),
      child: Form(
        key: _formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: switch (_step) {
            _Step.logIn => _logInForm(),
            _Step.signUp => _signUpForm(),
            _Step.confirmEmail => _confirmEmailForm(),
            _Step.forgotPassword => _forgotPasswordForm(),
            _Step.newPassword => _newPasswordForm(),
            _Step.gitHub => _gitHubWaiting(),
          },
        ),
      ),
    );
    final pane = LayoutBuilder(
      builder: (context, box) => SingleChildScrollView(
        child: ConstrainedBox(
          constraints: BoxConstraints(minHeight: box.maxHeight),
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.xl),
              child: SizedBox(width: 400, child: form),
            ),
          ),
        ),
      ),
    );

    return Scaffold(
      body: LayoutBuilder(
        builder: (context, box) => Row(
          children: [
            if (box.maxWidth >= AuthScreen._twoPaneWidth)
              SizedBox(
                width: (box.maxWidth * 0.44).clamp(0, 520),
                child: const AuthBrandPanel(),
              ),
            Expanded(child: pane),
          ],
        ),
      ),
    );
  }

  static const _gap = SizedBox(height: AppSpacing.lg);
  static const _wideGap = SizedBox(height: AppSpacing.xl);

  List<Widget> _logInForm() => [
    _heading('Log in'),
    GitHubOption(onPressed: _busy ? null : _continueWithGitHub),
    ..._emailComingSoon(),
    _emailField(),
    _gap,
    AuthPasswordField(
      label: 'Password',
      controller: _password,
      validator: validatePasswordGiven,
      enabled: _emailEnabled,
      onSubmitted: _logIn,
      labelAction: AuthLink(
        label: 'Forgot password?',
        onPressed: _busy || !_emailEnabled
            ? null
            : () => _go(_Step.forgotPassword, clearPassword: true),
      ),
    ),
    _wideGap,
    ..._messages(),
    AuthSubmitButton(
      label: 'Log in',
      busy: _busy,
      onPressed: _emailEnabled ? _logIn : null,
    ),
    _gap,
    AuthLinkRow(
      text: 'New to API Caffeine?',
      label: 'Create an account',
      onPressed: _busy ? null : () => _go(_Step.signUp, clearPassword: true),
    ),
  ];

  List<Widget> _signUpForm() => [
    _heading('Create your account'),
    if (_isGuest) ...[
      const NoticeBanner(
        message: 'Signing up keeps your guest work.',
        tone: NoticeTone.info,
      ),
      _gap,
    ],
    GitHubOption(onPressed: _busy ? null : _continueWithGitHub),
    ..._emailComingSoon(),
    AvatarPicker(
      image: _avatar,
      error: _avatarError,
      onPick: _emailEnabled ? _pickAvatar : null,
      onRemove: () => setState(() => _avatar = null),
    ),
    _gap,
    AuthTextField(
      label: 'Full name',
      controller: _fullName,
      hint: 'Maya Lin',
      validator: validateFullName,
      enabled: _emailEnabled,
      autofocus: true,
    ),
    _gap,
    _emailField(autofocus: false),
    _gap,
    AuthPasswordField(
      label: 'Password',
      controller: _password,
      hint: 'Create a password',
      helper: 'At least $minPasswordLength characters',
      validator: validateNewPassword,
      enabled: _emailEnabled,
      onSubmitted: _signUp,
    ),
    _gap,
    ..._messages(),
    AuthSubmitButton(
      label: 'Create account',
      busy: _busy,
      onPressed: _emailEnabled ? _signUp : null,
    ),
    _gap,
    AuthLinkRow(
      text: 'Already have an account?',
      label: 'Log in',
      onPressed: _busy ? null : () => _go(_Step.logIn, clearPassword: true),
    ),
  ];

  List<Widget> _confirmEmailForm() => [
    _heading('Confirm your email'),
    ..._codeIntro(),
    _codeField(onSubmitted: _confirmEmail),
    _wideGap,
    ..._messages(),
    AuthSubmitButton(
      label: 'Confirm email',
      busy: _busy,
      onPressed: _confirmEmail,
    ),
    _gap,
    _resendRow(),
    _backLink(() => _leaveCode(_origin)),
  ];

  List<Widget> _forgotPasswordForm() => [
    _heading('Reset your password'),
    _muted('We will email you a $emailCodeLength-digit code.'),
    _wideGap,
    _emailField(onSubmitted: _sendReset),
    _wideGap,
    ..._messages(),
    AuthSubmitButton(label: 'Send code', busy: _busy, onPressed: _sendReset),
    _gap,
    _backLink(() => _go(_Step.logIn)),
  ];

  List<Widget> _newPasswordForm() => [
    _heading('Set a new password'),
    ..._codeIntro(),
    _codeField(),
    _gap,
    AuthPasswordField(
      label: 'New password',
      controller: _password,
      helper: 'At least $minPasswordLength characters',
      validator: validateNewPassword,
      onSubmitted: _resetPassword,
    ),
    _gap,
    ..._messages(),
    AuthSubmitButton(
      label: 'Save and log in',
      busy: _busy,
      onPressed: _resetPassword,
    ),
    _gap,
    _resendRow(),
    _backLink(() => _leaveCode(_Step.forgotPassword)),
  ];

  List<Widget> _gitHubWaiting() => [
    _heading('Waiting for GitHub'),
    _muted('Finish signing in in your browser.'),
    const SizedBox(height: AppSpacing.xs),
    _muted('We will bring you back here when you are done.'),
    const SizedBox(height: AppSpacing.xxl),
    const Center(
      child: SizedBox.square(
        dimension: 40,
        child: CircularProgressIndicator(strokeWidth: 3),
      ),
    ),
    const SizedBox(height: AppSpacing.xxl),
    SizedBox(
      width: double.infinity,
      height: 48,
      child: OutlinedButton(
        onPressed: _cancelGitHub,
        child: const Text('Cancel'),
      ),
    ),
  ];

  Widget _heading(String text) => Padding(
    padding: const EdgeInsets.only(bottom: AppSpacing.lg),
    child: Semantics(
      header: true,
      child: Text(
        text,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: Theme.of(context).textTheme.headlineMedium
            ?.copyWith(fontWeight: FontWeight.w600),
      ),
    ),
  );

  Widget _muted(String text) => Text(
    text,
    maxLines: 1,
    overflow: TextOverflow.ellipsis,
    style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant),
  );

  List<Widget> _emailComingSoon() => [
    if (!_emailEnabled) ...[_muted('Email and password: coming soon'), _gap],
  ];

  /// What went wrong, or what just happened, above the main button.
  List<Widget> _messages() => [
    if (_error ?? _notice case final message?) ...[
      NoticeBanner(
        message: message,
        tone: _error == null ? NoticeTone.info : NoticeTone.danger,
        singleLine: false,
      ),
      _gap,
    ],
  ];

  Widget _emailField({bool autofocus = true, VoidCallback? onSubmitted}) =>
      AuthTextField(
        label: 'Email',
        controller: _email,
        hint: 'maya@acme.dev',
        validator: validateEmail,
        enabled: _emailEnabled,
        autofocus: autofocus,
        onSubmitted: onSubmitted,
      );

  List<Widget> _codeIntro() => [
    _muted('Enter the $emailCodeLength-digit code we sent to'),
    const SizedBox(height: AppSpacing.xs),
    Text(
      _emailText,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: const TextStyle(fontWeight: FontWeight.w600),
    ),
    _wideGap,
  ];

  Widget _codeField({VoidCallback? onSubmitted}) => AuthTextField(
    label: 'Code',
    controller: _code,
    hint: '000000',
    style: AppFonts.monoStyle.copyWith(fontSize: 20, letterSpacing: 8),
    validator: validateEmailCode,
    autofocus: true,
    inputFormatters: [
      FilteringTextInputFormatter.digitsOnly,
      LengthLimitingTextInputFormatter(emailCodeLength),
    ],
    onSubmitted: onSubmitted,
  );

  Widget _resendRow() => AuthLinkRow(
    text: 'No code yet?',
    label: 'Send a new one',
    onPressed: _busy ? null : _resendCode,
  );

  Widget _backLink(VoidCallback onPressed) => Transform.translate(
    // Lines the button's text up with the form's left edge.
    offset: const Offset(-AppSpacing.xs, 0),
    child: AuthLink(label: 'Back', onPressed: _busy ? null : onPressed),
  );
}

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';

/// A text field with its label above it, as on every sign-in form.
class AuthTextField extends StatelessWidget {
  const AuthTextField({
    required this.label,
    required this.controller,
    required this.validator,
    this.hint,
    this.helper,
    this.labelAction,
    this.suffix,
    this.style,
    this.obscure = false,
    this.autofocus = false,
    this.enabled = true,
    this.inputFormatters,
    this.onSubmitted,
    super.key,
  });

  final String label;
  final TextEditingController controller;
  final ValidationFailure? Function(String value) validator;
  final String? hint;
  final String? helper;

  /// Shown at the end of the label row (Forgot password?).
  final Widget? labelAction;
  final Widget? suffix;
  final TextStyle? style;
  final bool obscure;
  final bool autofocus;
  final bool enabled;
  final List<TextInputFormatter>? inputFormatters;

  /// Set on the last field, so Enter submits the form.
  final VoidCallback? onSubmitted;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final submit = onSubmitted;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: ExcludeSemantics(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.labelLarge,
                ),
              ),
            ),
            ?labelAction,
          ],
        ),
        const SizedBox(height: AppSpacing.sm),
        Semantics(
          label: label,
          child: TextFormField(
            controller: controller,
            enabled: enabled,
            style: style,
            obscureText: obscure,
            autofocus: autofocus,
            autocorrect: false,
            enableSuggestions: !obscure,
            inputFormatters: inputFormatters,
            textInputAction: submit == null
                ? TextInputAction.next
                : TextInputAction.done,
            onFieldSubmitted: submit == null ? null : (_) => submit(),
            validator: (value) => validator(value ?? '')?.message,
            decoration: InputDecoration(
              filled: true,
              fillColor: theme.colorScheme.surfaceContainer,
              isDense: true,
              hintText: hint,
              hintStyle: style?.copyWith(color: theme.hintColor),
              helperText: helper,
              suffixIcon: suffix,
            ),
          ),
        ),
      ],
    );
  }
}

/// [AuthTextField] for a password, with a button that shows it.
class AuthPasswordField extends StatefulWidget {
  const AuthPasswordField({
    required this.label,
    required this.controller,
    required this.validator,
    required this.onSubmitted,
    this.hint,
    this.helper,
    this.labelAction,
    this.enabled = true,
    super.key,
  });

  final String label;
  final TextEditingController controller;
  final ValidationFailure? Function(String value) validator;
  final VoidCallback onSubmitted;
  final String? hint;
  final String? helper;
  final Widget? labelAction;
  final bool enabled;

  @override
  State<AuthPasswordField> createState() => _AuthPasswordFieldState();
}

class _AuthPasswordFieldState extends State<AuthPasswordField> {
  bool _visible = false;

  @override
  Widget build(BuildContext context) => AuthTextField(
    label: widget.label,
    controller: widget.controller,
    validator: widget.validator,
    onSubmitted: widget.onSubmitted,
    hint: widget.hint,
    helper: widget.helper,
    labelAction: widget.labelAction,
    enabled: widget.enabled,
    obscure: !_visible,
    suffix: IconButton(
      tooltip: _visible ? 'Hide password' : 'Show password',
      onPressed: widget.enabled
          ? () => setState(() => _visible = !_visible)
          : null,
      icon: Icon(
        _visible ? Icons.visibility_off_outlined : Icons.visibility_outlined,
        size: 20,
      ),
    ),
  );
}

/// The form's main button: full width, with a spinner while [busy].
class AuthSubmitButton extends StatelessWidget {
  const AuthSubmitButton({
    required this.label,
    required this.busy,
    required this.onPressed,
    super.key,
  });

  final String label;
  final bool busy;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: double.infinity,
    height: 48,
    child: FilledButton(
      onPressed: busy ? null : onPressed,
      child: busy
          ? SizedBox.square(
              dimension: 20,
              child: CircularProgressIndicator(
                strokeWidth: 2,
                semanticsLabel: label,
              ),
            )
          : Text(label, maxLines: 1, overflow: TextOverflow.ellipsis),
    ),
  );
}

/// Continue with GitHub, then an "or" line above the email form.
class GitHubOption extends StatelessWidget {
  const GitHubOption({required this.onPressed, super.key});

  /// Null while another step is running.
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final line = Expanded(
      child: Divider(color: scheme.outline.withValues(alpha: 0.5)),
    );
    return Column(
      children: [
        SizedBox(
          width: double.infinity,
          height: 48,
          child: OutlinedButton.icon(
            style: OutlinedButton.styleFrom(foregroundColor: scheme.onSurface),
            onPressed: onPressed,
            icon: Image.asset(
              'assets/images/github.png',
              width: 20,
              height: 20,
              color: scheme.onSurface, // the file is a black silhouette
              filterQuality: FilterQuality.medium,
              excludeFromSemantics: true,
            ),
            label: const Text(
              'Continue with GitHub',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ),
        const SizedBox(height: AppSpacing.lg),
        Row(
          children: [
            line,
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
              child: Text(
                'or',
                style: TextStyle(fontSize: 12, color: scheme.onSurfaceVariant),
              ),
            ),
            line,
          ],
        ),
        const SizedBox(height: AppSpacing.lg),
      ],
    );
  }
}

/// A compact text button that lines up with the text around it.
class AuthLink extends StatelessWidget {
  const AuthLink({required this.label, required this.onPressed, super.key});

  final String label;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) => TextButton(
    style: TextButton.styleFrom(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.xs),
      minimumSize: const Size(0, 28),
      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
    ),
    onPressed: onPressed,
    child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis),
  );
}

/// A question with the link that answers it ("New to API Caffeine?").
class AuthLinkRow extends StatelessWidget {
  const AuthLinkRow({
    required this.text,
    required this.label,
    required this.onPressed,
    super.key,
  });

  final String text;
  final String label;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      Flexible(
        child: Text(
          text,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            color: Theme.of(context).colorScheme.onSurfaceVariant,
          ),
        ),
      ),
      const SizedBox(width: AppSpacing.xs),
      AuthLink(label: label, onPressed: onPressed),
    ],
  );
}

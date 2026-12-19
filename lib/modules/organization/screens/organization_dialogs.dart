import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/widgets/notice_banner.dart';
import 'package:api_caffeine/core/ui/widgets/failure_snackbar.dart';
import 'package:api_caffeine/core/ui/widgets/name_dialog.dart';
import 'package:api_caffeine/modules/organization/models/invitation.dart';
import 'package:api_caffeine/modules/organization/models/organization.dart';
import 'package:api_caffeine/modules/organization/providers/organization_providers.dart';
import 'package:api_caffeine/modules/organization/services/organization_service.dart';

Future<T?> _show<T>(BuildContext context, WidgetBuilder builder) =>
    showDialog<T>(
      context: context,
      animationStyle: AppMotion.dialogStyle(context),
      builder: builder,
    );

void _report(BuildContext context, Result<Object?> result) {
  final failure = result.failureOrNull;
  if (failure != null && context.mounted) showFailureSnackBar(context, failure);
}

Future<void> showCreateOrganizationDialog(
  BuildContext context,
  WidgetRef ref,
) async {
  final name = await showNameDialog(
    context,
    title: 'New organization',
    confirmLabel: 'Create',
    label: 'Organization name',
  );
  if (name == null || !context.mounted) return;
  final canLeave = await ref.read(confirmProjectSwitchProvider)(context);
  if (!canLeave || !context.mounted) return;
  final result = await ref.read(organizationControllerProvider).create(name);
  if (context.mounted) _report(context, result);
}

/// One-way: after this the organization can have members and teams.
Future<void> showConvertOrganizationDialog(
  BuildContext context,
  WidgetRef ref,
  Organization org,
) async {
  final name = await showNameDialog(
    context,
    title: 'Convert to a company organization',
    confirmLabel: 'Convert',
    label: 'Company name',
    initialValue: org.name,
  );
  if (name == null) return;
  final result = await ref
      .read(organizationControllerProvider)
      .convertToCompany(org.id, name);
  if (context.mounted) _report(context, result);
}

/// The owner has to type the organization's name before it is deleted.
/// Deletion is soft: it can be restored for 30 days.
Future<void> showDeleteOrganizationDialog(
  BuildContext context,
  WidgetRef ref,
  Organization org,
) async {
  final result = await _show<Result<void>>(
    context,
    (_) => _DeleteOrganizationDialog(org: org),
  );
  if (result != null && context.mounted) _report(context, result);
}

class _DeleteOrganizationDialog extends ConsumerStatefulWidget {
  const _DeleteOrganizationDialog({required this.org});

  final Organization org;

  @override
  ConsumerState<_DeleteOrganizationDialog> createState() =>
      _DeleteOrganizationDialogState();
}

class _DeleteOrganizationDialogState
    extends ConsumerState<_DeleteOrganizationDialog> {
  final _controller = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _delete() async {
    setState(() => _busy = true);
    final result = await ref
        .read(organizationControllerProvider)
        .softDelete(widget.org, _controller.text);
    if (mounted) Navigator.pop(context, result);
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final matches = _controller.text.trim() == widget.org.name;
    return AlertDialog(
      scrollable: true,
      title: Text('Delete "${widget.org.name}"?'),
      content: SizedBox(
        width: 400,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const NoticeBanner(
              tone: NoticeTone.danger,
              singleLine: false,
              message:
                  'This hides the organization for 30 days, then deletes it '
                  'permanently. You can restore it until then.',
            ),
            const SizedBox(height: AppSpacing.lg),
            TextField(
              controller: _controller,
              autofocus: true,
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(
                labelText: 'Type "${widget.org.name}" to confirm',
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _busy ? null : () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: scheme.error,
            foregroundColor: scheme.onError,
          ),
          onPressed: matches && !_busy ? _delete : null,
          child: const Text('Delete organization'),
        ),
      ],
    );
  }
}

/// Lists organizations deleted in the last 30 days that the user owns.
Future<void> showDeletedOrganizationsDialog(
  BuildContext context,
  WidgetRef ref,
) => _show<void>(context, (_) => const _DeletedOrganizationsDialog());

class _DeletedOrganizationsDialog extends ConsumerWidget {
  const _DeletedOrganizationsDialog();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final deleted = ref.watch(deletedOrganizationsProvider);
    return AlertDialog(
      scrollable: true,
      title: const Text('Deleted organizations'),
      content: SizedBox(
        width: 400,
        child: deleted.when(
          loading: () => const LinearProgressIndicator(),
          error: (e, _) => Text(
            e is Failure ? e.message : const UnexpectedFailure().message,
          ),
          data: (orgs) => orgs.isEmpty
              ? const Text('Nothing to restore.')
              : Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    for (final org in orgs)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        title: Text(
                          org.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                        subtitle: org.deletedAt == null
                            ? null
                            : Text(
                                'Deleted ${_date(org.deletedAt!)} · restorable for 30 days',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                        trailing: TextButton(
                          onPressed: () async {
                            final result = await ref
                                .read(organizationControllerProvider)
                                .restore(org.id);
                            if (context.mounted) _report(context, result);
                          },
                          child: const Text('Restore'),
                        ),
                      ),
                  ],
                ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Close'),
        ),
      ],
    );
  }
}

String _date(DateTime value) {
  final d = value.toLocal();
  return '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
}

/// Creates an invitation and shows its link once (the server keeps only a
/// hash). [roles] are the roles offered for this kind of invitation.
Future<void> showCreateInvitationDialog(
  BuildContext context, {
  required String organizationId,
  String? projectId,
  String? teamId,
  required String title,
  required List<String> roles,
}) => _show<void>(
  context,
  (_) => _CreateInvitationDialog(
    organizationId: organizationId,
    projectId: projectId,
    teamId: teamId,
    title: title,
    roles: roles,
  ),
);

class _CreateInvitationDialog extends ConsumerStatefulWidget {
  const _CreateInvitationDialog({
    required this.organizationId,
    required this.projectId,
    required this.teamId,
    required this.title,
    required this.roles,
  });

  final String organizationId;
  final String? projectId;
  final String? teamId;
  final String title;
  final List<String> roles;

  @override
  ConsumerState<_CreateInvitationDialog> createState() =>
      _CreateInvitationDialogState();
}

class _CreateInvitationDialogState
    extends ConsumerState<_CreateInvitationDialog> {
  late String _role = widget.roles.first;
  int _days = 7;
  bool _busy = false;
  CreatedInvitation? _created;
  Failure? _failure;

  Future<void> _create() async {
    setState(() {
      _busy = true;
      _failure = null;
    });
    final result = await ref
        .read(organizationControllerProvider)
        .invite(
          organizationId: widget.organizationId,
          projectId: widget.projectId,
          teamId: widget.teamId,
          role: _role,
          validDays: _days,
        );
    if (!mounted) return;
    setState(() {
      _busy = false;
      _created = result.valueOrNull;
      _failure = result.failureOrNull;
    });
  }

  @override
  Widget build(BuildContext context) {
    final created = _created;
    return AlertDialog(
      scrollable: true,
      title: Text(widget.title),
      content: SizedBox(
        width: 420,
        child: created == null ? _form() : _result(created),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: Text(created == null ? 'Cancel' : 'Done'),
        ),
        if (created == null)
          FilledButton(
            onPressed: _busy ? null : _create,
            child: const Text('Create link'),
          ),
      ],
    );
  }

  Widget _form() => Column(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      if (widget.roles.length > 1)
        DropdownButtonFormField<String>(
          initialValue: _role,
          decoration: const InputDecoration(labelText: 'Role'),
          items: [
            for (final r in widget.roles)
              DropdownMenuItem(value: r, child: Text(_capitalize(r))),
          ],
          onChanged: (v) => setState(() => _role = v ?? _role),
        ),
      const SizedBox(height: AppSpacing.md),
      DropdownButtonFormField<int>(
        initialValue: _days,
        decoration: const InputDecoration(labelText: 'Link expires after'),
        items: const [
          DropdownMenuItem(value: 1, child: Text('1 day')),
          DropdownMenuItem(value: 7, child: Text('7 days')),
          DropdownMenuItem(value: 30, child: Text('30 days')),
        ],
        onChanged: (v) => setState(() => _days = v ?? _days),
      ),
      const SizedBox(height: AppSpacing.md),
      const Text(
        'The link works once, for anyone who logs in to API Caffeine.',
      ),
      if (_failure != null) ...[
        const SizedBox(height: AppSpacing.md),
        Text(
          _failure!.message,
          style: TextStyle(color: Theme.of(context).colorScheme.error),
        ),
      ],
    ],
  );

  Widget _result(CreatedInvitation created) => Column(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      const Text('Share this link. It is shown only once.'),
      const SizedBox(height: AppSpacing.md),
      SelectableText(
        created.link,
        style: const TextStyle(fontFamily: 'JetBrains Mono', fontSize: 12),
      ),
      const SizedBox(height: AppSpacing.sm),
      Text('Expires ${_date(created.expiresAt)}'),
      const SizedBox(height: AppSpacing.md),
      OutlinedButton.icon(
        onPressed: () async {
          final messenger = ScaffoldMessenger.of(context);
          await Clipboard.setData(ClipboardData(text: created.link));
          messenger.showSnackBar(const SnackBar(content: Text('Link copied')));
        },
        icon: const Icon(Icons.copy, size: 16),
        label: const Text('Copy link'),
      ),
    ],
  );
}

String _capitalize(String s) =>
    s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);

/// Paste an invitation link (or open one with [initialLink]); shows what it
/// grants, then joins.
Future<void> showJoinInvitationDialog(
  BuildContext context, {
  String? initialLink,
}) => _show<void>(
  context,
  (_) => _JoinInvitationDialog(initialLink: initialLink),
);

class _JoinInvitationDialog extends ConsumerStatefulWidget {
  const _JoinInvitationDialog({this.initialLink});

  final String? initialLink;

  @override
  ConsumerState<_JoinInvitationDialog> createState() =>
      _JoinInvitationDialogState();
}

class _JoinInvitationDialogState extends ConsumerState<_JoinInvitationDialog> {
  late final _controller = TextEditingController(text: widget.initialLink);
  InvitationPreview? _preview;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    if (widget.initialLink != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _check());
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _check() async {
    setState(() {
      _busy = true;
      _error = null;
      _preview = null;
    });
    final result = await ref
        .read(organizationControllerProvider)
        .preview(_controller.text);
    if (!mounted) return;
    setState(() {
      _busy = false;
      _preview = result.valueOrNull;
      _error = result.failureOrNull == null
          ? null
          : invitationFailureMessage(result.failureOrNull!);
    });
  }

  Future<void> _join() async {
    final canLeave = await ref.read(confirmProjectSwitchProvider)(context);
    if (!canLeave || !mounted) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final result = await ref
        .read(organizationControllerProvider)
        .accept(_controller.text);
    if (!mounted) return;
    if (result.isSuccess) {
      Navigator.pop(context);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('You joined the organization')),
      );
    } else {
      setState(() {
        _busy = false;
        _error = result.failureOrNull == null
            ? null
            : invitationFailureMessage(result.failureOrNull!);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final preview = _preview;
    final problem = preview == null ? null : invitationProblem(preview);
    return AlertDialog(
      scrollable: true,
      title: const Text('Join with invitation link'),
      content: SizedBox(
        width: 420,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextField(
              controller: _controller,
              autofocus: true,
              decoration: const InputDecoration(
                labelText: 'Invitation link',
                hintText: 'api-caffeine://invite/…',
              ),
              onChanged: (_) => setState(() {
                _preview = null;
                _error = null;
              }),
              onSubmitted: (_) => _check(),
            ),
            if (preview != null) ...[
              const SizedBox(height: AppSpacing.lg),
              _PreviewCard(
                text: preview.teamName != null
                    ? 'Join team "${preview.teamName}" in ${preview.organizationName} as ${preview.role}'
                    : preview.projectName != null
                    ? 'Join project "${preview.projectName}" in ${preview.organizationName} as ${preview.role}'
                    : '${preview.organizationName} · ${_capitalize(preview.role)}',
              ),
            ],
            if (problem != null || _error != null) ...[
              const SizedBox(height: AppSpacing.md),
              NoticeBanner(
                tone: NoticeTone.danger,
                singleLine: false,
                message: problem ?? _error!,
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        if (preview == null)
          FilledButton(
            onPressed: _busy || _controller.text.trim().isEmpty ? null : _check,
            child: const Text('Check link'),
          )
        else
          FilledButton(
            onPressed: _busy || problem != null ? null : _join,
            child: const Text('Join'),
          ),
      ],
    );
  }
}

/// What an invitation link would join, shown before the user confirms.
class _PreviewCard extends StatelessWidget {
  const _PreviewCard({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: scheme.surfaceContainerHigh,
        borderRadius: BorderRadius.circular(AppRadius.card),
        border: Border.all(color: scheme.outlineVariant),
      ),
      child: Row(
        children: [
          Icon(Icons.apartment, color: scheme.primary),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Text(text, maxLines: 2, overflow: TextOverflow.ellipsis),
          ),
        ],
      ),
    );
  }
}

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/ui/theme/app_fonts.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/widgets/person_avatar.dart';
import 'package:api_caffeine/core/ui/widgets/section_card.dart';
import 'package:api_caffeine/modules/audit/models/audit_entry.dart';
import 'package:api_caffeine/modules/audit/providers/audit_providers.dart';
import 'package:api_caffeine/modules/audit/services/audit_text.dart';

/// The audit log of an organization: newest first, filtered by entity type
/// (and optionally one project). Only field names are logged, never values.
class AuditLogPanel extends ConsumerStatefulWidget {
  const AuditLogPanel({
    required this.organizationId,
    this.projects = const {},
    this.members = const {},
    super.key,
  });

  final String organizationId;

  /// Project names by id, for the project filter and entry labels.
  final Map<String, String> projects;

  /// Person names by user id, for entry labels.
  final Map<String, String> members;

  @override
  ConsumerState<AuditLogPanel> createState() => _AuditLogPanelState();
}

class _AuditLogPanelState extends ConsumerState<AuditLogPanel> {
  String? _projectId;
  String? _entityType;
  final _entries = <AuditEntry>[];
  Failure? _failure;
  bool _loading = true;
  bool _more = true;
  int _generation = 0;

  AuditFilter get _filter => AuditFilter(
    organizationId: widget.organizationId,
    projectId: _projectId,
    entityType: _entityType,
  );

  @override
  void initState() {
    super.initState();
    _load(reset: true);
  }

  @override
  void didUpdateWidget(AuditLogPanel old) {
    super.didUpdateWidget(old);
    if (old.organizationId != widget.organizationId) {
      _projectId = null;
      _load(reset: true);
    }
  }

  Future<void> _load({bool reset = false}) async {
    final generation = ++_generation;
    if (reset) {
      setState(() {
        _entries.clear();
        _more = true;
        _loading = true;
        _failure = null;
      });
    } else {
      setState(() => _loading = true);
    }
    final result = await ref
        .read(auditPagerProvider)
        .page(
          _filter,
          before: _entries.isEmpty ? null : _entries.last.createdAt,
        );
    if (!mounted || generation != _generation) return;
    setState(() {
      _loading = false;
      _failure = result.failureOrNull;
      final page = result.valueOrNull;
      if (page != null) {
        _entries.addAll(page);
        _more = page.length >= AuditPager.pageSize;
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.all(AppSpacing.lg),
          child: Wrap(
            spacing: AppSpacing.md,
            runSpacing: AppSpacing.sm,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              SizedBox(
                width: 200,
                child: DropdownButtonFormField<String?>(
                  initialValue: _entityType,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'Type',
                    isDense: true,
                  ),
                  items: [
                    const DropdownMenuItem(
                      value: null,
                      child: Text('All types'),
                    ),
                    for (final t in auditEntityTypes)
                      DropdownMenuItem(
                        value: t,
                        child: Text(t.replaceAll('_', ' ')),
                      ),
                  ],
                  onChanged: (v) {
                    _entityType = v;
                    _load(reset: true);
                  },
                ),
              ),
              if (widget.projects.isNotEmpty)
                SizedBox(
                  width: 200,
                  child: DropdownButtonFormField<String?>(
                    initialValue: _projectId,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Project',
                      isDense: true,
                    ),
                    items: [
                      const DropdownMenuItem(
                        value: null,
                        child: Text('All projects'),
                      ),
                      for (final e in widget.projects.entries)
                        DropdownMenuItem(value: e.key, child: Text(e.value)),
                    ],
                    onChanged: (v) {
                      _projectId = v;
                      _load(reset: true);
                    },
                  ),
                ),
              Text(
                'Kept for 90 days',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ],
          ),
        ),
        Expanded(child: _body(theme)),
      ],
    );
  }

  Widget _body(ThemeData theme) {
    if (_failure != null && _entries.isEmpty) {
      return Center(child: Text(_failure!.message));
    }
    if (_entries.isEmpty) {
      return _loading
          ? const Center(child: CircularProgressIndicator())
          : const Center(
              child: Padding(
                padding: EdgeInsets.all(AppSpacing.xl),
                child: Text(
                  'No activity to show. The audit log is visible to organization '
                  'owners and admins and keeps 90 days.',
                  textAlign: TextAlign.center,
                ),
              ),
            );
    }
    return ListView(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.xl,
        0,
        AppSpacing.xl,
        AppSpacing.xl,
      ),
      children: [
        SectionCard(
          title: 'Activity',
          count: _entries.length,
          child: ListView(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            children: [
              for (final entry in _entries)
                _EntryTile(entry: entry, widget: widget),
              if (_more)
                Padding(
                  padding: const EdgeInsets.all(AppSpacing.lg),
                  child: Center(
                    child: OutlinedButton(
                      onPressed: _loading ? null : () => _load(),
                      child: Text(_loading ? 'Loading…' : 'Load more'),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class _EntryTile extends StatelessWidget {
  const _EntryTile({required this.entry, required this.widget});

  final AuditEntry entry;
  final AuditLogPanel widget;

  @override
  Widget build(BuildContext context) {
    final who = entry.actorId == null
        ? 'Someone'
        : widget.members[entry.actorId] ?? 'A former member';
    final project = entry.projectId == null
        ? null
        : widget.projects[entry.projectId];
    final fields = changedFields(entry);
    final theme = Theme.of(context);
    return ListTile(
      leading: PersonAvatar(name: who, seed: entry.actorId, radius: 16),
      title: Text(
        '$who · ${describeAudit(entry)}',
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(fontWeight: FontWeight.w600),
      ),
      subtitle: (project == null && fields.isEmpty)
          ? null
          : Padding(
              padding: const EdgeInsets.only(top: AppSpacing.xs),
              child: Wrap(
                spacing: AppSpacing.xs,
                runSpacing: AppSpacing.xs,
                children: [
                  if (project != null) _Chip(project),
                  for (final f in fields) _Chip(f, mono: true),
                ],
              ),
            ),
      trailing: Text(
        relativeTime(entry.createdAt),
        maxLines: 1,
        style: theme.textTheme.bodySmall?.copyWith(
          color: theme.colorScheme.onSurfaceVariant,
        ),
      ),
    );
  }
}

/// "just now", "5 min ago", "3 h ago", "yesterday", or the date.
String relativeTime(DateTime time, {DateTime? now}) {
  final diff = (now ?? DateTime.now()).difference(time);
  if (diff.inMinutes < 1) return 'just now';
  if (diff.inMinutes < 60) return '${diff.inMinutes} min ago';
  if (diff.inHours < 24) return '${diff.inHours} h ago';
  if (diff.inDays == 1) return 'yesterday';
  if (diff.inDays < 30) return '${diff.inDays} days ago';
  final d = time.toLocal();
  return '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
}

class _Chip extends StatelessWidget {
  const _Chip(this.label, {this.mono = false});

  final String label;
  final bool mono;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(
        color: scheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(AppRadius.tag),
      ),
      child: Text(
        label,
        maxLines: 1,
        style: TextStyle(
          fontSize: 12,
          fontFamily: mono ? AppFonts.mono : null,
          color: scheme.onSurfaceVariant,
        ),
      ),
    );
  }
}

import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_sample_fields.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_schema_fields.dart';

/// Only field metadata enters the picker. A schema array may describe an
/// indexed child without describing the element itself.
class _Node {
  _Node(this.label, this.path);

  final String label;
  final String path;
  final children = <Object, _Node>{};
  String? sampleType;
  String? schemaType;

  void add(String path, {String? sample, String? schema}) {
    final reference = const PipelineExpressionParser().parse(
      '{{steps._.response.body$path}}',
    );
    var node = this;
    for (final part in reference.path) {
      final segment = '[${jsonEncode(part)}]';
      final parent = node;
      node = parent.children.putIfAbsent(
        part,
        () => _Node(
          part is int ? segment : part as String,
          '${parent.path}$segment',
        ),
      );
    }
    node.sampleType ??= sample;
    node.schemaType ??= schema;
  }

  String get description => [
    if (sampleType != null) 'Sample · $sampleType',
    if (schemaType != null) 'Schema · $schemaType',
  ].join('   ');
}

class PipelineFieldBrowser extends StatefulWidget {
  const PipelineFieldBrowser({
    required this.samples,
    required this.schema,
    required this.selectedPath,
    super.key,
  });

  final List<PipelineSampleField> samples;
  final List<PipelineSchemaField> schema;
  final String selectedPath;

  @override
  State<PipelineFieldBrowser> createState() => _PipelineFieldBrowserState();
}

class _PipelineFieldBrowserState extends State<PipelineFieldBrowser> {
  final _root = _Node('', '');
  final _collapsed = <String>{};
  String _query = '';

  @override
  void initState() {
    super.initState();
    for (final field in widget.samples) {
      _root.add(field.path, sample: field.type);
    }
    for (final field in widget.schema) {
      _root.add(field.path, schema: field.type);
    }
  }

  Iterable<(_Node, int)> _visible(_Node parent, int depth) sync* {
    for (final node in parent.children.values) {
      if (_query.isEmpty) {
        yield (node, depth);
        if (_collapsed.contains(node.path)) continue;
      } else if (node.description.isNotEmpty &&
          node.path.toLowerCase().contains(_query)) {
        yield (node, 0);
      }
      yield* _visible(node, depth + 1);
    }
  }

  @override
  Widget build(BuildContext context) {
    final rows = _visible(_root, 0).toList();
    final query = _query;
    final singleMatch = query.isNotEmpty && rows.length == 1;
    return AlertDialog(
      title: const Text('Response fields'),
      content: SizedBox(
        width: 460,
        height: 360,
        child: Column(
          children: [
            TextField(
              autofocus: true,
              decoration: const InputDecoration(
                labelText: 'Search response paths',
                prefixIcon: Icon(Icons.search),
              ),
              textInputAction: TextInputAction.search,
              onEditingComplete: () {
                if (singleMatch && query == _query) {
                  Navigator.pop(context, rows.single.$1.path);
                }
              },
              onChanged: (value) =>
                  setState(() => _query = value.trim().toLowerCase()),
            ),
            if (_query.isNotEmpty && rows.isNotEmpty)
              Semantics(
                container: true,
                liveRegion: true,
                child: Text(
                  singleMatch
                      ? '1 match · Press Enter to select'
                      : '${rows.length} matching fields',
                  style: Theme.of(context).textTheme.bodySmall,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            const SizedBox(height: AppSpacing.sm),
            Expanded(
              child: rows.isEmpty
                  ? Center(
                      child: Semantics(
                        liveRegion: true,
                        child: const Text('No matching fields.'),
                      ),
                    )
                  : ListView.builder(
                      key: ValueKey(_query),
                      itemCount: rows.length,
                      itemBuilder: (context, index) {
                        final (node, depth) = rows[index];
                        final collapsed = _collapsed.contains(node.path);
                        final branch =
                            _query.isEmpty && node.children.isNotEmpty;
                        void toggle() => setState(() {
                          if (!_collapsed.remove(node.path)) {
                            _collapsed.add(node.path);
                          }
                        });
                        return ListTile(
                          key: ValueKey(node.path),
                          dense: true,
                          selected: node.path == widget.selectedPath,
                          contentPadding: EdgeInsets.only(
                            left: depth * AppSpacing.md,
                          ),
                          leading: branch
                              ? MergeSemantics(
                                  child: Semantics(
                                    expanded: !collapsed,
                                    child: IconButton(
                                      tooltip:
                                          '${collapsed ? "Expand" : "Collapse"} ${node.label}',
                                      icon: Icon(
                                        collapsed
                                            ? Icons.chevron_right
                                            : Icons.expand_more,
                                      ),
                                      onPressed: toggle,
                                    ),
                                  ),
                                )
                              : const SizedBox(width: 48),
                          title: Tooltip(
                            message: node.path,
                            child: Text(
                              _query.isEmpty ? node.label : node.path,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          subtitle: node.description.isEmpty
                              ? null
                              : Text(
                                  node.description,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                          onTap: node.description.isEmpty
                              ? toggle
                              : () => Navigator.pop(context, node.path),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
      ],
    );
  }
}

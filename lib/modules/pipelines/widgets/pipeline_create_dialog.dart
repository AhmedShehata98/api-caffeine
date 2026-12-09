import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/utils/names.dart';
import 'package:api_caffeine/modules/collections/collections.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

class PipelineCreateDialog extends ConsumerStatefulWidget {
  const PipelineCreateDialog({
    required this.create,
    this.initialCollectionId,
    this.initialRequestId,
    super.key,
  });
  final String? initialCollectionId;
  final String? initialRequestId;
  final Future<Result<Pipeline>> Function(
    String name,
    String? collectionId,
    List<String> requestIds,
  )
  create;

  @override
  ConsumerState<PipelineCreateDialog> createState() =>
      _PipelineCreateDialogState();
}

class _PipelineCreateDialogState extends ConsumerState<PipelineCreateDialog> {
  final _name = TextEditingController(text: 'Untitled pipeline');
  bool _fromCollection = false;
  String? _collectionId;
  List<String> _selected = [];
  bool _saving = false;
  Failure? _failure;

  @override
  void initState() {
    super.initState();
    _fromCollection = widget.initialCollectionId != null;
    _name.selection = TextSelection(
      baseOffset: 0,
      extentOffset: _name.text.length,
    );
    if (widget.initialCollectionId != null) _prefillCollection();
  }

  Future<void> _prefillCollection() async {
    try {
      final collections = await ref.read(collectionsProvider.future);
      if (!mounted) return;
      final requests = await ref.read(savedRequestsProvider.future);
      if (!mounted || !_fromCollection || _collectionId != null) return;
      final id = widget.initialCollectionId!;
      if (!collections.any((collection) => collection.id == id)) {
        setState(
          () => _failure = const ValidationFailure(
            'Collection is missing or inaccessible.',
          ),
        );
        return;
      }
      if (widget.initialRequestId case final requestId?) {
        if (!requests.any(
          (request) => request.id == requestId && request.collectionId == id,
        )) {
          setState(
            () => _failure = const ValidationFailure(
              'Request is missing or inaccessible.',
            ),
          );
          return;
        }
        setState(() {
          _collectionId = id;
          _selected = [requestId];
          _failure = null;
        });
      } else {
        _chooseCollection(id, requests);
      }
    } on Failure catch (failure) {
      if (mounted) setState(() => _failure = failure);
    } on Object {
      if (mounted) {
        setState(
          () =>
              _failure = const UnexpectedFailure('Could not load collection.'),
        );
      }
    }
  }

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  void _chooseCollection(String? id, List<SavedRequest> requests) {
    setState(() {
      _collectionId = id;
      _selected = [
        for (final request in requests)
          if (request.collectionId == id) request.id,
      ];
      _failure = null;
    });
  }

  void _toggle(String id, bool selected) => setState(() {
    if (selected) {
      if (!_selected.contains(id)) _selected.add(id);
    } else {
      _selected.remove(id);
    }
  });

  void _move(int index, int direction) => setState(() {
    final id = _selected.removeAt(index);
    _selected.insert(index + direction, id);
  });

  Future<void> _submit() async {
    if (_saving) return;
    final valid = validateName(_name.text, label: 'Pipeline name');
    if (valid.failure case final failure?) {
      setState(() => _failure = failure);
      return;
    }
    if (_fromCollection && (_collectionId == null || _selected.isEmpty)) {
      setState(
        () => _failure = const ValidationFailure(
          'Select a collection and at least one request.',
        ),
      );
      return;
    }
    setState(() {
      _saving = true;
      _failure = null;
    });
    Result<Pipeline> result;
    try {
      result = await widget.create(
        valid.name!,
        _fromCollection ? _collectionId : null,
        List.of(_selected),
      );
    } on Failure catch (failure) {
      result = Result.failure(failure);
    } on Object {
      result = const Result.failure(
        UnexpectedFailure('Could not create pipeline.'),
      );
    }
    if (!mounted) return;
    if (result case Err(:final failure)) {
      setState(() {
        _saving = false;
        _failure = failure;
      });
    } else {
      Navigator.pop(context, result.valueOrNull);
    }
  }

  @override
  Widget build(BuildContext context) {
    final collections = ref.watch(collectionsProvider);
    final requests = ref.watch(savedRequestsProvider);
    final allCollections = collections.asData?.value ?? const <Collection>[];
    final allRequests = requests.asData?.value ?? const <SavedRequest>[];
    final collectionId =
        allCollections.any((collection) => collection.id == _collectionId)
        ? _collectionId
        : null;
    final options = allRequests
        .where((request) => request.collectionId == collectionId)
        .toList();
    final byId = {for (final request in options) request.id: request};
    return PopScope(
      canPop: !_saving,
      child: AlertDialog(
        title: const Text('New pipeline'),
        content: SizedBox(
          width: 500,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextField(
                  controller: _name,
                  autofocus: true,
                  enabled: !_saving,
                  decoration: const InputDecoration(labelText: 'Pipeline name'),
                  onSubmitted: (_) => _submit(),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<bool>(
                  initialValue: _fromCollection,
                  decoration: const InputDecoration(labelText: 'Start from'),
                  items: const [
                    DropdownMenuItem(
                      value: false,
                      child: Text('Blank pipeline'),
                    ),
                    DropdownMenuItem(value: true, child: Text('Collection')),
                  ],
                  onChanged: _saving
                      ? null
                      : (value) => setState(() {
                          _fromCollection = value ?? false;
                          _failure = null;
                        }),
                ),
                if (_fromCollection) ...[
                  if (collections.isLoading || requests.isLoading)
                    const LinearProgressIndicator(),
                  if (collections.hasError || requests.hasError) ...[
                    const Text('Could not load collections or requests.'),
                    TextButton(
                      onPressed: _saving
                          ? null
                          : () {
                              ref.invalidate(collectionsProvider);
                              ref.invalidate(savedRequestsProvider);
                            },
                      child: const Text('Retry'),
                    ),
                  ],
                  DropdownButtonFormField<String>(
                    key: ValueKey(collectionId),
                    initialValue: collectionId,
                    isExpanded: true,
                    decoration: const InputDecoration(labelText: 'Collection'),
                    items: [
                      for (final collection in allCollections)
                        DropdownMenuItem(
                          value: collection.id,
                          child: Text(
                            collection.name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                    ],
                    onChanged: _saving || requests.asData == null
                        ? null
                        : (id) => _chooseCollection(id, allRequests),
                  ),
                  if (collectionId != null) ...[
                    const SizedBox(height: 12),
                    Text(
                      'Requests',
                      style: Theme.of(context).textTheme.labelLarge,
                    ),
                    if (options.isEmpty)
                      const Text('This collection has no saved requests.')
                    else
                      SizedBox(
                        height: 144,
                        child: ListView.builder(
                          itemCount: options.length,
                          itemBuilder: (context, index) {
                            final request = options[index];
                            return CheckboxListTile(
                              dense: true,
                              contentPadding: EdgeInsets.zero,
                              value: _selected.contains(request.id),
                              title: Text(
                                request.name,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                              subtitle: Text(
                                request.draft.method.label,
                                maxLines: 1,
                              ),
                              onChanged: _saving
                                  ? null
                                  : (value) =>
                                        _toggle(request.id, value ?? false),
                            );
                          },
                        ),
                      ),
                    const SizedBox(height: 8),
                    Text(
                      'Execution order',
                      style: Theme.of(context).textTheme.labelLarge,
                    ),
                    if (_selected.isEmpty)
                      const Text('No requests selected.')
                    else
                      SizedBox(
                        height: 144,
                        child: ListView.builder(
                          itemCount: _selected.length,
                          itemBuilder: (context, index) {
                            final request = byId[_selected[index]];
                            return ListTile(
                              dense: true,
                              contentPadding: EdgeInsets.zero,
                              leading: Text('${index + 1}'),
                              title: Text(
                                request?.name ?? 'Request unavailable',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                              trailing: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  IconButton(
                                    tooltip: 'Move request up',
                                    onPressed: _saving || index == 0
                                        ? null
                                        : () => _move(index, -1),
                                    icon: const Icon(Icons.arrow_upward),
                                  ),
                                  IconButton(
                                    tooltip: 'Move request down',
                                    onPressed:
                                        _saving || index == _selected.length - 1
                                        ? null
                                        : () => _move(index, 1),
                                    icon: const Icon(Icons.arrow_downward),
                                  ),
                                ],
                              ),
                            );
                          },
                        ),
                      ),
                  ],
                ],
              ],
            ),
          ),
        ),
        actions: [
          if (_failure case final failure?)
            Text(
              failure.message,
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          TextButton(
            onPressed: _saving ? null : () => Navigator.pop(context),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: _saving ? null : _submit,
            child: Text(_saving ? 'Creating' : 'Create'),
          ),
        ],
      ),
    );
  }
}

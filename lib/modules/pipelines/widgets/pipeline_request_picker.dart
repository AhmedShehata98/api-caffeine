import 'package:flutter/material.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_diagnostics.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/collections/collections.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

class PipelineRequestPicker extends ConsumerStatefulWidget {
  const PipelineRequestPicker({this.save, super.key});
  final Future<Result<void>?> Function(SavedRequest request)? save;

  @override
  ConsumerState<PipelineRequestPicker> createState() =>
      _PipelineRequestPickerState();
}

class _PickerRow {
  const _PickerRow.heading(this.heading) : request = null;
  const _PickerRow.request(this.request) : heading = null;

  final String? heading;
  final SavedRequest? request;
  static const requestHeight = 72.0;
  static const headingHeight = 36.0;
  double get height => request == null ? headingHeight : requestHeight;
}

class _PipelineRequestPickerState extends ConsumerState<PipelineRequestPicker> {
  String _query = '';
  String? _highlightedId;
  final _scroll = ScrollController();
  bool _saving = false;
  Failure? _failure;
  SavedRequest? _lastRequest;

  Future<void> _select(SavedRequest request) async {
    if (_saving) return;
    if (widget.save == null) {
      Navigator.pop(context, request);
      return;
    }
    setState(() {
      _saving = true;
      _failure = null;
      _lastRequest = request;
      _highlightedId = request.id;
    });
    Result<void>? result;
    try {
      result = await widget.save!(request);
    } on Failure catch (failure) {
      result = Result.failure(failure);
    } on Object {
      result = const Result.failure(
        UnexpectedFailure('Could not save request selection.'),
      );
    }
    if (!mounted) return;
    if (result case Err(:final failure)) {
      setState(() {
        _saving = false;
        _failure = failure;
      });
    } else if (result == null) {
      setState(() => _saving = false);
    } else {
      Navigator.pop(context, request);
    }
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  int _highlightedIndex(List<SavedRequest> matches) {
    final index = matches.indexWhere((request) => request.id == _highlightedId);
    return index < 0 ? 0 : index;
  }

  List<_PickerRow> _rows(
    List<SavedRequest> requests,
    List<Collection> collections,
  ) {
    final groups = <String, List<SavedRequest>>{};
    for (final request in requests) {
      (groups[request.collectionId] ??= []).add(request);
    }
    final names = {
      for (final collection in collections) collection.id: collection.name,
    };
    final ids = [
      for (final collection in collections)
        if (groups.containsKey(collection.id)) collection.id,
      for (final id in groups.keys)
        if (!names.containsKey(id)) id,
    ];
    final rows = <_PickerRow>[];
    for (final id in ids) {
      final name = names[id] ?? 'Unknown collection';
      final matches = groups[id]!
          .where(
            (request) =>
                '$name ${request.name} ${request.draft.method.label} ${request.draft.url}'
                    .toLowerCase()
                    .contains(_query),
          )
          .toList();
      if (matches.isEmpty) continue;
      rows.add(_PickerRow.heading(name));
      rows.addAll(matches.map(_PickerRow.request));
    }
    return rows;
  }

  KeyEventResult _navigate(
    KeyEvent event,
    List<_PickerRow> rows,
    List<SavedRequest> matches,
  ) {
    if (_saving || (event is! KeyDownEvent && event is! KeyRepeatEvent)) {
      return KeyEventResult.ignored;
    }
    if (HardwareKeyboard.instance.isControlPressed ||
        HardwareKeyboard.instance.isAltPressed ||
        HardwareKeyboard.instance.isMetaPressed ||
        HardwareKeyboard.instance.isShiftPressed) {
      return KeyEventResult.ignored;
    }
    final direction = switch (event.logicalKey) {
      LogicalKeyboardKey.arrowDown => 1,
      LogicalKeyboardKey.arrowUp => -1,
      _ => 0,
    };
    if (direction == 0) return KeyEventResult.ignored;
    if (matches.isEmpty) return KeyEventResult.handled;
    final index = (_highlightedIndex(matches) + direction).clamp(
      0,
      matches.length - 1,
    );
    final selected = matches[index];
    setState(() => _highlightedId = selected.id);
    if (_scroll.hasClients) {
      var top = 0.0;
      for (final row in rows) {
        if (row.request?.id == selected.id) break;
        top += row.height;
      }
      final bottom = top + _PickerRow.requestHeight;
      final position = _scroll.position;
      final target = top < position.pixels
          ? top
          : bottom > position.pixels + position.viewportDimension
          ? bottom - position.viewportDimension
          : position.pixels;
      _scroll.jumpTo(
        target.clamp(position.minScrollExtent, position.maxScrollExtent),
      );
    }
    return KeyEventResult.handled;
  }

  @override
  Widget build(BuildContext context) {
    final requests = ref.watch(savedRequestsProvider);
    final collections =
        ref.watch(collectionsProvider).value ?? const <Collection>[];
    final rows = _rows(requests.asData?.value ?? [], collections);
    final matches = [for (final row in rows) ?row.request];
    final highlighted = matches.isEmpty
        ? null
        : matches[_highlightedIndex(matches)].id;
    return PopScope(
      canPop: !_saving,
      child: CallbackShortcuts(
        bindings: {
          const SingleActivator(LogicalKeyboardKey.escape): () {
            if (!_saving) Navigator.pop(context);
          },
        },
        child: AlertDialog(
          title: const Text('Add a request'),
          content: SizedBox(
            width: 520,
            height: 380,
            child: Column(
              children: [
                Focus(
                  skipTraversal: true,
                  onKeyEvent: (_, event) {
                    if (event.logicalKey != LogicalKeyboardKey.arrowUp &&
                        event.logicalKey != LogicalKeyboardKey.arrowDown) {
                      return KeyEventResult.ignored;
                    }
                    final currentRows = _rows(
                      requests.asData?.value ?? [],
                      collections,
                    );
                    final currentMatches = [
                      for (final row in currentRows) ?row.request,
                    ];
                    return _navigate(event, currentRows, currentMatches);
                  },
                  child: TextField(
                    autofocus: true,
                    enabled: !_saving,
                    decoration: const InputDecoration(
                      labelText: 'Search requests',
                      prefixIcon: Icon(Icons.search),
                      helperText: 'Use Up or Down to choose, Enter to add',
                    ),
                    onChanged: (query) => setState(() {
                      _query = query.toLowerCase().trim();
                      _highlightedId = null;
                      _failure = null;
                      _lastRequest = null;
                      if (_scroll.hasClients) _scroll.jumpTo(0);
                    }),
                    onSubmitted: (_) {
                      final currentMatches = [
                        for (final row in _rows(
                          requests.asData?.value ?? [],
                          collections,
                        ))
                          ?row.request,
                      ];
                      if (currentMatches.isNotEmpty) {
                        _select(
                          currentMatches[_highlightedIndex(currentMatches)],
                        );
                      }
                    },
                  ),
                ),
                const SizedBox(height: 12),
                Expanded(
                  child: requests.when(
                    loading: () =>
                        const Center(child: CircularProgressIndicator()),
                    error: (error, _) => Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            error is Failure
                                ? error.message
                                : 'Could not load requests.',
                          ),
                          TextButton(
                            onPressed: () =>
                                ref.invalidate(savedRequestsProvider),
                            child: const Text('Retry'),
                          ),
                        ],
                      ),
                    ),
                    data: (_) {
                      if (matches.isEmpty) {
                        return const Center(
                          child: Text('No matching saved requests.'),
                        );
                      }
                      return ListView.builder(
                        controller: _scroll,
                        itemCount: rows.length,
                        itemBuilder: (context, index) {
                          final row = rows[index];
                          final request = row.request;
                          if (request == null) {
                            return SizedBox(
                              height: row.height,
                              child: Align(
                                alignment: Alignment.centerLeft,
                                child: Semantics(
                                  header: true,
                                  child: Text(
                                    row.heading!,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: Theme.of(context)
                                        .textTheme
                                        .labelLarge,
                                  ),
                                ),
                              ),
                            );
                          }
                          final selected = request.id == highlighted;
                          return SizedBox(
                            height: row.height,
                            child: Semantics(
                              selected: selected,
                              child: ListTile(
                                selected: selected,
                                leading: Text(request.draft.method.label),
                                title: Text(
                                  request.name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                                subtitle: Text(
                                  const PipelineRequestDiagnosticsBuilder()
                                      .savedDestination(request.draft.url),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                                onTap: _saving ? null : () => _select(request),
                              ),
                            ),
                          );
                        },
                      );
                    },
                  ),
                ),
              ],
            ),
          ),
          actions: [
            if (_failure case final failure?)
              Text(
                failure.message,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            if (_failure != null && _lastRequest != null)
              TextButton(
                onPressed: _saving ? null : () => _select(_lastRequest!),
                child: const Text('Retry selection'),
              ),
            TextButton(
              onPressed: _saving ? null : () => Navigator.pop(context),
              child: const Text('Cancel'),
            ),
            if (_saving) const Text('Saving'),
          ],
        ),
      ),
    );
  }
}

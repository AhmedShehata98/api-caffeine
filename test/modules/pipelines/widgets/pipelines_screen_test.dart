import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/app/router/app_router.dart';
import 'package:api_caffeine/app/shell/sidebar/sidebar.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/ui/theme/app_theme.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/pipelines/pipelines.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_variable_picker.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_execution_console.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_step_inspector.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_request_picker.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertion_summary.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertions.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_diagnostics.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/settings/settings.dart';
import 'package:api_caffeine/modules/workspaces/workspaces.dart';

import 'package:api_caffeine/modules/auth/auth.dart';

import '../../../support/fake_backend.dart';
import '../../../support/pump_app.dart';

class _PipelineRepository implements PipelineRepository {
  final pipelines = <Pipeline>[];
  int nextId = 0;
  Failure? saveFailure;
  Failure? createFailure;
  Completer<void>? saveGate;

  @override
  Future<Result<List<Pipeline>>> list(
    String workspaceId, {
    String? pipelineId,
  }) async => Result.success(
    pipelines
        .where(
          (p) =>
              p.workspaceId == workspaceId &&
              (pipelineId == null || p.id == pipelineId),
        )
        .toList(),
  );

  @override
  Future<Result<Pipeline>> create({
    required String workspaceId,
    required String name,
    Map<String, dynamic>? definition,
  }) async {
    if (createFailure case final failure?) return Result.failure(failure);
    final pipeline = Pipeline(
      id: '${++nextId}',
      workspaceId: workspaceId,
      name: name,
      formatVersion: 1,
      revision: 1,
      definition: definition ?? {'steps': []},
    );
    pipelines.add(pipeline);
    return Result.success(pipeline);
  }

  @override
  Future<Result<Pipeline>> save({
    required Pipeline pipeline,
    required String name,
    required Map<String, dynamic> definition,
  }) async {
    if (saveGate case final gate?) await gate.future;
    if (saveFailure case final failure?) return Result.failure(failure);
    final saved = Pipeline(
      id: pipeline.id,
      workspaceId: pipeline.workspaceId,
      name: name,
      formatVersion: pipeline.formatVersion,
      revision: pipeline.revision + 1,
      definition: definition,
    );
    pipelines[pipelines.indexWhere((p) => p.id == pipeline.id)] = saved;
    return Result.success(saved);
  }

  @override
  Future<Result<void>> delete({
    required String workspaceId,
    required String id,
  }) async {
    pipelines.removeWhere((p) => p.id == id && p.workspaceId == workspaceId);
    return const Result.success(null);
  }
}

class _UiExecution implements PipelineExecutionService {
  final pending = Completer<Result<PipelineRunResult>>();
  CancelSignal? signal;
  void Function(PipelineStepResult)? onStep;
  String? environmentId;
  bool? confirmed;
  int calls = 0;

  @override
  Future<Result<PipelineRunResult>> run({
    required Pipeline pipeline,
    required String? environmentId,
    required bool productionConfirmed,
    required Duration defaultTimeout,
    required CancelSignal cancellation,
    void Function(PipelineStepResult)? onStep,
  }) {
    calls++;
    this.environmentId = environmentId;
    confirmed = productionConfirmed;
    signal = cancellation;
    this.onStep = onStep;
    return pending.future;
  }
}

// A frame settling does not guarantee that the draft debounce has fired.
Future<void> _settleDraftSave(WidgetTester tester) async {
  await tester.pumpAndSettle();
  await tester.pump(const Duration(milliseconds: 400));
  await tester.pumpAndSettle();
}

Future<void> _selectInspectorTab(WidgetTester tester, String label) async {
  final inspector = find.byType(PipelineStepInspector);
  await tester.tap(
    find.descendant(of: inspector, matching: find.byTooltip(label)),
  );
  await tester.pumpAndSettle();
  expect(
    find.descendant(of: inspector, matching: find.text(label)),
    findsOneWidget,
  );
}

void main() {
  const savedFlow = Pipeline(
    id: 'flow',
    workspaceId: 'ws-1',
    name: 'Flow',
    formatVersion: 1,
    revision: 1,
    definition: {'steps': []},
  );
  testWidgets(
    'sign out waits for failed pipeline changes and retries before switching accounts',
    (tester) async {
      final auth = FakeAuthRepository(user: FakeAuthRepository.githubUser);
      final repository = _PipelineRepository()
        ..pipelines.add(savedFlow)
        ..saveFailure = const StorageFailure('Offline');
      final container = await pumpApp(
        tester,
        sampleStore(),
        auth: auth,
        extraOverrides: [
          pipelineRepositoryProvider.overrideWithValue(repository),
        ],
      );
      final registry = container.read(pipelineDraftRegistryProvider);
      final draft = registry.forPipeline(savedFlow);
      draft.edit(name: 'Local name', definition: savedFlow.definition);
      await draft.flush();
      await tester.tap(find.byType(UserAvatar));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Sign out'));
      await tester.pumpAndSettle();
      expect(find.text('Local name'), findsOneWidget);
      expect(find.text('Offline'), findsOneWidget);
      await tester.tap(find.text('Stay'));
      await tester.pumpAndSettle();
      expect(auth.calls, isEmpty);
      expect(draft.dirty, isTrue);
      await tester.tap(find.text('Sign out'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Retry save'));
      await tester.pumpAndSettle();
      expect(find.text('Offline'), findsOneWidget);
      expect(auth.calls, isEmpty);
      repository.saveFailure = null;
      repository.saveGate = Completer<void>();
      await tester.tap(find.text('Retry save'));
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<TextButton>(
              find.widgetWithText(TextButton, 'Discard changes'),
            )
            .onPressed,
        isNull,
      );
      expect(auth.calls, isEmpty);
      repository.saveGate!.complete();
      await tester.pumpAndSettle();
      expect(repository.pipelines.single.name, 'Local name');
      expect(auth.calls, ['signOut', 'guest']);
      expect(registry.pending, isEmpty);
      expect(registry.forPipeline(savedFlow), isNot(same(draft)));
    },
  );

  testWidgets('guest can keep a failed draft after the account warning', (
    tester,
  ) async {
    final auth = FakeAuthRepository();
    final repository = _PipelineRepository()
      ..pipelines.add(savedFlow)
      ..saveFailure = const StorageFailure('Offline');
    final container = await pumpApp(
      tester,
      sampleStore(),
      auth: auth,
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    final draft = container
        .read(pipelineDraftRegistryProvider)
        .forPipeline(savedFlow);
    draft.edit(name: 'Local name', definition: savedFlow.definition);
    await draft.flush();
    await tester.tap(find.byType(UserAvatar));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Already have an account? Sign in with GitHub'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Sign in anyway'));
    await tester.pumpAndSettle();
    expect(find.text('Local name'), findsOneWidget);
    await tester.tap(find.text('Stay'));
    await tester.pumpAndSettle();
    expect(auth.calls, isEmpty);
    expect(draft.dirty, isTrue);
    expect(container.read(sessionProvider).value?.isAnonymous, isTrue);
  });

  testWidgets(
    'desktop guard can discard multiple failed drafts outside the editor',
    (tester) async {
      final repository = _PipelineRepository()
        ..saveFailure = const StorageFailure('Offline');
      final container = await pumpApp(
        tester,
        sampleStore(),
        extraOverrides: [
          pipelineRepositoryProvider.overrideWithValue(repository),
        ],
      );
      final registry = container.read(pipelineDraftRegistryProvider);
      final context = container
          .read(appRouterProvider)
          .routerDelegate
          .navigatorKey
          .currentContext!;
      expect(await confirmLeavingPipelines(context), isTrue);
      for (final pipeline in [
        savedFlow,
        const Pipeline(
          id: 'two',
          workspaceId: 'ws-1',
          name: 'Other',
          formatVersion: 1,
          revision: 1,
          definition: {'steps': []},
        ),
      ]) {
        final draft = registry.forPipeline(pipeline);
        draft.edit(name: pipeline.name, definition: pipeline.definition);
        await draft.flush();
      }
      final decision = confirmLeavingPipelines(context);
      await tester.pumpAndSettle();
      expect(find.text('Offline'), findsNWidgets(2));
      await tester.tap(find.text('Discard changes'));
      await tester.pumpAndSettle();
      expect(await decision, isTrue);
      expect(registry.pending, isEmpty);
    },
  );

  Future<void> openRequestMenu(WidgetTester tester) async {
    await tester.tap(find.byTooltip('Expand').first);
    await tester.pumpAndSettle();
    final row = find.ancestor(
      of: find.descendant(
        of: find.byType(ShellSidebar),
        matching: find.text('List users'),
      ),
      matching: find.byType(InkWell),
    );
    await tester.tap(
      find.descendant(of: row.first, matching: find.byTooltip('More')),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Add to pipeline'));
    await tester.pumpAndSettle();
  }

  testWidgets('adds a request to an existing pipeline from the sidebar', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Original', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.pumpAndSettle();
    await openRequestMenu(tester);
    expect(find.text('Add request to pipeline'), findsOneWidget);
    await tester.tap(find.text('Flow').last);
    await tester.pumpAndSettle();
    final steps = PipelineDefinition.fromPipeline(repository.pipelines.single)
        .steps;
    expect(steps.map((step) => step.requestId), ['r1', 'r1']);
    expect(steps.map((step) => step.id).toSet(), hasLength(2));
    expect(find.text('Add request to pipeline'), findsNothing);
  });

  testWidgets('starts a new pipeline with only the selected sidebar request', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.pumpAndSettle();
    await openRequestMenu(tester);
    await tester.tap(find.widgetWithText(FilledButton, 'New pipeline'));
    await tester.pumpAndSettle();
    expect(find.text('Execution order'), findsOneWidget);
    await tester.enterText(
      find.widgetWithText(TextField, 'Pipeline name'),
      'Single request',
    );
    await tester.tap(find.widgetWithText(FilledButton, 'Create'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single).steps
          .map((step) => step.requestId),
      ['r1'],
    );
  });

  testWidgets('keeps the request chooser open when access is lost', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final store = sampleStore();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      store,
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.pumpAndSettle();
    await openRequestMenu(tester);
    store.requests.removeWhere((request) => request.id == 'r1');
    await tester.tap(find.text('Flow').last);
    await tester.pumpAndSettle();
    expect(find.text('Request is missing or inaccessible.'), findsOneWidget);
    expect(find.text('Add request to pipeline'), findsOneWidget);
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single).steps,
      isEmpty,
    );
  });

  testWidgets('refreshes a stale pipeline revision before adding a request', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.pumpAndSettle();
    await openRequestMenu(tester);
    repository.pipelines[0] = Pipeline(
      id: 'p',
      workspaceId: 'ws-1',
      name: 'Flow',
      formatVersion: 1,
      revision: 2,
      definition: PipelineDefinition([]).toJson(),
    );
    await tester.tap(find.text('Flow').last);
    await tester.pumpAndSettle();
    expect(
      find.text('Pipeline changed. Reload before running.'),
      findsOneWidget,
    );
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single).steps,
      isEmpty,
    );
    await tester.tap(find.text('Refresh pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow').last);
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .requestId,
      'r1',
    );
    expect(repository.pipelines.single.revision, 3);
  });

  testWidgets('rejects a request launch from another workspace', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final container = await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    container
        .read(appRouterProvider)
        .go(
          '/pipelines',
          extra: const PipelineRequestLaunch(
            workspaceId: 'other',
            collectionId: 'c1',
            requestId: 'r1',
          ),
        );
    await tester.pumpAndSettle();
    expect(find.text('Workspace changed. Try again.'), findsOneWidget);
    expect(find.text('Add request to pipeline'), findsNothing);
    expect(repository.pipelines, isEmpty);
  });

  testWidgets('rejects a collection launch from another workspace', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final container = await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    container
        .read(appRouterProvider)
        .go(
          '/pipelines',
          extra: const PipelineCollectionLaunch(
            workspaceId: 'other',
            collectionId: 'c1',
          ),
        );
    await tester.pumpAndSettle();
    expect(find.text('Workspace changed. Try again.'), findsOneWidget);
    expect(find.text('New pipeline'), findsNothing);
    expect(repository.pipelines, isEmpty);
  });

  testWidgets('starts collection pipeline creation from the sidebar menu', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('More').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Create pipeline').last);
    await tester.pumpAndSettle();
    expect(find.text('New pipeline'), findsOneWidget);
    expect(find.text('Users API'), findsOneWidget);
    expect(find.text('Execution order'), findsOneWidget);
    await tester.enterText(
      find.widgetWithText(TextField, 'Pipeline name'),
      'From sidebar',
    );
    await tester.tap(find.widgetWithText(FilledButton, 'Create'));
    await tester.pumpAndSettle();
    expect(repository.pipelines.single.name, 'From sidebar');
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single).steps
          .map((step) => step.requestId),
      ['r1', 'r2'],
    );
  });

  testWidgets(
    'creates a collection pipeline in selected order and retries failures',
    (tester) async {
      final repository = _PipelineRepository();
      await pumpApp(
        tester,
        sampleStore(),
        extraOverrides: [
          pipelineRepositoryProvider.overrideWithValue(repository),
        ],
      );
      await tester.tap(find.text('Pipelines'));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, 'Create pipeline'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.widgetWithText(TextField, 'Pipeline name'),
        'Users flow',
      );
      await tester.tap(find.text('Blank pipeline'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Collection').last);
      await tester.pumpAndSettle();
      await tester.tap(
        find.widgetWithText(DropdownButtonFormField<String>, 'Collection'),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Users API').last);
      await tester.pumpAndSettle();
      expect(find.text('Execution order'), findsOneWidget);
      await tester.tap(find.byTooltip('Move request down').first);
      await tester.pumpAndSettle();
      repository.createFailure = const StorageFailure('Creation failed.');
      await tester.tap(find.widgetWithText(FilledButton, 'Create'));
      await tester.pumpAndSettle();
      expect(find.text('Creation failed.'), findsOneWidget);
      expect(find.text('Users flow'), findsOneWidget);
      repository.createFailure = null;
      await tester.tap(find.widgetWithText(FilledButton, 'Create'));
      await tester.pumpAndSettle();
      final definition = PipelineDefinition.fromPipeline(
        repository.pipelines.single,
      );
      expect(definition.steps.map((step) => step.requestId), ['r2', 'r1']);
      expect(repository.pipelines.single.name, 'Users flow');
    },
  );

  testWidgets('creates only the selected collection requests', (tester) async {
    final repository = _PipelineRepository();
    final store = sampleStore();
    await pumpApp(
      tester,
      store,
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Create pipeline'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Blank pipeline'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Collection').last);
    await tester.pumpAndSettle();
    await tester.tap(
      find.widgetWithText(DropdownButtonFormField<String>, 'Collection'),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Users API').last);
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(CheckboxListTile, 'List users'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Create'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single).steps
          .map((step) => step.requestId),
      ['r2'],
    );
    store.requests.add(
      store.requests.first.copyWith(id: 'later', name: 'Later'),
    );
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single).steps
          .map((step) => step.requestId),
      ['r2'],
    );
  });

  testWidgets('rejects a collection request removed before creation', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final store = sampleStore();
    await pumpApp(
      tester,
      store,
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Create pipeline'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Blank pipeline'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Collection').last);
    await tester.pumpAndSettle();
    await tester.tap(
      find.widgetWithText(DropdownButtonFormField<String>, 'Collection'),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Users API').last);
    await tester.pumpAndSettle();
    store.requests.removeWhere((request) => request.id == 'r1');
    await tester.tap(find.widgetWithText(FilledButton, 'Create'));
    await tester.pumpAndSettle();
    expect(
      find.text('A selected request is missing or inaccessible.'),
      findsOneWidget,
    );
    expect(repository.pipelines, isEmpty);
    store.collections.removeWhere((collection) => collection.id == 'c1');
    await tester.tap(find.widgetWithText(FilledButton, 'Create'));
    await tester.pumpAndSettle();
    expect(find.text('Collection is missing or inaccessible.'), findsOneWidget);
    expect(repository.pipelines, isEmpty);
  });

  for (final theme in [AppTheme.dark, AppTheme.light]) {
    testWidgets(
      'collection creation fits desktop minimum in ${theme.brightness.name}',
      (tester) async {
        final repository = _PipelineRepository();
        await pumpApp(
          tester,
          sampleStore(),
          theme: theme,
          extraOverrides: [
            pipelineRepositoryProvider.overrideWithValue(repository),
          ],
        );
        tester.view.physicalSize = const Size(1024, 640);
        await tester.pumpAndSettle();
        await tester.tap(find.text('Pipelines'));
        await tester.pumpAndSettle();
        await tester.tap(find.widgetWithText(FilledButton, 'Create pipeline'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Blank pipeline'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Collection').last);
        await tester.pumpAndSettle();
        await tester.tap(
          find.widgetWithText(DropdownButtonFormField<String>, 'Collection'),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.text('Users API').last);
        await tester.pumpAndSettle();
        expect(find.text('Execution order'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  }

  testWidgets('keeps a pipeline rename draft after save failure', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Actions for Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Rename').last);
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextField, 'Pipeline name'),
      '  ',
    );
    await tester.tap(find.widgetWithText(FilledButton, 'Rename'));
    await tester.pumpAndSettle();
    expect(find.text('Pipeline name is required.'), findsOneWidget);
    await tester.enterText(
      find.widgetWithText(TextField, 'Pipeline name'),
      'Checkout',
    );
    repository.saveFailure = const StorageFailure('Save failed. Try again.');
    await tester.tap(find.widgetWithText(FilledButton, 'Rename'));
    await tester.pumpAndSettle();
    expect(find.text('Save failed. Try again.'), findsOneWidget);
    expect(
      tester
          .widget<TextField>(find.widgetWithText(TextField, 'Pipeline name'))
          .controller!
          .text,
      'Checkout',
    );
    expect(repository.pipelines.single.name, 'Flow');
    repository.saveFailure = null;
    await tester.tap(find.widgetWithText(FilledButton, 'Rename'));
    await tester.pumpAndSettle();
    expect(repository.pipelines.single.name, 'Checkout');
    expect(find.text('Rename pipeline'), findsNothing);
  });

  testWidgets('does not rename a pipeline after switching workspaces', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    var workspace = const Workspace(
      id: 'ws-1',
      organizationId: 'org-1',
      name: 'First',
    );
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([]).toJson(),
      ),
    );
    final container = await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
        currentWorkspaceProvider.overrideWith((ref) async => workspace),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Actions for Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Rename').last);
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextField, 'Pipeline name'),
      'Changed',
    );
    workspace = const Workspace(
      id: 'ws-2',
      organizationId: 'org-1',
      name: 'Second',
    );
    container.invalidate(currentWorkspaceProvider);
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Rename'));
    await tester.pumpAndSettle();
    expect(
      find.text('Workspace changed. Close this dialog and try again.'),
      findsOneWidget,
    );
    expect(repository.pipelines.single.name, 'Flow');
  });

  testWidgets('creates a pipeline, adds a saved request and deletes it', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    expect(find.text('Connect your requests'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Create pipeline'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, 'Checkout');
    await tester.tap(find.widgetWithText(FilledButton, 'Create'));
    await tester.pumpAndSettle();
    expect(repository.pipelines.single.name, 'Checkout');
    await tester.tap(find.text('Add step'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, 'Create user');
    await tester.pumpAndSettle();
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .requestId,
      'r2',
    );
    expect(find.text('Create user'), findsOneWidget);
    await tester.tap(find.byTooltip('Actions for Checkout'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Delete').last);
    await tester.pumpAndSettle();
    expect(
      find.textContaining('Original requests remain intact.'),
      findsOneWidget,
    );
    await tester.tap(find.widgetWithText(FilledButton, 'Delete'));
    await tester.pumpAndSettle();
    expect(repository.pipelines, isEmpty);
  });

  testWidgets(
    'navigates, filters and dismisses the request picker with the keyboard',
    (tester) async {
      final repository = _PipelineRepository();
      final store = sampleStore();
      store.requests[0] = store.requests[0].copyWith(
        draft: store.requests[0].draft.copyWith(
          url: 'https://user:password@api.test/private?token=secret',
        ),
      );
      repository.pipelines.add(
        Pipeline(
          id: 'p',
          workspaceId: 'ws-1',
          name: 'Flow',
          formatVersion: 1,
          revision: 1,
          definition: PipelineDefinition([]).toJson(),
        ),
      );
      await pumpApp(
        tester,
        store,
        extraOverrides: [
          pipelineRepositoryProvider.overrideWithValue(repository),
        ],
      );
      await tester.tap(find.text('Pipelines'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Flow'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Add step'));
      await tester.pumpAndSettle();
      final picker = find.byType(PipelineRequestPicker);
      expect(
        find.descendant(
          of: picker,
          matching: find.text('https://api.test/[path hidden]?[query hidden]'),
        ),
        findsOneWidget,
      );
      expect(
        find.descendant(of: picker, matching: find.textContaining('password@')),
        findsNothing,
      );
      expect(
        find.descendant(of: picker, matching: find.text('Users API')),
        findsOneWidget,
      );
      expect(
        find.descendant(of: picker, matching: find.text('Billing')),
        findsOneWidget,
      );
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.pump();
      final selected = find.descendant(
        of: picker,
        matching: find.widgetWithText(ListTile, 'Create user'),
      );
      expect(tester.widget<ListTile>(selected).selected, isTrue);
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await tester.pumpAndSettle();
      expect(
        PipelineDefinition.fromPipeline(repository.pipelines.single)
            .steps
            .single
            .requestId,
        'r2',
      );
      await tester.tap(find.text('Add step'));
      await tester.pumpAndSettle();
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.pump();
      final nextGroup = find.descendant(
        of: picker,
        matching: find.widgetWithText(ListTile, 'List invoices'),
      );
      expect(tester.widget<ListTile>(nextGroup).selected, isTrue);
      await tester.enterText(
        find.widgetWithText(TextField, 'Search requests'),
        'billing',
      );
      await tester.pumpAndSettle();
      final filtered = find.descendant(
        of: picker,
        matching: find.widgetWithText(ListTile, 'List invoices'),
      );
      expect(tester.widget<ListTile>(filtered).selected, isTrue);
      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await tester.pumpAndSettle();
      expect(find.byType(PipelineRequestPicker), findsNothing);
      expect(
        PipelineDefinition.fromPipeline(repository.pipelines.single).steps,
        hasLength(1),
      );
    },
  );

  testWidgets('scrolls the highlighted request into view for long lists', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final store = sampleStore();
    for (var index = 0; index < 12; index++) {
      store.requests.add(
        store.requests.first.copyWith(
          id: 'extra-$index',
          name: 'Extra $index',
          position: index + 10,
        ),
      );
    }
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      store,
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Add step'));
    await tester.pumpAndSettle();
    for (var index = 0; index < 13; index++) {
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.pump();
    }
    expect(find.text('Extra 11'), findsOneWidget);
    expect(
      tester
          .widget<ListTile>(find.widgetWithText(ListTile, 'Extra 11'))
          .selected,
      isTrue,
    );
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .requestId,
      'extra-11',
    );
  });

  testWidgets('focuses the newly added step at the end of a long pipeline', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          for (var index = 0; index < 30; index++)
            PipelineStep(id: 's$index', name: 'Step $index', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.sendKeyEvent(LogicalKeyboardKey.insert);
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextField, 'Search requests'),
      'Create user',
    );
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.pumpAndSettle();
    final row = find.widgetWithText(ListTile, 'Create user');
    expect(row, findsOneWidget);
    expect(tester.widget<ListTile>(row).focusNode?.hasPrimaryFocus, isTrue);
    await tester.sendKeyDownEvent(LogicalKeyboardKey.altLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowUp);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.altLeft);
    await _settleDraftSave(tester);
    final steps = PipelineDefinition.fromPipeline(repository.pipelines.single)
        .steps;
    expect(steps[steps.length - 2].name, 'Create user');
    expect(steps.last.name, 'Step 29');
    expect(tester.widget<ListTile>(row).focusNode?.hasPrimaryFocus, isTrue);
    await tester.sendKeyDownEvent(LogicalKeyboardKey.altLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.altLeft);
    await _settleDraftSave(tester);
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .last
          .name,
      'Create user',
    );
    expect(tester.widget<ListTile>(row).focusNode?.hasPrimaryFocus, isTrue);
    await tester.sendKeyEvent(LogicalKeyboardKey.f2);
    await tester.pumpAndSettle();
    expect(find.text('Rename step'), findsOneWidget);
    final context = tester.element(find.byType(AlertDialog));
    expect(await confirmLeavingPipelines(context), isFalse);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    await tester.sendKeyEvent(LogicalKeyboardKey.delete);
    await tester.pumpAndSettle();
    expect(find.text('Remove step'), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(tester.widget<ListTile>(row).focusNode?.hasPrimaryFocus, isTrue);
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.pumpAndSettle();
    expect(find.text('Step details'), findsOneWidget);
  });

  testWidgets('does not focus an unsaved step after cancellation or failure', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Existing', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Add step'));
    await tester.pumpAndSettle();
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single).steps,
      hasLength(1),
    );
    repository.saveFailure = const StorageFailure('Save failed.');
    await tester.tap(find.text('Add step'));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextField, 'Search requests'),
      'Create user',
    );
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.pumpAndSettle();
    expect(find.text('Save failed.'), findsOneWidget);
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single).steps,
      hasLength(1),
    );
    expect(
      FocusManager.instance.primaryFocus?.debugLabel,
      isNot('New pipeline step'),
    );
  });

  testWidgets('keeps the selected request and search after a failed save', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Add step'));
    await tester.pumpAndSettle();
    final search = find.widgetWithText(TextField, 'Search requests');
    await tester.enterText(search, 'Create user');
    repository.saveFailure = const StorageFailure('Save failed.');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.pumpAndSettle();
    expect(find.text('Save failed.'), findsOneWidget);
    expect(
      tester
          .widget<EditableText>(
            find.descendant(of: search, matching: find.byType(EditableText)),
          )
          .controller
          .text,
      'Create user',
    );
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single).steps,
      isEmpty,
    );
    repository.saveFailure = null;
    await tester.tap(find.text('Retry selection'));
    await tester.pumpAndSettle();
    expect(find.byType(PipelineRequestPicker), findsNothing);
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .requestId,
      'r2',
    );
  });

  testWidgets(
    'keeps the picker open and prevents duplicate saves while saving',
    (tester) async {
      final repository = _PipelineRepository()..saveGate = Completer<void>();
      repository.pipelines.add(
        Pipeline(
          id: 'p',
          workspaceId: 'ws-1',
          name: 'Flow',
          formatVersion: 1,
          revision: 1,
          definition: PipelineDefinition([]).toJson(),
        ),
      );
      await pumpApp(
        tester,
        sampleStore(),
        extraOverrides: [
          pipelineRepositoryProvider.overrideWithValue(repository),
        ],
      );
      await tester.tap(find.text('Pipelines'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Flow'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Add step'));
      await tester.pumpAndSettle();
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await tester.pump();
      await tester.pump();
      expect(find.text('Saving'), findsOneWidget);
      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await tester.pump();
      expect(find.byType(PipelineRequestPicker), findsOneWidget);
      expect(
        PipelineDefinition.fromPipeline(repository.pipelines.single).steps,
        isEmpty,
      );
      repository.saveGate!.complete();
      await tester.pumpAndSettle();
      expect(find.byType(PipelineRequestPicker), findsNothing);
      expect(
        PipelineDefinition.fromPipeline(repository.pipelines.single).steps,
        hasLength(1),
      );
    },
  );

  for (final moved in [false, true]) {
    testWidgets(
      'rejects a request ${moved ? 'moved to another workspace' : 'removed'} while the picker is open',
      (tester) async {
        final repository = _PipelineRepository();
        final store = sampleStore();
        await pumpApp(
          tester,
          store,
          extraOverrides: [
            pipelineRepositoryProvider.overrideWithValue(repository),
          ],
        );
        await tester.tap(find.text('Pipelines'));
        await tester.pumpAndSettle();
        await tester.tap(find.widgetWithText(FilledButton, 'Create pipeline'));
        await tester.pumpAndSettle();
        await tester.tap(find.widgetWithText(FilledButton, 'Create'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Add step'));
        await tester.pumpAndSettle();
        if (moved) {
          final request = store.requests.firstWhere((item) => item.id == 'r1');
          final index = store.collections.indexWhere(
            (item) => item.id == request.collectionId,
          );
          store.collections[index] = store.collections[index].copyWith(
            workspaceId: 'other-workspace',
          );
        } else {
          store.requests.removeWhere((request) => request.id == 'r1');
        }
        await tester.tap(find.text('List users'));
        await tester.pumpAndSettle();
        expect(
          find.text('Request is missing or inaccessible.'),
          findsOneWidget,
        );
        expect(
          PipelineDefinition.fromPipeline(repository.pipelines.single).steps,
          isEmpty,
        );
      },
    );
  }

  testWidgets('keeps a reordered draft after a failed save and retries it', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'First', requestId: 'r1'),
          PipelineStep(id: 'two', name: 'Second', requestId: 'r2'),
          PipelineStep(id: 'three', name: 'Third', requestId: 'r3'),
        ]).toJson(),
      ),
    );
    repository.pipelines.add(
      Pipeline(
        id: 'other',
        workspaceId: 'ws-1',
        name: 'Other',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([]).toJson(),
      ),
    );
    final container = await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    final handles = find.byTooltip('Drag to reorder; Alt+Up or Alt+Down');
    repository.saveFailure = const StorageFailure('Save failed. Try again.');
    await tester.drag(handles.first, const Offset(0, 160));
    await _settleDraftSave(tester);
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.first).steps
          .map((step) => step.id),
      ['one', 'two', 'three'],
    );
    expect(find.text('Save failed: Save failed. Try again.'), findsOneWidget);
    expect(
      tester
          .widget<FilledButton>(
            find.widgetWithText(FilledButton, 'Run pipeline'),
          )
          .onPressed,
      isNull,
    );
    expect(
      tester.getTopLeft(find.text('Second')).dy,
      lessThan(tester.getTopLeft(find.text('First')).dy),
    );
    await tester.tap(find.text('Other'));
    await tester.pumpAndSettle();
    expect(
      tester
          .widget<PopupMenuButton<dynamic>>(
            find.byWidgetPredicate(
              (widget) =>
                  widget is PopupMenuButton &&
                  widget.tooltip == 'Actions for Flow',
            ),
          )
          .enabled,
      isFalse,
    );
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    expect(find.text('Save failed: Save failed. Try again.'), findsOneWidget);
    expect(
      tester.getTopLeft(find.text('Second')).dy,
      lessThan(tester.getTopLeft(find.text('First')).dy),
    );
    container.read(appRouterProvider).go('/collections');
    await tester.pumpAndSettle();
    container.read(appRouterProvider).go('/pipelines');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    expect(find.text('Save failed: Save failed. Try again.'), findsOneWidget);
    expect(
      tester.getTopLeft(find.text('Second')).dy,
      lessThan(tester.getTopLeft(find.text('First')).dy),
    );
    repository.saveFailure = null;
    await tester.tap(find.text('Retry save'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.first).steps
          .map((step) => step.id),
      ['two', 'one', 'three'],
    );
    repository.saveFailure = const StorageFailure('Revision conflict.');
    await tester.drag(
      find.byTooltip('Drag to reorder; Alt+Up or Alt+Down').first,
      const Offset(0, 160),
    );
    await _settleDraftSave(tester);
    expect(find.text('Save failed: Revision conflict.'), findsOneWidget);
    await tester.tap(find.text('Discard'));
    await tester.pumpAndSettle();
    expect(find.text('Save failed: Revision conflict.'), findsNothing);
    expect(
      tester.getTopLeft(find.text('Second')).dy,
      lessThan(tester.getTopLeft(find.text('First')).dy),
    );
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.first).steps
          .map((step) => step.id),
      ['two', 'one', 'three'],
    );
  });

  testWidgets('keeps later drag edits while an autosave is in flight', (
    tester,
  ) async {
    final repository = _PipelineRepository()..saveGate = Completer<void>();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'First', requestId: 'r1'),
          PipelineStep(id: 'two', name: 'Second', requestId: 'r2'),
          PipelineStep(id: 'three', name: 'Third', requestId: 'r3'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    final handles = find.byTooltip('Drag to reorder; Alt+Up or Alt+Down');
    await tester.drag(handles.first, const Offset(0, 160));
    await tester.pump();
    expect(find.text('Unsaved changes'), findsOneWidget);
    await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.keyS);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
    await tester.pump();
    await tester.pump();
    expect(find.text('Saving…'), findsOneWidget);
    expect(
      tester
          .widget<FilledButton>(
            find.widgetWithText(FilledButton, 'Run pipeline'),
          )
          .onPressed,
      isNull,
    );
    await tester.drag(handles.first, const Offset(0, 160));
    await tester.pump(const Duration(milliseconds: 300));
    repository.saveGate!.complete();
    await tester.pumpAndSettle();
    expect(repository.pipelines.single.revision, 3);
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single).steps
          .map((step) => step.id),
      ['one', 'two', 'three'],
    );
    expect(find.text('Saved'), findsOneWidget);
    expect(
      tester.getSemantics(find.text('Saved')),
      matchesSemantics(label: 'Saved', isLiveRegion: true),
    );
  }, semanticsEnabled: true);

  testWidgets('reorders, disables, duplicates and removes steps', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Login', requestId: 'r1'),
          PipelineStep(id: 'two', name: 'Next', requestId: 'r2'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Actions for step Next'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Move up'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .first
          .id,
      'two',
    );
    await tester.tap(find.byTooltip('Actions for step Next'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Disable'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .first
          .enabled,
      isFalse,
    );
    await tester.tap(find.byTooltip('Actions for step Login'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Duplicate step'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single).steps,
      hasLength(3),
    );
    await tester.tap(find.byTooltip('Actions for step Next'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Remove step'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Remove'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single).steps,
      hasLength(2),
    );
  });

  testWidgets('warns about dependent steps before removal', (tester) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Login', requestId: 'r1'),
          PipelineStep(
            id: 'two',
            name: 'Fetch profile',
            requestId: 'r2',
            overrides: [
              {
                'target': {'kind': 'header', 'key': 'Authorization'},
                'operation': 'set',
                'value': {
                  'kind': 'template',
                  'text': '{{steps.one.response.body.token}}',
                },
              },
            ],
          ),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Actions for step Login'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Remove step'));
    await tester.pumpAndSettle();
    expect(
      find.textContaining('Dependent steps: Fetch profile'),
      findsOneWidget,
    );
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single).steps,
      hasLength(2),
    );
  });

  testWidgets('renames a step and rejects an empty name', (tester) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Login', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Actions for step Login'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Rename step'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, 'Authenticate');
    repository.saveFailure = const StorageFailure('Save failed. Try again.');
    repository.saveGate = Completer<void>();
    await tester.tap(find.widgetWithText(FilledButton, 'Rename'));
    await tester.pump();
    expect(find.widgetWithText(FilledButton, 'Saving'), findsOneWidget);
    expect(
      tester
          .widget<TextButton>(find.widgetWithText(TextButton, 'Cancel'))
          .onPressed,
      isNull,
    );
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await tester.pump();
    expect(find.widgetWithText(FilledButton, 'Saving'), findsOneWidget);
    repository.saveGate!.complete();
    repository.saveGate = null;
    await tester.pumpAndSettle();
    expect(find.text('Save failed. Try again.'), findsOneWidget);
    expect(
      tester.widget<TextField>(find.byType(TextField).last).controller!.text,
      'Authenticate',
    );
    repository.saveFailure = null;
    await tester.tap(find.widgetWithText(FilledButton, 'Rename'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .name,
      'Authenticate',
    );
    await tester.tap(find.byTooltip('Actions for step Authenticate'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Rename step'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, '  ');
    await tester.tap(find.widgetWithText(FilledButton, 'Rename'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .name,
      'Authenticate',
    );
    expect(find.text('Step name is required.'), findsOneWidget);
  });

  testWidgets('sets and clears a step timeout', (tester) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Login', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Login'));
    await tester.pumpAndSettle();
    await _selectInspectorTab(tester, 'Advanced');
    await tester.tap(find.byTooltip('Set step timeout'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, '5000');
    repository.saveFailure = const StorageFailure('Save failed. Try again.');
    await tester.tap(find.widgetWithText(FilledButton, 'Save'));
    await tester.pumpAndSettle();
    expect(find.text('Save failed. Try again.'), findsOneWidget);
    expect(
      tester.widget<TextField>(find.byType(TextField).last).controller!.text,
      '5000',
    );
    repository.saveFailure = null;
    await tester.tap(find.widgetWithText(FilledButton, 'Save'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .timeoutMs,
      5000,
    );
    await tester.tap(find.byTooltip('Actions for step Login'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Set timeout'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, '');
    await tester.tap(find.widgetWithText(FilledButton, 'Save'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .timeoutMs,
      isNull,
    );
  });

  testWidgets('shows inherited saved schema settings for each request', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final store = sampleStore();
    store.requests[0] = store.requests[0].copyWith(
      draft: store.requests[0].draft.copyWith(
        url: 'https://user:password@api.test/private?token=secret',
        auth: const RequestAuth.bearer(token: 'private-token'),
        headers: const [KeyValue(key: 'X-Header', value: 'private-value')],
        body: const RequestBody(
          type: BodyType.json,
          text: '{"key":"private-body"}',
        ),
        responseSchemaEnabled: true,
        responseSchemaSource: '{"private":"schema content"}',
      ),
    );
    store.requests[2] = store.requests[2].copyWith(
      draft: store.requests[2].draft.copyWith(
        responseSchemaEnabled: true,
        responseSchemaSource: '',
      ),
    );
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(
            id: 'one',
            name: 'Configured',
            requestId: 'r1',
            overrides: const [
              {
                'target': {'kind': 'header', 'key': 'authorization'},
                'operation': 'remove',
              },
            ],
          ),
          PipelineStep(id: 'two', name: 'Disabled', requestId: 'r2'),
          PipelineStep(id: 'three', name: 'Empty schema', requestId: 'r3'),
        ]).toJson(),
      ),
    );
    final container = await pumpApp(
      tester,
      store,
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Configured'));
    await tester.pumpAndSettle();
    expect(find.text('Schema validation: Enabled · inherited'), findsOneWidget);
    expect(find.text('Auth: Bearer · suppressed by pipeline'), findsOneWidget);
    expect(find.text('Body type: JSON · saved request'), findsOneWidget);
    expect(find.text('Saved headers: 1 · values hidden'), findsOneWidget);
    expect(find.text('Content-Type: automatic JSON'), findsOneWidget);
    expect(
      find.descendant(
        of: find.byType(PipelineStepInspector),
        matching: find.text('https://api.test/[path hidden]?[query hidden]'),
      ),
      findsOneWidget,
    );
    expect(find.textContaining('private-token'), findsNothing);
    expect(find.textContaining('private-value'), findsNothing);
    expect(find.textContaining('private-body'), findsNothing);
    expect(find.textContaining('password@'), findsNothing);
    await _selectInspectorTab(tester, 'Advanced');
    expect(find.text('30 s · default'), findsOneWidget);
    await container.read(settingsProvider.notifier).setTimeoutSeconds(45);
    await tester.pumpAndSettle();
    expect(find.text('45 s · default'), findsOneWidget);
    expect(find.textContaining('schema content'), findsNothing);
    await _selectInspectorTab(tester, 'Tests');
    expect(find.text('Schema validation: Enabled · inherited'), findsOneWidget);
    expect(find.text('Assertions'), findsOneWidget);
    await tester.tap(find.text('Disabled').first);
    await tester.pumpAndSettle();
    expect(
      find.text('Schema validation: Disabled · inherited'),
      findsOneWidget,
    );
    expect(find.text('Assertions'), findsOneWidget);
    expect(find.text('Replace request'), findsNothing);
    await tester.tap(find.text('Empty schema'));
    await tester.pumpAndSettle();
    expect(
      find.text('Schema validation: Enabled · empty schema'),
      findsOneWidget,
    );
  });

  testWidgets('inspects saved and missing requests and opens the original', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(
            id: 'one',
            name: 'Login step',
            requestId: 'r1',
            timeoutMs: 5000,
          ),
          PipelineStep(id: 'two', name: 'Missing step', requestId: 'deleted'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    expect(find.byTooltip('1 issue in Missing step'), findsOneWidget);
    final loginRow = find
        .ancestor(of: find.text('Login step'), matching: find.byType(ListTile))
        .first;
    expect(
      find.descendant(of: loginRow, matching: find.text('GET')),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: loginRow,
        matching: find.text('https://a.test/[path hidden]'),
      ),
      findsOneWidget,
    );
    await tester.tap(find.text('Login step'));
    await tester.pumpAndSettle();
    expect(find.text('Step details'), findsOneWidget);
    expect(
      find.descendant(
        of: find.byType(PipelineStepInspector),
        matching: find.text('https://a.test/[path hidden]'),
      ),
      findsOneWidget,
    );
    await _selectInspectorTab(tester, 'Advanced');
    expect(find.text('5000 ms'), findsOneWidget);
    await _selectInspectorTab(tester, 'Config');
    await tester.ensureVisible(find.text('Preview request'));
    await tester.tap(find.text('Preview request'));
    await tester.pumpAndSettle();
    expect(find.text('GET https://a.test/[path hidden]'), findsOneWidget);
    await tester.tap(find.widgetWithText(TextButton, 'Close').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Missing step'));
    await tester.pumpAndSettle();
    expect(find.text('Request is missing or inaccessible.'), findsOneWidget);
    expect(find.text('Open original request'), findsNothing);
    expect(find.widgetWithText(TextButton, 'Remove step'), findsOneWidget);
    await tester.tap(find.text('Login step'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Open original request'));
    await tester.tap(find.text('Open original request'));
    await tester.pumpAndSettle();
    expect(find.text('List users'), findsWidgets);
  });

  for (final theme in [AppTheme.dark, AppTheme.light]) {
    testWidgets(
      'step inspector fits minimum desktop and compact widths in ${theme.brightness.name}',
      (tester) async {
        final repository = _PipelineRepository();
        repository.pipelines.add(
          Pipeline(
            id: 'p',
            workspaceId: 'ws-1',
            name: 'Flow',
            formatVersion: 1,
            revision: 1,
            definition: PipelineDefinition([
              PipelineStep(id: 'one', name: 'Login step', requestId: 'r1'),
            ]).toJson(),
          ),
        );
        await pumpApp(
          tester,
          sampleStore(),
          theme: theme,
          extraOverrides: [
            pipelineRepositoryProvider.overrideWithValue(repository),
          ],
        );
        tester.view.physicalSize = const Size(1024, 640);
        await tester.pumpAndSettle();
        await tester.tap(find.text('Pipelines'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Flow'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Check pipeline'));
        await tester.pumpAndSettle();
        expect(find.textContaining('No issues found.'), findsOneWidget);
        await tester.tap(find.text('Close'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Login step'));
        await tester.pumpAndSettle();
        expect(find.text('Step details'), findsOneWidget);
        expect(tester.takeException(), isNull);
        tester.view.physicalSize = const Size(900, 640);
        tester.platformDispatcher.textScaleFactorTestValue = 1.3;
        addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
        await tester.pumpAndSettle();
        expect(find.text('Step details'), findsOneWidget);
        await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
        await tester.sendKeyEvent(LogicalKeyboardKey.pageUp);
        await tester.pumpAndSettle();
        expect(find.byTooltip('Set step timeout'), findsOneWidget);
        await tester.sendKeyEvent(LogicalKeyboardKey.pageDown);
        await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
        await tester.pumpAndSettle();
        expect(find.text('Saved request'), findsOneWidget);
        for (final tab in PipelineInspectorTab.values) {
          await _selectInspectorTab(tester, tab.label);
          final control = find
              .descendant(
                of: find.byType(PipelineStepInspector),
                matching: find.byType(Tab),
              )
              .at(tab.index);
          final node = tester.getSemantics(control);
          expect(node.getSemanticsData().label, contains(tab.label));
          expect(node, isSemantics(isSelected: true, hasTapAction: true));
          expect(tester.takeException(), isNull);
        }
        await tester.sendKeyEvent(LogicalKeyboardKey.escape);
        await tester.pumpAndSettle();
        expect(find.text('Login step'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  }

  testWidgets('replaces a missing request and preserves step configuration', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(
            id: 'one',
            name: 'Login',
            requestId: 'missing',
            timeoutMs: 5000,
          ),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Login'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Replace request'));
    await tester.tap(find.text('Replace request'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Create user'));
    await tester.pumpAndSettle();
    expect(
      find.textContaining('keeps its overrides and tests'),
      findsOneWidget,
    );
    await tester.tap(find.widgetWithText(FilledButton, 'Replace'));
    await tester.pumpAndSettle();
    final step = PipelineDefinition.fromPipeline(repository.pipelines.single)
        .steps
        .single;
    expect(step.id, 'one');
    expect(step.name, 'Login');
    expect(step.timeoutMs, 5000);
    expect(step.requestId, 'r2');
    expect(find.text('Request is missing or inaccessible.'), findsNothing);
  });

  testWidgets('does not replace with a request removed before confirmation', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final store = sampleStore();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Login', requestId: 'missing'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      store,
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Login'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Replace request'));
    await tester.tap(find.text('Replace request'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Create user'));
    await tester.pumpAndSettle();
    store.requests.removeWhere((request) => request.id == 'r2');
    await tester.tap(find.widgetWithText(FilledButton, 'Replace'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .requestId,
      'missing',
    );
    expect(find.text('Request is missing or inaccessible.'), findsWidgets);
  });

  testWidgets('preflight shows missing request and opens affected step', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Missing step', requestId: 'missing'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    expect(
      tester
          .widget<FilledButton>(
            find.widgetWithText(FilledButton, 'Run pipeline'),
          )
          .onPressed,
      isNull,
    );
    expect(find.text('1 issue'), findsOneWidget);
    expect(
      tester.getSemantics(find.text('1 issue')),
      matchesSemantics(label: '1 issue', isLiveRegion: true),
    );
    await tester.tap(find.text('Check pipeline'));
    await tester.pumpAndSettle();
    expect(find.text('Request is missing or inaccessible.'), findsOneWidget);
    await tester.tap(find.text('Request is missing or inaccessible.'));
    await tester.pumpAndSettle();
    expect(find.text('Step details'), findsOneWidget);
    expect(find.text('Replace request'), findsOneWidget);
  }, semanticsEnabled: true);

  testWidgets('preflight opens the assertion section for an invalid check', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(
            id: 'one',
            name: 'Users',
            requestId: 'r1',
            assertions: const [
              {
                'id': 'bad',
                'source': 'body',
                'operator': 'exists',
                'path': 'invalid',
              },
            ],
          ),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    tester.view.physicalSize = const Size(1024, 640);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Check pipeline'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Invalid assertion.'));
    await tester.pumpAndSettle();
    final section = find.text('Assertions');
    expect(section, findsOneWidget);
    expect(
      tester
          .getRect(find.byType(PipelineStepInspector))
          .contains(tester.getCenter(section)),
      isTrue,
    );
    expect(find.text('Unsupported assertion'), findsOneWidget);
  });

  testWidgets('preflight navigates a missing binding to its query override', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(
            id: 'one',
            name: 'Users',
            requestId: 'r1',
            overrides: const [
              {
                'target': {'kind': 'query', 'key': 'page'},
                'operation': 'set',
                'value': {'kind': 'template', 'text': '{{env.PAGE}}'},
              },
            ],
          ),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    tester.view.physicalSize = const Size(1024, 640);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Users'));
    await tester.pumpAndSettle();
    await _selectInspectorTab(tester, 'Advanced');
    await tester.tap(find.text('Check pipeline'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Environment variable "PAGE" is not set.'));
    await tester.pumpAndSettle();
    expect(find.text('Inputs'), findsOneWidget);
    final focus = FocusManager.instance.primaryFocus!.context!;
    expect(
      focus.findAncestorWidgetOfExactType<IconButton>()?.tooltip,
      'Add query override',
    );
    final section = find.text('Query overrides');
    expect(section, findsOneWidget);
    expect(
      tester
          .getRect(find.byType(PipelineStepInspector))
          .contains(tester.getCenter(section)),
      isTrue,
    );
  });

  testWidgets('preflight locates a missing inherited body variable', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final store = sampleStore();
    store.requests[0] = store.requests[0].copyWith(
      draft: store.requests[0].draft.copyWith(
        body: const RequestBody(
          type: BodyType.json,
          text: '{"value":"{{BODY}}"}',
        ),
      ),
    );
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      store,
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    tester.view.physicalSize = const Size(1024, 640);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Check pipeline'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Environment variable "BODY" is not set.'));
    await tester.pumpAndSettle();
    final section = find.descendant(
      of: find.byType(PipelineStepInspector),
      matching: find.text('Body'),
    );
    expect(section, findsOneWidget);
    expect(
      tester
          .getRect(find.byType(PipelineStepInspector))
          .contains(tester.getCenter(section)),
      isTrue,
    );
  });

  testWidgets('preflight reports empty pipeline and a valid saved step', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'empty',
        workspaceId: 'ws-1',
        name: 'Empty',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([]).toJson(),
      ),
    );
    repository.pipelines.add(
      Pipeline(
        id: 'valid',
        workspaceId: 'ws-1',
        name: 'Valid',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Empty'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Check pipeline'));
    await tester.pumpAndSettle();
    expect(find.text('Add or enable a step.'), findsOneWidget);
    await tester.tap(find.text('Close'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Valid'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Check pipeline'));
    await tester.pumpAndSettle();
    expect(find.textContaining('No issues found.'), findsOneWidget);
  });

  testWidgets(
    'preflight checks selected environment and reports missing selections',
    (tester) async {
      final repository = _PipelineRepository();
      final store = sampleStore();
      final original = store.requests.first;
      store.requests[0] = original.copyWith(
        draft: original.draft.copyWith(url: '{{baseUrl}}/users'),
      );
      store.environments.add(
        const Environment(
          id: 'dev',
          workspaceId: 'ws-1',
          name: 'Development',
          variables: [
            EnvironmentVariable(key: 'baseUrl', value: 'https://example.test'),
          ],
        ),
      );
      repository.pipelines.add(
        Pipeline(
          id: 'p',
          workspaceId: 'ws-1',
          name: 'Flow',
          formatVersion: 1,
          revision: 1,
          definition: PipelineDefinition([
            PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
          ]).toJson(),
        ),
      );
      final container = await pumpApp(
        tester,
        store,
        extraOverrides: [
          pipelineRepositoryProvider.overrideWithValue(repository),
        ],
      );
      await tester.tap(find.text('Pipelines'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Flow'));
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<FilledButton>(
              find.widgetWithText(FilledButton, 'Run pipeline'),
            )
            .onPressed,
        isNull,
      );
      await tester.tap(find.text('Check pipeline'));
      await tester.pumpAndSettle();
      expect(
        find.text('Environment variable "baseUrl" is not set.'),
        findsWidgets,
      );
      container.read(activeEnvironmentIdProvider.notifier).select('dev');
      await tester.pumpAndSettle();
      expect(find.textContaining('No issues found.'), findsOneWidget);
      await tester.tap(find.text('Close'));
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<FilledButton>(
              find.widgetWithText(FilledButton, 'Run pipeline'),
            )
            .onPressed,
        isNotNull,
      );
      await tester.tap(find.text('Check pipeline'));
      await tester.pumpAndSettle();
      for (final environmentFailure in [true, false]) {
        final message = environmentFailure
            ? 'Environment offline'
            : 'Requests offline';
        store.failure = StorageFailure(message);
        if (environmentFailure) {
          container.invalidate(environmentsProvider);
          expect(container.read(environmentsProvider).isLoading, isTrue);
        } else {
          container.invalidate(savedRequestsProvider);
          expect(container.read(savedRequestsProvider).isLoading, isTrue);
        }
        await tester.pumpAndSettle();
        final dialog = find.byType(AlertDialog);
        expect(
          find.descendant(of: dialog, matching: find.text(message)),
          findsOneWidget,
        );
        expect(
          tester
              .widget<FilledButton>(
                find.widgetWithText(FilledButton, 'Run pipeline'),
              )
              .onPressed,
          isNull,
        );
        store.failure = null;
        await tester.tap(
          find.descendant(of: dialog, matching: find.text('Retry')),
        );
        await tester.pumpAndSettle();
        expect(find.textContaining('No issues found.'), findsOneWidget);
        expect(
          tester
              .widget<FilledButton>(
                find.widgetWithText(FilledButton, 'Run pipeline'),
              )
              .onPressed,
          isNotNull,
        );
      }
      for (final variable in const [
        EnvironmentVariable(
          key: 'baseUrl',
          value: 'https://example.test',
          enabled: false,
        ),
        EnvironmentVariable(key: 'baseUrl', value: '{{baseUrl}}'),
        EnvironmentVariable(key: 'baseUrl', secret: true),
      ]) {
        final index = store.environments.indexWhere((env) => env.id == 'dev');
        store.environments[index] = store.environments[index].copyWith(
          variables: [variable],
        );
        container.invalidate(environmentsProvider);
        await tester.pumpAndSettle();
        expect(
          find.text(
            variable.secret
                ? 'Set environment secret "baseUrl" on this device.'
                : 'Environment variable "baseUrl" is not set.',
          ),
          findsWidgets,
        );
      }
      final devIndex = store.environments.indexWhere((env) => env.id == 'dev');
      store.environments[devIndex] = store.environments[devIndex].copyWith(
        variables: const [
          EnvironmentVariable(key: 'baseUrl', value: 'ftp://example.test'),
        ],
      );
      container.invalidate(environmentsProvider);
      await tester.pumpAndSettle();
      expect(find.text('The saved request URL is invalid.'), findsOneWidget);
      container.read(activeEnvironmentIdProvider.notifier).select('missing');
      await tester.pumpAndSettle();
      expect(
        find.text('Selected environment is missing or inaccessible.'),
        findsOneWidget,
      );
    },
  );

  testWidgets('Ctrl+Enter respects preflight, editor focus, and active runs', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final execution = _UiExecution();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    repository.pipelines.add(
      Pipeline(
        id: 'bad',
        workspaceId: 'ws-1',
        name: 'Invalid',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'missing', name: 'Missing', requestId: 'unknown'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
        pipelineExecutionServiceProvider.overrideWithValue(execution),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Invalid'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Missing'));
    await tester.pumpAndSettle();
    await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
    await tester.pump();
    expect(execution.calls, 0);
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Actions for step Users'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Rename step'));
    await tester.pumpAndSettle();
    await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
    await tester.pump();
    expect(execution.calls, 0);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Users').first);
    await tester.pumpAndSettle();
    await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
    await tester.pump();
    await tester.pump();
    expect(execution.calls, 1);
    await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
    await tester.pump();
    expect(execution.calls, 1);
    execution.pending.complete(
      Result.success(PipelineRunResult(PipelineRunStatus.passed, const [])),
    );
    await tester.pumpAndSettle();
  });

  testWidgets('runs, reports live steps and stops without editing', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final execution = _UiExecution();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
          PipelineStep(id: 'two', name: 'Create user', requestId: 'r2'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
        pipelineExecutionServiceProvider.overrideWithValue(execution),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Run pipeline'));
    await tester.pump();
    await tester.pump();
    expect(execution.calls, 1);
    expect(find.text('Running pipeline. Editing is locked.'), findsOneWidget);
    expect(
      tester
          .widget<OutlinedButton>(
            find.widgetWithText(OutlinedButton, 'Add step'),
          )
          .onPressed,
      isNull,
    );
    execution.onStep!(
      const PipelineStepResult('one', PipelineStepStatus.running),
    );
    await tester.pump();
    expect(find.text('Running'), findsOneWidget);
    await tester.tap(find.text('Execution console · session only'));
    await tester.pumpAndSettle();
    execution.onStep!(
      const PipelineStepResult('one', PipelineStepStatus.passed),
    );
    execution.onStep!(
      const PipelineStepResult('two', PipelineStepStatus.running),
    );
    await tester.pump();
    final console = find.byType(PipelineExecutionConsole);
    Finder stepLabel(String name) => find.descendant(
      of: console,
      matching: find.text(name, skipOffstage: false),
      skipOffstage: false,
    );
    expect(stepLabel('Create user'), findsOneWidget);
    expect(stepLabel('Users'), findsNothing);
    await tester.tap(find.byTooltip('Select step result'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(MenuItemButton, 'Users'));
    await tester.pumpAndSettle();
    expect(stepLabel('Users'), findsOneWidget);
    expect(stepLabel('Create user'), findsNothing);
    expect(find.textContaining('Revision 1 ·'), findsOneWidget);
    await tester.tap(find.text('Execution console · session only'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Stop'));
    await tester.pump();
    expect(execution.signal!.isCancelled, isTrue);
    execution.pending.complete(
      Result.success(
        PipelineRunResult(PipelineRunStatus.cancelled, const [
          PipelineStepResult('one', PipelineStepStatus.cancelled),
        ]),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Pipeline cancelled.'), findsOneWidget);
    expect(
      tester.getSemantics(find.text('Pipeline cancelled.')),
      matchesSemantics(label: 'Pipeline cancelled.', isLiveRegion: true),
    );
    expect(find.text('Cancelled'), findsOneWidget);
  }, semanticsEnabled: true);

  testWidgets('requires confirmation before running in production', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final execution = _UiExecution();
    final store = sampleStore();
    store.environments.add(
      const Environment(
        id: 'prod',
        workspaceId: 'ws-1',
        name: 'Production',
        isProduction: true,
      ),
    );
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    final container = await pumpApp(
      tester,
      store,
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
        pipelineExecutionServiceProvider.overrideWithValue(execution),
      ],
    );
    container.read(activeEnvironmentIdProvider.notifier).select('prod');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Run pipeline'));
    await tester.pumpAndSettle();
    expect(find.text('Run in production?'), findsOneWidget);
    expect(execution.calls, 0);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Run pipeline'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Run pipeline').last);
    await tester.pump();
    expect(execution.calls, 1);
    expect(execution.environmentId, 'prod');
    expect(execution.confirmed, isTrue);
    execution.pending.complete(
      Result.success(
        PipelineRunResult(PipelineRunStatus.passed, const [
          PipelineStepResult('one', PipelineStepStatus.passed),
        ]),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Pipeline passed.'), findsOneWidget);
  });

  testWidgets('does not run if environment changes during confirmation', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final execution = _UiExecution();
    final store = sampleStore();
    store.environments.add(
      const Environment(
        id: 'prod',
        workspaceId: 'ws-1',
        name: 'Production',
        isProduction: true,
      ),
    );
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    final container = await pumpApp(
      tester,
      store,
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
        pipelineExecutionServiceProvider.overrideWithValue(execution),
      ],
    );
    container.read(activeEnvironmentIdProvider.notifier).select('prod');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Run pipeline'));
    await tester.pumpAndSettle();
    container.read(activeEnvironmentIdProvider.notifier).select(null);
    await tester.pump();
    await tester.tap(find.widgetWithText(FilledButton, 'Run pipeline').last);
    await tester.pumpAndSettle();
    expect(execution.calls, 0);
    expect(
      find.text('Workspace or environment changed. Try again.'),
      findsOneWidget,
    );
  });

  testWidgets(
    'workspace changes cancel an active run and discard its results',
    (tester) async {
      final repository = _PipelineRepository();
      final execution = _UiExecution();
      var workspace = const Workspace(
        id: 'ws-1',
        organizationId: 'org-1',
        name: 'First',
      );
      repository.pipelines.add(
        Pipeline(
          id: 'p',
          workspaceId: 'ws-1',
          name: 'Flow',
          formatVersion: 1,
          revision: 1,
          definition: PipelineDefinition([
            PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
          ]).toJson(),
        ),
      );
      final container = await pumpApp(
        tester,
        sampleStore(),
        extraOverrides: [
          pipelineRepositoryProvider.overrideWithValue(repository),
          pipelineExecutionServiceProvider.overrideWithValue(execution),
          currentWorkspaceProvider.overrideWith((ref) async => workspace),
        ],
      );
      await tester.tap(find.text('Pipelines'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Flow'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Run pipeline'));
      await tester.pump();
      await tester.pump();
      expect(execution.calls, 1);
      workspace = const Workspace(
        id: 'ws-2',
        organizationId: 'org-1',
        name: 'Other',
      );
      container.invalidate(currentWorkspaceProvider);
      await tester.pumpAndSettle();
      expect(execution.signal!.isCancelled, isTrue);
      execution.pending.complete(
        Result.success(PipelineRunResult(PipelineRunStatus.passed, const [])),
      );
      await tester.pumpAndSettle();
      expect(find.text('Pipeline passed.'), findsNothing);
    },
  );

  testWidgets('shows protected request metadata after a transport failure', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final execution = _UiExecution();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
        pipelineExecutionServiceProvider.overrideWithValue(execution),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Run pipeline'));
    await tester.pump();
    await tester.pump();
    final failed = PipelineStepResult(
      'one',
      PipelineStepStatus.failed,
      failure: PipelineFailureKind.transport,
      request: const PipelineRequestDiagnosticsBuilder().build(
        request: PreparedRequest(
          method: 'POST',
          url: Uri.parse('https://api.test/path?page=1&page=2'),
          headers: const {
            'Content-Type': 'application/json',
            'X-Trace': 'value',
          },
          body: '{"name":"Ada","password":"private"}',
        ),
        sensitiveInputs: false,
        secretValues: const {},
      ),
      schema: const PipelineSchemaSummary(
        status: SchemaTestStatus.invalidSchema,
        incomplete: false,
      ),
    );
    execution.onStep!(failed);
    await tester.pump();
    expect(find.text('Request (sensitive values hidden)'), findsOneWidget);
    expect(find.text('Schema: Invalid schema'), findsOneWidget);
    expect(
      find.text('POST https://api.test/[path hidden]?[query hidden]'),
      findsOneWidget,
    );
    await tester.drag(
      find.text('Request (sensitive values hidden)'),
      const Offset(0, -120),
    );
    await tester.pumpAndSettle();
    expect(find.text('2 headers · Body present'), findsOneWidget);
    expect(find.text('Header names: Content-Type, X-Trace'), findsOneWidget);
    expect(find.text('Query names: page'), findsOneWidget);
    expect(
      find.text('2 query parameters including repeated names'),
      findsOneWidget,
    );
    expect(find.text('Body format: JSON'), findsOneWidget);
    await tester.drag(find.text('Query names: page'), const Offset(0, -120));
    await tester.pumpAndSettle();
    expect(
      find.text('Request JSON preview (redacted where detected)'),
      findsOneWidget,
    );
    expect(find.text('{"name":"Ada","password":"[redacted]"}'), findsOneWidget);
    expect(find.textContaining('private'), findsNothing);
    execution.pending.complete(
      Result.success(PipelineRunResult(PipelineRunStatus.failed, [failed])),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Inspect step'));
    await tester.pumpAndSettle();
    final inspector = find.byType(PipelineStepInspector);
    final effective = find.descendant(
      of: inspector,
      matching: find.text('Latest prepared request'),
    );
    await tester.ensureVisible(effective);
    await tester.tap(effective);
    await tester.pumpAndSettle();
    expect(
      find.descendant(
        of: inspector,
        matching: find.text(
          'POST https://api.test/[path hidden]?[query hidden]',
        ),
      ),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: inspector,
        matching: find.text('{"name":"Ada","password":"[redacted]"}'),
      ),
      findsOneWidget,
    );
    expect(
      find.descendant(of: inspector, matching: find.textContaining('private')),
      findsNothing,
    );
  });

  testWidgets(
    'opens the console on failure and shows redacted truncated preview',
    (tester) async {
      final repository = _PipelineRepository();
      final execution = _UiExecution();
      repository.pipelines.add(
        Pipeline(
          id: 'p',
          workspaceId: 'ws-1',
          name: 'Flow',
          formatVersion: 1,
          revision: 1,
          definition: PipelineDefinition([
            PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
          ]).toJson(),
        ),
      );
      await pumpApp(
        tester,
        sampleStore(),
        extraOverrides: [
          pipelineRepositoryProvider.overrideWithValue(repository),
          pipelineExecutionServiceProvider.overrideWithValue(execution),
        ],
      );
      await tester.tap(find.text('Pipelines'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Flow'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Run pipeline'));
      await tester.pump();
      await tester.pump();
      const failed = PipelineStepResult(
        'one',
        PipelineStepStatus.failed,
        failure: PipelineFailureKind.httpStatus,
        httpStatus: 401,
        assertions: [
          PipelineAssertionSummary(
            status: PipelineAssertionStatus.failed,
            isStatus: true,
            expected: '200–299',
            actual: '401',
          ),
          PipelineAssertionSummary(
            status: PipelineAssertionStatus.failed,
            isStatus: false,
            expected: '42',
            actual: '7',
          ),
        ],
        responsePreview: PipelineResponsePreview('[redacted]', truncated: true),
      );
      execution.onStep!(failed);
      await tester.pump();
      expect(find.text('Execution console · session only'), findsOneWidget);
      expect(find.text('Failure: HTTP status'), findsOneWidget);
      expect(find.text('HTTP 401'), findsOneWidget);
      expect(find.text('1. Status: Failed'), findsOneWidget);
      expect(find.text('Expected: 200–299'), findsOneWidget);
      await tester.drag(
        find.widgetWithText(ListView, '1. Status: Failed').first,
        const Offset(0, -220),
      );
      await tester.pumpAndSettle();
      expect(find.text('2. JSON body: Failed'), findsOneWidget);
      expect(find.text('Actual: 7'), findsOneWidget);
      expect(find.text('Expected: 42'), findsOneWidget);
      expect(find.text('[redacted]'), findsOneWidget);
      expect(find.text('Preview truncated.'), findsOneWidget);
      await tester.tap(find.text('Inspect step'));
      await tester.pump();
      expect(find.text('Step details'), findsOneWidget);
      execution.pending.complete(
        Result.success(
          PipelineRunResult(PipelineRunStatus.failed, const [failed]),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Pipeline failed.'), findsOneWidget);
    },
  );

  testWidgets('keeps console closed after user collapses it during a run', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final execution = _UiExecution();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
        pipelineExecutionServiceProvider.overrideWithValue(execution),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Run pipeline'));
    await tester.pump();
    await tester.pump();
    await tester.tap(find.text('Execution console · session only'));
    await tester.pump();
    await tester.tap(find.text('Execution console · session only'));
    await tester.pump();
    await tester.tap(find.text('Settings'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    expect(find.text('Stop'), findsOneWidget);
    const failed = PipelineStepResult(
      'one',
      PipelineStepStatus.failed,
      failure: PipelineFailureKind.timeout,
    );
    execution.onStep!(failed);
    await tester.pump();
    expect(find.text('Failure: Timeout'), findsNothing);
    execution.pending.complete(
      Result.success(
        PipelineRunResult(PipelineRunStatus.failed, const [failed]),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Failure: Timeout'), findsNothing);
  });

  for (final theme in [AppTheme.dark, AppTheme.light]) {
    testWidgets(
      'bounds long console previews at desktop minimum in ${theme.brightness.name}',
      (tester) async {
        final repository = _PipelineRepository();
        final execution = _UiExecution();
        repository.pipelines.add(
          Pipeline(
            id: 'p',
            workspaceId: 'ws-1',
            name: 'Flow',
            formatVersion: 1,
            revision: 1,
            definition: PipelineDefinition([
              PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
            ]).toJson(),
          ),
        );
        await pumpApp(
          tester,
          sampleStore(),
          theme: theme,
          extraOverrides: [
            pipelineRepositoryProvider.overrideWithValue(repository),
            pipelineExecutionServiceProvider.overrideWithValue(execution),
          ],
        );
        tester.view.physicalSize = const Size(1024, 640);
        await tester.pumpAndSettle();
        await tester.tap(find.text('Pipelines'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Flow'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Run pipeline'));
        await tester.pump();
        await tester.pump();
        final text = '${'x' * 15999}😀more';
        tester.platformDispatcher.textScaleFactorTestValue = 1.3;
        addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
        final failed = PipelineStepResult(
          'one',
          PipelineStepStatus.failed,
          failure: PipelineFailureKind.transport,
          responsePreview: PipelineResponsePreview(text, truncated: false),
        );
        execution.onStep!(failed);
        await tester.pump();
        expect(find.byType(SelectableText), findsNothing);
        final consoleScroll = find
            .descendant(
              of: find.byType(PipelineExecutionConsole),
              matching: find.byType(Scrollable),
            )
            .first;
        for (final target in [
          find.text('Preview truncated.'),
          find.byType(SelectableText),
        ]) {
          await tester.scrollUntilVisible(
            target,
            25,
            scrollable: consoleScroll,
          );
        }
        await tester.pumpAndSettle();
        expect(
          tester.widget<SelectableText>(find.byType(SelectableText)).data,
          'x' * 15999,
        );
        expect(tester.takeException(), isNull);
        execution.pending.complete(
          Result.success(PipelineRunResult(PipelineRunStatus.failed, [failed])),
        );
        await tester.pumpAndSettle();
        final selector = find.descendant(
          of: find.byType(PipelineExecutionConsole),
          matching: find.byTooltip('Select step result'),
        );
        final selectorLabel = tester
            .getSemantics(selector)
            .getSemanticsData()
            .label;
        expect(selectorLabel, contains('Step result'));
        expect(selectorLabel, contains('Users'));
        await tester.tap(find.text('Inspect step'));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        final inspector = find.byType(PipelineStepInspector);
        await _selectInspectorTab(tester, 'Inputs');
        final add = find.byTooltip('Add header override');
        await tester.ensureVisible(add);
        await tester.pumpAndSettle();
        final bounds = tester.getRect(inspector);
        final button = tester.getRect(add);
        expect(bounds.contains(button.topLeft), isTrue);
        expect(bounds.contains(button.bottomRight), isTrue);
        expect(add.hitTestable(), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  }

  testWidgets('edits header override, preserves failed input, and resets it', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Users'));
    await tester.pumpAndSettle();
    await _selectInspectorTab(tester, 'Inputs');
    await tester.ensureVisible(find.byTooltip('Add header override'));
    await tester.tap(find.byTooltip('Add header override'));
    await tester.pumpAndSettle();
    final name = find.byWidgetPredicate(
      (widget) =>
          widget is TextField && widget.decoration?.labelText == 'Header name',
    );
    final value = find.byWidgetPredicate(
      (widget) =>
          widget is TextField &&
          widget.decoration?.labelText == 'Value or variable expression',
    );
    await tester.enterText(name, 'Authorization');
    await tester.enterText(value, 'Bearer raw-secret');
    await tester.tap(find.text('Save override'));
    await tester.pumpAndSettle();
    expect(
      find.textContaining('Use a single variable reference'),
      findsOneWidget,
    );
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .overrides,
      isEmpty,
    );
    await tester.enterText(value, 'Bearer {{env.TOKEN}}');
    repository.saveFailure = const StorageFailure('Save failed. Try again.');
    await tester.tap(find.text('Save override'));
    await tester.pumpAndSettle();
    expect(find.text('Save failed. Try again.'), findsOneWidget);
    expect(
      tester.widget<TextField>(value).controller!.text,
      'Bearer {{env.TOKEN}}',
    );
    repository.saveFailure = null;
    await tester.tap(find.text('Save override'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .overrides
          .single['operation'],
      'set',
    );
    await tester.ensureVisible(find.byTooltip('Reset Authorization override'));
    repository.saveFailure = const StorageFailure('Reset failed.');
    await tester.tap(find.byTooltip('Reset Authorization override'));
    await _settleDraftSave(tester);
    expect(find.text('Save failed: Reset failed.'), findsOneWidget);
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .overrides,
      hasLength(1),
    );
    repository.saveFailure = null;
    await tester.tap(find.text('Retry save'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .overrides,
      isEmpty,
    );
  });

  testWidgets(
    'edits an existing header override and suppresses the inherited value',
    (tester) async {
      final repository = _PipelineRepository();
      repository.pipelines.add(
        Pipeline(
          id: 'p',
          workspaceId: 'ws-1',
          name: 'Flow',
          formatVersion: 1,
          revision: 1,
          definition: PipelineDefinition([
            PipelineStep(
              id: 'one',
              name: 'Users',
              requestId: 'r1',
              overrides: [
                {
                  'target': {'kind': 'header', 'key': 'X-Client'},
                  'operation': 'set',
                  'value': {'kind': 'template', 'text': 'desktop'},
                },
              ],
            ),
          ]).toJson(),
        ),
      );
      await pumpApp(
        tester,
        sampleStore(),
        extraOverrides: [
          pipelineRepositoryProvider.overrideWithValue(repository),
        ],
      );
      await tester.tap(find.text('Pipelines'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Flow'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Users'));
      await tester.pumpAndSettle();
      await _selectInspectorTab(tester, 'Inputs');
      await tester.ensureVisible(find.byTooltip('Edit X-Client override'));
      await tester.tap(find.byTooltip('Edit X-Client override'));
      await tester.pumpAndSettle();
      final value = find.byWidgetPredicate(
        (widget) =>
            widget is TextField &&
            widget.decoration?.labelText == 'Value or variable expression',
      );
      expect(tester.widget<TextField>(value).controller!.text, 'desktop');
      await tester.tap(find.text('Set value'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Remove inherited header').last);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Save override'));
      await tester.pumpAndSettle();
      final override = PipelineDefinition.fromPipeline(
        repository.pipelines.single,
      ).steps.single.overrides.single;
      expect(override['operation'], 'remove');
      expect(override.containsKey('value'), isFalse);
      expect(find.text('Removed'), findsOneWidget);
    },
  );

  testWidgets(
    'inserts environment and earlier-step references without exposing secrets',
    (tester) async {
      final repository = _PipelineRepository();
      final store = sampleStore();
      store.environments.add(
        const Environment(
          id: 'dev',
          workspaceId: 'ws-1',
          name: 'Development',
          variables: [
            EnvironmentVariable(
              key: 'token.key',
              value: 'device-secret-value',
              secret: true,
            ),
          ],
        ),
      );
      repository.pipelines.add(
        Pipeline(
          id: 'p',
          workspaceId: 'ws-1',
          name: 'Flow',
          formatVersion: 1,
          revision: 1,
          definition: PipelineDefinition([
            PipelineStep(id: 'login-id', name: 'Login source', requestId: 'r1'),
            PipelineStep(
              id: 'disabled-id',
              name: 'Disabled source',
              requestId: 'r1',
              enabled: false,
            ),
            PipelineStep(
              id: 'current-id',
              name: 'Current step',
              requestId: 'r2',
            ),
            PipelineStep(
              id: 'future-id',
              name: 'Future source',
              requestId: 'r3',
            ),
          ]).toJson(),
        ),
      );
      final container = await pumpApp(
        tester,
        store,
        extraOverrides: [
          pipelineRepositoryProvider.overrideWithValue(repository),
        ],
      );
      tester.view.physicalSize = const Size(1024, 640);
      container.read(activeEnvironmentIdProvider.notifier).select('dev');
      await tester.pumpAndSettle();
      await tester.tap(find.text('Pipelines'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Flow'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Current step'));
      await tester.pumpAndSettle();
      await _selectInspectorTab(tester, 'Inputs');
      await tester.ensureVisible(find.byTooltip('Add header override'));
      await tester.tap(find.byTooltip('Add header override'));
      await tester.pumpAndSettle();
      final name = find.byWidgetPredicate(
        (widget) =>
            widget is TextField &&
            widget.decoration?.labelText == 'Header name',
      );
      final value = find.byWidgetPredicate(
        (widget) =>
            widget is TextField &&
            widget.decoration?.labelText == 'Value or variable expression',
      );
      await tester.enterText(name, 'Authorization');
      await tester.enterText(value, 'Bearer {{steps.');
      await tester.pumpAndSettle();
      expect(find.text('Step · Login source'), findsOneWidget);
      expect(find.text('Step · Disabled source'), findsNothing);
      expect(find.text('Step · Future source'), findsNothing);
      await tester.enterText(value, 'Bearer {{env.tok');
      await tester.pumpAndSettle();
      expect(find.text('device-secret-value'), findsNothing);
      final suggestion = find.text('env.token.key');
      await tester.ensureVisible(suggestion);
      await tester.tap(suggestion);
      await tester.pumpAndSettle();
      expect(
        tester.widget<TextField>(value).controller!.text,
        'Bearer {{env["token.key"]}}',
      );
      expect(find.text('Environment → token.key'), findsOneWidget);
      final clear = find.byTooltip('Clear binding');
      await tester.ensureVisible(clear);
      await tester.tap(clear);
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(value).controller!.text, 'Bearer ');
      await tester.ensureVisible(find.text('Insert variable'));
      await tester.enterText(value, 'Bearer ');
      await tester.tap(find.text('Insert variable'));
      await tester.pumpAndSettle();
      expect(find.text('device-secret-value'), findsNothing);
      final search = find.byWidgetPredicate(
        (widget) =>
            widget is TextField &&
            widget.decoration?.labelText == 'Search variables and steps',
      );
      await tester.enterText(search, 'token');
      await tester.pumpAndSettle();
      expect(find.text('Secret'), findsOneWidget);
      await tester.tap(find.text('token.key'));
      await tester.pumpAndSettle();
      expect(
        tester.widget<TextField>(value).controller!.text,
        'Bearer {{env["token.key"]}}',
      );
      await tester.tap(find.text('Save override'));
      await tester.pumpAndSettle();
      expect(
        PipelineDefinition.fromPipeline(repository.pipelines.single)
            .steps[2]
            .overrides
            .single['value']['text'],
        'Bearer {{env["token.key"]}}',
      );
      await tester.ensureVisible(find.byTooltip('Add header override'));
      await tester.tap(find.byTooltip('Add header override'));
      await tester.pumpAndSettle();
      await tester.enterText(name, 'X-Result');
      await tester.tap(find.text('Insert variable'));
      await tester.pumpAndSettle();
      final picker = find.byType(PipelineVariablePicker);
      await tester.enterText(search, 'Login');
      await tester.pumpAndSettle();
      expect(find.text('No matching variables.'), findsOneWidget);
      await tester.enterText(search, 'GET');
      await tester.pumpAndSettle();
      await tester.ensureVisible(
        find.descendant(of: picker, matching: find.text('Source step')),
      );
      await tester.tap(
        find.descendant(of: picker, matching: find.text('Source step')),
      );
      await tester.pumpAndSettle();
      expect(
        find.widgetWithText(DropdownMenuItem<String>, 'Disabled source'),
        findsNothing,
      );
      expect(
        find.widgetWithText(DropdownMenuItem<String>, 'Future source'),
        findsNothing,
      );
      await tester.tap(find.text('Login source').last);
      await tester.pumpAndSettle();
      final path = find.byWidgetPredicate(
        (widget) =>
            widget is TextField &&
            widget.decoration?.labelText == 'Optional path',
      );
      await tester.ensureVisible(path);
      await tester.enterText(path, 'not-a-path');
      await tester.ensureVisible(find.text('Insert step reference'));
      await tester.tap(find.text('Insert step reference'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Enter a valid path'), findsOneWidget);
      await tester.tap(
        find.descendant(of: picker, matching: find.text('Cancel')),
      );
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(name).controller!.text, 'X-Result');
      expect(tester.widget<TextField>(value).controller!.text, isEmpty);
      await tester.tap(find.text('Insert variable'));
      await tester.pumpAndSettle();
      await tester.ensureVisible(
        find.descendant(of: picker, matching: find.text('Source step')),
      );
      await tester.tap(
        find.descendant(of: picker, matching: find.text('Source step')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Login source').last);
      await tester.pumpAndSettle();
      await tester.ensureVisible(path);
      await tester.enterText(path, '.token');
      await tester.ensureVisible(find.text('Insert step reference'));
      await tester.tap(find.text('Insert step reference'));
      await tester.pumpAndSettle();
      expect(
        tester.widget<TextField>(value).controller!.text,
        '{{steps["login-id"].response.body.token}}',
      );
      final chip = find.text('Login source → body["token"]');
      await tester.ensureVisible(chip);
      await tester.tap(chip);
      await tester.pumpAndSettle();
      await tester.ensureVisible(path);
      expect(tester.widget<TextField>(path).controller!.text, '["token"]');
      await tester.enterText(path, '.token');
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Insert step reference'));
      await tester.tap(find.text('Insert step reference'));
      await tester.pumpAndSettle();
      expect(
        tester.widget<TextField>(value).controller!.text,
        '{{steps["login-id"].response.body.token}}',
      );
      await tester.tap(find.text('Save override'));
      await tester.pumpAndSettle();
      final overrides = PipelineDefinition.fromPipeline(
        repository.pipelines.single,
      ).steps[2].overrides;
      expect(
        overrides.last['value']['text'],
        '{{steps["login-id"].response.body.token}}',
      );
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('adds, suppresses, and resets a sensitive query override', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final store = sampleStore();
    store.environments.add(
      const Environment(
        id: 'dev',
        workspaceId: 'ws-1',
        name: 'Development',
        variables: [
          EnvironmentVariable(
            key: 'TOKEN',
            value: 'device-secret-value',
            secret: true,
          ),
        ],
      ),
    );
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    final container = await pumpApp(
      tester,
      store,
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    container.read(activeEnvironmentIdProvider.notifier).select('dev');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Users'));
    await tester.pumpAndSettle();
    await _selectInspectorTab(tester, 'Inputs');
    await tester.ensureVisible(find.byTooltip('Add query override'));
    await tester.tap(find.byTooltip('Add query override'));
    await tester.pumpAndSettle();
    final name = find.byWidgetPredicate(
      (widget) =>
          widget is TextField &&
          widget.decoration?.labelText == 'Parameter name',
    );
    final value = find.byWidgetPredicate(
      (widget) =>
          widget is TextField &&
          widget.decoration?.labelText == 'Value or variable expression',
    );
    await tester.enterText(name, 'access_token');
    await tester.enterText(value, 'raw-secret');
    await tester.tap(find.text('Save override'));
    await tester.pumpAndSettle();
    expect(
      find.text('Use a single variable reference for sensitive parameters.'),
      findsOneWidget,
    );
    await tester.enterText(value, '');
    await tester.tap(find.text('Insert variable'));
    await tester.pumpAndSettle();
    expect(find.text('device-secret-value'), findsNothing);
    await tester.tap(find.text('TOKEN'));
    await tester.pumpAndSettle();
    expect(
      tester.widget<TextField>(value).controller!.text,
      '{{env["TOKEN"]}}',
    );
    await tester.tap(find.text('Save override'));
    await tester.pumpAndSettle();
    var override = PipelineDefinition.fromPipeline(repository.pipelines.single)
        .steps
        .single
        .overrides
        .single;
    expect(override['target'], {'kind': 'query', 'key': 'access_token'});
    expect(override['value']['text'], '{{env["TOKEN"]}}');
    await tester.ensureVisible(
      find.byTooltip('Edit access_token query override'),
    );
    await tester.tap(find.byTooltip('Edit access_token query override'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Set value'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Remove inherited parameter').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Save override'));
    await tester.pumpAndSettle();
    override = PipelineDefinition.fromPipeline(repository.pipelines.single)
        .steps
        .single
        .overrides
        .single;
    expect(override['operation'], 'remove');
    expect(override.containsKey('value'), isFalse);
    await tester.ensureVisible(
      find.byTooltip('Reset access_token query override'),
    );
    await tester.tap(find.byTooltip('Reset access_token query override'));
    await _settleDraftSave(tester);
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .overrides,
      isEmpty,
    );
  });

  testWidgets('edits a URL override with variable insertion and retry', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final store = sampleStore();
    store.environments.add(
      const Environment(
        id: 'dev',
        workspaceId: 'ws-1',
        name: 'Development',
        variables: [
          EnvironmentVariable(key: 'BASE_URL', value: 'https://example.test'),
        ],
      ),
    );
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    final container = await pumpApp(
      tester,
      store,
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    container.read(activeEnvironmentIdProvider.notifier).select('dev');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Users'));
    await tester.pumpAndSettle();
    await _selectInspectorTab(tester, 'Inputs');
    final inspectorScroll = find
        .descendant(
          of: find.byType(PipelineStepInspector),
          matching: find.byType(Scrollable),
        )
        .first;
    await tester.scrollUntilVisible(
      find.byTooltip('Add URL override'),
      100,
      scrollable: inspectorScroll,
    );
    await tester.ensureVisible(find.byTooltip('Add URL override'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Add URL override'));
    await tester.pumpAndSettle();
    final value = find.byWidgetPredicate(
      (widget) =>
          widget is TextField &&
          widget.decoration?.labelText == 'URL or variable expression',
    );
    await tester.enterText(value, 'https://user:password@example.test');
    await tester.tap(find.text('Save override'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Do not include credentials'), findsOneWidget);
    await tester.enterText(value, '');
    await tester.tap(find.text('Insert variable'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('BASE_URL'));
    await tester.pumpAndSettle();
    expect(
      tester.widget<TextField>(value).controller!.text,
      '{{env["BASE_URL"]}}',
    );
    await tester.enterText(value, '{{env["BASE_URL"]}}/v1');
    repository.saveFailure = const StorageFailure('Save failed. Try again.');
    await tester.tap(find.text('Save override'));
    await tester.pumpAndSettle();
    expect(find.text('Save failed. Try again.'), findsOneWidget);
    expect(
      tester.widget<TextField>(value).controller!.text,
      '{{env["BASE_URL"]}}/v1',
    );
    repository.saveFailure = null;
    await tester.tap(find.text('Save override'));
    await tester.pumpAndSettle();
    final override = PipelineDefinition.fromPipeline(
      repository.pipelines.single,
    ).steps.single.overrides.single;
    expect(override['target'], {'kind': 'url'});
    expect(override['value']['text'], '{{env["BASE_URL"]}}/v1');
    await tester.scrollUntilVisible(
      find.byTooltip('Reset URL override'),
      100,
      scrollable: inspectorScroll,
    );
    await tester.ensureVisible(find.byTooltip('Reset URL override'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Reset URL override'));
    await _settleDraftSave(tester);
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .overrides,
      isEmpty,
    );
  });

  testWidgets(
    'edits a typed JSON body, inserts variables and preserves a failed draft',
    (tester) async {
      final repository = _PipelineRepository();
      final execution = _UiExecution();
      final store = sampleStore();
      final source = store.requests[0];
      store.requests[0] = source.copyWith(
        draft: source.draft.copyWith(
          responseSchemaSource:
              '{"type":"object","properties":{"token":{"type":"string"}}}',
        ),
      );
      final request = store.requests[1];
      store.requests[1] = request.copyWith(
        draft: request.draft.copyWith(
          body: const RequestBody(type: BodyType.json, text: '{"old":true}'),
        ),
      );
      store.environments.add(
        const Environment(
          id: 'dev',
          workspaceId: 'ws-1',
          name: 'Development',
          variables: [
            EnvironmentVariable(
              key: 'PASSWORD',
              value: 'device-secret-value',
              secret: true,
            ),
          ],
        ),
      );
      repository.pipelines.add(
        Pipeline(
          id: 'p',
          workspaceId: 'ws-1',
          name: 'Flow',
          formatVersion: 1,
          revision: 1,
          definition: PipelineDefinition([
            PipelineStep(id: 'login-id', name: 'Login source', requestId: 'r1'),
            PipelineStep(
              id: 'current-id',
              name: 'Current step',
              requestId: 'r2',
            ),
          ]).toJson(),
        ),
      );
      final container = await pumpApp(
        tester,
        store,
        extraOverrides: [
          pipelineRepositoryProvider.overrideWithValue(repository),
          pipelineExecutionServiceProvider.overrideWithValue(execution),
        ],
      );
      container.read(activeEnvironmentIdProvider.notifier).select('dev');
      final run = container
          .read(pipelineRunControllerProvider)
          .run(
            pipeline: repository.pipelines.single,
            environmentId: 'dev',
            productionConfirmed: false,
            defaultTimeout: const Duration(seconds: 5),
          );
      execution.pending.complete(
        Result.success(
          PipelineRunResult(PipelineRunStatus.passed, const [
            PipelineStepResult(
              'login-id',
              PipelineStepStatus.passed,
              responsePreview: PipelineResponsePreview(
                '{"order":{"id":42},"token":"[redacted]"}',
                truncated: false,
              ),
            ),
          ]),
        ),
      );
      await run;
      await tester.pumpAndSettle();
      await tester.tap(find.text('Pipelines'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Flow'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Login source'));
      await tester.pumpAndSettle();
      await _selectInspectorTab(tester, 'Outputs');
      await tester.ensureVisible(find.text('Step outputs'));
      await tester.tap(find.text('Step outputs'));
      await tester.pumpAndSettle();
      expect(
        find.text('{{steps["login-id"].response.status}}'),
        findsOneWidget,
      );
      expect(find.text('Latest run sample · values masked.'), findsOneWidget);
      await tester.tap(find.text('Browse response fields'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('id'));
      await tester.pumpAndSettle();
      expect(
        find.text('{{steps["login-id"].response.body["order"]["id"]}}'),
        findsOneWidget,
      );
      final messenger = tester.binding.defaultBinaryMessenger;
      String? copied;
      messenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
        if (call.method == 'Clipboard.setData') {
          copied = (call.arguments as Map)['text'] as String;
        }
        return null;
      });
      addTearDown(
        () => messenger.setMockMethodCallHandler(SystemChannels.platform, null),
      );
      await tester.tap(find.byTooltip('Copy JSON body expression'));
      await tester.pumpAndSettle();
      expect(copied, '{{steps["login-id"].response.body["order"]["id"]}}');
      expect(find.text('JSON body expression copied.'), findsOneWidget);
      await tester.tap(find.text('Use entire body'));
      await tester.pumpAndSettle();
      expect(find.text('{{steps["login-id"].response.body}}'), findsOneWidget);
      await tester.tap(find.widgetWithText(TextButton, 'Close'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Current step'));
      await tester.pumpAndSettle();
      await _selectInspectorTab(tester, 'Inputs');
      final scroll = find
          .descendant(
            of: find.byType(PipelineStepInspector),
            matching: find.byType(Scrollable),
          )
          .first;
      await tester.scrollUntilVisible(
        find.byTooltip('Add body override'),
        120,
        scrollable: scroll,
      );
      await tester.ensureVisible(find.byTooltip('Add body override'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Add body override'));
      await tester.pumpAndSettle();
      final value = find.byWidgetPredicate(
        (widget) =>
            widget is TextField && widget.decoration?.labelText == 'JSON body',
      );
      await tester.enterText(value, '{"password":"secret"}');
      await tester.tap(find.text('Save override'));
      await tester.pumpAndSettle();
      expect(
        find.text('Use a variable reference for sensitive JSON fields.'),
        findsOneWidget,
      );
      await tester.enterText(value, '{"password":"","count":0}');
      final controller = tester.widget<TextField>(value).controller!;
      controller.selection = TextSelection.collapsed(
        offset: controller.text.indexOf('""') + 1,
      );
      await tester.ensureVisible(find.text('Insert variable'));
      await tester.tap(find.text('Insert variable'));
      await tester.pumpAndSettle();
      expect(find.text('device-secret-value'), findsNothing);
      await tester.tap(find.text('PASSWORD'));
      await tester.pumpAndSettle();
      expect(controller.text, contains(r'{{env[\"PASSWORD\"]}}'));
      final zero = controller.text.indexOf('0}');
      controller.selection = TextSelection(
        baseOffset: zero,
        extentOffset: zero + 1,
      );
      await tester.tap(find.text('Insert variable'));
      await tester.pumpAndSettle();
      final picker = find.byType(PipelineVariablePicker);
      await tester.ensureVisible(
        find.descendant(of: picker, matching: find.text('Source step')),
      );
      await tester.tap(
        find.descendant(of: picker, matching: find.text('Source step')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Login source').last);
      await tester.pumpAndSettle();
      final browse = find.text('Browse response fields');
      await tester.ensureVisible(browse);
      await tester.tap(browse);
      await tester.pumpAndSettle();
      expect(find.text('42'), findsNothing);
      expect(find.text('Sample · number'), findsOneWidget);
      expect(find.text('Sample · masked   Schema · string'), findsOneWidget);
      await tester.tap(find.byTooltip('Collapse order'));
      await tester.pumpAndSettle();
      expect(find.text('id'), findsNothing);
      final search = find.widgetWithText(TextField, 'Search response paths');
      await tester.enterText(search, 'absent');
      await tester.pumpAndSettle();
      expect(find.text('No matching fields.'), findsOneWidget);
      await tester.enterText(search, 'ID');
      await tester.pumpAndSettle();
      await tester.tap(find.text('["order"]["id"]'));
      await tester.pumpAndSettle();
      expect(find.text('["order"]["id"]'), findsOneWidget);
      expect(
        find.text('{{steps["login-id"].response.body["order"]["id"]}}'),
        findsOneWidget,
      );
      await tester.ensureVisible(browse);
      await tester.tap(browse);
      await tester.pumpAndSettle();
      await tester.tap(find.text('token'));
      await tester.pumpAndSettle();
      expect(find.text('["token"]'), findsOneWidget);
      final responseField = find.descendant(
        of: picker,
        matching: find.text('JSON body'),
      );
      await tester.ensureVisible(responseField);
      await tester.tap(responseField);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Headers').last);
      await tester.pumpAndSettle();
      expect(find.text('["token"]'), findsNothing);
      await tester.tap(
        find.descendant(of: picker, matching: find.text('Headers')).last,
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Status').last);
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Insert step reference'));
      await tester.tap(find.text('Insert step reference'));
      await tester.pumpAndSettle();
      repository.saveFailure = const StorageFailure('Save failed. Try again.');
      final draft = controller.text;
      await tester.tap(find.text('Save override'));
      await tester.pumpAndSettle();
      expect(find.text('Save failed. Try again.'), findsOneWidget);
      expect(controller.text, draft);
      repository.saveFailure = null;
      await tester.tap(find.text('Save override'));
      await tester.pumpAndSettle();
      final override = PipelineDefinition.fromPipeline(
        repository.pipelines.single,
      ).steps[1].overrides.single;
      expect(override['bodyFormat'], 'json');
      const resolver = PipelineValueResolver(
        environment: {'PASSWORD': 'device-secret-value'},
        secretEnvironmentKeys: {'PASSWORD'},
        responses: {
          'login-id': {'status': 201},
        },
      );
      expect(resolver.resolve(override['value']).valueOrNull, {
        'password': 'device-secret-value',
        'count': 201,
      });
      await tester.scrollUntilVisible(
        find.byTooltip('Edit body override'),
        120,
        scrollable: scroll,
      );
      await tester.ensureVisible(find.byTooltip('Edit body override'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Edit body override'));
      await tester.pumpAndSettle();
      expect(
        tester.widget<TextField>(value).controller!.text,
        contains('login-id'),
      );
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(
        find.byTooltip('Reset body override'),
        120,
        scrollable: scroll,
      );
      await tester.ensureVisible(find.byTooltip('Reset body override'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Reset body override'));
      await _settleDraftSave(tester);
      expect(
        PipelineDefinition.fromPipeline(repository.pipelines.single)
            .steps[1]
            .overrides,
        isEmpty,
      );
    },
  );

  testWidgets('form body override offers removal but not replacement', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final store = sampleStore();
    final request = store.requests.first;
    store.requests[0] = request.copyWith(
      draft: request.draft.copyWith(
        body: const RequestBody(type: BodyType.formData),
      ),
    );
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      store,
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Users'));
    await tester.pumpAndSettle();
    await _selectInspectorTab(tester, 'Inputs');
    final scroll = find
        .descendant(
          of: find.byType(PipelineStepInspector),
          matching: find.byType(Scrollable),
        )
        .first;
    await tester.scrollUntilVisible(
      find.byTooltip('Add body override'),
      120,
      scrollable: scroll,
    );
    await tester.ensureVisible(find.byTooltip('Add body override'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Add body override'));
    await tester.pumpAndSettle();
    expect(
      find.text('Body replacement is not supported for form-encoded requests.'),
      findsOneWidget,
    );
    expect(find.text('Remove inherited body'), findsOneWidget);
    await tester.tap(find.text('Save override'));
    await tester.pumpAndSettle();
    final override = PipelineDefinition.fromPipeline(
      repository.pipelines.single,
    ).steps.single.overrides.single;
    expect(override['operation'], 'remove');
    expect(override.containsKey('value'), isFalse);
  });

  testWidgets('preserves body draft if the saved request type changes', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    final store = sampleStore();
    final request = store.requests.first;
    store.requests[0] = request.copyWith(
      draft: request.draft.copyWith(
        body: const RequestBody(type: BodyType.json),
      ),
    );
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      store,
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Users'));
    await tester.pumpAndSettle();
    await _selectInspectorTab(tester, 'Inputs');
    final scroll = find
        .descendant(
          of: find.byType(PipelineStepInspector),
          matching: find.byType(Scrollable),
        )
        .first;
    await tester.scrollUntilVisible(
      find.byTooltip('Add body override'),
      120,
      scrollable: scroll,
    );
    await tester.ensureVisible(find.byTooltip('Add body override'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Add body override'));
    await tester.pumpAndSettle();
    final value = find.byWidgetPredicate(
      (widget) =>
          widget is TextField && widget.decoration?.labelText == 'JSON body',
    );
    await tester.enterText(value, '{"item":42}');
    store.requests[0] = request.copyWith(
      draft: request.draft.copyWith(
        body: const RequestBody(type: BodyType.raw),
      ),
    );
    await tester.tap(find.text('Save override'));
    await tester.pumpAndSettle();
    expect(
      find.textContaining('saved request changed or is inaccessible'),
      findsOneWidget,
    );
    expect(tester.widget<TextField>(value).controller!.text, '{"item":42}');
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .overrides,
      isEmpty,
    );
  });

  testWidgets('saves and clears sensitive paths after validation and retry', (
    tester,
  ) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Users'));
    await tester.pumpAndSettle();
    await _selectInspectorTab(tester, 'Outputs');
    final scroll = find
        .descendant(
          of: find.byType(PipelineStepInspector),
          matching: find.byType(Scrollable),
        )
        .first;
    await tester.scrollUntilVisible(
      find.text('Edit sensitive paths'),
      120,
      scrollable: scroll,
    );
    await tester.ensureVisible(find.text('Edit sensitive paths'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Edit sensitive paths'));
    await tester.pumpAndSettle();
    final input = find.widgetWithText(TextField, 'Response paths');
    await tester.enterText(input, 'body[-1]');
    await tester.tap(find.text('Save paths'));
    await tester.pumpAndSettle();
    expect(find.textContaining('valid response path'), findsOneWidget);
    await tester.enterText(input, 'body.custom\nheaders["X-Private"]');
    repository.saveFailure = const StorageFailure('Save failed.');
    await tester.tap(find.text('Save paths'));
    await tester.pumpAndSettle();
    expect(find.text('Save failed.'), findsOneWidget);
    expect(
      tester.widget<TextField>(input).controller!.text,
      contains('body.custom'),
    );
    repository.saveFailure = null;
    await tester.tap(find.text('Save paths'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .sensitivePaths,
      [
        ['body', 'custom'],
        ['headers', 'X-Private'],
      ],
    );
    await tester.tap(find.text('Edit sensitive paths'));
    await tester.pumpAndSettle();
    expect(
      tester.widget<TextField>(input).controller!.text,
      contains('body["custom"]'),
    );
    await tester.enterText(input, '');
    await tester.tap(find.text('Save paths'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .sensitivePaths,
      isEmpty,
    );
  });

  testWidgets('adds, edits, and removes an assertion', (tester) async {
    final repository = _PipelineRepository();
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      sampleStore(),
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Users'));
    await tester.pumpAndSettle();
    await _selectInspectorTab(tester, 'Tests');
    final scroll = find
        .descendant(
          of: find.byType(PipelineStepInspector),
          matching: find.byType(Scrollable),
        )
        .first;
    await tester.scrollUntilVisible(
      find.byTooltip('Add assertion'),
      120,
      scrollable: scroll,
    );
    await tester.ensureVisible(find.byTooltip('Add assertion'));
    await tester.pumpAndSettle();
    expect(find.text('Default: status 200–299'), findsOneWidget);
    await tester.tap(find.byTooltip('Add assertion'));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextField, 'Expected status'),
      '201',
    );
    await tester.tap(find.text('Save assertion'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .assertions
          .single['expected'],
      201,
    );
    await tester.tap(find.byTooltip('Edit assertion'));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextField, 'Expected status'),
      '204',
    );
    await tester.tap(find.text('Save assertion'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .assertions
          .single['expected'],
      204,
    );
    repository.saveFailure = const StorageFailure('Removal failed.');
    await tester.tap(find.byTooltip('Remove assertion'));
    await _settleDraftSave(tester);
    expect(find.text('Save failed: Removal failed.'), findsOneWidget);
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .assertions,
      hasLength(1),
    );
    repository.saveFailure = null;
    await tester.tap(find.text('Retry save'));
    await tester.pumpAndSettle();
    expect(
      PipelineDefinition.fromPipeline(repository.pipelines.single)
          .steps
          .single
          .assertions,
      isEmpty,
    );
  });

  testWidgets('saves and reopens a raw body override', (tester) async {
    final repository = _PipelineRepository();
    final store = sampleStore();
    final request = store.requests.first;
    store.requests[0] = request.copyWith(
      draft: request.draft.copyWith(
        body: const RequestBody(type: BodyType.raw),
      ),
    );
    repository.pipelines.add(
      Pipeline(
        id: 'p',
        workspaceId: 'ws-1',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'Users', requestId: 'r1'),
        ]).toJson(),
      ),
    );
    await pumpApp(
      tester,
      store,
      extraOverrides: [
        pipelineRepositoryProvider.overrideWithValue(repository),
      ],
    );
    await tester.tap(find.text('Pipelines'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flow'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Users'));
    await tester.pumpAndSettle();
    await _selectInspectorTab(tester, 'Inputs');
    final scroll = find
        .descendant(
          of: find.byType(PipelineStepInspector),
          matching: find.byType(Scrollable),
        )
        .first;
    await tester.scrollUntilVisible(
      find.byTooltip('Add body override'),
      120,
      scrollable: scroll,
    );
    await tester.ensureVisible(find.byTooltip('Add body override'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Add body override'));
    await tester.pumpAndSettle();
    final raw = find.byWidgetPredicate(
      (widget) =>
          widget is TextField && widget.decoration?.labelText == 'Raw body',
    );
    await tester.enterText(raw, 'Hello {{env.NAME}}');
    await tester.tap(find.text('Save override'));
    await tester.pumpAndSettle();
    final override = PipelineDefinition.fromPipeline(
      repository.pipelines.single,
    ).steps.single.overrides.single;
    expect(override['bodyFormat'], 'raw');
    expect(
      const PipelineValueResolver(
        environment: {'NAME': 'Ada'},
        responses: {},
      ).resolve(override['value']).valueOrNull,
      'Hello Ada',
    );
    await tester.scrollUntilVisible(
      find.byTooltip('Edit body override'),
      120,
      scrollable: scroll,
    );
    await tester.ensureVisible(find.byTooltip('Edit body override'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Edit body override'));
    await tester.pumpAndSettle();
    expect(
      tester.widget<TextField>(raw).controller!.text,
      'Hello {{env.NAME}}',
    );
  });
}

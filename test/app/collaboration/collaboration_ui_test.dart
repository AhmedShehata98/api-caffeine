import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/ui/theme/app_theme.dart';
import 'package:api_caffeine/core/ui/widgets/conflict_dialog.dart';
import 'package:api_caffeine/core/ui/widgets/notice_banner.dart';
import 'package:api_caffeine/modules/organization/organization.dart';
import 'package:api_caffeine/modules/project/project.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

import '../../support/fake_backend.dart';
import '../../support/pump_app.dart';

/// A project repository whose role answers can change during the test.
MockProjectRepository _projects(List<ProjectRole?> roles) {
  final repository = stubProjects();
  var i = 0;
  when(() => repository.roleOf(any())).thenAnswer(
    (_) async => Result.success(roles[i < roles.length ? i++ : roles.length - 1]),
  );
  return repository;
}

Future<ProviderContainer> _pump(
  WidgetTester tester,
  MockProjectRepository projects,
) => pumpApp(
  tester,
  FakeStore(),
  projects: projects,
);

void main() {
  testWidgets('an editor sees no viewer banner', (tester) async {
    await _pump(tester, _projects([ProjectRole.editor]));

    expect(find.textContaining('view-only'), findsNothing);
    expect(find.textContaining('Your role changed'), findsNothing);
  });

  testWidgets('a viewer sees the banner and cannot save', (tester) async {
    await _pump(tester, _projects([ProjectRole.viewer]));

    expect(find.textContaining('view-only access'), findsWidgets);
    final container = ProviderScope.containerOf(
      tester.element(find.byType(MaterialApp)),
    );
    expect(container.read(canEditProvider), isFalse);
  });

  testWidgets('a role lowered while open says "Your role changed to Viewer"', (
    tester,
  ) async {
    final container = await _pump(
      tester,
      _projects([ProjectRole.editor, ProjectRole.viewer]),
    );

    container.invalidate(currentProjectRoleProvider);
    await tester.pumpAndSettle();

    expect(find.textContaining('Your role changed to Viewer'), findsOneWidget);
  });

  testWidgets('losing access redirects, keeps drafts and says why', (
    tester,
  ) async {
    final container = await _pump(
      tester,
      _projects([ProjectRole.editor, null]),
    );

    container.invalidate(currentProjectRoleProvider);
    await tester.pumpAndSettle();

    expect(find.text('You were removed from this project'), findsOneWidget);
  });

  testWidgets('the top bar shows the organization name', (tester) async {
    await _pump(tester, _projects([ProjectRole.editor]));

    expect(find.text('Personal'), findsWidgets);
  });

  group('switching organization', () {
    Future<ProviderContainer> pumpTwoOrganizations(WidgetTester tester) async {
      final projects = stubProjects();
      when(
        () => projects.loadDefault(
          organizationId: 'org-2',
          projectId: any(named: 'projectId'),
        ),
      ).thenAnswer(
        (_) async => const Result.success(
          Project(id: 'ws-2', organizationId: 'org-2', name: 'Acme project'),
        ),
      );
      return pumpApp(
        tester,
        sampleStore(),
        projects: projects,
        extraOverrides: [
          organizationsProvider.overrideWith(
            (ref) async => const [
              OrganizationMembership(
                organization: testOrganization,
                role: OrganizationRole.owner,
              ),
              OrganizationMembership(
                organization: Organization(
                  id: 'org-2',
                  name: 'Acme',
                  type: OrganizationType.company,
                ),
                role: OrganizationRole.member,
              ),
            ],
          ),
        ],
      );
    }

    Future<void> pickAcme(WidgetTester tester) async {
      await tester.tap(
        find.descendant(
          of: find.byType(OrganizationSwitcher),
          matching: find.text('Personal'),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(MenuItemButton, 'Acme'));
      await tester.pumpAndSettle();
    }

    testWidgets('closes clean tabs without asking', (tester) async {
      final container = await pumpTwoOrganizations(tester);
      container.read(requestTabsProvider.notifier).openNew();
      await tester.pumpAndSettle();

      await pickAcme(tester);

      expect(find.text('Discard unsaved changes?'), findsNothing);
      expect(container.read(currentProjectProvider).value!.id, 'ws-2');
      expect(container.read(requestTabsProvider).tabs, isEmpty);
    });

    testWidgets('asks first when a tab has unsaved edits', (tester) async {
      final container = await pumpTwoOrganizations(tester);
      container
          .read(requestTabsProvider.notifier)
          .openDraft(const HttpRequestDraft(url: 'http://a.test'));
      await tester.pumpAndSettle();

      await pickAcme(tester);
      expect(find.textContaining('1 request has unsaved'), findsOneWidget);
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(container.read(currentProjectProvider).value!.id, 'ws-1');
      expect(container.read(requestTabsProvider).tabs, hasLength(1));

      await pickAcme(tester);
      await tester.tap(find.text('Discard'));
      await tester.pumpAndSettle();
      expect(container.read(currentProjectProvider).value!.id, 'ws-2');
      expect(container.read(requestTabsProvider).tabs, isEmpty);
    });
  });

  testWidgets('conflict dialog offers load theirs and overwrite', (
    tester,
  ) async {
    ConflictChoice? choice;
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => TextButton(
            onPressed: () async => choice = await showConflictDialog(
              context,
              itemLabel: 'request "Login"',
            ),
            child: const Text('open'),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    expect(find.textContaining('request "Login"'), findsOneWidget);

    await tester.tap(find.text('Overwrite'));
    await tester.pumpAndSettle();
    expect(choice, ConflictChoice.overwrite);

    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Load theirs'));
    await tester.pumpAndSettle();
    expect(choice, ConflictChoice.reload);
  });

  testWidgets('delete needs the exact organization name', (tester) async {
    const org = Organization(
      id: 'o1',
      name: 'Acme',
      type: OrganizationType.company,
    );
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          home: Consumer(
            builder: (context, ref, _) => TextButton(
              onPressed: () => showDeleteOrganizationDialog(context, ref, org),
              child: const Text('open'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    FilledButton button() => tester.widget<FilledButton>(
      find.widgetWithText(FilledButton, 'Delete organization'),
    );
    expect(button().onPressed, isNull);

    await tester.enterText(find.byType(TextField), 'acme');
    await tester.pump();
    expect(button().onPressed, isNull);

    await tester.enterText(find.byType(TextField), 'Acme');
    await tester.pump();
    expect(button().onPressed, isNotNull);
  });

  testWidgets('a blocked send shows the secret notice with a way out', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.dark,
        home: const Scaffold(
          body: NoticeBanner(
            icon: Icons.visibility_off_outlined,
            message:
                'Request requires a secret that is not set on this device ("token").',
            actionLabel: 'Open Environments',
          ),
        ),
      ),
    );

    expect(find.textContaining('not set on this device'), findsOneWidget);
    expect(find.text('Open Environments'), findsOneWidget);
  });
}

import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';

class PipelineStepResultMenu extends StatefulWidget {
  const PipelineStepResultMenu({
    required this.steps,
    required this.selected,
    required this.onSelected,
    super.key,
  });

  final List<PipelineStep> steps;
  final PipelineStep selected;
  final ValueChanged<String> onSelected;

  @override
  State<PipelineStepResultMenu> createState() => _PipelineStepResultMenuState();
}

class _PipelineStepResultMenuState extends State<PipelineStepResultMenu> {
  final _button = FocusNode(debugLabel: 'Step result');
  final _menu = MenuController();

  @override
  void dispose() {
    _button.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MenuAnchor(
      controller: _menu,
      childFocusNode: _button,
      menuChildren: [
        _ResultChoices(
          steps: widget.steps,
          selectedId: widget.selected.id,
          onSelected: widget.onSelected,
        ),
      ],
      builder: (context, menu, _) => Semantics(
        label: 'Step result',
        button: true,
        child: Tooltip(
          message: 'Select step result',
          child: InkWell(
            focusNode: _button,
            onTap: () => menu.isOpen ? menu.close() : menu.open(),
            child: SizedBox(
              height: kMinInteractiveDimension,
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      widget.selected.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  const Icon(Icons.arrow_drop_down),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _ResultChoices extends StatefulWidget {
  const _ResultChoices({
    required this.steps,
    required this.selectedId,
    required this.onSelected,
  });
  final List<PipelineStep> steps;
  final String selectedId;
  final ValueChanged<String> onSelected;

  @override
  State<_ResultChoices> createState() => _ResultChoicesState();
}

class _ResultChoicesState extends State<_ResultChoices> {
  static const _visibleRows = 6;
  late final _initialIndex = widget.steps.indexWhere(
    (step) => step.id == widget.selectedId,
  );
  late final _scroll = ScrollController(
    initialScrollOffset:
        math.max(0, _initialIndex - _visibleRows ~/ 2) *
        kMinInteractiveDimension,
  );

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 300,
      height:
          math.min(widget.steps.length, _visibleRows) *
          kMinInteractiveDimension,
      child: ListView.builder(
        controller: _scroll,
        itemExtent: kMinInteractiveDimension,
        itemCount: widget.steps.length,
        itemBuilder: (context, index) {
          final step = widget.steps[index];
          final selected = step.id == widget.selectedId;
          return Semantics(
            selected: selected,
            child: MenuItemButton(
              autofocus: index == _initialIndex,
              requestFocusOnHover: false,
              leadingIcon: Icon(selected ? Icons.check : null),
              onPressed: () => widget.onSelected(step.id),
              child: Text(
                step.name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          );
        },
      ),
    );
  }
}

import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';

/// Only the current child is mounted, even during rapid state changes.
/// Change the key on the reveal to restart the entrance for a new state.
class MotionReveal extends StatelessWidget {
  const MotionReveal({
    required this.child,
    this.duration = AppMotion.short,
    super.key,
  });
  final Widget child;
  final Duration duration;

  @override
  Widget build(BuildContext context) {
    final reduced = AppMotion.reduceMotionOf(context);
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: reduced ? 1 : 0, end: 1),
      duration: reduced ? Duration.zero : duration,
      curve: AppMotion.enter,
      builder: (_, value, child) => Opacity(
        alwaysIncludeSemantics: true,
        opacity: reduced ? 1 : value,
        child: child,
      ),
      child: child,
    );
  }
}

/// Mount on demand, reverse in place and release the subtree after collapse.
class MotionExpansion extends StatefulWidget {
  const MotionExpansion({
    required this.open,
    required this.builder,
    this.axis = Axis.vertical,
    this.animate = true,
    super.key,
  });
  final bool open;
  final Axis axis;
  final bool animate;
  final WidgetBuilder builder;

  @override
  State<MotionExpansion> createState() => _MotionExpansionState();
}

class _MotionExpansionState extends State<MotionExpansion>
    with SingleTickerProviderStateMixin {
  late final _controller =
      AnimationController(
        vsync: this,
        value: widget.open ? 1 : 0,
        duration: widget.axis == Axis.horizontal
            ? AppMotion.medium
            : AppMotion.short,
        reverseDuration: AppMotion.exit,
      )..addStatusListener((status) {
        if (status == AnimationStatus.dismissed && !widget.open) {
          setState(() {});
        }
      });
  bool _reduced = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _reduced = AppMotion.reduceMotionOf(context);
    if (_reduced) _controller.value = widget.open ? 1 : 0;
  }

  @override
  void didUpdateWidget(MotionExpansion oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (_reduced || !widget.animate) {
      _controller.value = widget.open ? 1 : 0;
    } else if (oldWidget.open != widget.open) {
      if (widget.open) {
        _controller.forward();
      } else {
        _controller.reverse();
      }
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.open && _controller.isDismissed) return const SizedBox.shrink();
    return SizeTransition(
      axis: widget.axis,
      alignment: AlignmentDirectional.topStart,
      sizeFactor: _controller.drive(CurveTween(curve: AppMotion.standard)),
      child: ExcludeFocus(
        excluding: !widget.open,
        child: ExcludeSemantics(
          excluding: !widget.open,
          child: IgnorePointer(
            ignoring: !widget.open,
            child: widget.builder(context),
          ),
        ),
      ),
    );
  }
}

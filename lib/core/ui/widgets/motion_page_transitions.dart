import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';

class MotionPageTransitionsBuilder extends PageTransitionsBuilder {
  const MotionPageTransitionsBuilder({this.reduced = false});
  final bool reduced;

  @override
  Duration get transitionDuration => reduced ? Duration.zero : AppMotion.medium;

  @override
  Duration get reverseTransitionDuration =>
      reduced ? Duration.zero : AppMotion.exit;

  @override
  Widget buildTransitions<T>(
    PageRoute<T> route,
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    final source = reduced || AppMotion.reduceMotionOf(context)
        ? kAlwaysCompleteAnimation
        : animation;
    final progress = source.drive(CurveTween(curve: AppMotion.enter));
    // Finish compositing the page halfway through the translation so large
    // editors can render at full opacity for the rest of the transition.
    final opacity = source.drive(
      CurveTween(curve: const Interval(0, 0.5, curve: AppMotion.enter)),
    );
    final offset = Directionality.of(context) == TextDirection.rtl ? -8.0 : 8.0;
    return FadeTransition(
      opacity: opacity,
      child: AnimatedBuilder(
        animation: progress,
        builder: (_, child) => Transform.translate(
          offset: Offset(offset * (1 - progress.value), 0),
          child: child,
        ),
        child: child,
      ),
    );
  }
}

import 'package:flutter/material.dart';

abstract final class AppMotion {
  static const instant = Duration.zero;
  static const fast = Duration(milliseconds: 120);
  static const short = Duration(milliseconds: 180);
  static const medium = Duration(milliseconds: 240);
  static const long = Duration(milliseconds: 320);
  static const exit = Duration(milliseconds: 140);
  static const progressDelay = Duration(milliseconds: 150);

  static const standard = Curves.easeInOutCubic;
  static const enter = Curves.easeOutCubic;
  static const leave = Curves.easeInCubic;
  static const feedback = Curves.easeOut;

  static bool reduceMotionOf(BuildContext context) =>
      MediaQuery.disableAnimationsOf(context) ||
      MediaQuery.accessibleNavigationOf(context);

  static Duration duration(BuildContext context, Duration normal) =>
      reduceMotionOf(context) ? instant : normal;

  static AnimationStyle dialogStyle(BuildContext context) =>
      reduceMotionOf(context)
      ? AnimationStyle.noAnimation
      : const AnimationStyle(
          duration: short,
          curve: enter,
          reverseCurve: leave,
        );

  static AnimationStyle snackBarStyle(BuildContext context) =>
      reduceMotionOf(context)
      ? AnimationStyle.noAnimation
      : const AnimationStyle(duration: short, reverseDuration: exit);

  static AnimationStyle expansionStyle(BuildContext context) =>
      reduceMotionOf(context)
      ? AnimationStyle.noAnimation
      : const AnimationStyle(duration: short, curve: standard);
}

/// Resolve the preference at the time of the action without replacing the
/// controller (and losing selection or listeners) when the OS setting changes.
class MotionTabController extends TabController {
  MotionTabController({
    required this.context,
    required super.length,
    required super.vsync,
    super.initialIndex,
  }) : super(animationDuration: AppMotion.short);
  final BuildContext context;

  @override
  Duration get animationDuration =>
      AppMotion.duration(context, AppMotion.short);

  @override
  void animateTo(
    int value, {
    Duration? duration,
    Curve curve = AppMotion.standard,
  }) {
    super.animateTo(
      value,
      duration: AppMotion.duration(context, duration ?? AppMotion.short),
      curve: curve,
    );
  }
}

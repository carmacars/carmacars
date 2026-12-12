package ca.carmacars.hinge

import android.app.Activity
import androidx.core.os.bundleOf
import androidx.core.util.Consumer
import androidx.window.java.layout.WindowInfoTrackerCallbackAdapter
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowInfoTracker
import androidx.window.layout.WindowLayoutInfo
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// REQ-853: a dual-screen or foldable phone's hinge (Surface Duo, Galaxy Fold and Flip, Pixel Fold), from Jetpack
// WindowManager. The app keeps its content off a hinge that separates or hides part of the window (src/ui/layout.tsx).
// Sizes are in density-independent points, from the window's top left, as React Native lays out.
class HingeModule : Module() {
  private var adapter: WindowInfoTrackerCallbackAdapter? = null
  private var watched: Activity? = null
  private var last: Map<String, Any?> = mapOf("fold" to false)

  private val listener = Consumer<WindowLayoutInfo> { info ->
    val f = info.displayFeatures.filterIsInstance<FoldingFeature>().firstOrNull()
    val d = appContext.reactContext?.resources?.displayMetrics?.density ?: 1f
    last = if (f == null) mapOf("fold" to false) else mapOf(
      "fold" to true,
      "separating" to f.isSeparating,
      "vertical" to (f.orientation == FoldingFeature.Orientation.VERTICAL),
      "occluding" to (f.occlusionType == FoldingFeature.OcclusionType.FULL),
      "halfOpened" to (f.state == FoldingFeature.State.HALF_OPENED),
      "x" to (f.bounds.left / d).toDouble(),
      "y" to (f.bounds.top / d).toDouble(),
      "width" to (f.bounds.width() / d).toDouble(),
      "height" to (f.bounds.height() / d).toDouble()
    )
    sendEvent("change", bundleOf(*last.toList().toTypedArray()))
  }

  private fun start() {
    val activity = appContext.currentActivity ?: return
    if (watched === activity) return
    stop()
    val a = WindowInfoTrackerCallbackAdapter(WindowInfoTracker.getOrCreate(activity))
    a.addWindowLayoutInfoListener(activity, activity.mainExecutor, listener)
    adapter = a
    watched = activity
  }

  private fun stop() {
    adapter?.removeWindowLayoutInfoListener(listener)
    adapter = null
    watched = null
  }

  override fun definition() = ModuleDefinition {
    Name("CarmaHinge")
    Events("change")
    Function("current") { last }
    OnStartObserving("change") { start() }
    OnStopObserving("change") { stop() }
    OnActivityEntersForeground { if (adapter != null) start() }
    OnDestroy { stop() }
  }
}

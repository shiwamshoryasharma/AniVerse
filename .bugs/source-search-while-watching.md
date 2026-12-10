# Switching series from a focused source player

**Status** Fixed in the main checkout on 2026-12-10.

In the neutral dynamic-source fixture, open the first series in the player, then request another series in the same source window. Before the fix, the navigator stayed on the previous episode and reported a not-found error after approximately 5.5 seconds. The same failure affected a provider layout change that moved episodes to a separate Watch page.

Player focus hid the controls needed by the in-page search. The navigator now releases focus before searching, cancels delayed focus restoration, and starts dynamic search at the configured source home in the same session. The requested episode regains focus once its original player is ready.

The initial report had 13 failures across 47 assertions. The final regression run passed all 48, including the new assertion that dynamic search releases focus and reloads the source home. The run used an isolated Electron window and neutral source fixtures.

- [Fixed navigation report](../test/artifacts/navigation-learning.json)
- [Pre-fix navigation report](../test/artifacts/source-navigation/navigation-before-fix.json)
- [Released 2.6.0 comparison](../test/artifacts/web-parser/navigation-learning-baseline.json)

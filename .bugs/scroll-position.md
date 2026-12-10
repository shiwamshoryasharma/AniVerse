# Home scroll position jumps down

Fixed in Windows 2.7.1.

On 2.7.0, open Home with a full latest-episodes grid and scroll up from the bottom. The off-screen grid initially occupied 360 px and grew to 1,331 px when Chromium laid it out. Scroll anchoring moved the page about 796 px down during an upward wheel step.

Page sections now use their real layout height throughout scrolling. The desktop fixture verifies stable height, movement in both directions, and a stable resting position at window widths of 1,200 and 1,024 px.

The baseline and regression results are under test/artifacts/ui-2.7.1.

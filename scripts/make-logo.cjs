// Build the AniVerse logo assets from the artwork in .idea/new_logo (run: npx electron scripts/make-logo.cjs).
// Outputs: build/icon.png (app/installer icon), frontend/public/aniverse-mark.png (head mark), frontend/public/aniverse-logo.png (mascot + wordmark).
const { app, nativeImage } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..'), art = path.join(root, '.idea/new_logo');

function squareCanvas(image, crop, size) {
  const cropped = image.crop(crop);
  const out = cropped.resize({ width: size, height: size, quality: 'best' });
  return out;
}

app.whenReady().then(() => {
  const runner = nativeImage.createFromPath(path.join(art, 'Chibi V2 Logo.png'));
  const logo = nativeImage.createFromPath(path.join(art, 'AniVerse Chibi Neon Mascot Logo.png'));
  if (runner.isEmpty() || logo.isEmpty()) throw new Error('Logo artwork is missing from .idea/new_logo');
  // Head and headphones of the mascot: the recognisable part at 16-64 px.
  const head = { x: 120, y: 0, width: 800, height: 800 };
  fs.writeFileSync(path.join(root, 'build/icon.png'), squareCanvas(runner, head, 512).toPNG());
  fs.writeFileSync(path.join(root, 'frontend/public/aniverse-mark.png'), squareCanvas(runner, head, 192).toPNG());
  // Mascot with the AniVerse wordmark, trimmed to its content.
  const trimmed = logo.crop({ x: 30, y: 40, width: 1200, height: 1100 });
  fs.writeFileSync(path.join(root, 'frontend/public/aniverse-logo.png'), trimmed.resize({ width: 640, quality: 'best' }).toPNG());
  console.log('Logo assets written');
  app.quit();
});

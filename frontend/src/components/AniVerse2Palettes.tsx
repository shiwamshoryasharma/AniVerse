import { Check, ChevronDown, Palette, RotateCcw } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import { appearanceThemes, changeLayerColour, colourInk, colourLayers, colourSwatches, defaultLayerColour, getAppearance,
  letMascotRoam, resetAppearance, selectAppearanceTheme, selectUiStyle, showMascot, subscribeAppearance, uiStyles } from '../lib/aniverse2Appearance';
import type { ColourLayer } from '../lib/aniverse2Appearance';
import { useMidnightTheme } from '../lib/desktopTheme';
import { isAniVerse2 } from '../lib/bridge';
import { Switch } from './common';
import '../styles/aniverse2-appearance.css';

function swatchStyle(hex: string, property = '--swatch'): CSSProperties {
  return { [property]: hex, '--swatch-ink': colourInk(hex) } as CSSProperties;
}

export function AniVerse2Palettes() {
  const { theme, colours, style, mascot, roam } = useSyncExternalStore(subscribeAppearance, getAppearance);
  const midnight = useMidnightTheme();
  const [layer, setLayer] = useState<ColourLayer>('header');
  const active = colourLayers.find(entry => entry.id === layer)!;
  const chosen = colours[layer] ?? defaultLayerColour(layer);

  return (
    <section className="card card-pad stack av2-appearance" aria-labelledby="av2-appearance-title">
      <div className="av2-appearance-head">
        <h3 id="av2-appearance-title">{isAniVerse2 ? 'AniVerse2 themes' : 'AniVerse themes'}</h3>
        <button type="button" className="btn sm" onClick={resetAppearance}>
          <RotateCcw size={14} aria-hidden="true" /> Reset colours
        </button>
      </div>
      <div className="av2-theme-grid" role="group" aria-label={isAniVerse2 ? 'AniVerse2 themes' : 'AniVerse themes'}>
        {appearanceThemes.map(({ id, name, color, surface, detail }) => (
          <button type="button" key={id} className="av2-theme-option" aria-pressed={!midnight && theme === id}
            aria-label={name} style={{ '--theme-color': color, '--theme-surface': surface } as CSSProperties}
            onClick={() => selectAppearanceTheme(id)}>
            <span className="av2-theme-strip" aria-hidden="true"><i /><i /><i /><i /></span>
            <span className="av2-theme-label"><strong>{name}</strong>{!midnight && theme === id && <Check size={15} aria-hidden="true" />}</span>
            <small>{detail}</small>
          </button>
        ))}
      </div>
      <h3>Interface style</h3>
      <div className="av2-theme-grid" role="group" aria-label="Interface style">
        {uiStyles.map(({ id, name, detail }) => <button type="button" key={id} className="av2-theme-option ui-style-option" data-sample={id} aria-label={name} aria-pressed={style === id} onClick={() => selectUiStyle(id)}>
          <span className="ui-style-sample" aria-hidden="true"><i /><i /><i /></span>
          <span className="av2-theme-label"><strong>{name}</strong>{style === id && <Check size={15} aria-hidden="true" />}</span>
          <small>{detail}</small>
        </button>)}
      </div>
      <div className="setting"><div><strong>3D chibi companion</strong><p className="muted">She has her own moods, outfits and plans: she walks, climbs and plays on the page, reacts to pokes and pats, and can be picked up and thrown. Hidden while you watch.</p></div>
        <Switch on={mascot} onChange={showMascot} label="3D chibi companion" /></div>
      {mascot && <div className="setting"><div><strong>Let her explore the desktop</strong><p className="muted">Now and then she leaves the window and walks along your other windows. She only sees where their edges are, never what is in them. Drag her out, or drop her on AniVerse to bring her home.</p></div>
        <Switch on={roam} onChange={letMascotRoam} label="Let her explore the desktop" /></div>}
      <details className="av2-colour-editor">
        <summary><Palette size={16} aria-hidden="true" /> Custom colours <ChevronDown size={16} aria-hidden="true" /></summary>
        <div className="av2-colour-content">
          <div className="av2-colour-layers" role="group" aria-label="Colour layer">
            {colourLayers.map(({ id, name }) => (
              <button type="button" className="btn sm" key={id} aria-pressed={layer === id} onClick={() => setLayer(id)}>
                {colours[id] && <span className="av2-colour-dot" style={swatchStyle(colours[id]!)} aria-hidden="true" />}
                {name}
              </button>
            ))}
          </div>
          <div className="av2-colour-options">
            <div className="av2-swatches" role="group" aria-label={active.name + ' colour palette'}>
              {colourSwatches.map(({ name, value }) => (
                <button type="button" className="av2-swatch" key={value} title={name} aria-label={name}
                  aria-pressed={colours[layer] === value} style={swatchStyle(value)} onClick={() => changeLayerColour(layer, value)}>
                  {colours[layer] === value && <Check size={16} aria-hidden="true" />}
                </button>
              ))}
            </div>
            <label className="av2-colour-pick">
              <span>Custom {active.name.toLowerCase()} colour</span>
              <input type="color" value={chosen} onChange={event => changeLayerColour(layer, event.currentTarget.value)}
                onInput={event => changeLayerColour(layer, event.currentTarget.value)} />
              <code>{chosen.toUpperCase()}</code>
            </label>
            <button type="button" className="btn sm ghost" disabled={!colours[layer]} onClick={() => changeLayerColour(layer)}>
              Use theme colour
            </button>
          </div>
        </div>
      </details>
    </section>
  );
}

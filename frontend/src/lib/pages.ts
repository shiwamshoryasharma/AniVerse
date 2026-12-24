import { CalendarDays, Clapperboard, Compass, ContactRound, Cpu, Globe, History, Home, Info, Library, Palette, PanelsTopLeft, Play, RefreshCw, ScrollText, Shield, UserRound } from 'lucide-react';

export const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/browse', label: 'Browse', icon: Compass },
  { to: '/schedule', label: 'Schedule', icon: CalendarDays },
  { to: '/library', label: 'Library', icon: Library },
  { to: '/history', label: 'History', icon: History },
  { to: '/sources', label: 'Sources', icon: Globe },
  { to: '/workspace', label: 'Workspace', icon: PanelsTopLeft },
  { to: '/player', label: 'Player', icon: Clapperboard },
];

/** Settings sections: the settings page, the start menu and search all read this list. */
export const SECTIONS = [
  { id: 'general', label: 'Profile & appearance', icon: ContactRound, group: 'Personalize', desc: 'Your profile, accent colour, fonts, density and language.', keys: 'avatar name accent font density language title adult spoiler motion layout' },
  { id: 'themes', label: 'Interface themes', icon: Palette, group: 'Personalize', desc: 'Pick a premium look and save your own presets.', keys: 'style classic aurora paper midnight preset theme dark light holiday christmas snow new year' },
  { id: 'player', label: 'Player', icon: Play, group: 'Playback', desc: 'Quality, audio, subtitles, downloads and upscaling.', keys: 'quality autoplay subtitles skip download folder quantum audio' },
  { id: 'graphics', label: 'Graphics & GPU', icon: Cpu, group: 'Playback', desc: 'Hardware acceleration and rendering options.', keys: 'gpu hardware acceleration webgl anime4k upscale' },
  { id: 'sources', label: 'Sources', icon: Globe, group: 'Library & sync', desc: 'Manage the websites AniVerse can open.', keys: 'sites websites search template discover enable' },
  { id: 'accounts', label: 'Accounts & sync', icon: UserRound, group: 'Library & sync', desc: 'AniList and MyAnimeList sign-in and two-way sync.', keys: 'anilist myanimelist mal login connect' },
  { id: 'drive', label: 'Google Drive sync', icon: RefreshCw, group: 'Library & sync', desc: 'Back up app data to your own Drive.', keys: 'backup restore google drive' },
  { id: 'privacy', label: 'Privacy & blocking', icon: Shield, group: 'Safety & info', desc: 'Ad blocking, incognito and tracking protection.', keys: 'adblock incognito tracking history private' },
  { id: 'changelog', label: 'Changelog', icon: ScrollText, group: 'Safety & info', desc: 'What changed in each release.', keys: 'release notes updates version' },
  { id: 'about', label: 'About', icon: Info, group: 'Safety & info', desc: 'Version, updates, licences and disclaimer.', keys: 'version update licence legal' },
] as const;

/** Everything the start menu and the search box can open directly. */
export const PAGES = [
  ...NAV.map(({ to, label, icon }) => ({ to, label, icon, keys: '', settings: false })),
  { to: '/profile', label: 'My profile', icon: UserRound, keys: 'stats avatar', settings: false },
  ...SECTIONS.map(({ id, label, icon, keys }) => ({ to: '/settings/' + id, label, icon, keys: 'settings ' + keys, settings: true })),
];

/** Opens a page in a new tab behind the current one. */
export const openInTab = (path: string) => window.dispatchEvent(new CustomEvent('aniverse:tab', { detail: path }));
